import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { call, onEngineEvent } from '../engine/bridge'
import type { DeviceInfo, HostInfo, LibraryUsage } from '../engine/contract'
import { frame, subscribeFrames, toDb } from '../engine/frames'
import { defaultBuffer, DEVICE_HEAVY_MS, DROPOUT_HELP, newestCause, type DropoutCause } from '../engine/devices'
import { getState, setState, useApp, type AudioSettings, type Settings as S } from '../app/store'
import { isMac, isTauri, isWin } from '../platform'
import { Icon, type IconName } from '../ui/Icon'
import { AutoTrim } from '../ui/Sheets'
import { T3K_KEY } from '../t3k/config'
import t3kLogo from '../t3k/logo/tone3000.svg'

const TABS: [string, string, IconName][] = [
  ['audio', '오디오', 'audio'],
  ['midi', 'MIDI', 'midi'],
  ['screen', '화면', 'screen'],
  ['library', '라이브러리', 'library'],
  ['account', '계정', 'account'],
]

function save(patch: Partial<S>) {
  const s = getState()
  const next = { ...s.settings, ...patch }
  setState({ settings: next })
  const json = JSON.stringify(next)
  void call('store_save', { name: 'settings', json })
  void call('settings_changed', { json })
}

const saveAudio = (patch: Partial<AudioSettings>) => save({ audio: { ...getState().settings.audio, ...patch } })

