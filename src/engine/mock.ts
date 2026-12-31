import { mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { emit } from '@tauri-apps/api/event'
import type { KeyCommand, MidiEvent, MidiPort, ActiveConfig, ChainSpec, DeviceInfo, EngineEvent, Frame, MetronomeSettings, PlayerState, StreamConfig } from './contract'
import { EVENTS } from './contract'

const win = new URLSearchParams(location.search).get('os') === 'windows'

const DEVICES: DeviceInfo[] = win
  ? [
      { id: 'asio:focusrite', name: 'Focusrite USB ASIO', host: 'asio', inputChannels: 2, outputChannels: 2, sampleRates: [44100, 48000, 88200, 96000], defaultSampleRate: 48000, bufferSizes: [32, 64, 128, 256, 512, 1024], defaultInput: true, defaultOutput: true },
      { id: 'wasapi:speakers', name: '스피커 (Realtek)', host: 'wasapi', inputChannels: 0, outputChannels: 2, sampleRates: [48000], defaultSampleRate: 48000, bufferSizes: [480], defaultInput: false, defaultOutput: false, builtIn: true },
    ]
  : [
      { id: 'coreaudio:scarlett', name: 'Scarlett 2i2 4th Gen', host: 'coreaudio', inputChannels: 2, outputChannels: 2, sampleRates: [44100, 48000, 88200, 96000], defaultSampleRate: 48000, bufferSizes: [32, 64, 128, 256, 512, 1024], defaultInput: true, defaultOutput: true },
      { id: 'coreaudio:mic', name: 'MacBook Pro 마이크', host: 'coreaudio', inputChannels: 1, outputChannels: 0, sampleRates: [48000], defaultSampleRate: 48000, bufferSizes: [128, 256, 512], defaultInput: false, defaultOutput: false, builtIn: true },
      { id: 'coreaudio:speakers', name: 'MacBook Pro 스피커', host: 'coreaudio', inputChannels: 0, outputChannels: 2, sampleRates: [48000], defaultSampleRate: 48000, bufferSizes: [128, 256, 512], defaultInput: false, defaultOutput: false, builtIn: true },
    ]

let running: ActiveConfig | null = null
let chain: ChainSpec | null = null
let tuner = false
const down = new Set<number>()
let pedal = false
const ports: MidiPort[] = [{ id: '1', name: 'KeyLab 61 mk3', on: true }]
let muted = false
let clipIn = false
let clipOut = false
const drops = { cpu: 0, device: 0, bridge: 0 }
let measured: number | null = null
let metro: MetronomeSettings | null = null
let player: PlayerState = { loaded: null, playing: false, positionSec: 0, lengthSec: 0, loop: true }
let frozen: Partial<Frame> | null = null

const store = (name: string) => localStorage.getItem(`rigmock:${name}`)

function latency(c: ActiveConfig | null) {
  if (!c) return null
  const built = DEVICES.filter((d) => d.builtIn).some((d) => d.id === c.input?.id || d.id === c.output.id)
  const buf = (c.bufferSize / c.sampleRate) * 1000
  const dev = built ? 72.4 : 1.6
  const rig = buf * 2 + 0.3
  return { inputMs: +(buf + dev / 2).toFixed(1), outputMs: +(buf + dev / 2).toFixed(1), processMs: 0.3, totalMs: +(dev + rig).toFixed(1), measuredMs: measured, deviceMs: dev, rigMs: +rig.toFixed(1) }
}

function start(cfg: StreamConfig): ActiveConfig {
  const inDev = DEVICES.find((d) => d.id === cfg.inputDevice) ?? DEVICES.find((d) => d.defaultInput)!
  const outDev = DEVICES.find((d) => d.id === cfg.outputDevice) ?? DEVICES.find((d) => d.defaultOutput)!
  running = {
    host: win ? 'asio' : 'coreaudio',
    input: cfg.noInput ? null : { id: inDev.id, name: inDev.name, channels: inDev.inputChannels },
    inputChannel: cfg.inputChannel ?? 0,
    output: { id: outDev.id, name: outDev.name, channels: outDev.outputChannels },
    outputChannels: cfg.outputChannels?.length ? cfg.outputChannels : [0, 1],
    sampleRate: cfg.sampleRate ?? 48000,
    bufferSize: cfg.bufferSize ?? (outDev.bufferSizes.filter((b) => b >= 64).sort((a, b) => a - b)[0] ?? 128),
    backend: 'mock',
    driftCorrection: inDev.id !== outDev.id,
  }
  return running
}

let t0 = performance.now()
function frame(): Frame {
  const t = (performance.now() - t0) / 1000
  const phase = t % 1.6
  const env = running?.input ? Math.exp(-phase * 3.2) * (0.25 + 0.05 * Math.sin(t * 1.7)) : 0
  const pk = player.playing ? 0.22 + 0.05 * Math.sin(t * 9) : env
  const blocks = chain ? [...chain.pre, chain.amp, chain.cab, ...chain.post].filter(Boolean).map((b, i) => ({ id: b!.id, load: 0.01 + (i % 3) * 0.008 })) : []
  if (player.playing) {
    player = { ...player, positionSec: (player.positionSec + 1 / 30) % (player.lengthSec || 16) }
  }
  const cents = Math.sin(t * 0.9) * 3 - 3
  const hz = 110 * Math.pow(2, cents / 1200)
  const base: Frame = {
    input: { peak: pk, rms: pk * 0.4, clip: clipIn },
    output: { peak: muted || tuner ? 0 : pk * 1.3, rms: muted || tuner ? 0 : pk * 0.5, clip: clipOut },
    channels: [pk, 0.002],
    dspLoad: running ? 0.12 + 0.01 * Math.sin(t) : 0,
    dspMaxLoad: running ? 0.18 : 0,
    xruns: drops.cpu + drops.device + drops.bridge,
    dropouts: { ...drops },
    blocks,
    tuner: tuner ? { hz, midi: 45, note: 'A', octave: 2, cents, clarity: 0.95 } : null,
    player: player.loaded ? player : null,
    beat: metro?.on ? Math.floor((t * metro.bpm) / 60) % metro.beats : null,
    keys: [...down],
    pedal,
  }
  return frozen ? { ...base, ...frozen } : base
}

export function installMock() {
  ;(window as { __RIG_MOCK__?: boolean }).__RIG_MOCK__ = true
  mockWindows('main')
  mockIPC(
    async (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>
      switch (cmd) {
        case 'engine_hosts':
          return win ? [{ id: 'asio', name: 'ASIO', default: true }, { id: 'wasapi', name: 'WASAPI', default: false }] : [{ id: 'coreaudio', name: 'CoreAudio', default: true }]
        case 'engine_devices':
          return DEVICES.filter((d) => !a.host || d.host === a.host)
        case 'engine_legacy_params':
          return {}
        case 'engine_start':
          return start(a.config as StreamConfig)
        case 'engine_stop':
          running = null
          return null
        case 'engine_status':
          return { running: Boolean(running), config: running, latency: latency(running), fake: true, micPermission: 'granted' }
        case 'engine_set_chain': {
          chain = a.spec as ChainSpec
          const blocks = [...chain.pre, chain.amp, chain.cab, ...chain.post].filter(Boolean).map((b) => ({
            id: b!.id,
            ok: true,
            reused: false,
            latencySamples: 0,
            tailSamples: 0,
            model: b!.kind === 'model' ? { format: 'NAM', params: (b!.params ?? []).map((_, i) => ({ name: ['DRIVE', 'TONE', 'LEVEL'][i] ?? `P${i}`, default: 0.5 })) } : undefined,
          }))
          return { blocks, latencySamples: 0 }
        }
        case 'engine_key': {
          const c = a.cmd as KeyCommand
          if (c.op === 'on') down.add(c.key)
          if (c.op === 'off') down.delete(c.key)
          if (c.op === 'pedal') pedal = c.on
          if (c.op === 'release') down.clear()
          return null
        }
        case 'midi_ports':
          return ports
        case 'midi_set_off':
          ports.forEach((p) => (p.on = !(a.names as string[]).includes(p.name)))
          void emit(EVENTS.midi, { type: 'ports', ports })
          return null
        case 'engine_tuner':
          tuner = Boolean(a.on)
          return null
        case 'engine_set_mute':
          muted = Boolean(a.muted)
          return null
        case 'engine_clear_clips':
          clipIn = clipOut = false
          return null
        case 'engine_measure_latency':
          setTimeout(() => {
            measured = running ? (latency(running)!.totalMs + 0.4) : null
            void emit(EVENTS.event, { type: 'latencyMeasured', ms: measured } satisfies EngineEvent)
          }, 900)
          return null
        case 'engine_metronome':
          metro = a.settings as MetronomeSettings
          return null
        case 'engine_player': {
          const c = a.cmd as { op: string; path?: string; on?: boolean; seconds?: number }
          if (c.op === 'load') player = { loaded: c.path ?? null, playing: false, positionSec: 0, lengthSec: 16, loop: player.loop }
          if (c.op === 'play') player = { ...player, playing: true }
          if (c.op === 'stop') player = { ...player, playing: false, positionSec: 0 }
          if (c.op === 'seek') player = { ...player, positionSec: Math.min(player.lengthSec, Math.max(0, c.seconds ?? 0)) }
          if (c.op === 'loop') player = { ...player, loop: Boolean(c.on) }
          return player
        }
        case 'store_load':
          return store(String(a.name))
        case 'store_save':
          localStorage.setItem(`rigmock:${a.name}`, String(a.json))
          return null
        case 'library_dir':
          return win ? 'C:\\Users\\me\\AppData\\Roaming\\RIG\\library' : '~/Library/Application Support/RIG/library'
        case 'library_fetch':
          await new Promise((r) => setTimeout(r, 120))
          return `/mock/library/${a.rel}`
        case 'library_usage':
        case 'library_clear_cache':
          return { dir: '~/Library/Application Support/RIG/library', photos: cmd === 'library_usage' ? 1.2e9 : 0, sounds: cmd === 'library_usage' ? 6.4e8 : 0, irs: cmd === 'library_usage' ? 8e7 : 0, files: 3.1e6, fileCount: 4 }
        case 'library_files':
          return []
        case 'library_import': {
          const path = String(a.path)
          const name = path.split(/[\\/]/).pop() ?? path
          const ext = name.split('.').pop()?.toLowerCase()
          return { id: Math.random().toString(36).slice(2), name, kind: ext === 'nam' ? 'nam' : ext === 'wav' ? 'ir' : ext === 'json' ? 'aidax' : ext === 'rigpreset' ? 'preset' : 'unknown', path: `/mock/files/${name}`, bytes: 1000 }
        }
        case 'app_info':
          return { version: '0.1.0', build: 'dev', os: win ? 'windows' : 'macos', fakeEngine: true }
        case 'file_read_text':
          return localStorage.getItem(`rigmock:file:${a.path}`) ?? ''
        case 'file_write_text':
          localStorage.setItem(`rigmock:file:${a.path}`, String(a.text))
          return null
        case 'open_window':
          window.open(`${location.pathname}${location.search}#${a.kind}${a.tab ? `/${a.tab}` : ''}`, String(a.kind))
          return null
        case 'practice_multi_available':
        case 'practice_model_available':
          return true
        case 'plugin:dialog|open':
          return '/mock/song.wav'
        case 'practice_analyze':
          return mockPractice((a.req as { method: string; seconds: number | null }).method, (a.req as { seconds: number | null }).seconds ?? 92)
        case 'practice_preview':
          return '/mock/preview.wav'
        case 't3k_listen':
          return { redirectUri: 'http://127.0.0.1:47615/callback' }
        case 'plugin:window|is_fullscreen':
        case 'plugin:window|is_maximized':
          return false
        default:
          return null
      }
    },
    { shouldMockEvents: true },
  )
  setInterval(() => {
    if (document.visibilityState === 'visible') void emit(EVENTS.frame, frame())
  }, 33)
  ;(window as unknown as { __rig: unknown }).__rig = {
    event: (ev: EngineEvent) => emit(EVENTS.event, ev),
    clip: (which: 'in' | 'out') => (which === 'in' ? (clipIn = true) : (clipOut = true)),
    xrun: (n = 1, cause: keyof typeof drops = 'cpu') => (drops[cause] += n),
    freeze: (f: Partial<Frame> | null) => {
      frozen = f
    },
    midi: (ev: MidiEvent) => emit(EVENTS.midi, ev),
    menu: (id: string) => emit(EVENTS.menu, id),
    resetTime: () => {
      t0 = performance.now()
    },
  }
}

function mockPractice(method: string, seconds: number) {
  const n = 600
  const wave = (k: number) => Array.from({ length: n }, (_, i) => Math.abs(Math.sin(i * (0.05 + k * 0.013)) * Math.sin(i * 0.007 + k)) * (0.35 + 0.6 * ((i * (k + 3)) % 17) / 17))
  if (method === 'all') {
    const stems = ['vocal', 'drums', 'bass', 'electric-guitar', 'acoustic-guitar', 'other'] as const
    return { directory: '/mock/stems', peaks: stems.map((_, k) => wave(k)), id: 1, duration: seconds, notes: [], stems }
  }
  const scale = [64, 67, 69, 71, 72, 74, 76, 74, 72, 69, 67, 64]
  const notes = Array.from({ length: 40 }, (_, i) => ({ start: i * 0.4, end: i * 0.4 + 0.35, midi: scale[i % scale.length], string: 1 + (i % 3), fret: (scale[i % scale.length] - 59) % 12 }))
  return { directory: null, peaks: [], id: 2, duration: seconds, notes, stems: [] }
}
