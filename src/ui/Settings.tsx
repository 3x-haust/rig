import { useEffect, useState } from 'react'
import { call, onEngineEvent } from '../engine/bridge'
import type { DeviceInfo, HostInfo, LibraryUsage } from '../engine/contract'
import { frame, subscribeFrames, toDb } from '../engine/frames'
import { defaultBuffer, DEVICE_HEAVY_MS, DROPOUT_HELP, newestCause, type DropoutCause } from '../engine/devices'
import { getState, setState, useApp, type AudioSettings } from '../app/store'
import { isMac, isWin } from '../platform'
import { saveSettings } from '../app/settings'
import { Icon, type IconName } from './Icon'
import { AutoTrim } from './Sheets'
import { ToolPage } from './ToolPage'
import { MidiPorts } from './keys/MidiPorts'
import { targetName, unlink } from '../app/keyboard'
import { T3K_KEY } from '../t3k/config'
import t3kLogo from '../t3k/logo/tone3000.svg'

const TABS: [string, string, IconName][] = [
  ['audio', '오디오', 'audio'],
  ['midi', 'MIDI', 'keys'],
  ['screen', '화면', 'screen'],
  ['library', '라이브러리', 'library'],
  ...(T3K_KEY ? [['account', '계정', 'account'] as [string, string, IconName]] : []),
]

const save = saveSettings
const saveAudio = (patch: Partial<AudioSettings>) => save({ audio: { ...getState().settings.audio, ...patch } })

