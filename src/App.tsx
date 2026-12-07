import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Rig, type AssetStatus, type BlockState, type Patch, type InputMode } from './audio/rig'
import { BUILTIN, DI_CLIPS, LIBRARY, refStore, type AssetRef } from './audio/library'
import { getModel } from './audio/models'
import { measureLatency } from './audio/latency'
import { familyOf, remapParams } from './audio/families'
import { block, factoryPatches, migratePatch, uid } from './state/presets'
import { Credits } from './ui/Credits'
import { AmpHead, Cabinet } from './ui/Amp'
import { Board, type Zone } from './ui/Board'
import { Lcd, MasterKnob, Meter, Tuner } from './ui/Header'
import { InputPanel, defaultInput, type InputPrefs } from './ui/InputPanel'
import { Picker, type Purpose } from './ui/Picker'
import { Shop } from './ui/Shop'
import { t3kFetch } from './t3k/t3k'

const Capture = lazy(() => import('./ui/Capture').then((m) => ({ default: m.Capture })))

interface Saved {
  v: 2
  patches: Patch[]
  cur: number
  master: number
  input: InputPrefs
}

const KEY = 'rig.v1'

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as Omit<Saved, 'v'> & { v: number }
      if (s.v === 1 && s.patches?.length) {
        const patches = s.patches.map(migratePatch).filter(valid)
        if (patches.length) return { ...s, v: 2, patches, cur: Math.min(s.cur, patches.length - 1), input: { ...defaultInput, ...s.input } }
      }
      if (s.v === 2 && s.patches?.length) {
        const patches = s.patches.filter(valid)
        if (patches.length) return { ...s, v: 2, patches, cur: Math.min(s.cur, patches.length - 1), input: { ...defaultInput, ...s.input } }
      }
    }
  } catch {
    localStorage.removeItem(KEY)
  }
  return { v: 2, patches: factoryPatches(), cur: 0, master: 6, input: defaultInput }
}

function valid(p: Patch) {
  const ok = (b: BlockState) => Boolean(getModel(b.model))
  if (!ok(p.amp) || !ok(p.cab)) return false
  const remap = (b: BlockState) => {
    const ped = getModel(b.model)?.pedal
    return ped ? { ...b, params: remapParams(ped, b.params) } : b
  }
  p.pre = p.pre.filter(ok).map(remap)
  p.loop = p.loop.filter(ok).map(remap)
  return true
}

const ppiFor = (w: number) => Math.round(Math.min(44, Math.max(30, w / 34)))

const HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']

function mapBlocks(p: Patch, fn: (b: BlockState) => BlockState): Patch {
  return { ...p, pre: p.pre.map(fn), loop: p.loop.map(fn), amp: fn(p.amp), cab: fn(p.cab) }
}

function findBlock(p: Patch, id: string) {
  return [...p.pre, p.amp, p.cab, ...p.loop].find((b) => b.uid === id)
}

