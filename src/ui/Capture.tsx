import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RigEngine } from 'rig-engine'
import {
  checkLevel,
  checkTake,
  grade,
  latencySignal,
  levelSignal,
  measureLatency,
  type LatencyResult,
  type LevelReport,
  type Problem,
  type TrainProgress,
  type TrainerState,
} from 'rig-engine/capture'
import type { Rig } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { listDevices, openLiveIO, type CaptureIO } from '../capture/io'
import { simIO } from '../capture/sim'
import {
  GEAR_LABEL,
  buildSignal,
  clearSession,
  download,
  exportPair,
  loadSession,
  makeTake,
  saveModel,
  saveSession,
  signalFromFile,
  slug,
  trainingData,
  type GearKind,
  type Instrument,
  type Session,
} from '../capture/session'
import type { FromWorker, ToWorker } from '../capture/train.worker'
import '../capture/capture.css'

type Step = 'setup' | 'level' | 'latency' | 'record' | 'train' | 'save'

const STEPS: [Step, string][] = [
  ['setup', '준비'],
  ['level', '레벨'],
  ['latency', '지연'],
  ['record', '녹음'],
  ['train', '학습'],
  ['save', '저장'],
]

const KNOB_NAMES = ['DRIVE', 'GAIN', 'TONE', 'LEVEL', 'FUZZ', 'SUSTAIN', 'BASS', 'TREBLE']
const SIZES = [
  { h: 16, label: '가볍게' },
  { h: 24, label: '보통' },
  { h: 32, label: '정밀' },
  { h: 40, label: '최대' },
]
const LENGTHS = [
  { id: 'short', label: '빠르게', gpu: 1500, cpu: 500 },
  { id: 'normal', label: '보통', gpu: 4000, cpu: 1500 },
  { id: 'long', label: '오래', gpu: 10000, cpu: 4000 },
] as const
const MS_PER_STEP_GPU: Record<number, number> = { 16: 10, 24: 19, 32: 31, 40: 45 }

const SR = 48000
const dbOf = (v: number) => (v > 0 ? 20 * Math.log10(v) : -120)
const mmss = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––')
const clock = (k: number) => {
  const h = 7 + k * 10
  const hh = ((Math.round(h) - 1) % 12) + 1
  return `${hh}시`
}

function LedBar({ peak, active, label }: { peak: number; active?: boolean; label: string }) {
  const db = dbOf(peak)
  const segs = 24
  const lit = Math.round(((db + 60) / 60) * segs)
  return (
    <div className={`cap-led${active ? ' on' : ''}`}>
      <span className="cap-led-label">{label}</span>
      <span className="cap-led-bar">
        {Array.from({ length: segs }, (_, i) => (
          <i key={i} className={`${i < lit ? 'lit' : ''}${i >= segs - 2 ? ' hot' : i >= segs - 5 ? ' warm' : ''}`} />
        ))}
      </span>
      <span className="cap-led-db">{db > -100 ? db.toFixed(0) : '-∞'}</span>
    </div>
  )
}

function KnobDial({ value, label }: { value: number; label: string }) {
  const a = -135 + value * 270
  return (
    <div className="cap-dial">
      <svg viewBox="-50 -50 100 100" width="92" height="92">
        {Array.from({ length: 11 }, (_, i) => {
          const t = ((-135 + i * 27) * Math.PI) / 180
          return <line key={i} x1={Math.sin(t) * 40} y1={-Math.cos(t) * 40} x2={Math.sin(t) * 46} y2={-Math.cos(t) * 46} className={i === Math.round(value * 10) ? 'tick on' : 'tick'} />
        })}
        <circle r="31" className="dial-skirt" />
        <circle r="24" className="dial-cap" />
        <line x1="0" y1="-6" x2="0" y2="-28" transform={`rotate(${a})`} className="dial-ptr" />
      </svg>
      <div className="cap-dial-label">
        {label} {(value * 10).toFixed(value * 10 === Math.round(value * 10) ? 0 : 1)}
      </div>
    </div>
  )
}