const fmtBytes = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.round(n / 1e3)} KB`)

export function Settings({ initial }: { initial: string }) {
  const [tab, setTab] = useState(TABS.some((t) => t[0] === initial) ? initial : 'audio')
  useEffect(() => {
    const name = TABS.find((t) => t[0] === tab)?.[1] ?? '설정'
    document.title = name
    if (isTauri) void getCurrentWindow().setTitle(name).catch(() => undefined)
    if (getState().settings.settingsTab !== tab) save({ settingsTab: tab })
  }, [tab])
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || ((isMac ? e.metaKey : e.ctrlKey) && e.key === 'w')) {
        e.preventDefault()
        if (isTauri) void getCurrentWindow().close()
      }
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])
  return (
    <div className="settings">
      <nav className="set-tabs" role="tablist" aria-label="설정" onKeyDown={e => {
        const i = TABS.findIndex(t => t[0] === tab)
        const next = ['ArrowRight', 'ArrowDown'].includes(e.key) ? (i + 1) % TABS.length : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
        if (next >= 0) { e.preventDefault(); setTab(TABS[next][0]); document.getElementById('settings-' + TABS[next][0])?.focus() }
      }}>
        {TABS.map(([id, label, icon]) => (
          <button key={id} id={'settings-' + id} role="tab" aria-controls="settings-panel" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} onClick={() => setTab(id)}>
            <Icon name={icon} size={20} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="set-body" role="tabpanel" id="settings-panel" aria-labelledby={'settings-' + tab}>
        <h1 className="window-section-title">{TABS.find(t => t[0] === tab)?.[1]} 설정</h1>
        {tab === 'audio' && <AudioTab />}
        {tab === 'midi' && <MidiTab />}
        {tab === 'screen' && <ScreenTab />}
        {tab === 'library' && <LibraryTab />}
        {tab === 'account' && <AccountTab />}
      </div>
    </div>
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
  const inDev = devices.find((d) => d.id === a.inputDevice) ?? inputs.find((d) => d.defaultInput)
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
      {changed && <div className="set-banner">소리가 잠깐 끊겨요</div>}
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
        <select className="select" value={inDev?.id ?? ''} onChange={(e) => change({ inputDevice: e.target.value, noInput: false, ...(asio ? { outputDevice: e.target.value } : {}), ...fitBuffer(e.target.value) })}>
          {!inputs.length && <option value="">입력 장치 없음</option>}
          {inputs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        {asio && (
          <button className="btn" onClick={() => void call('engine_open_driver_panel')}>
            ASIO 제어판 열기
          </button>
        )}
      </Row>
      <Row label="기타 단자">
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
          <select className="select" value={outDev?.id ?? ''} onChange={(e) => change({ outputDevice: e.target.value, ...fitBuffer(e.target.value) })}>
            {outputs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      <Row label="출력 단자">
        <select className="select" value={a.outputChannels.join(',')} onChange={(e) => change({ outputChannels: e.target.value.split(',').map(Number) })}>
          {Array.from({ length: Math.max(1, Math.floor((outDev?.outputChannels ?? 2) / 2)) }, (_, i) => (
            <option key={i} value={`${i * 2},${i * 2 + 1}`}>
              {i * 2 + 1} · {i * 2 + 2}
            </option>
          ))}
        </select>
      </Row>
      <h2 className="set-group">소리 품질</h2>
      <Row label="샘플레이트" note={asio ? 'ASIO 제어판에서 정해요' : undefined}>
        <select className="select" disabled={asio} value={a.sampleRate ?? 48000} onChange={(e) => change({ sampleRate: Number(e.target.value) })}>
          {rates.map((r) => (
            <option key={r} value={r}>
              {r / 1000} kHz{r === 48000 ? ' (권장)' : ''}
            </option>
          ))}
        </select>
      </Row>
      <Row label="버퍼" note={dropout ? <span className="warn-text">{DROPOUT_HELP[dropout].why}</span> : asio ? 'ASIO 제어판에서 정해요' : '끊기면 한 단계 올려요'}>
        <select className={`select${dropout ? ' attn' : ''}`} disabled={asio} value={a.bufferSize ?? status?.config?.bufferSize ?? defBuf} onChange={(e) => change({ bufferSize: Number(e.target.value) })}>
          {buffers.map((b) => (
            <option key={b} value={b}>
              {b} 샘플{b === defBuf ? ' (권장)' : ''}
            </option>
          ))}
        </select>
      </Row>
      <Row
        label="지연"
        note={heavy ? <span className="warn-text">대부분 장치 몫이에요. 오디오 인터페이스에 기타를 꽂으면 10 ms 안쪽으로 줄어요.</span> : undefined}
      >
        <span className={`num${total && total > 10 ? ' warn-text' : ''}`}>
          {lat
            ? `왕복 약 ${total?.toFixed(1)} ms${lat.deviceMs != null && lat.rigMs != null ? ` (장치 ${lat.deviceMs.toFixed(1)} + RIG ${lat.rigMs.toFixed(1)})` : ` (입력 ${lat.inputMs.toFixed(1)} + 출력 ${lat.outputMs.toFixed(1)} + 처리 ${lat.processMs.toFixed(1)})`}${measured ? ' · 실제로 잼' : ''}`
            : '오디오가 꺼져 있어요'}
        </span>
        <button
          className="btn"
          disabled={measuring}
          onClick={() => {
            setMeasuring(true)
            void call('engine_measure_latency').catch(() => setMeasuring(false))
          }}
        >
          {measuring ? '재는 중…' : '실제로 재기'}
        </button>
      </Row>
      <h2 className="set-group">기타 입력</h2>
      <Row label="들어오는 소리" note="기타를 세게 쳤을 때 오른쪽 끝에 닿지 않으면 돼요">
        <ChannelMeter />
      </Row>
      <Row label="입력 트림" note={a.inputTrimDb > 12 ? <span className="warn-text">트림을 많이 올리면 잡음도 커져요. 인터페이스 게인을 올리세요.</span> : '인터페이스 게인으로 먼저 맞추고, 모자란 만큼만 올려요'}>
        <input type="range" min={-24} max={24} step={0.5} value={a.inputTrimDb} aria-label="입력 트림" onChange={(e) => {
          const v = Number(e.target.value)
          saveAudio({ inputTrimDb: v })
          void call('engine_set_input_gain', { db: v })
        }} />
        <span className="num set-val">{a.inputTrimDb > 0 ? '+' : ''}{a.inputTrimDb.toFixed(1)} dB</span>
        <AutoTrim />
      </Row>
      <Row label="소리 확인" note="출력이 제대로 나오는지 짧은 음을 들려줘요">
        <button className="btn" onClick={() => void call('engine_test_tone')}>
          시험음
        </button>
      </Row>
      {!asio && inDev && outDev && !sameDevice && <p className={`set-note${dropout === 'bridge' ? ' warn-text' : ''}`}>입력과 출력이 다른 장치예요. 같은 인터페이스를 쓰면 지연이 줄고 끊김이 없어요.</p>}
    </div>
  )
}

function MidiTab() {
  return (
    <div className="set-form">
      <Row label="장치">
        <span className="dim">MIDI 장치가 없어요</span>
      </Row>
      <Row label="연결">
        <span className="dim">연결한 것이 없어요</span>
        <button className="btn" disabled>
          연결 모드 켜기
        </button>
      </Row>
      <p className="set-note">MIDI 풋스위치·익스프레션 연결은 다음 버전에서 열려요.</p>
    </div>
  )
}

function ScreenTab() {
  const s = useApp((x) => x.settings)
  const zooms: ('auto' | number)[] = ['auto', 0.8, 0.9, 1, 1.1, 1.25, 1.5]
  return (
    <div className="set-form">
      <Row label="화면 배율">
        <select className="select" value={String(s.zoom)} onChange={(e) => save({ zoom: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })}>
          {zooms.map((z) => (
            <option key={String(z)} value={String(z)}>
              {z === 'auto' ? '자동' : `${Math.round(z * 100)}%`}
            </option>
          ))}
        </select>
      </Row>
      <Row label="노브 감도" note="끝에서 끝까지 끄는 거리예요">
        <div className="seg" role="radiogroup">
          {([150, 200, 300] as const).map((n) => (
            <button key={n} role="radio" aria-checked={s.knobPixels === n} onClick={() => save({ knobPixels: n })}>
              {n} px{n === 200 ? ' (기본)' : ''}
            </button>
          ))}
        </div>
      </Row>
      <Row label="휠로 노브 돌리기" note="선택한 노브 위에서 휠을 돌리세요">
        <button className="toggle" role="switch" aria-checked={s.wheelKnobs} aria-label="노브 위에서 휠로 돌리기" onClick={() => save({ wheelKnobs: !s.wheelKnobs })} />
      </Row>
      <Row label="끄는 동안 커서 숨기기" note="위로 또는 오른쪽으로 끌면 값이 올라가요. Shift를 누르면 조금씩 움직여요">
        <button className="toggle" role="switch" aria-checked={s.pointerLock} aria-label="끄는 동안 커서 숨기기" onClick={() => save({ pointerLock: !s.pointerLock })} />
      </Row>
      <Row label="켤 때 마지막 프리셋 열기">
        <button className="toggle" role="switch" aria-checked={s.openLastPreset} aria-label="켤 때 마지막 프리셋 열기" onClick={() => save({ openLastPreset: !s.openLastPreset })} />
      </Row>
      <p className="set-note">움직임 줄이기와 고대비는 시스템 설정을 따라요.</p>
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
          {isMac ? 'Finder에서 보기' : '탐색기에서 보기'}
        </button>
      </Row>
      <Row label="받아 둔 크기" note={u ? `사진 ${fmtBytes(u.photos)} · 소리 ${fmtBytes(u.sounds)} · IR ${fmtBytes(u.irs)}` : undefined}>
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
          캐시 지우기
        </button>
      </Row>
      <p className="set-note">캐시를 지워도 내 파일과 프리셋은 그대로예요.</p>
      <Row label="내 파일">
        <span className="num">
          {u?.fileCount ?? 0}개 · {u ? fmtBytes(u.files) : '—'}
        </span>
      </Row>
      <Row label="오프라인용">
        <button className="btn" disabled>
          오프라인용 모두 받기
        </button>
        <span className="faint">다음 버전에서 열려요</span>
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
      {!T3K_KEY && <p className="set-note warn-text">이 빌드에는 TONE3000 키가 없어요.</p>}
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
        <Row label="TONE3000" note="블록 ⋯ 메뉴나 소리 고르기에서 'TONE3000에서 고르기'를 누르면 브라우저에서 로그인해요.">
          <span className="dim">로그인 안 됨</span>
        </Row>
      )}
    </div>
  )
}
