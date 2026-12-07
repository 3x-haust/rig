import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Rig, type AssetStatus, type BlockState, type Patch, type InputMode } from './audio/rig'
import { BUILTIN, DI_CLIPS, LIBRARY, refStore, type AssetRef } from './audio/library'
import { getModel } from './audio/models'
import { ensureGear } from './audio/catalog'
import { familyOf, remapParams } from './audio/families'
import { PEDAL_PREFIX } from './audio/pedal'
import { t3kRef } from './audio/t3kreg'
import type { InstrumentMode } from './audio/taxonomy'
import { block, factoryPatches, initPatch, migratePatch, uid } from './state/presets'
import { Credits } from './ui/Credits'
import { LatencyChip, LatencyPanel } from './ui/Latency'
import { Meter, MasterKnob } from './ui/Header'
import { InputPanel, defaultInput, type InputPrefs } from './ui/InputPanel'
import { Picker, type Purpose } from './ui/Picker'
import { fmt } from './ui/Knob'
import { client, flowError, loadTone, modelsOf, refFrom, selectTone, t3kEnabled, t3kFetch, type Pick } from './t3k/t3k'
import { linkFor, linkFromTone, linkRefs, loadLinks, saveLink, useLinks, type T3kLink } from './t3k/links'
import { blockInfo, chainOf, paramsOf, shortName, stompsOf, zoneOf, type Zone } from './unit/blocks'
import { RigView } from './unit/RigView'
import { Stomps } from './unit/Stomps'
import { Edit, EditHead } from './unit/Edit'
import { Browser, type BrowseZone } from './unit/Browser'
import { Patches, BANK, patchNo } from './unit/Patches'
import { TunerView } from './unit/TunerView'
import { T3kView } from './unit/T3kView'
import { Encoder, Footswitch, Rocker, Screw, SideKey, Slide, type Strip } from './unit/parts'
import { instrumentOf } from './audio/taxonomy'

const Capture = lazy(() => import('./ui/Capture').then((m) => ({ default: m.Capture })))

type View = 'home' | 'browse' | 'patches' | 'tuner' | 'io' | 'capture' | 'credits' | 'sound' | 't3k'
type FsMode = 'stomp' | 'scene' | 'patch'
type Layout = 'chain' | 'stomp' | 'zoom'

interface Saved {
  v: 3
  patches: Patch[]
  cur: number
  master: number
  input: InputPrefs
  instrument: InstrumentMode
  fsMode: FsMode
  layout: Layout
}

const KEY = 'rig.v1'
const ENC = 6
const SCENES = 6
const LAYOUTS: [Layout, string, string][] = [
  ['chain', '체인', '모든 블록 (V)'],
  ['stomp', '스톰프', '페달 켜고 끄기 (V)'],
  ['zoom', '크게', '고른 블록 크게 (Enter)'],
]
const FS_MODES: [FsMode, string][] = [
  ['stomp', '스톰프'],
  ['scene', '장면'],
  ['patch', '패치'],
]

const guessInstrument = (p: Patch): 'guitar' | 'bass' => p.instrument ?? (/\bBASS\b/i.test(p.name) || p.amp.asset === 'builtin:nam:ampeg' ? 'bass' : 'guitar')

function load(): Saved {
  const fresh: Saved = { v: 3, patches: factoryPatches(), cur: 0, master: 6, input: defaultInput, instrument: 'guitar', fsMode: 'stomp', layout: 'chain' }
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as Omit<Partial<Saved>, 'v'> & { v: number; patches: Patch[]; cur: number }
      if (s.patches?.length) {
        const list = (s.v === 1 ? s.patches.map(migratePatch) : s.patches).filter(valid).map((p) => ({ ...p, instrument: guessInstrument(p) }))
        if (list.length)
          return {
            ...fresh,
            ...s,
            v: 3,
            patches: list,
            cur: Math.min(s.cur ?? 0, list.length - 1),
            input: { ...defaultInput, ...s.input },
            instrument: s.instrument ?? 'guitar',
            fsMode: s.fsMode ?? 'stomp',
            layout: s.layout ?? 'chain',
          }
      }
    }
  } catch {
    localStorage.removeItem(KEY)
  }
  return fresh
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

const HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']

function mapBlocks(p: Patch, fn: (b: BlockState) => BlockState): Patch {
  return { ...p, pre: p.pre.map(fn), loop: p.loop.map(fn), amp: fn(p.amp), cab: fn(p.cab) }
}

function findBlock(p: Patch, id: string) {
  return chainOf(p).find((b) => b.uid === id)
}

const optionOrValue = (p: { options?: string[]; min: number }, v: number) => p.options?.[Math.round(v - p.min)]