export default function App() {
  const [saved, setSaved] = useState<Saved>(load)
  const [powered, setPowered] = useState(false)
  const [booting, setBooting] = useState(false)
  const [statuses, setStatuses] = useState<Record<string, AssetStatus>>({})
  const [userRefs, setUserRefs] = useState<AssetRef[]>([])
  const [picker, setPicker] = useState<{ purpose: Purpose; uid: string } | null>(null)
  const [shop, setShop] = useState<Zone | null>(null)
  const [ioOpen, setIoOpen] = useState(false)
  const [credits, setCredits] = useState(false)
  const [capture, setCapture] = useState(false)
  const [ppi, setPpi] = useState(() => ppiFor(window.innerWidth))
  const [ioError, setIoError] = useState<string | null>(null)
  const [channels, setChannels] = useState(1)
  const [tuner, setTuner] = useState(false)
  const [latency, setLatency] = useState<number | null>(null)
  const [rig, setRig] = useState<Rig | null>(null)
  const rigRef = useRef<Rig | null>(null)

  const patch = saved.patches[saved.cur]
  const prefs = saved.input

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(saved))
  }, [saved])

  const refreshLibrary = useCallback(() => {
    refStore
      .all()
      .then(setUserRefs)
      .catch(() => setUserRefs([]))
  }, [])
  useEffect(refreshLibrary, [refreshLibrary])

  useEffect(() => {
    const onResize = () => setPpi(ppiFor(window.innerWidth))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const assetMap = useMemo(() => new Map([...BUILTIN, ...LIBRARY, ...userRefs].map((r) => [r.id, r])), [userRefs])
  const assetMapRef = useRef(assetMap)
  assetMapRef.current = assetMap
  const assetOf = useCallback((id?: string) => (id ? assetMap.get(id) : undefined), [assetMap])

  const update = useCallback((fn: (p: Patch) => Patch) => {
    setSaved((s) => ({ ...s, patches: s.patches.map((p, i) => (i === s.cur ? fn(p) : p)) }))
  }, [])

  const setBlock = useCallback((id: string, fn: (b: BlockState) => BlockState) => update((p) => mapBlocks(p, (b) => (b.uid === id ? fn(b) : b))), [update])
  const toggle = useCallback((id: string) => setBlock(id, (b) => ({ ...b, on: !b.on })), [setBlock])
  const setParamOf = useCallback((id: string, k: string, v: number) => setBlock(id, (b) => ({ ...b, params: { ...b.params, [k]: v } })), [setBlock])

  const modeOf = (p: InputPrefs): InputMode => (p.type === 'live' ? { type: 'live', deviceId: p.deviceId, channel: p.channel } : { type: 'clip', url: p.clip })

  const connectInput = useCallback(async (r: Rig, p: InputPrefs) => {
    setIoError(null)
    try {
      const info = await r.setInput(modeOf(p))
      setChannels(info?.channels ?? 1)
    } catch (e) {
      const name = e instanceof DOMException ? e.name : ''
      setIoError(
        name === 'NotAllowedError'
          ? '마이크(입력) 권한이 막혀 있어요. 주소창 왼쪽 자물쇠에서 마이크를 허용해 주세요.'
          : name === 'OverconstrainedError' || name === 'NotFoundError'
            ? '그 입력 장치를 찾을 수 없어요. 다시 골라 주세요.'
            : `입력을 열지 못했어요: ${e instanceof Error ? e.message : String(e)}`,
      )
      setIoOpen(true)
    }
    setLatency(r.latencyMs)
  }, [])

  const boot = useCallback(
    async (p: InputPrefs) => {
      setBooting(true)
      const old = rigRef.current
      rigRef.current = null
      setRig(null)
      if (old) await old.close()
      await measureLatency()
      const r = new Rig(p.latency)
      r.resolveAsset = (id) => assetMapRef.current.get(id)
      r.t3kFetch = t3kFetch
      r.onAsset = (id, s) => setStatuses((m) => ({ ...m, [id]: s }))
      rigRef.current = r
      if (import.meta.env.DEV) (window as unknown as { __rig: Rig }).__rig = r
      await r.resume()
      r.setMaster(Math.pow(saved.master / 10, 2))
      r.setTrim(p.trim)
      if (p.outputId) await r.setOutputDevice(p.outputId).catch(() => undefined)
      setRig(r)
      setPowered(true)
      setBooting(false)
      await connectInput(r, p)
    },
    [connectInput, saved.master],
  )

  useEffect(() => {
    rig?.apply(patch)
  }, [rig, patch])

  useEffect(() => {
    rig?.setMaster(Math.pow(saved.master / 10, 2))
  }, [rig, saved.master])

  useEffect(() => {
    rig?.setMuted(tuner && prefs.tunerMute)
  }, [rig, tuner, prefs.tunerMute])

  const changePrefs = (next: InputPrefs) => {
    const prev = prefs
    setSaved((s) => ({ ...s, input: next }))
    const r = rigRef.current
    if (!r) return
    if (next.latency !== prev.latency) {
      void boot(next)
      return
    }
    if (next.trim !== prev.trim) r.setTrim(next.trim)
    if (next.outputId !== prev.outputId) void r.setOutputDevice(next.outputId ?? '').catch(() => undefined)
    if (next.type !== prev.type || next.deviceId !== prev.deviceId || next.channel !== prev.channel || next.clip !== prev.clip) void connectInput(r, next)
  }

  const power = () => {
    if (powered) {
      const r = rigRef.current
      rigRef.current = null
      setRig(null)
      setPowered(false)
      setLatency(null)
      void r?.close()
    } else {
      void boot(prefs)
    }
  }

  const goPatch = useCallback((d: number) => setSaved((s) => ({ ...s, cur: (s.cur + d + s.patches.length) % s.patches.length })), [])

  const move = (id: string, zone: Zone, index: number) =>
    update((p) => {
      const b = [...p.pre, ...p.loop].find((x) => x.uid === id)
      if (!b) return p
      const fromZone: Zone = p.pre.some((x) => x.uid === id) ? 'pre' : 'loop'
      const fromIdx = p[fromZone].findIndex((x) => x.uid === id)
      const next = { pre: p.pre.filter((x) => x.uid !== id), loop: p.loop.filter((x) => x.uid !== id) }
      const at = fromZone === zone && fromIdx < index ? index - 1 : index
      next[zone] = [...next[zone].slice(0, at), b, ...next[zone].slice(at)]
      return { ...p, ...next }
    })

  const remove = (id: string) => update((p) => ({ ...p, pre: p.pre.filter((b) => b.uid !== id), loop: p.loop.filter((b) => b.uid !== id) }))

  const addPedal = (model: string, z: Zone) => {
    const b = block(model, true)
    update((p) => ({ ...p, [z]: [...p[z], b] }))
    setShop(null)
    const def = getModel(model)
    if (def?.category === 'capture') setPicker({ purpose: 'capture', uid: b.uid })
  }

  const pickFor = (id: string) => {
    const b = findBlock(patch, id)
    if (!b) return
    const def = getModel(b.model)
    if (!def?.asset) return
    const purpose: Purpose = def.pedal
      ? familyOf(def.pedal) === 'reverb'
        ? 'reverb'
        : 'capture'
      : def.category === 'amp'
        ? 'amp'
        : def.category === 'cab'
          ? 'cab'
          : def.category === 'reverb'
            ? 'reverb'
            : 'capture'
    setPicker({ purpose, uid: id })
  }

  const choose = (r: AssetRef | null) => {
    if (!picker) return
    const id = picker.uid
    update((p) => {
      let next = mapBlocks(p, (b) => (b.uid === id ? { ...b, asset: r?.id } : b))
      if (picker.purpose === 'amp' && r) next = { ...next, cab: { ...next.cab, on: r.group !== 'full-rig' } }
      return next
    })
    setPicker(null)
  }

  const allPedals = [...patch.pre, ...patch.loop]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return
      if (picker || shop || ioOpen || credits || capture) return
      const i = HOTKEYS.indexOf(e.key)
      if (i >= 0 && allPedals[i]) {
        e.preventDefault()
        toggle(allPedals[i].uid)
      } else if (e.key === 'ArrowRight') goPatch(1)
      else if (e.key === 'ArrowLeft') goPatch(-1)
      else if (e.key.toLowerCase() === 't') setTuner((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const midiState = useRef({ allPedals, goPatch, toggle, setParamOf, patches: saved.patches.length })
  midiState.current = { allPedals, goPatch, toggle, setParamOf, patches: saved.patches.length }
  useEffect(() => {
    if (!powered || !('requestMIDIAccess' in navigator)) return
    let access: MIDIAccess | null = null
    const onMsg = (ev: MIDIMessageEvent) => {
      const d = ev.data
      if (!d || d.length < 2) return
      const type = d[0] & 0xf0
      const s = midiState.current
      if (type === 0xc0) setSaved((x) => ({ ...x, cur: Math.min(d[1], x.patches.length - 1) }))
      if (type === 0xb0 && d.length > 2) {
        const cc = d[1]
        const val = d[2]
        if (cc === 11 || cc === 7) {
          s.allPedals.forEach((b) => {
            const def = getModel(b.model)
            if (!def) return
            const want = cc === 11 ? 'filter' : 'utility'
            if (def.category !== want) return
            const p = def.params.find((x) => x.kind === 'treadle' || x.id === 'pos' || x.id === 'vol' || x.id === 'position')
            if (p) s.setParamOf(b.uid, p.id, p.min + (val / 127) * (p.max - p.min))
          })
        } else if (cc >= 80 && cc < 90 && val > 63) {
          const b = s.allPedals[cc - 80]
          if (b) s.toggle(b.uid)
        }
      }
    }
    navigator
      .requestMIDIAccess()
      .then((a) => {
        access = a
        a.inputs.forEach((inp) => inp.addEventListener('midimessage', onMsg))
      })
      .catch(() => undefined)
    return () => {
      access?.inputs.forEach((inp) => inp.removeEventListener('midimessage', onMsg))
    }
  }, [powered])

  const dupPatch = () =>
    setSaved((s) => {
      const src = s.patches[s.cur]
      const copy: Patch = JSON.parse(JSON.stringify(src))
      copy.id = uid()
      copy.name = `${src.name} 2`.slice(0, 20)
      const re = (b: BlockState) => ({ ...b, uid: uid() })
      const next = { ...copy, pre: copy.pre.map(re), loop: copy.loop.map(re), amp: re(copy.amp), cab: re(copy.cab) }
      const patches = [...s.patches.slice(0, s.cur + 1), next, ...s.patches.slice(s.cur + 1)]
      return { ...s, patches, cur: s.cur + 1 }
    })

  const delPatch = () =>
    setSaved((s) => {
      if (s.patches.length <= 1) return s
      if (!confirm(`'${s.patches[s.cur].name}' 패치를 지울까요?`)) return s
      const patches = s.patches.filter((_, i) => i !== s.cur)
      return { ...s, patches, cur: Math.min(s.cur, patches.length - 1) }
    })

  const resetAll = () => {
    if (!confirm('모든 패치를 처음 상태로 되돌릴까요? 내가 만든 패치는 사라져요.')) return
    setSaved((s) => ({ ...s, patches: factoryPatches(), cur: 0 }))
  }

  const sourceLabel = prefs.type === 'live' ? 'GUITAR IN' : `DEMO · ${DI_CLIPS.find((c) => c.url === prefs.clip)?.name.split(' - ')[0] ?? ''}`.toUpperCase()

  const pickerBlock = picker ? findBlock(patch, picker.uid) : undefined

  return (
    <div className={`app${powered ? ' powered' : ''}`}>
      <header className="rack">
        <div className="rack-ear">
          <span className="rack-hole" />
          <span className="rack-hole" />
        </div>
        <div className="rack-face">
          <button className={`power${powered ? ' on' : ''}`} onClick={power} disabled={booting} title="전원">
            <span className="power-led" />
            <span>POWER</span>
          </button>
          <Lcd
            index={saved.cur}
            name={patch.name}
            onPrev={() => goPatch(-1)}
            onNext={() => goPatch(1)}
            onRename={(n) => update((p) => ({ ...p, name: n }))}
            latency={powered ? latency : null}
            source={sourceLabel}
          />
          <div className="patch-tools">
            <button onClick={dupPatch}>복제</button>
            <button onClick={delPatch}>삭제</button>
            <button onClick={resetAll}>초기화</button>
          </div>
          <button className={`tuner-btn${tuner ? ' on' : ''}`} onClick={() => setTuner((v) => !v)} title="튜너 (T)">
            <Tuner rig={rig} on={tuner} />
          </button>
          <div className="rack-right">
            <Meter rig={rig} label="IN" which="input" />
            <Meter rig={rig} label="OUT" which="output" />
            <MasterKnob value={saved.master} onChange={(v) => setSaved((s) => ({ ...s, master: v }))} />
            <button className="io-btn" onClick={() => setCapture(true)} title="내 장비 캡처하기">
              <span className="io-dot" style={{ background: '#7a1c14' }} />
              캡처
            </button>
            <button className="io-btn" onClick={() => setIoOpen(true)}>
              <span className={`io-dot${prefs.type === 'live' ? ' live' : ''}`} />
              입력·출력
            </button>
          </div>
        </div>
        <div className="rack-ear">
          <span className="rack-hole" />
          <span className="rack-hole" />
        </div>
      </header>

      <main className="stage">
        <div className="backline">
          <div className="stack">
            <AmpHead
              b={patch.amp}
              asset={assetOf(patch.amp.asset)}
              status={statuses[patch.amp.uid]}
              powered={powered}
              onParam={(k, v) => setParamOf(patch.amp.uid, k, v)}
              onToggle={() => toggle(patch.amp.uid)}
              onPick={() => setPicker({ purpose: 'amp', uid: patch.amp.uid })}
            />
            <Cabinet
              b={patch.cab}
              asset={assetOf(patch.cab.asset)}
              status={statuses[patch.cab.uid]}
              onParam={(k, v) => setParamOf(patch.cab.uid, k, v)}
              onToggle={() => toggle(patch.cab.uid)}
              onPick={() => setPicker({ purpose: 'cab', uid: patch.cab.uid })}
            />
          </div>
          <Board
            zone="loop"
            label="FX LOOP · 앰프 뒤"
            startLabel="CAB"
            ppi={ppi}
            endLabel="OUT"
            blocks={patch.loop}
            statuses={statuses}
            assets={assetOf}
            hotkeys={HOTKEYS.slice(patch.pre.length)}
            onToggle={toggle}
            onParam={setParamOf}
            onRemove={remove}
            onMove={move}
            onAdd={setShop}
            onPickAsset={pickFor}
          />
        </div>
        <Board
          zone="pre"
          label="PEDALBOARD · 앰프 앞"
          startLabel="GUITAR"
          ppi={ppi}
          endLabel="AMP"
          blocks={patch.pre}
          statuses={statuses}
          assets={assetOf}
          hotkeys={HOTKEYS}
          onToggle={toggle}
          onParam={setParamOf}
          onRemove={remove}
          onMove={move}
          onAdd={setShop}
          onPickAsset={pickFor}
        />
      </main>

      <footer className="foot-note">
        <span>
          <kbd>1</kbd>–<kbd>0</kbd> 페달 켜고 끄기 · <kbd>←</kbd>
          <kbd>→</kbd> 패치 · <kbd>T</kbd> 튜너 · 노브는 위아래로 끌기(Shift 미세), 두 번 누르면 처음 값 · 페달은 끌어서 순서 바꾸기
        </span>
        <span className="dim">
          제품 이름은 각 회사의 상표이고, 이 앱은 그 회사들과 관계없어요.{' '}
          <button className="linkish" onClick={() => setCredits(true)}>
            만든 사람들 · 라이선스
          </button>
        </span>
      </footer>

      {!powered && (
        <div className="boot">
          <div className="boot-card">
            <div className="boot-head">
              <span className="boot-title">RIG</span>
              <span className="boot-sub">GUITAR · BASS MULTI-EFFECTS</span>
            </div>
            <p>기타 → 오디오 인터페이스 → 헤드폰 순서로 연결하세요. 기타가 없으면 샘플 연주로 켜도 돼요.</p>
            <div className="boot-actions">
              <button
                className="power big"
                disabled={booting}
                onClick={() => {
                  const next = { ...prefs, type: 'live' as const }
                  setSaved((s) => ({ ...s, input: next }))
                  void boot(next)
                }}
              >
                <span className="power-led" />
                기타 연결하고 켜기
              </button>
              <button
                className="power big"
                disabled={booting}
                onClick={() => {
                  const next = { ...prefs, type: 'clip' as const }
                  setSaved((s) => ({ ...s, input: next }))
                  void boot(next)
                }}
              >
                <span className="power-led" />
                샘플 연주로 켜기
              </button>
            </div>
          </div>
        </div>
      )}

      {picker && pickerBlock && (
        <Picker
          purpose={picker.purpose}
          pedal={getModel(pickerBlock.model)?.pedal}
          dspLabel={picker.purpose === 'reverb' ? '기본 공간' : undefined}
          current={pickerBlock.asset}
          userRefs={userRefs}
          onChoose={choose}
          onClose={() => setPicker(null)}
          onLibraryChange={refreshLibrary}
        />
      )}
      {shop && <Shop zone={shop} onPick={addPedal} onClose={() => setShop(null)} />}
      {credits && <Credits onClose={() => setCredits(false)} />}
      {capture && (
        <Suspense fallback={null}>
          <Capture
            rig={rig}
            inputId={prefs.deviceId}
            outputId={prefs.outputId}
            onClose={() => setCapture(false)}
            onSaved={refreshLibrary}
            onPlace={(r) => {
              setUserRefs((u) => (u.some((x) => x.id === r.id) ? u : [...u, r]))
              if (r.group === 'amp' || r.group === 'full-rig') update((p) => ({ ...p, amp: { ...p.amp, asset: r.id }, cab: { ...p.cab, on: r.group !== 'full-rig' } }))
              else update((p) => ({ ...p, pre: [...p.pre, block('nam-capture', true, {}, r.id)] }))
              setCapture(false)
            }}
          />
        </Suspense>
      )}
      {ioOpen && <InputPanel prefs={prefs} onChange={changePrefs} onClose={() => setIoOpen(false)} error={ioError} channels={channels} />}
    </div>
  )
}