const fmtBytes = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.round(n / 1e3)} KB`)

export function Settings() {
  const tab = useApp((s) => TABS.some((t) => t[0] === s.settings.settingsTab) ? s.settings.settingsTab : 'audio')
  const setTab = (id: string) => save({ settingsTab: id })
  return (
    <ToolPage title="설정" sub={TABS.find((t) => t[0] === tab)?.[1]}>
      <div className="settings">
        <nav className="set-tabs" role="tablist" aria-orientation="vertical" aria-label="설정" onKeyDown={e => {
          const i = TABS.findIndex(t => t[0] === tab)
          const next = ['ArrowRight', 'ArrowDown'].includes(e.key) ? (i + 1) % TABS.length : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
          if (next >= 0) { e.preventDefault(); setTab(TABS[next][0]); document.getElementById('settings-' + TABS[next][0])?.focus() }
        }}>
          {TABS.map(([id, label, icon]) => (
            <button key={id} id={'settings-' + id} role="tab" aria-controls="settings-panel" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} onClick={() => setTab(id)}>
              <Icon name={icon} size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="set-body" role="tabpanel" id="settings-panel" aria-labelledby={'settings-' + tab}>
          {tab === 'audio' && <AudioTab />}
          {tab === 'midi' && <MidiTab />}
          {tab === 'screen' && <ScreenTab />}
          {tab === 'library' && <LibraryTab />}
          {tab === 'account' && <AccountTab />}
        </div>
      </div>
    </ToolPage>
  )
}

function Row({ label, children, note }: { label: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="set-row">
      <span className="set-label">{label}</span>
      <div className="set-ctl">
        <div className="set-line">{children}</div>
        {note && <div className="set-note">{note}</div>}
      </div>
    </div>
  )
}

/** The newest dropout cause while the engine reports dropouts (null when there are none). */
const NO_DROPOUTS = { cpu: 0, device: 0, bridge: 0 }
const currentCause = () => (frame.current.xruns > 0 ? (newestCause(NO_DROPOUTS, frame.current.dropouts ?? NO_DROPOUTS) ?? 'cpu') : null)

function useDropoutCause() {
  const [cause, setCause] = useState<DropoutCause | null>(currentCause)
  useEffect(() => {
    const zero = NO_DROPOUTS
    let seen = frame.current.dropouts ?? zero
    let now = currentCause()
    return subscribeFrames((f) => {
      const d = f.dropouts ?? zero
      const next = f.xruns > 0 ? (newestCause(seen, d) ?? now ?? 'cpu') : null
      seen = d
      if (next !== now) setCause((now = next))
    })
  }, [])
  return cause
}

function ChannelMeter() {
  const [w, setW] = useState(0)
  useEffect(() => {
    let raf = 0
    let tick = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      if (++tick % 3) return
      setW(Math.max(0, Math.min(1, (toDb(frame.current.input.peak) + 60) / 60)))
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <span className="mini-meter set-meter disp" aria-hidden="true">
      <span style={{ width: `${w * 100}%` }} />
    </span>
  )
}

function MidiTab() {
  const map = useApp((s) => s.midi.map)
  return (
    <div className="set-form set-midi">
      <h2 className="set-group">건반 · 컨트롤러</h2>
      <MidiPorts />
      <h2 className="set-group">연결한 노브</h2>
      {!map.length && <p className="faint">연결한 노브 없음</p>}
      {map.map((m) => (
        <Row key={m.cc} label={targetName(m.target)}>
          <span className="num">CC {m.cc}</span>
          <button className="btn icon small ghost" aria-label={`${targetName(m.target)} 연결 지우기`} data-tip="연결 지우기" onClick={() => unlink(m.target)}><Icon name="close" /></button>
        </Row>
      ))}
    </div>
  )
}

function AudioTab() {
  const a = useApp((s) => s.settings.audio)
  const status = useApp((s) => s.engine.status)
  const [hosts, setHosts] = useState<HostInfo[]>([])
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [changed, setChanged] = useState(false)
  const [measuring, setMeasuring] = useState(false)
  const [measured, setMeasured] = useState<number | null>(null)

  useEffect(() => {
    void call('engine_hosts').then(setHosts).catch(() => undefined)
    const un = onEngineEvent((ev) => {
      if (ev.type === 'latencyMeasured') {
        setMeasuring(false)
        setMeasured(ev.ms)
      }
      void call('engine_status').then((st) => setState((s) => ({ engine: { ...s.engine, status: st } })))
    })
    return () => void un.then((u) => u())
  }, [])
  useEffect(() => {
    void call('engine_devices', { host: a.host }).then(setDevices).catch(() => undefined)
  }, [a.host])
  useEffect(() => {
    if (!changed) return
    const t = setTimeout(() => void call('engine_status').then((st) => setState((s) => ({ engine: { ...s.engine, status: st } }))), 800)
    return () => clearTimeout(t)
  }, [a, changed])

  const change = (patch: Partial<AudioSettings>) => {
    setChanged(true)
    saveAudio(patch)
  }
  const host = a.host ?? hosts.find((h) => h.default)?.id ?? null
  const asio = host === 'asio'
  const inputs = devices.filter((d) => d.inputChannels > 0)
  const outputs = devices.filter((d) => d.outputChannels > 0)
  const inDev = devices.find((d) => d.id === (a.inputDevice ?? status?.config?.input?.id)) ?? inputs.find((d) => d.defaultInput)
  const outDev = devices.find((d) => d.id === a.outputDevice) ?? outputs.find((d) => d.defaultOutput)
  const lat = status?.latency
  const rates = (inDev ?? outDev)?.sampleRates ?? [44100, 48000, 88200, 96000]
  const buffers = (outDev ?? inDev)?.bufferSizes.filter((b) => b >= 16 && b <= 1024) ?? [32, 64, 128, 256, 512, 1024]
  const total = measured ?? lat?.totalMs
  const defBuf = defaultBuffer((outDev ?? inDev)?.bufferSizes, !a.noInput && !!inDev && inDev.id === outDev?.id && inDev.bufferSizes.includes(64))
  const heavy = (lat?.deviceMs ?? 0) >= DEVICE_HEAVY_MS
  const dropout = useDropoutCause()
  const fitBuffer = (id: string) => {
    const d = devices.find((x) => x.id === id)
    return a.bufferSize && d && !d.bufferSizes.includes(a.bufferSize) ? { bufferSize: null } : {}
  }
  const sameDevice = !asio && inDev && outDev && inDev.name.split(' ')[0] === outDev.name.split(' ')[0]

  return (
    <div className="set-form">
      <h2 className="set-group">장치</h2>
      {isWin && (
        <Row label="드라이버" note={host === 'wasapi' ? <span className="warn-text">WASAPI는 지연이 커요(보통 20 ms 넘음). ASIO 드라이버가 있으면 ASIO를 쓰세요.</span> : undefined}>
          <div className="seg" role="radiogroup">
            {hosts.map((h) => (
              <button key={h.id} role="radio" aria-checked={host === h.id} onClick={() => change({ host: h.id, inputDevice: null, outputDevice: null })}>
                {h.name}
                {h.id === 'asio' ? ' (권장)' : ''}
              </button>
            ))}
          </div>
        </Row>
      )}
      <Row label={asio ? '장치' : '입력 장치'}>
        <select className="select" value={inDev?.id ?? ''} onChange={(e) => change({ inputDevice: e.target.value, inputChannel: 0, noInput: false, ...(asio ? { outputDevice: e.target.value, outputChannels: [0, 1] } : {}), ...fitBuffer(e.target.value) })}>
          {!inputs.length && <option value="">입력 장치 없음</option>}
          {inputs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </Row>
      <Row label="입력 채널">
        <select className="select" value={a.inputChannel} onChange={(e) => change({ inputChannel: Number(e.target.value) })}>
          {Array.from({ length: inDev?.inputChannels ?? 1 }, (_, i) => (
            <option key={i} value={i}>
              입력 {i + 1}
            </option>
          ))}
        </select>
      </Row>
      {!asio && (
        <Row label="출력 장치">
          <select className="select" value={outDev?.id ?? ''} onChange={(e) => change({ outputDevice: e.target.value, outputChannels: [0, 1], ...fitBuffer(e.target.value) })}>
            {outputs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      <Row label="출력 채널">
        <select className="select" value={a.outputChannels.join(',')} onChange={(e) => change({ outputChannels: e.target.value.split(',').map(Number) })}>
          {Array.from({ length: Math.max(1, Math.floor((outDev?.outputChannels ?? 2) / 2)) }, (_, i) => (
            <option key={i} value={`${i * 2},${i * 2 + 1}`}>
              {i * 2 + 1} · {i * 2 + 2}
            </option>
          ))}
        </select>
      </Row>
      <h2 className="set-group">처리</h2>
      <Row label="샘플레이트">
        <select className="select" value={a.sampleRate ?? 48000} onChange={(e) => change({ sampleRate: Number(e.target.value) })}>
          {rates.map((r) => (
            <option key={r} value={r}>
              {r / 1000} kHz{r === 48000 ? ' (권장)' : ''}
            </option>
          ))}
        </select>
      </Row>
      <Row label="버퍼 크기" note={dropout ? <span className="warn-text">{DROPOUT_HELP[dropout].why}</span> : undefined}>
        <select className={`select${dropout ? ' attn' : ''}`} value={a.bufferSize ?? status?.config?.bufferSize ?? defBuf} onChange={(e) => change({ bufferSize: Number(e.target.value) })}>
          {buffers.map((b) => (
            <option key={b} value={b}>
              {b} 샘플{b === defBuf ? ' (권장)' : ''}
            </option>
          ))}
        </select>
      </Row>
      <Row
        label="레이턴시"
        note={heavy ? <span className="warn-text">대부분 장치 몫이에요. 오디오 인터페이스에 기타를 꽂으면 10 ms 안쪽으로 줄어요.</span> : undefined}
      >
        <span className={`num${total && total > 10 ? ' warn-text' : ''}`}>
          {lat
            ? `${total?.toFixed(1)} ms${lat.deviceMs != null && lat.rigMs != null ? ` (장치 ${lat.deviceMs.toFixed(1)} / RIG ${lat.rigMs.toFixed(1)})` : ` (입력 ${lat.inputMs.toFixed(1)} / 출력 ${lat.outputMs.toFixed(1)} / 처리 ${lat.processMs.toFixed(1)})`}`
            : '—'}
        </span>
        <button
          className="btn"
          disabled={measuring}
          onClick={() => {
            setMeasuring(true)
            void call('engine_measure_latency').catch(() => setMeasuring(false))
          }}
        >
          {measuring ? '측정 중…' : '측정'}
        </button>
      </Row>
      <h2 className="set-group">입력</h2>
      <Row label="입력 레벨">
        <ChannelMeter />
      </Row>
      <Row label="입력 게인" note={a.inputTrimDb > 12 ? <span className="warn-text">게인을 많이 올리면 잡음도 커져요. 오디오 인터페이스에서 올리세요.</span> : undefined}>
        <input type="range" min={-24} max={24} step={0.5} value={a.inputTrimDb} aria-label="입력 게인" onChange={(e) => {
          const v = Number(e.target.value)
          saveAudio({ inputTrimDb: v })
          void call('engine_set_input_gain', { db: v })
        }} />
        <span className="num set-val">{a.inputTrimDb > 0 ? '+' : ''}{a.inputTrimDb.toFixed(1)} dB</span>
        <AutoTrim />
      </Row>
      <Row label="테스트 톤">
        <button className="btn" onClick={() => void call('engine_test_tone')}>
          재생
        </button>
      </Row>
      {!asio && inDev && outDev && !sameDevice && dropout === 'bridge' && <p className="set-note warn-text">입력과 출력이 다른 장치예요. 같은 인터페이스를 쓰면 지연이 줄고 끊김이 없어요.</p>}
    </div>
  )
}

function ScreenTab() {
  const s = useApp((x) => x.settings)
  const zooms: ('auto' | number)[] = ['auto', 0.8, 0.9, 1, 1.1, 1.25, 1.5]
  return (
    <div className="set-form">
      <Row label="UI 크기">
        <select className="select" value={String(s.zoom)} onChange={(e) => save({ zoom: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })}>
          {zooms.map((z) => (
            <option key={String(z)} value={String(z)}>
              {z === 'auto' ? '자동' : `${Math.round(z * 100)}%`}
            </option>
          ))}
        </select>
      </Row>
      <Row label="노브 감도">
        <div className="seg" role="radiogroup">
          {([[300, '느림'], [200, '보통'], [150, '빠름']] as const).map(([n, label]) => (
            <button key={n} role="radio" aria-checked={s.knobPixels === n} onClick={() => save({ knobPixels: n })}>
              {label}
            </button>
          ))}
        </div>
      </Row>
      <Row label="마우스 휠">
        <button className="toggle" role="switch" aria-checked={s.wheelKnobs} aria-label="마우스 휠" onClick={() => save({ wheelKnobs: !s.wheelKnobs })} />
      </Row>
      <Row label="커서 숨김">
        <button className="toggle" role="switch" aria-checked={s.pointerLock} aria-label="커서 숨김" onClick={() => save({ pointerLock: !s.pointerLock })} />
      </Row>
      <Row label="시작 프리셋">
        <div className="seg" role="radiogroup" aria-label="시작 프리셋">
          <button role="radio" aria-checked={s.openLastPreset} onClick={() => save({ openLastPreset: true })}>마지막 사용</button>
          <button role="radio" aria-checked={!s.openLastPreset} onClick={() => save({ openLastPreset: false })}>기본</button>
        </div>
      </Row>
    </div>
  )
}

function LibraryTab() {
  const [u, setU] = useState<LibraryUsage | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void call('library_usage').then(setU).catch(() => undefined)
  }, [])
  const cache = u ? u.photos + u.sounds + u.irs : 0
  return (
    <div className="set-form">
      <Row label="저장 위치">
        <span className="dim path">{u?.dir ?? '—'}</span>
        <button className="btn" onClick={() => void call('library_reveal', {})}>
          {isMac ? 'Finder에서 열기' : '탐색기에서 열기'}
        </button>
      </Row>
      <Row label="캐시">
        <span className="num">{u ? fmtBytes(cache) : '—'}</span>
        <button
          className="btn"
          disabled={busy || !cache}
          onClick={async () => {
            setBusy(true)
            setU(await call('library_clear_cache').catch(() => u))
            setBusy(false)
          }}
        >
          비우기
        </button>
      </Row>
      <Row label="가져온 파일">
        <span className="num">
          {u?.fileCount ?? 0}개 · {u ? fmtBytes(u.files) : '—'}
        </span>
      </Row>
    </div>
  )
}

function AccountTab() {
  const [state, setStateT] = useState<{ user?: string } | null>(null)
  useEffect(() => {
    void call('store_load', { name: 't3k' })
      .then((raw) => setStateT(raw ? (JSON.parse(raw) as { user?: string }) : null))
      .catch(() => undefined)
  }, [])
  const logged = Boolean(state)
  return (
    <div className="set-form">
      <img src={t3kLogo} alt="Powered by TONE3000" className="t3k-logo big" />
      {logged ? (
        <>
          <Row label="TONE3000">
            <span>로그인됨{state?.user ? ` · ${state.user}` : ''}</span>
            <button
              className="btn"
              onClick={() => {
                void call('store_save', { name: 't3k', json: 'null' })
                setStateT(null)
              }}
            >
              로그아웃
            </button>
          </Row>
        </>
      ) : (
        <Row label="TONE3000">
          <span className="dim">로그인 안 됨</span>
        </Row>
      )}
    </div>
  )
}