function Problems({ list, onFix }: { list: Problem[]; onFix?: (p: Problem) => void }) {
  if (!list.length) return null
  return (
    <ul className="cap-problems">
      {list.map((p, i) => (
        <li key={i} className={p.level}>
          <span className="tag">{p.level === 'error' ? '고쳐요' : '참고'}</span>
          {p.text}
          {p.code === 'wrong-channel' && onFix && (
            <button className="cap-key small" onClick={() => onFix(p)}>
              IN {(p.channel ?? 0) + 1}로 바꾸기
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

function EsrScope({ history, steps }: { history: { step: number; esr: number | null }[]; steps: number }) {
  const W = 300
  const H = 110
  const y = (e: number) => {
    const v = Math.log10(Math.max(1e-4, Math.min(1, e)))
    return ((0 - v) / 4) * H
  }
  const pts = history.filter((h) => h.esr !== null).map((h) => `${((h.step / Math.max(1, steps)) * W).toFixed(1)},${y(h.esr!).toFixed(1)}`)
  return (
    <div className="cap-scope">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {[1, 0.1, 0.01, 0.001].map((g) => (
          <line key={g} x1="0" x2={W} y1={y(g)} y2={y(g)} className="grid" />
        ))}
        <line x1="0" x2={W} y1={y(0.03)} y2={y(0.03)} className="grid good" />
        {pts.length > 0 && <polyline points={pts.join(' ')} className="trace" />}
      </svg>
      {[1, 0.1, 0.01, 0.001].map((g) => (
        <span key={g} className="grid-label" style={{ top: `${(y(g) / H) * 100}%` }}>
          {g === 1 ? 'ESR 1' : g}
        </span>
      ))}
      <span className="grid-label good" style={{ top: `${(y(0.03) / H) * 100}%` }}>
        좋음
      </span>
    </div>
  )
}

export interface CaptureProps {
  rig: Rig | null
  inputId?: string
  outputId?: string
  onClose: () => void
  onSaved: (r: AssetRef) => void
  onPlace: (r: AssetRef) => void
}

export function Capture({ rig, inputId, outputId, onClose, onSaved, onPlace }: CaptureProps) {
  const [step, setStep] = useState<Step>('setup')
  const [gear, setGear] = useState<GearKind>('pedal')
  const [instrument, setInstrument] = useState<Instrument>('guitar')
  const [name, setName] = useState('내 캡처')
  const [knobOn, setKnobOn] = useState(false)
  const [knobName, setKnobName] = useState('DRIVE')
  const [knobCount, setKnobCount] = useState(3)
  const [fileSignal, setFileSignal] = useState<{ name: string; data: Awaited<ReturnType<typeof signalFromFile>> } | null>(null)
  const [devices, setDevices] = useState<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }>({ inputs: [], outputs: [] })
  const [inDev, setInDev] = useState(inputId ?? '')
  const [outDev, setOutDev] = useState(outputId ?? '')
  const [io, setIo] = useState<CaptureIO | null>(null)
  const [inCh, setInCh] = useState(0)
  const [outCh, setOutCh] = useState(0)
  const [peaks, setPeaks] = useState<number[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [prev, setPrev] = useState<Session | null>(null)
  const [level, setLevel] = useState<LevelReport | null>(null)
  const [lat, setLat] = useState<LatencyResult | null>(null)
  const [progress, setProgress] = useState(0)
  const [pass, setPass] = useState(0)
  const [size, setSize] = useState(24)
  const [length, setLength] = useState<(typeof LENGTHS)[number]['id']>('normal')
  const [train, setTrain] = useState<{
    running: boolean
    backend?: 'webgpu' | 'cpu'
    device?: string
    p?: TrainProgress
    history: { step: number; esr: number | null }[]
    result?: { esr: number; perPass: number[] }
  }>({ running: false, history: [] })
  const [gpuOk, setGpuOk] = useState<boolean | null>(null)
  const [saved, setSaved] = useState<AssetRef | null>(null)
  const [listen, setListen] = useState<'gear' | 'model' | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const sessionRef = useRef<Session | null>(null)
  sessionRef.current = session
  const ioRef = useRef<CaptureIO | null>(null)
  ioRef.current = io
  const listenRef = useRef<{ ctx: AudioContext; stop: () => void } | null>(null)

  useEffect(() => {
    const ctx = rig?.ctx
    const wasRunning = ctx?.state === 'running'
    if (wasRunning) void ctx!.suspend()
    void listDevices().then(setDevices)
    void loadSession().then((s) => s && s.takes.length > 0 && setPrev(s))
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    const noGpu = () => {
      setGpuOk(false)
      setSize(16)
    }
    if (gpu) void gpu.requestAdapter().then((a) => (a ? setGpuOk(true) : noGpu()), noGpu)
    else noGpu()
    return () => {
      abortRef.current?.abort()
      workerRef.current?.terminate()
      listenRef.current?.stop()
      void ioRef.current?.close()
      if (wasRunning && ctx && (ctx.state as AudioContextState) === 'suspended') void ctx.resume()
    }
  }, [rig])

  useEffect(() => {
    if (!io || busy) return
    return io.listen(setPeaks)
  }, [io, busy])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && !train.running && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, train.running, onClose])

  const update = useCallback((fn: (s: Session) => Session) => {
    setSession((s) => {
      if (!s) return s
      const next = fn(s)
      void saveSession(next).catch(() => undefined)
      return next
    })
  }, [])

  const openIo = async () => {
    setErr(null)
    setBusy('장치 여는 중')
    try {
      await ioRef.current?.close()
      const sim = window.__rigCaptureSim
      const next = sim ? simIO(sim) : await openLiveIO({ inputId: inDev || undefined, outputId: outDev || undefined })
      setIo(next)
      setInCh((c) => Math.min(c, next.inputChannels - 1))
      setOutCh((c) => Math.min(c, next.outputChannels - 1))
      void listDevices().then(setDevices)
      return next
    } catch (e) {
      const n = e instanceof DOMException ? e.name : ''
      setErr(
        n === 'NotAllowedError'
          ? '입력 권한이 막혀 있어요. 주소창 왼쪽 자물쇠에서 마이크를 허용해 주세요.'
          : n === 'NotFoundError' || n === 'OverconstrainedError'
            ? '그 장치를 찾을 수 없어요. 다시 골라 주세요.'
            : `장치를 열지 못했어요: ${e instanceof Error ? e.message : String(e)}`,
      )
      return null
    } finally {
      setBusy(null)
    }
  }

  const startSession = async () => {
    setErr(null)
    setBusy('신호 만드는 중')
    try {
      const sig = fileSignal ? { ...fileSignal.data, diUsed: [] as string[] } : await buildSignal(knobOn ? 'short' : 'full', instrument)
      const s: Session = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        gear,
        instrument,
        name: name.trim() || '내 캡처',
        knob: knobOn ? { name: knobName, positions: knobCount === 5 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1] } : null,
        signal: sig.signal,
        layout: sig.layout,
        signalSource: fileSignal ? 'file' : 'rig',
        diUsed: sig.diUsed,
        inChannel: inCh,
        outChannel: outCh,
        latency: null,
        takes: [],
      }
      setSession(s)
      setBusy(null)
      const ok = io ?? (await openIo())
      if (ok) setStep('level')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setBusy(null)
    }
  }

  const resumePrev = async () => {
    if (!prev) return
    setSession(prev)
    setGear(prev.gear)
    setInstrument(prev.instrument)
    setName(prev.name)
    setInCh(prev.inChannel)
    setOutCh(prev.outChannel)
    setPass(Math.min(prev.takes.length, (prev.knob?.positions.length ?? 1) - 1))
    if (prev.trainer) {
      setTrain({ running: false, history: prev.trainer.history, result: prev.esr !== undefined ? { esr: prev.esr, perPass: [] } : undefined })
      setSize(prev.trainer.shape.hidden)
    }
    setPrev(null)
    const done = prev.takes.length >= (prev.knob?.positions.length ?? 1)
    setStep(prev.model ? 'save' : done ? 'train' : 'record')
  }

  const run = async <T,>(label: string, fn: (io: CaptureIO, abort: AbortSignal) => Promise<T>): Promise<T | null> => {
    const cur = ioRef.current ?? (await openIo())
    if (!cur) return null
    setErr(null)
    setBusy(label)
    setProgress(0)
    const ac = new AbortController()
    abortRef.current = ac
    try {
      return await fn(cur, ac.signal)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setErr(e instanceof Error ? e.message : String(e))
      return null
    } finally {
      setBusy(null)
      abortRef.current = null
    }
  }

  const checkLevels = () =>
    run('테스트 소리', async (cur, abort) => {
      const x = levelSignal(SR)
      const rec = await cur.play(x, outCh, { abort, onLevel: setPeaks, tail: 0.5, onProgress: (d, t) => setProgress(d / t) })
      setLevel(checkLevel(rec, inCh))
    })

  const measure = () =>
    run('지연 재는 중', async (cur, abort) => {
      const { signal, marks, chirp } = latencySignal(SR)
      const rec = await cur.play(signal, outCh, { abort, onLevel: setPeaks, tail: 0.6 })
      const r = measureLatency(rec[inCh] ?? new Float32Array(0), chirp, marks)
      setLat(r)
      if (r.ok) update((s) => ({ ...s, latency: r.samples, inChannel: inCh, outChannel: outCh }))
    })

  const record = () =>
    run('녹음 중', async (cur, abort) => {
      const s = sessionRef.current!
      const knobs = s.knob ? [s.knob.positions[pass]] : []
      const rec = await cur.play(s.signal, outCh, { abort, knobs, onLevel: setPeaks, onProgress: (d, t) => setProgress(d / t), tail: 0.6 })
      const report = checkTake(rec, inCh, s.signal, s.layout, s.latency)
      const take = makeTake(rec[inCh], s, report, knobs)
      update((x) => {
        const takes = [...x.takes]
        takes[pass] = take
        return { ...x, takes, trainer: undefined, model: undefined, esr: undefined }
      })
      setTrain({ running: false, history: [] })
    })

  const passes = session?.knob?.positions.length ?? 1
  const take = session?.takes[pass]
  const allRecorded = session ? session.takes.filter(Boolean).length >= passes && session.takes.slice(0, passes).every((t) => t?.report.ok) : false

  const startTraining = (resume?: TrainerState) => {
    const s = sessionRef.current
    if (!s) return
    workerRef.current?.terminate()
    const w = new Worker(new URL('../capture/train.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = w
    const len = LENGTHS.find((l) => l.id === length)!
    const cpu = gpuOk === false
    setTrain((t) => ({ running: true, history: resume ? t.history : [], result: undefined }))
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.type === 'ready') setTrain((t) => ({ ...t, backend: m.backend, device: m.device }))
      else if (m.type === 'progress')
        setTrain((t) => ({
          ...t,
          p: m.p,
          history: m.p.esr !== null && (!t.history.length || t.history[t.history.length - 1].step !== m.p.step) && m.p.step % (m.p.backend === 'webgpu' ? 100 : 25) === 0 ? [...t.history, { step: m.p.step, esr: m.p.esr }] : t.history,
        }))
      else if (m.type === 'done') {
        setTrain((t) => ({ ...t, running: false, result: { esr: m.esr, perPass: m.perPass } }))
        update((x) => ({ ...x, trainer: m.state, model: m.model, esr: m.esr }))
        w.terminate()
        workerRef.current = null
      } else if (m.type === 'error') {
        setErr(`학습 오류: ${m.message}`)
        setTrain((t) => ({ ...t, running: false }))
        w.terminate()
        workerRef.current = null
      }
    }
    const msg: ToWorker = {
      type: 'start',
      data: trainingData(s),
      options: { hidden: cpu ? Math.min(size, 16) : size, steps: cpu ? len.cpu : len.gpu, backend: cpu ? 'cpu' : 'auto' },
      resume,
      name: s.name,
    }
    w.postMessage(msg)
  }

  const stopTraining = () => workerRef.current?.postMessage({ type: 'stop' } satisfies ToWorker)

  const save = async () => {
    const s = sessionRef.current
    if (!s?.model) return null
    if (saved) return saved
    const ref = await saveModel({ ...s, name }, s.model, name.trim() || s.name)
    setSaved(ref)
    update((x) => ({ ...x, savedRef: ref.id, name }))
    onSaved(ref)
    return ref
  }

  const stopListen = () => {
    listenRef.current?.stop()
    listenRef.current = null
    setListen(null)
  }

  const audition = async (which: 'gear' | 'model') => {
    const s = sessionRef.current
    if (!s) return
    stopListen()
    const [va, vb] = s.layout.validation
    const from = Math.max(0, va - SR)
    const t = s.takes[Math.floor(s.takes.length / 2)] ?? s.takes[0]
    let audio: Float32Array
    if (which === 'gear') audio = t.y.slice(from, vb)
    else {
      if (!s.model) return
      const off = new OfflineAudioContext(1, vb - from, SR)
      const node = await (await RigEngine.attach(off)).createNode()
      await node.load(s.model, { normalize: false })
      if (s.knob) node.setParam(0, t.knobs[0])
      const b = off.createBuffer(1, vb - from, SR)
      b.copyToChannel(s.signal.slice(from, vb), 0)
      const src = off.createBufferSource()
      src.buffer = b
      src.connect(node).connect(off.destination)
      src.start()
      audio = (await off.startRendering()).getChannelData(0)
    }
    let peak = 0
    for (const v of audio) peak = Math.max(peak, Math.abs(v))
    const ctx = new AudioContext()
    const b = ctx.createBuffer(1, audio.length, SR)
    b.copyToChannel(audio.map((v) => (v / Math.max(peak, 1e-6)) * 0.5) as Float32Array<ArrayBuffer>, 0)
    const src = ctx.createBufferSource()
    src.buffer = b
    src.connect(ctx.destination)
    src.onended = () => listenRef.current?.ctx === ctx && stopListen()
    src.start()
    listenRef.current = { ctx, stop: () => void ctx.close() }
    setListen(which)
  }

  const g = session?.esr !== undefined ? grade(session.esr) : null
  const stepIdx = STEPS.findIndex(([k]) => k === step)
  const canGo = (k: Step) => {
    if (busy || train.running) return false
    if (k === 'setup') return true
    if (!session) return false
    if (k === 'level' || k === 'latency') return true
    if (k === 'record') return session.latency !== null || session.takes.length > 0
    if (k === 'train') return allRecorded
    return Boolean(session.model)
  }

  const inputLabel = (i: number) => `IN ${i + 1}`
  const len = LENGTHS.find((l) => l.id === length)!
  const estimate = useMemo(() => {
    if (gpuOk === false) return (len.cpu * 0.16 * Math.pow(Math.min(size, 16) / 12, 2) * 1.1) / 60
    return (len.gpu * (MS_PER_STEP_GPU[size] ?? 30)) / 1000 / 60
  }, [gpuOk, len, size])

  return (
    <div className="cap-back">
      <div className="cap-unit" role="dialog" aria-label="캡처">
        <div className="cap-top">
          <span className="screw" />
          <div className="cap-brand">
            RIG <b>CAPTURE</b>
          </div>
          <div className="cap-io-status">
            <span className={`io-dot${io ? ' live' : ''}`} />
            {io ? `${io.label || '오디오 인터페이스'} · IN ${io.inputChannels} · OUT ${io.outputChannels}` : '장치 닫힘'}
          </div>
          <button className="cap-key close" onClick={onClose} disabled={Boolean(busy) || train.running} title="닫기 (Esc)">
            EXIT
          </button>
          <span className="screw" />
        </div>

        <div className="cap-screen">
          <nav className="cap-steps">
            {STEPS.map(([k, label], i) => (
              <button key={k} className={`${k === step ? 'cur' : ''}${i < stepIdx ? ' done' : ''}`} disabled={!canGo(k)} onClick={() => setStep(k)}>
                <span className="n">{i + 1}</span>
                {label}
              </button>
            ))}
          </nav>

          <div className="cap-body">
            {step === 'setup' && (
              <div className="cap-page">
                {prev && (
                  <div className="cap-resume">
                    <span>
                      지난 캡처 <b>{prev.name}</b> · 녹음 {prev.takes.length}개{prev.esr !== undefined ? ` · ESR ${prev.esr.toFixed(4)}` : ''}
                    </span>
                    <button className="cap-key" onClick={resumePrev}>
                      이어서
                    </button>
                    <button
                      className="cap-key"
                      onClick={() => {
                        setPrev(null)
                        void clearSession()
                      }}
                    >
                      지우기
                    </button>
                  </div>
                )}
                <div className="cap-grid">
                  <div className="cap-field">
                    <label>무엇을 캡처해요</label>
                    <div className="cap-seg">
                      {(Object.keys(GEAR_LABEL) as GearKind[]).map((k) => (
                        <button key={k} className={gear === k ? 'on' : ''} onClick={() => setGear(k)}>
                          {GEAR_LABEL[k]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="cap-field">
                    <label>악기</label>
                    <div className="cap-seg">
                      <button className={instrument === 'guitar' ? 'on' : ''} onClick={() => setInstrument('guitar')}>
                        기타
                      </button>
                      <button className={instrument === 'bass' ? 'on' : ''} onClick={() => setInstrument('bass')}>
                        베이스
                      </button>
                    </div>
                  </div>
                  <div className="cap-field">
                    <label>이름</label>
                    <input className="cap-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="cap-field">
                    <label>노브까지 캡처</label>
                    <div className="cap-seg">
                      <button className={!knobOn ? 'on' : ''} onClick={() => setKnobOn(false)}>
                        한 소리만
                      </button>
                      <button className={knobOn ? 'on' : ''} onClick={() => setKnobOn(true)} disabled={Boolean(fileSignal)}>
                        노브 하나
                      </button>
                    </div>
                    {knobOn && (
                      <div className="cap-row">
                        <select className="cap-input" value={knobName} onChange={(e) => setKnobName(e.target.value)}>
                          {KNOB_NAMES.map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                        <div className="cap-seg">
                          {[3, 5].map((n) => (
                            <button key={n} className={knobCount === n ? 'on' : ''} onClick={() => setKnobCount(n)}>
                              {n}곳
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {knobOn && <p className="cap-hint">노브를 {knobCount}곳에 맞춰 {knobCount}번 녹음해요. 앱의 노브가 그 사이를 이어서 움직여요.</p>}
                  </div>
                  <div className="cap-field">
                    <label>출력 장치 (장비로 보내기)</label>
                    <select className="cap-input" value={outDev} onChange={(e) => setOutDev(e.target.value)}>
                      <option value="">기본 출력</option>
                      {devices.outputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || '출력 장치'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cap-field">
                    <label>입력 장치 (장비에서 받기)</label>
                    <select className="cap-input" value={inDev} onChange={(e) => setInDev(e.target.value)}>
                      <option value="">기본 입력</option>
                      {devices.inputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || '입력 장치'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cap-field wide">
                    <label>테스트 신호</label>
                    <div className="cap-row">
                      <div className="cap-seg">
                        <button className={!fileSignal ? 'on' : ''} onClick={() => setFileSignal(null)}>
                          RIG 신호 ({knobOn ? '약 1분 15초 × ' + knobCount : '약 2분 40초'})
                        </button>
                        <label className={`cap-file${fileSignal ? ' on' : ''}`}>
                          {fileSignal ? fileSignal.name : 'NAM input.wav 넣기'}
                          <input
                            type="file"
                            accept=".wav,audio/wav"
                            onChange={async (e) => {
                              const f = e.target.files?.[0]
                              if (!f) return
                              try {
                                setFileSignal({ name: f.name, data: await signalFromFile(f) })
                                setKnobOn(false)
                                setErr(null)
                              } catch (x) {
                                setErr(x instanceof Error ? x.message : String(x))
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="cap-wiring">
                  <span className="cap-plug">OUT</span>
                  <span className="wire" />
                  <span className="box">{gear === 'pedal' || gear === 'preamp' ? '리앰프 박스' : '리앰프 박스'}</span>
                  <span className="wire" />
                  <span className="box gear">{GEAR_LABEL[gear].split(' ')[0]}</span>
                  <span className="wire" />
                  {gear === 'amp' && (
                    <>
                      <span className="box">로드박스</span>
                      <span className="wire" />
                    </>
                  )}
                  {gear === 'full-rig' && (
                    <>
                      <span className="box">캐비닛 · 마이크</span>
                      <span className="wire" />
                    </>
                  )}
                  <span className="cap-plug">IN</span>
                </div>
                <ul className="cap-notes">
                  {gear === 'amp' && <li className="warn">앰프 출력은 꼭 로드박스로 받으세요. 스피커 없이 켜면 앰프가 망가져요.</li>}
                  <li>인터페이스 출력은 리앰프 박스를 거쳐 장비 입력에 꽂으면 가장 정확해요. 없으면 출력 볼륨을 낮게 시작해요.</li>
                  <li>큰 테스트 소리가 나요. 헤드폰은 벗거나 모니터 볼륨을 줄여 주세요.</li>
                  {fileSignal && <li>NAM 표준 파일로 녹음하면 같은 녹음을 TONE3000에도 올릴 수 있어요.</li>}
                </ul>
              </div>
            )}

            {step === 'level' && io && (
              <div className="cap-page">
                <div className="cap-patch">
                  <div className="cap-jacks">
                    <span className="cap-jacks-label">보내는 곳</span>
                    {Array.from({ length: io.outputChannels }, (_, i) => (
                      <button key={i} className={`cap-jack${outCh === i ? ' on' : ''}`} onClick={() => setOutCh(i)} disabled={Boolean(busy)}>
                        <span className="hole" />
                        OUT {i + 1}
                      </button>
                    ))}
                  </div>
                  <div className="cap-jacks">
                    <span className="cap-jacks-label">받는 곳</span>
                    {Array.from({ length: io.inputChannels }, (_, i) => (
                      <button key={i} className={`cap-jack${inCh === i ? ' on' : ''}`} onClick={() => setInCh(i)} disabled={Boolean(busy)}>
                        <span className="hole" />
                        IN {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="cap-meters">
                  {Array.from({ length: io.inputChannels }, (_, i) => (
                    <LedBar key={i} label={inputLabel(i)} peak={peaks[i] ?? 0} active={i === inCh} />
                  ))}
                </div>
                <p className="cap-lead">
                  장비를 켜고 노브를 원하는 소리에 맞춘 뒤 <b>테스트 소리</b>를 눌러요. 가장 큰 소리가 -12 ~ -3 dB 사이면 좋아요.
                </p>
                {level && (
                  <div className={`cap-readout${level.ok ? ' ok' : ' bad'}`}>
                    <span>
                      최고 <b>{level.peakDb > -100 ? level.peakDb.toFixed(1) : '-∞'} dB</b>
                    </span>
                    <span>평균 {level.rmsDb > -100 ? level.rmsDb.toFixed(1) : '-∞'} dB</span>
                    <span className="state">{level.ok ? (level.problems.length ? '괜찮아요' : '좋아요') : '고쳐야 해요'}</span>
                  </div>
                )}
                {level && <Problems list={level.problems} onFix={(p) => setInCh(p.channel ?? 0)} />}
                {busy && <div className="cap-progress"><i style={{ width: `${progress * 100}%` }} /></div>}
              </div>
            )}

            {step === 'latency' && (
              <div className="cap-page">
                <p className="cap-lead">짧은 신호를 세 번 보내서 장비를 다녀오는 시간을 샘플 단위로 재요. 녹음을 정확히 맞추는 데 써요.</p>
                {lat && (
                  <>
                    <div className={`cap-big${lat.ok ? '' : ' bad'}`}>
                      {lat.ok ? (
                        <>
                          {lat.samples}
                          <small> 샘플 · {((lat.samples / SR) * 1000).toFixed(2)} ms</small>
                        </>
                      ) : (
                        '못 쟀어요'
                      )}
                    </div>
                    <div className="cap-readout">
                      <span>세 번: {lat.lags.join(' / ')}</span>
                      <span>닮은 정도 {(lat.similarity * 100).toFixed(0)}%</span>
                      {lat.polarity < 0 && <span>위상이 뒤집혀 나와요 (괜찮아요)</span>}
                    </div>
                    {!lat.ok && (
                      <Problems
                        list={[
                          {
                            code: 'no-sync',
                            level: 'error',
                            text: lat.spread > 1 ? '잴 때마다 값이 달라요. 입력과 출력을 같은 인터페이스로 골라 주세요.' : '돌아오는 신호를 찾지 못했어요. 레벨 단계에서 소리가 들어오는지 확인해 주세요.',
                          },
                        ]}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {step === 'record' && session && (
              <div className="cap-page">
                {session.knob && (
                  <div className="cap-passes">
                    {session.knob.positions.map((k, i) => {
                      const t = session.takes[i]
                      return (
                        <button key={i} className={`cap-pass${i === pass ? ' cur' : ''}${t ? (t.report.ok ? ' ok' : ' bad') : ''}`} onClick={() => setPass(i)} disabled={Boolean(busy)}>
                          <span>{session.knob!.name} {(k * 10).toFixed(k * 10 === Math.round(k * 10) ? 0 : 1)}</span>
                          <small>{t ? (t.report.ok ? '녹음됨' : '다시') : '대기'}</small>
                        </button>
                      )
                    })}
                  </div>
                )}
                <div className="cap-record">
                  {session.knob ? (
                    <KnobDial value={session.knob.positions[pass]} label={session.knob.name} />
                  ) : (
                    <div className="cap-tape">
                      <span className="reel" />
                      <span className="reel" />
                    </div>
                  )}
                  <div className="cap-record-text">
                    {session.knob ? (
                      <p className="cap-lead">
                        <b>{session.knob.name}</b> 노브를 <b>{clock(session.knob.positions[pass])}</b> 방향({(session.knob.positions[pass] * 10).toFixed(1).replace('.0', '')}/10)에 맞추고 녹음해요. 다른 노브는 그대로 두세요.
                      </p>
                    ) : (
                      <p className="cap-lead">장비를 원하는 소리로 맞추고 녹음해요. 끝날 때까지 노브를 건드리지 마세요.</p>
                    )}
                    <div className="cap-readout">
                      <span>길이 {mmss(session.signal.length / SR)}</span>
                      <span>보내는 곳 OUT {outCh + 1} · 받는 곳 IN {inCh + 1}</span>
                      <span>지연 {session.latency ?? '–'} 샘플</span>
                    </div>
                  </div>
                </div>
                <div className="cap-meters one">
                  <LedBar label={inputLabel(inCh)} peak={peaks[inCh] ?? 0} active />
                </div>
                {busy === '녹음 중' && (
                  <div className="cap-progress">
                    <i style={{ width: `${progress * 100}%` }} />
                    <span>{mmss((1 - progress) * (session.signal.length / SR + 0.6))} 남음</span>
                  </div>
                )}
                {take && !busy && (
                  <>
                    <div className={`cap-readout${take.report.ok ? ' ok' : ' bad'}`}>
                      <span>지연 {take.report.latency} 샘플</span>
                      <span>최고 {take.report.peakDb.toFixed(1)} dB</span>
                      <span>잡음과 차이 {take.report.snrDb.toFixed(0)} dB</span>
                      {take.report.drift !== null && <span>어긋남 {take.report.drift} 샘플</span>}
                      <span className="state">{take.report.ok ? '좋아요' : '다시 녹음해요'}</span>
                    </div>
                    <Problems list={take.report.problems} onFix={(p) => setInCh(p.channel ?? 0)} />
                  </>
                )}
              </div>
            )}

            {step === 'train' && session && (
              <div className="cap-page">
                <div className="cap-train-head">
                  <div className="cap-field">
                    <label>모델 크기</label>
                    <div className="cap-seg">
                      {SIZES.map((s) => (
                        <button key={s.h} className={size === s.h ? 'on' : ''} onClick={() => setSize(s.h)} disabled={train.running || (gpuOk === false && s.h > 16)}>
                          {s.label}
                          <small>LSTM {s.h}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="cap-field">
                    <label>학습 길이</label>
                    <div className="cap-seg">
                      {LENGTHS.map((l) => (
                        <button key={l.id} className={length === l.id ? 'on' : ''} onClick={() => setLength(l.id)} disabled={train.running}>
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="cap-field">
                    <label>계산 장치</label>
                    <div className="cap-device">
                      {train.backend ? (train.backend === 'webgpu' ? `GPU · ${train.device}` : 'CPU') : gpuOk === null ? '확인 중' : gpuOk ? 'GPU (WebGPU)' : 'CPU'}
                      <small>예상 {estimate < 1 ? '1분 안' : `약 ${Math.round(estimate)}분`}</small>
                    </div>
                  </div>
                </div>
                {gpuOk === false && <p className="cap-warn">이 브라우저는 WebGPU가 없어서 CPU로 학습해요. 아주 느리고 결과도 덜 정확해요. 크롬 최신 버전을 권해요.</p>}
                <div className="cap-train">
                  <EsrScope history={train.history} steps={train.p?.steps ?? (gpuOk === false ? len.cpu : len.gpu)} />
                  <div className="cap-train-nums">
                    <div>
                      <label>진행</label>
                      <b>{train.p ? `${Math.round((train.p.step / train.p.steps) * 100)}%` : '–'}</b>
                      <small>{train.p ? `${train.p.step} / ${train.p.steps}` : ''}</small>
                    </div>
                    <div>
                      <label>ESR</label>
                      <b>{train.p?.esr != null ? train.p.esr.toFixed(4) : '–'}</b>
                      <small>최고 {train.p?.bestEsr != null ? train.p.bestEsr.toFixed(4) : '–'}</small>
                    </div>
                    <div>
                      <label>남은 시간</label>
                      <b>{train.running && train.p ? mmss(train.p.eta) : '–'}</b>
                      <small>{train.p ? `${mmss(train.p.elapsed)} 지남` : ''}</small>
                    </div>
                  </div>
                </div>
                {train.running && <div className="cap-progress"><i style={{ width: `${((train.p?.step ?? 0) / (train.p?.steps ?? 1)) * 100}%` }} /></div>}
                {!train.running && g && session.esr !== undefined && (
                  <div className={`cap-grade g${g.level}`}>
                    <div className="cap-grade-meter">
                      {[0, 1, 2, 3, 4].map((i) => (
                        <i key={i} className={i <= g.level ? 'lit' : ''} />
                      ))}
                    </div>
                    <div>
                      <b>{g.label}</b> · ESR {session.esr.toFixed(4)}
                      {train.result && train.result.perPass.length > 1 && <small> (노브별 {train.result.perPass.map((v) => v.toFixed(3)).join(' · ')})</small>}
                      <p>{g.text}</p>
                    </div>
                    <div className="cap-ab">
                      <button className={`cap-key${listen === 'gear' ? ' lit' : ''}`} onClick={() => (listen === 'gear' ? stopListen() : void audition('gear'))}>
                        원래 장비
                      </button>
                      <button className={`cap-key${listen === 'model' ? ' lit' : ''}`} onClick={() => (listen === 'model' ? stopListen() : void audition('model'))}>
                        캡처
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 'save' && session && session.model && (
              <div className="cap-page">
                <div className="cap-grid">
                  <div className="cap-field">
                    <label>이름</label>
                    <input className="cap-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} disabled={Boolean(saved)} />
                  </div>
                  <div className="cap-field">
                    <label>결과</label>
                    <div className="cap-device">
                      {g?.label} · ESR {session.esr?.toFixed(4)}
                      <small>
                        AIDA-X · LSTM {session.trainer?.shape.hidden}
                        {session.knob ? ` · ${session.knob.name} 노브` : ''}
                      </small>
                    </div>
                  </div>
                </div>
                <div className="cap-actions">
                  <button className="cap-key big" onClick={() => void save()} disabled={Boolean(saved)}>
                    {saved ? '라이브러리에 저장됨' : '라이브러리에 저장'}
                  </button>
                  <button
                    className="cap-key big amber"
                    onClick={async () => {
                      const r = await save()
                      if (r) onPlace(r)
                    }}
                  >
                    {gear === 'amp' || gear === 'full-rig' ? '앰프 자리에 놓기' : '보드에 놓기'}
                  </button>
                </div>
                <div className="cap-files">
                  <button className="cap-key" onClick={() => download(`${slug(name)}.json`, session.model!, 'application/json')}>
                    모델 파일 (.json)
                  </button>
                  <button className="cap-key" onClick={() => exportPair(session)}>
                    녹음 파일 (input · output .wav)
                  </button>
                </div>
                <p className="cap-hint">
                  모델은 AIDA-X 형식이라 AIDA-X 플러그인에서도 열려요. 더 정밀한 NAM 모델이 필요하면 녹음 파일을{' '}
                  <a href="https://www.tone3000.com/capture" target="_blank" rel="noreferrer">
                    TONE3000 캡처
                  </a>
                  에서 무료로 학습할 수 있어요(dry/wet 방식에 input · output 파일).
                </p>
              </div>
            )}
          </div>
        </div>

        {err && <div className="cap-err">{err}</div>}

        <div className="cap-bottom">
          <div className="cap-meters mini">
            {io && <LedBar label={inputLabel(inCh)} peak={peaks[inCh] ?? 0} active />}
          </div>
          <div className="cap-status">{busy ? `${busy}…` : train.running ? '학습 중… 다른 일을 해도 돼요' : ''}</div>
          <div className="cap-nav">
            {stepIdx > 0 && (
              <button className="cap-key" onClick={() => setStep(STEPS[stepIdx - 1][0])} disabled={Boolean(busy) || train.running}>
                이전
              </button>
            )}
            {busy && (
              <button className="cap-key red" onClick={() => abortRef.current?.abort()}>
                멈춤
              </button>
            )}
            {!busy && step === 'setup' && (
              <button className="cap-key amber" onClick={() => void startSession()}>
                시작
              </button>
            )}
            {!busy && step === 'level' && (
              <>
                <button className="cap-key" onClick={() => void checkLevels()}>
                  테스트 소리
                </button>
                <button className="cap-key amber" disabled={!level?.ok} onClick={() => setStep('latency')}>
                  다음
                </button>
              </>
            )}
            {!busy && step === 'latency' && (
              <>
                <button className="cap-key" onClick={() => void measure()}>
                  {lat ? '다시 재기' : '지연 재기'}
                </button>
                <button className="cap-key amber" disabled={!lat?.ok} onClick={() => setStep('record')}>
                  다음
                </button>
              </>
            )}
            {!busy && step === 'record' && session && (
              <>
                <button className={`cap-key rec${take ? '' : ' amber'}`} onClick={() => void record()}>
                  <span className="rec-dot" />
                  {take ? '다시 녹음' : '녹음'}
                </button>
                {session.knob && take?.report.ok && pass < passes - 1 && (
                  <button className="cap-key amber" onClick={() => setPass(pass + 1)}>
                    다음 노브
                  </button>
                )}
                <button className="cap-key amber" disabled={!allRecorded} onClick={() => setStep('train')}>
                  학습으로
                </button>
              </>
            )}
            {step === 'train' && session && (
              <>
                {train.running ? (
                  <button className="cap-key red" onClick={stopTraining}>
                    멈춤
                  </button>
                ) : session.trainer && session.trainer.step < session.trainer.options.steps ? (
                  <>
                    <button className="cap-key" onClick={() => startTraining()}>
                      처음부터
                    </button>
                    <button className="cap-key amber" onClick={() => startTraining(session.trainer)}>
                      이어서 학습
                    </button>
                  </>
                ) : (
                  <button className={`cap-key${session.model ? '' : ' amber'}`} onClick={() => startTraining()}>
                    {session.model ? '다시 학습' : '학습 시작'}
                  </button>
                )}
                {!train.running && session.model && (
                  <button className="cap-key amber" onClick={() => setStep('save')}>
                    저장으로
                  </button>
                )}
              </>
            )}
            {step === 'save' && (
              <button className="cap-key" onClick={onClose}>
                닫기
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
