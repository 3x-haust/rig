import {
  alignReturn,
  captureSignal,
  decodeWav,
  encodeWav,
  layoutForFile,
  type CaptureLayout,
  type TakeReport,
  type TrainerState,
  type TrainingData,
} from 'rig-engine/capture'
import { DI_CLIPS, fileStore, refStore, type AssetRef } from '../audio/library'

export type GearKind = 'pedal' | 'amp' | 'full-rig' | 'preamp'
export type Instrument = 'guitar' | 'bass'

export const GEAR_LABEL: Record<GearKind, string> = {
  pedal: '페달',
  preamp: '프리앰프',
  amp: '앰프 (캐비닛 없이)',
  'full-rig': '앰프 + 캐비닛 (마이크)',
}

export interface KnobPlan {
  name: string
  positions: number[]
}

export interface Take {
  knobs: number[]
  /** Return aligned to the signal (y[n] = recorded[n + report.align]). */
  y: Float32Array
  report: TakeReport
}

export interface Session {
  id: string
  createdAt: number
  gear: GearKind
  instrument: Instrument
  name: string
  knob: KnobPlan | null
  signal: Float32Array
  layout: CaptureLayout
  signalSource: 'rig' | 'file'
  diUsed: string[]
  inChannel: number
  outChannel: number
  latency: number | null
  takes: Take[]
  trainer?: TrainerState
  model?: string
  esr?: number
  savedRef?: string
}

const DI_SETS: Record<Instrument, { train: string[]; validation: string }> = {
  guitar: { train: ['Brit - Guitar', 'Mayer - Guitar', 'Power - Guitar', 'Jazz Trot - Guitar', 'Downtown - Bass'], validation: 'Cream - Guitar' },
  bass: { train: ['Downtown - Bass', "Rollin' - Bass", 'Garden - Bass', 'Brit - Guitar'], validation: "Smokin' - Bass" },
}

async function fetchDi(name: string): Promise<Float32Array | null> {
  const clip = DI_CLIPS.find((c) => c.name === name)
  if (!clip) return null
  try {
    const cached = await fileStore.get(`di:${name}`).catch(() => undefined)
    let data: ArrayBuffer
    if (cached instanceof ArrayBuffer) data = cached
    else {
      const res = await fetch(clip.url)
      if (!res.ok) return null
      data = await res.arrayBuffer()
      await fileStore.put(`di:${name}`, data).catch(() => undefined)
    }
    const ctx = new OfflineAudioContext(1, 1, 48000)
    const buf = await ctx.decodeAudioData(data.slice(0))
    return buf.getChannelData(0).slice()
  } catch {
    return null
  }
}

/** The capture signal: generated sweeps, noise and plucks plus guitar/bass DI clips when they can be fetched. */
export async function buildSignal(kind: 'full' | 'short', instrument: Instrument) {
  const set = DI_SETS[instrument]
  const names = kind === 'full' ? set.train : set.train.slice(0, 2)
  const loaded = await Promise.all([...names, set.validation].map(async (n) => [n, await fetchDi(n)] as const))
  const train = loaded.slice(0, names.length).filter((e): e is readonly [string, Float32Array] => Boolean(e[1]))
  const val = loaded[loaded.length - 1]
  const { signal, layout } = captureSignal({ kind, di: { train: train.map((t) => t[1]), validation: val[1] ?? undefined } })
  return { signal, layout, diUsed: [...train.map((t) => t[0]), ...(val[1] ? [val[0]] : [])] }
}

/** A reamp file the user brings (e.g. NAM's standard input.wav), 48 kHz. */
export async function signalFromFile(file: File) {
  const wav = decodeWav(await file.arrayBuffer())
  if (wav.sampleRate !== 48000) throw new Error(`48 kHz 파일만 돼요 (이 파일은 ${wav.sampleRate} Hz)`)
  const signal = wav.channels[0]
  if (signal.length < 48000 * 20) throw new Error('20초보다 긴 파일이어야 해요')
  return { signal, layout: layoutForFile(signal, 48000) }
}

export function makeTake(rec: Float32Array, s: Session, report: TakeReport, knobs: number[]): Take {
  return { knobs, report, y: alignReturn(rec, report.align, s.signal.length) }
}

export function trainingData(s: Session): TrainingData {
  return {
    sampleRate: s.layout.sampleRate,
    x: s.signal,
    passes: s.takes.map((t) => ({ y: t.y, knobs: s.knob ? t.knobs : undefined })),
    train: s.layout.train,
    validation: s.layout.validation,
    knobNames: s.knob ? [s.knob.name] : undefined,
  }
}

const SESSION_KEY = 'capture:session'

export async function saveSession(s: Session) {
  await (fileStore.put as unknown as (id: string, v: unknown) => Promise<unknown>)(SESSION_KEY, s)
}

export async function loadSession(): Promise<Session | null> {
  const s = (await fileStore.get(SESSION_KEY).catch(() => undefined)) as unknown as Session | undefined
  return s && typeof s === 'object' && 'signal' in s ? s : null
}

export async function clearSession() {
  await fileStore.del(SESSION_KEY).catch(() => undefined)
}

/** Save a trained model to the local library (same store as dropped files). */
export async function saveModel(s: Session, json: string, name: string): Promise<AssetRef> {
  const id = `local:nam:${crypto.randomUUID()}`
  await fileStore.put(id, json)
  const ref: AssetRef = {
    id,
    kind: 'nam',
    format: 'AIDA-X',
    name,
    maker: '내 캡처',
    source: 'local',
    group: s.gear,
    instrument: s.instrument,
    conditioning: s.knob ? [s.knob.name] : undefined,
    settings: s.esr !== undefined ? `ESR ${s.esr.toFixed(4)}` : undefined,
    addedAt: Date.now(),
  }
  await refStore.put(ref)
  return ref
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export const slug = (n: string) => n.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'capture'

/** Dry/wet pair for other trainers (TONE3000 dry/wet method, NAM): 48 kHz, 24-bit, mono, time-aligned. */
export function exportPair(s: Session) {
  const base = slug(s.name)
  download(`${base}-input.wav`, encodeWav([s.signal], 48000, 'pcm24'), 'audio/wav')
  s.takes.forEach((t, i) => {
    const suffix = s.knob ? `-${s.knob.name.toLowerCase()}-${Math.round(t.knobs[0] * 10)}` : ''
    setTimeout(() => download(`${base}-output${suffix || (s.takes.length > 1 ? `-${i + 1}` : '')}.wav`, encodeWav([t.y], 48000, 'pcm24'), 'audio/wav'), 300 * (i + 1))
  })
}