export default function App() {
  const [saved, setSaved] = useState<Saved>(load)
  const [powered, setPowered] = useState(false)
  const [booting, setBooting] = useState(false)
  const [statuses, setStatuses] = useState<Record<string, AssetStatus>>({})
  const [userRefs, setUserRefs] = useState<AssetRef[]>([])
  const [view, setView] = useState<View>('home')
  const [sel, setSel] = useState('')
  const [browse, setBrowse] = useState<{ zone: BrowseZone; replace?: string; at?: number }>({ zone: 'pre' })
  const [picker, setPicker] = useState<{ purpose: Purpose; uid: string } | null>(null)
  const [captureOpen, setCaptureOpen] = useState(false)
  const [ioError, setIoError] = useState<string | null>(null)
  const [channels, setChannels] = useState(1)
  const [latOpen, setLatOpen] = useState(false)
  const [rig, setRig] = useState<Rig | null>(null)
  const [encPage, setEncPage] = useState(0)
  const [touch, setTouch] = useState(-1)
  const [bankView, setBankView] = useState(0)
  const [t3kBusy, setT3kBusy] = useState(false)
  const [note, setNote] = useState('')
  const rigRef = useRef<Rig | null>(null)
  const taps = useRef<number[]>([])
  const links = useLinks()

  const patch = saved.patches[saved.cur]
  const prefs = saved.input
  const tuner = view === 'tuner'

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(saved))
  }, [saved])

  useEffect(() => {
    void loadLinks()
  }, [])

  const refreshLibrary = useCallback(() => {
    refStore
      .all()
      .then(setUserRefs)
      .catch(() => setUserRefs([]))
  }, [])
  useEffect(refreshLibrary, [refreshLibrary])

  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 4500)
    return () => clearTimeout(t)
  }, [note])

  const assetMap = useMemo(() => new Map([...BUILTIN, ...LIBRARY, ...userRefs, ...linkRefs()].map((r) => [r.id, r])), [userRefs, links])
  const assetMapRef = useRef(assetMap)
  assetMapRef.current = assetMap
  const assetOf = useCallback((id?: string) => (id ? assetMap.get(id) : undefined), [assetMap])

  const update = useCallback((fn: (p: Patch) => Patch) => {
    setSaved((s) => ({ ...s, patches: s.patches.map((p, i) => (i === s.cur ? fn(p) : p)) }))
  }, [])

  const setBlock = useCallback((id: string, fn: (b: BlockState) => BlockState) => update((p) => mapBlocks(p, (b) => (b.uid === id ? fn(b) : b))), [update])
  const toggle = useCallback((id: string) => setBlock(id, (b) => ({ ...b, on: !b.on })), [setBlock])
  const setParamOf = useCallback(
    (id: string, k: string, v: number) =>
      update((p) => {
        const next = mapBlocks(p, (b) => (b.uid === id ? { ...b, params: { ...b.params, [k]: v } } : b))
        return p.tap && /time|delay/i.test(k) ? { ...next, tap: undefined } : next
      }),
    [update],
  )

  const selUid = findBlock(patch, sel) ? sel : (patch.pre[0]?.uid ?? patch.amp.uid)
  const selBlock = findBlock(patch, selUid)!
  const selDef = getModel(selBlock.model)!
  const selAsset = assetOf(selBlock.asset)
  const selParams = paramsOf(selDef, statuses[selBlock.uid], selAsset)
  const pages = Math.max(1, Math.ceil(selParams.length / ENC))
  const page = Math.min(encPage, pages - 1)

  useEffect(() => setEncPage(0), [selUid])
  useEffect(() => setBankView(Math.floor(saved.cur / BANK)), [saved.cur])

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
      setView('io')
    }
  }, [])

  const boot = useCallback(
    async (p: InputPrefs) => {
      setBooting(true)
      const old = rigRef.current
      rigRef.current = null
      setRig(null)
      if (old) await old.close()
      const r = await Rig.create({ latency: p.latency, sinkId: p.outputId })
      r.resolveAsset = (id) => assetMapRef.current.get(id)
      r.t3kFetch = t3kFetch
      r.onAsset = (id, s) => setStatuses((m) => ({ ...m, [id]: s }))
      rigRef.current = r
      if (import.meta.env.DEV) (window as unknown as { __rig: Rig }).__rig = r
      await r.resume()
      r.setMaster(Math.pow(saved.master / 10, 2))
      r.setTrim(p.trim)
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
    if (next.latency !== prev.latency || next.outputId !== prev.outputId) {
      void boot(next)
      return
    }
    if (next.trim !== prev.trim) r.setTrim(next.trim)
    if (next.type !== prev.type || next.deviceId !== prev.deviceId || next.channel !== prev.channel || next.clip !== prev.clip) void connectInput(r, next)
  }

  const powerOff = () => {
    const r = rigRef.current
    rigRef.current = null
    setRig(null)
    setPowered(false)
    setLatOpen(false)
    setView('home')
    void r?.close()
  }

  const bootWith = (type: 'live' | 'clip') => {
    const next = { ...prefs, type }
    setSaved((s) => ({ ...s, input: next }))
    void boot(next)
  }

  const goPatch = useCallback((d: number) => setSaved((s) => ({ ...s, cur: (s.cur + d + s.patches.length) % s.patches.length })), [])
  const loadPatch = useCallback((i: number) => setSaved((s) => ({ ...s, cur: Math.max(0, Math.min(s.patches.length - 1, i)) })), [])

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

  const remove = (id: string) => {
    const list = stompsOf(patch)
    const i = list.findIndex((b) => b.uid === id)
    const nextSel = list[i + 1]?.uid ?? list[i - 1]?.uid ?? patch.amp.uid
    update((p) => ({ ...p, pre: p.pre.filter((b) => b.uid !== id), loop: p.loop.filter((b) => b.uid !== id) }))
    setSel(nextSel)
  }

  const t3kAssetFor = (model: string) => {
    const def = getModel(model)
    const l = def?.pedal ? linkFor(def.pedal.id) : undefined
    return l && client.isConnected() && l.models[0] ? t3kRef(l.models[0].id) : undefined
  }

  const placeModel = async (model: string) => {
    if (model.startsWith(PEDAL_PREFIX)) {
      try {
        await ensureGear([model.slice(PEDAL_PREFIX.length)])
      } catch {
        setNote('장비 정보를 못 불러왔어요')
        return
      }
    }
    const t3k = t3kAssetFor(model)
    const def = getModel(model)
    if (!def) return
    if (browse.zone === 'amp' || browse.zone === 'cab') {
      const slot = browse.zone
      const old = patch[slot]
      const b = block(model, old.on, {}, t3k)
      const full = slot === 'amp' && b.asset ? assetOf(b.asset)?.group === 'full-rig' : false
      update((p) => (slot === 'amp' ? { ...p, amp: b, cab: { ...p.cab, on: !full } } : { ...p, cab: b }))
      setSel(b.uid)
      setView('home')
      return
    }
    if (browse.replace) {
      const old = findBlock(patch, browse.replace)
      const b = block(model, old?.on ?? true, {}, t3k)
      update((p) => ({ ...p, pre: p.pre.map((x) => (x.uid === browse.replace ? b : x)), loop: p.loop.map((x) => (x.uid === browse.replace ? b : x)) }))
      setSel(b.uid)
    } else {
      const b = block(model, true, {}, t3k)
      const zone: Zone = browse.zone === 'loop' ? 'loop' : 'pre'
      const at = browse.at
      update((p) => {
        const list = p[zone]
        const i = at === undefined ? list.length : Math.max(0, Math.min(list.length, at))
        return { ...p, [zone]: [...list.slice(0, i), b, ...list.slice(i)] }
      })
      setSel(b.uid)
      if (def?.category === 'capture') {
        setPicker({ purpose: 'capture', uid: b.uid })
        setView('sound')
        return
      }
    }
    setView('home')
  }

  const purposeOf = (b: BlockState): Purpose | null => {
    const def = getModel(b.model)
    if (!def?.asset) return null
    if (def.category === 'amp') return 'amp'
    if (def.category === 'cab') return 'cab'
    if (def.pedal) return familyOf(def.pedal) === 'reverb' ? 'reverb' : 'capture'
    return def.category === 'reverb' ? 'reverb' : 'capture'
  }

  const openSound = (id: string) => {
    const b = findBlock(patch, id)
    const purpose = b && purposeOf(b)
    if (!purpose) return
    setPicker({ purpose, uid: id })
    setView('sound')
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
    setView('home')
  }

  const pickT3k = async (id: string) => {
    const b = findBlock(patch, id)
    const def = b && getModel(b.model)
    if (!b || !def) return
    const purpose = purposeOf(b)
    const gear: Pick = def.pedal ? (familyOf(def.pedal) === 'reverb' ? 'space' : 'pedal') : purpose === 'amp' ? 'amp' : purpose === 'cab' ? 'cab' : purpose === 'reverb' ? 'space' : 'pedal'
    setT3kBusy(true)
    try {
      const r = await selectTone(gear)
      if (!r.ok) {
        const m = flowError(r.error)
        if (m) setNote(m)
        return
      }
      if (!r.toneId) return
      const tone = await client.getTone(r.toneId)
      const models = await modelsOf(tone.id)
      if (!models.length) {
        setNote('이 톤엔 쓸 수 있는 모델이 없어요')
        return
      }
      if (def.pedal && tone.format !== 'ir') {
        const inst = instrumentOf(def.pedal)
        const l = linkFromTone(def.pedal.id, tone, models, inst === 'bass' ? 'bass' : 'guitar')
        await saveLink(l)
        setBlock(id, (x) => ({ ...x, asset: t3kRef(l.models[0].id) }))
        setNote(`${def.pedal.name} ← ${tone.title}`)
      } else {
        const refs = models.map((m) => refFrom(tone, m))
        for (const ref of refs) await refStore.put(ref)
        refreshLibrary()
        const first = refs[0]
        setBlock(id, (x) => ({ ...x, asset: first.id }))
        if (purpose === 'amp') update((p) => ({ ...p, cab: { ...p.cab, on: first.group !== 'full-rig' } }))
      }
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e))
    } finally {
      setT3kBusy(false)
    }
  }

  const relink = async (id: string) => {
    const a = assetOf(findBlock(patch, id)?.asset)
    if (!a?.toneId) return
    const r = await loadTone(a.toneId)
    if (!r.ok) {
      const m = flowError(r.error)
      if (m) setNote(m)
      return
    }
    rigRef.current?.reload(id)
  }

  const useLink = async (gearId: string, l: T3kLink) => {
    await ensureGear([gearId])
    const b = block(PEDAL_PREFIX + gearId, true, {}, l.models[0] ? t3kRef(l.models[0].id) : undefined)
    update((p) => ({ ...p, pre: [...p.pre, b] }))
    setSel(b.uid)
    setView('home')
  }

  const tap = () => {
    const now = performance.now()
    const recent = [...taps.current.filter((t) => now - t < 2500), now]
    taps.current = recent
    if (recent.length < 2) return
    const gaps = recent.slice(1).map((t, i) => t - recent[i])
    const ms = Math.round(Math.min(2000, Math.max(150, gaps.reduce((a, b) => a + b, 0) / gaps.length)))
    update((p) => ({ ...p, tap: ms }))
  }

  const sceneOf = (i: number) => patch.scenes?.[i] ?? null
  const saveScene = (i: number) =>
    update((p) => {
      const scenes = Array.from({ length: SCENES }, (_, k) => p.scenes?.[k] ?? null)
      scenes[i] = Object.fromEntries(chainOf(p).map((b) => [b.uid, b.on]))
      return { ...p, scenes, scene: i }
    })
  const recallScene = (i: number) => {
    const s = sceneOf(i)
    if (!s) return saveScene(i)
    update((p) => ({ ...mapBlocks(p, (b) => (b.uid in s ? { ...b, on: s[b.uid] } : b)), scene: i }))
  }

  const setInstrument = (m: InstrumentMode) => {
    setSaved((s) => {
      if (s.instrument === m) return s
      const n = s.patches.length
      let cur = s.cur
      if (guessInstrument(s.patches[s.cur]) !== m) {
        for (let k = 1; k < n; k++) {
          const i = (s.cur + k) % n
          if (guessInstrument(s.patches[i]) === m) {
            cur = i
            break
          }
        }
      }
      return { ...s, instrument: m, cur }
    })
  }

  const stomps = stompsOf(patch)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape' && view !== 'home' && view !== 'capture') {
        setView('home')
        return
      }
      if (e.key === 'Escape' && view === 'home' && saved.layout !== 'chain') {
        setSaved((s) => ({ ...s, layout: 'chain' }))
        return
      }
      if (e.key.toLowerCase() === 't' && powered && (view === 'home' || view === 'tuner')) {
        setView((v) => (v === 'tuner' ? 'home' : 'tuner'))
        return
      }
      if (view !== 'home') return
      const i = HOTKEYS.indexOf(e.key)
      if (i >= 0 && stomps[i]) {
        e.preventDefault()
        toggle(stomps[i].uid)
      } else if (e.key === 'ArrowRight') goPatch(1)
      else if (e.key === 'ArrowLeft') goPatch(-1)
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        const all = chainOf(patch)
        const k = all.findIndex((b) => b.uid === selUid)
        const next = all[(k + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]
        if (next) setSel(next.uid)
      } else if (e.key === 'Enter' && !t.closest('button')) setSaved((s) => ({ ...s, layout: s.layout === 'zoom' ? 'chain' : 'zoom' }))
      else if (e.key.toLowerCase() === 'v') setSaved((s) => ({ ...s, layout: LAYOUTS[(LAYOUTS.findIndex(([l]) => l === s.layout) + 1) % LAYOUTS.length][0] }))
      else if ((e.key === 'Delete' || e.key === 'Backspace') && (selZone === 'pre' || selZone === 'loop')) {
        e.preventDefault()
        remove(selUid)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const midiState = useRef({ stomps, goPatch, toggle, setParamOf, patches: saved.patches.length })
  midiState.current = { stomps, goPatch, toggle, setParamOf, patches: saved.patches.length }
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
          s.stomps.forEach((b) => {
            const def = getModel(b.model)
            if (!def) return
            const want = cc === 11 ? 'filter' : 'utility'
            if (def.category !== want) return
            const p = def.params.find((x) => x.kind === 'treadle' || x.id === 'pos' || x.id === 'vol' || x.id === 'position')
            if (p) s.setParamOf(b.uid, p.id, p.min + (val / 127) * (p.max - p.min))
          })
        } else if (cc >= 80 && cc < 90 && val > 63) {
          const b = s.stomps[cc - 80]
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
      const map = new Map<string, string>()
      const re = (b: BlockState) => {
        const n = uid()
        map.set(b.uid, n)
        return { ...b, uid: n }
      }
      const next = { ...copy, id: uid(), name: `${src.name} 2`.slice(0, 20), pre: copy.pre.map(re), loop: copy.loop.map(re), amp: re(copy.amp), cab: re(copy.cab) }
      next.scenes = copy.scenes?.map((sc) => (sc ? Object.fromEntries(Object.entries(sc).map(([k, v]) => [map.get(k) ?? k, v])) : null))
      const patches = [...s.patches.slice(0, s.cur + 1), next, ...s.patches.slice(s.cur + 1)]
      return { ...s, patches, cur: s.cur + 1 }
    })

  const newPatch = () =>
    setSaved((s) => {
      const patches = [...s.patches.slice(0, s.cur + 1), initPatch(s.instrument), ...s.patches.slice(s.cur + 1)]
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
  const selZone = zoneOf(patch, selUid)
  const bpm = patch.tap ? Math.round(60000 / patch.tap) : null
  const selLink = selDef.pedal ? links.get(selDef.pedal.id) : undefined
  const siblings = selAsset?.source === 'tone3000' ? [...assetMap.values()].filter((r) => r.source === 'tone3000' && r.toneId === selAsset.toneId && r.kind === selAsset.kind) : []

  const layout = saved.layout
  const setLayout = (l: Layout) => setSaved((s) => ({ ...s, layout: l }))
  const editProps = {
    b: selBlock,
    asset: selAsset,
    status: statuses[selBlock.uid],
    powered,
    link: selLink,
    t3kOn: t3kEnabled,
    t3kBusy,
    siblings,
    onToggle: () => toggle(selUid),
    onParam: (k: string, v: number) => setParamOf(selUid, k, v),
    onSound: () => openSound(selUid),
    onReplace: () => {
      setBrowse({ zone: selZone === 'amp' || selZone === 'cab' ? selZone : selZone === 'loop' ? 'loop' : 'pre', replace: selUid })
      setView('browse')
    },
    onRemove: selZone === 'pre' || selZone === 'loop' ? () => remove(selUid) : undefined,
    onT3k: () => void pickT3k(selUid),
    onRelink: () => void relink(selUid),
    onAsset: (id: string) => setBlock(selUid, (b) => ({ ...b, asset: id })),
  }

  const fsStrip = (i: number): { strip: Strip; led: boolean; color?: string; press: () => void; hold?: () => void; hint: string } => {
    if (saved.fsMode === 'stomp') {
      const b = stomps[i]
      if (!b) return { strip: { text: '—', dim: true }, led: false, press: () => undefined, hint: '빈 스위치' }
      const info = blockInfo(b, assetOf(b.asset))
      return {
        strip: { text: shortName(info.name, 10), sub: info.subKo, color: info.color, dim: !b.on },
        led: b.on,
        color: info.color,
        press: () => {
          toggle(b.uid)
          setSel(b.uid)
        },
        hint: `${info.name} 켜기/끄기`,
      }
    }
    if (saved.fsMode === 'scene') {
      const sc = sceneOf(i)
      const n = sc ? Object.values(sc).filter(Boolean).length : 0
      return {
        strip: { text: `장면 ${i + 1}`, sub: sc ? `블록 ${n}개 켬` : '길게 눌러 저장', color: '#9fd3ff', dim: !sc },
        led: patch.scene === i && Boolean(sc),
        color: '#4fa6f5',
        press: () => recallScene(i),
        hold: () => {
          saveScene(i)
          setNote(`장면 ${i + 1} 저장`)
        },
        hint: `장면 ${i + 1} · 길게 누르면 지금 상태 저장`,
      }
    }
    const idx = bankView * BANK + i
    const p = saved.patches[idx]
    if (!p) return { strip: { text: '—', dim: true }, led: false, press: () => undefined, hint: '빈 패치' }
    return {
      strip: { text: shortName(p.name, 10), sub: patchNo(idx), color: '#ffd27a', dim: idx !== saved.cur },
      led: idx === saved.cur,
      color: '#ffb21e',
      press: () => loadPatch(idx),
      hint: `${patchNo(idx)} ${p.name}`,
    }
  }

  const banks = Math.ceil(saved.patches.length / BANK)
  const updown = (d: number) => (saved.fsMode === 'patch' ? setBankView((b) => (b + d + banks) % banks) : goPatch(d))

  const params = selParams.slice(page * ENC, page * ENC + ENC)

  const sideKeys: [View, string, string][] = [
    ['home', '체인', '신호 흐름과 고른 블록'],
    ['patches', '패치', '패치 목록'],
    ['browse', '블록 넣기', '장비 고르기'],
    ['tuner', '튜너', '튜너 (T)'],
  ]
  const sideKeysR: [View, string, string][] = [
    ['io', '입출력', '입력 · 출력 설정'],
    ['capture', '캡처', '내 장비 캡처'],
    ['t3k', 'TONE3000', 'TONE3000 연결'],
    ['credits', '정보', '만든 사람들 · 라이선스'],
  ]
  const press = (v: View) => {
    if (!powered) return
    if (v === 'browse') setBrowse({ zone: selZone === 'loop' ? 'loop' : 'pre' })
    if (v === 'capture') setCaptureOpen(true)
    setView((cur) => (cur === v && v !== 'home' ? 'home' : v))
  }

  const title: Record<View, string> = {
    home: '',
    browse: browse.replace ? '장비 바꾸기' : `블록 넣기 · ${browse.zone === 'pre' ? '앰프 앞' : 'FX 루프'}${browse.at !== undefined ? ` ${browse.at + 1}번째` : ''}`,
    patches: '패치',
    tuner: '튜너',
    io: '입력 · 출력',
    capture: '캡처',
    credits: '정보',
    sound: '소리 고르기',
    t3k: 'TONE3000',
  }

  return (
    <div className={`unit${powered ? ' powered' : ''}`}>
      <div className="chassis">
        <header className="top">
          <Screw />
          <div className="badge">
            <span className="badge-rig">RIG</span>
            <span className="badge-sub">
              GUITAR · BASS
              <br />
              MULTI-EFFECTS PROCESSOR
            </span>
          </div>
          <span className="top-gap" />
          <Slide
            label="악기"
            options={[
              ['guitar', '기타'],
              ['bass', '베이스'],
            ]}
            value={saved.instrument}
            onChange={(v) => setInstrument(v as InstrumentMode)}
          />
          <div className="meters">
            <Meter rig={rig} label="IN" which="input" />
            <Meter rig={rig} label="OUT" which="output" />
          </div>
          <div className="master">
            <MasterKnob value={saved.master} onChange={(v) => setSaved((s) => ({ ...s, master: v }))} />
          </div>
          <Rocker on={powered} disabled={booting} onClick={() => (powered ? powerOff() : void boot(prefs))} />
          <Screw />
        </header>

        <section className="face">
          <div className="side left">
            {sideKeys.map(([v, label, hint]) => (
              <SideKey key={v} label={label} title={hint} on={powered && view === v} onClick={() => press(v)} />
            ))}
          </div>

          <div className="bezel">
            <div className={`screen view-${powered ? view : 'off'}`}>
              {!powered ? (
                <div className="boot-scr">
                  <div className="boot-logo">RIG</div>
                  <div className="boot-line">GUITAR · BASS MULTI-EFFECTS</div>
                  <p>기타 → 오디오 인터페이스 → 헤드폰 순서로 연결하세요. 기타가 없으면 샘플 연주로 켜도 돼요.</p>
                  <div className="boot-keys">
                    <button className="lcd-btn big" disabled={booting} onClick={() => bootWith('live')}>
                      기타 연결하고 켜기
                    </button>
                    <button className="lcd-btn big" disabled={booting} onClick={() => bootWith('clip')}>
                      샘플 연주로 켜기
                    </button>
                  </div>
                  <div className="boot-foot">{booting ? '켜는 중…' : 'POWER 스위치로도 켤 수 있어요'}</div>
                </div>
              ) : (
                <>
                  <div className="bar">
                    <button className="bar-step" onClick={() => goPatch(-1)} title="이전 패치 (←)" aria-label="이전 패치">
                      ◀
                    </button>
                    <button className="bar-no" onClick={() => press('patches')} title="패치 목록">
                      {patchNo(saved.cur)}
                    </button>
                    <button className="bar-step" onClick={() => goPatch(1)} title="다음 패치 (→)" aria-label="다음 패치">
                      ▶
                    </button>
                    <span className={`bar-name${view === 'home' ? ' big' : ''}`}>{patch.name}</span>
                    {view !== 'home' && <span className="bar-view">{title[view]}</span>}
                    {view === 'home' && (
                      <span className="lcd-tabs bar-tabs" role="radiogroup" aria-label="화면">
                        {LAYOUTS.map(([l, label, hint]) => (
                          <button key={l} className={layout === l ? 'on' : ''} onClick={() => setLayout(l)} title={hint}>
                            {label}
                          </button>
                        ))}
                      </span>
                    )}
                    <span className="bar-stats">
                      {note && <span className="bar-note">{note}</span>}
                      {bpm && <span>♩={bpm}</span>}
                      <span>{saved.instrument === 'bass' ? 'BASS' : 'GUITAR'}</span>
                      <span>{sourceLabel}</span>
                      <LatencyChip rig={rig} outputId={prefs.outputId} open={latOpen} onOpen={() => setLatOpen((o) => !o)} />
                    </span>
                  </div>
                  <div className="scr-body">
                    {latOpen && <LatencyPanel rig={rig} outputId={prefs.outputId} onClose={() => setLatOpen(false)} />}
                    {view === 'home' && (
                      <div className={`home home-${layout}`}>
                        {layout === 'chain' && (
                          <RigView
                            patch={patch}
                            sel={selUid}
                            powered={powered}
                            assets={assetOf}
                            statuses={statuses}
                            onSelect={setSel}
                            onToggle={toggle}
                            onParam={setParamOf}
                            onAdd={(zone, at) => {
                              setBrowse({ zone, at })
                              setView('browse')
                            }}
                            onMove={move}
                            onRemove={remove}
                            onZoom={(id) => {
                              setSel(id)
                              setLayout('zoom')
                            }}
                            onSound={openSound}
                          />
                        )}
                        {layout === 'stomp' && (
                          <Stomps
                            stomps={stomps}
                            sel={selUid}
                            assets={assetOf}
                            statuses={statuses}
                            onToggle={toggle}
                            onSelect={setSel}
                            onAdd={() => {
                              setBrowse({ zone: 'pre' })
                              setView('browse')
                            }}
                          />
                        )}
                        {layout === 'zoom' ? <Edit {...editProps} onZoom={() => setLayout('chain')} /> : <EditHead {...editProps} onZoom={() => setLayout('zoom')} />}
                      </div>
                    )}
                    {view === 'browse' && (
                      <Browser
                        zone={browse.zone}
                        replacing={browse.replace}
                        mode={saved.instrument}
                        onZone={(zone) => setBrowse({ zone })}
                        onPick={(m) => void placeModel(m)}
                        onClose={() => setView('home')}
                      />
                    )}
                    {view === 'patches' && (
                      <Patches
                        patches={saved.patches}
                        cur={saved.cur}
                        onLoad={loadPatch}
                        onRename={(n) => update((p) => ({ ...p, name: n }))}
                        onDup={dupPatch}
                        onNew={newPatch}
                        onDelete={delPatch}
                        onReset={resetAll}
                        onClose={() => setView('home')}
                      />
                    )}
                    {view === 'tuner' && <TunerView rig={rig} muted={prefs.tunerMute} onClose={() => setView('home')} />}
                    {view === 'io' && <InputPanel prefs={prefs} onChange={changePrefs} onClose={() => setView('home')} error={ioError} channels={channels} />}
                    {view === 'credits' && <Credits onClose={() => setView('home')} />}
                    {view === 't3k' && <T3kView onUse={(g, l) => void useLink(g, l)} onClose={() => setView('home')} />}
                    {view === 'sound' && picker && pickerBlock && (
                      <Picker
                        purpose={picker.purpose}
                        pedal={picker.purpose === 'cab' ? undefined : getModel(pickerBlock.model)?.pedal}
                        dspLabel={picker.purpose === 'reverb' ? '기본 공간' : undefined}
                        current={pickerBlock.asset}
                        userRefs={userRefs}
                        onChoose={choose}
                        onClose={() => {
                          setPicker(null)
                          setView('home')
                        }}
                        onLibraryChange={refreshLibrary}
                      />
                    )}
                    {captureOpen && (
                      <div className="cap-host" hidden={view !== 'capture'}>
                        <Suspense fallback={null}>
                          <Capture
                            rig={rig}
                            inputId={prefs.deviceId}
                            outputId={prefs.outputId}
                            onClose={() => {
                              setCaptureOpen(false)
                              setView('home')
                            }}
                            onSaved={refreshLibrary}
                            onPlace={(r) => {
                              setUserRefs((u) => (u.some((x) => x.id === r.id) ? u : [...u, r]))
                              if (r.group === 'amp' || r.group === 'full-rig') update((p) => ({ ...p, amp: { ...p.amp, asset: r.id }, cab: { ...p.cab, on: r.group !== 'full-rig' } }))
                              else {
                                const b = block('nam-capture', true, {}, r.id)
                                update((p) => ({ ...p, pre: [...p.pre, b] }))
                                setSel(b.uid)
                              }
                              setCaptureOpen(false)
                              setView('home')
                            }}
                          />
                        </Suspense>
                      </div>
                    )}
                  </div>
                  <div className="enc-labels" hidden={view !== 'home'}>
                    {Array.from({ length: ENC }, (_, i) => {
                      const p = params[i]
                      const v = p ? (selBlock.params[p.id] ?? p.default) : 0
                      const t = p ? (v - p.min) / (p.max - p.min || 1) : 0
                      return (
                        <div key={i} className={`enc-cell${p ? '' : ' empty'}${touch === i ? ' touch' : ''}`}>
                          {p && (
                            <>
                              <span className="enc-name">{p.label}</span>
                              <span className="enc-val">{optionOrValue(p, v) ?? fmt(p, v)}</span>
                              <span className="enc-bar">
                                <i style={{ width: `${t * 100}%` }} />
                              </span>
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="side right">
            {sideKeysR.map(([v, label, hint]) => (
              <SideKey key={v} label={label} title={hint} on={powered && (view === v || (v === 'capture' && captureOpen))} onClick={() => press(v)} />
            ))}
          </div>

          <div className="encoders">
            <button className="page-key" onClick={() => setEncPage((p) => (p - 1 + pages) % pages)} disabled={pages < 2} aria-label="이전 노브 페이지">
              <span />
              <i className="silk">PAGE ◀</i>
            </button>
            {Array.from({ length: ENC }, (_, i) => {
              const p = params[i]
              return (
                <Encoder
                  key={`${selUid}-${page}-${i}`}
                  p={p}
                  value={p ? (selBlock.params[p.id] ?? p.default) : 0}
                  onChange={(v) => p && setParamOf(selUid, p.id, v)}
                  onTouch={(on) => setTouch(on ? i : -1)}
                />
              )
            })}
            <button className="page-key" onClick={() => setEncPage((p) => (p + 1) % pages)} disabled={pages < 2} aria-label="다음 노브 페이지">
              <span />
              <i className="silk">▶ PAGE</i>
            </button>
          </div>
        </section>

        <section className="deck">
          <Footswitch
            label="▼"
            strip={{ text: saved.fsMode === 'patch' ? `BANK ${String(((bankView - 1 + banks) % banks) + 1).padStart(2, '0')}` : '패치 −', sub: saved.fsMode === 'patch' ? '뱅크 내리기' : '이전 패치' }}
            onPress={() => updown(-1)}
            hint={saved.fsMode === 'patch' ? '뱅크 내리기' : '이전 패치 (←)'}
          />
          <Footswitch
            label="▲"
            strip={{ text: saved.fsMode === 'patch' ? `BANK ${String(((bankView + 1) % banks) + 1).padStart(2, '0')}` : '패치 +', sub: saved.fsMode === 'patch' ? '뱅크 올리기' : '다음 패치' }}
            onPress={() => updown(1)}
            hint={saved.fsMode === 'patch' ? '뱅크 올리기' : '다음 패치 (→)'}
          />
          <span className="deck-gap" />
          {Array.from({ length: 6 }, (_, i) => {
            const f = fsStrip(i)
            return (
              <Footswitch
                key={i}
                label={saved.fsMode === 'patch' ? `${i + 1}` : saved.fsMode === 'scene' ? `${i + 1}` : String.fromCharCode(65 + i)}
                strip={f.strip}
                led={powered && f.led}
                ledColor={f.color}
                onPress={f.press}
                onHold={f.hold}
                hint={f.hint}
              />
            )
          })}
          <span className="deck-gap" />
          <Footswitch
            label="TAP · 길게 튜너"
            strip={{ text: bpm ? `${bpm} BPM` : 'TAP', sub: tuner ? '튜너 켜짐' : '딜레이 박자' }}
            led={powered && (Boolean(bpm) || tuner)}
            ledColor={tuner ? '#3cff6a' : '#ff3b2f'}
            blink={!tuner && patch.tap ? patch.tap : undefined}
            onPress={() => (tuner ? setView('home') : tap())}
            onHold={() => powered && setView((v) => (v === 'tuner' ? 'home' : 'tuner'))}
            hint="박자 맞춰 두 번 이상 누르기 · 길게 누르면 튜너"
          />
          <Footswitch
            label="MODE"
            strip={{ text: FS_MODES.find(([m]) => m === saved.fsMode)![1], sub: '스위치 모드', color: '#ffd27a' }}
            onPress={() => setSaved((s) => ({ ...s, fsMode: FS_MODES[(FS_MODES.findIndex(([m]) => m === s.fsMode) + 1) % FS_MODES.length][0] }))}
            hint="스톰프 · 장면 · 패치 모드 바꾸기"
          />
        </section>
        <footer className="silk-foot">
          <span>1–0 켜고 끄기 · ← → 패치 · ↑ ↓ 블록 고르기 · Enter 크게 · V 화면 · Del 빼기 · T 튜너 · 노브는 끌거나 휠, 두 번 누르면 처음 값 · 블록은 끌어서 순서 바꾸기 · 블록 사이 + 로 넣기</span>
          <span>제품 이름은 각 회사의 상표이고, 이 앱은 그 회사들과 관계없어요.</span>
        </footer>
      </div>
    </div>
  )
}
