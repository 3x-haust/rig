// IPC contract between the UI and the Rust side. Mirrors src-tauri/src/engine.rs field for field;
// change both together. Chain types mirror crates/rig-audio/src/spec.rs.

export interface KeysLayer {
  id: string
  instrument: 'piano' | 'epiano' | 'organ' | 'synth'
  params: number[]
  on: boolean
  lo: number
  hi: number
  transpose: number
  levelDb: number
  pan: number
  sustain: boolean
}

export type KeysPlace = Omit<KeysLayer, 'id' | 'instrument' | 'params'>

export type KeyCommand =
  | { op: 'on'; key: number; vel: number }
  | { op: 'off'; key: number }
  | { op: 'pedal'; on: boolean }
  | { op: 'bend'; semis: number }
  | { op: 'wheel'; value: number }
  | { op: 'release' }

export interface MidiPort {
  id: string
  name: string
  on: boolean
}

export type MidiEvent =
  | { type: 'ports'; ports: MidiPort[] }
  | { type: 'control'; cc: number; value: number }
  | { type: 'program'; program: number }

export interface ChainSpec {
  /** Keyboard layers. They take the place of the input. */
  keys?: { layers: KeysLayer[] }
  inputGainDb: number
  pre: BlockSpec[]
  amp: BlockSpec | null
  cab: BlockSpec | null
  post: BlockSpec[]
  masterDb: number
}

import type { PedalSpec } from './pedalSpec'
import type { ParamDef } from '../gear/types'

export type BlockKind =
  | { kind: 'dsp'; family: string; pedal?: PedalSpec }
  | { kind: 'model'; json?: string; path?: string; slim?: number; normalize?: boolean }
  | { kind: 'ir'; path?: string; samples?: { sampleRate: number; channels: number[][] }; normalize?: boolean }

export type BlockSpec = BlockKind & {
  id: string
  params: number[]
  enabled: boolean
  trails?: boolean
}

export interface ModelInfo {
  format: string
  architecture?: string
  sampleRate?: number
  params: { name: string; default: number }[]
}

export interface BlockReport {
  id: string
  ok: boolean
  error?: string
  reused: boolean
  latencySamples: number
  tailSamples: number
  model?: ModelInfo
  ir?: { channels: number; sourceRate: number; frames: number; gainDb: number }
}

export interface ChainReport {
  blocks: BlockReport[]
  latencySamples: number
}

export interface HostInfo {
  id: string
  name: string
  default: boolean
}

export interface DeviceInfo {
  id: string
  name: string
  host: string
  inputChannels: number
  outputChannels: number
  sampleRates: number[]
  defaultSampleRate: number | null
  bufferSizes: number[]
  defaultInput: boolean
  defaultOutput: boolean
  builtIn?: boolean
}

export interface StreamConfig {
  host?: string | null
  inputDevice?: string | null
  noInput?: boolean
  inputChannel: number
  outputDevice?: string | null
  outputChannels: number[]
  sampleRate?: number | null
  bufferSize?: number | null
  autoRestart?: boolean
}

export interface DeviceRef {
  id: string
  name: string
  channels: number
}

export interface ActiveConfig {
  host: string
  input: DeviceRef | null
  inputChannel: number
  output: DeviceRef
  outputChannels: number[]
  sampleRate: number
  bufferSize: number
  backend: string
  driftCorrection: boolean
}

export interface LatencyReport {
  inputMs: number
  outputMs: number
  processMs: number
  totalMs: number
  measuredMs?: number | null
  deviceMs?: number
  rigMs?: number
}

export interface EngineStatus {
  running: boolean
  config: ActiveConfig | null
  latency: LatencyReport | null
  fake: boolean
  micPermission: 'granted' | 'denied' | 'unknown'
}

export interface LevelReading {
  peak: number
  rms: number
  clip: boolean
}

export interface TunerReading {
  hz: number
  midi: number
  note: string
  octave: number
  cents: number
  clarity: number
}

export interface PlayerState {
  loaded: string | null
  playing: boolean
  positionSec: number
  lengthSec: number
  loop: boolean
}

/** Dropouts by cause: processing too slow for the buffer, the device or system, or two different in/out devices. */
export interface Dropouts {
  cpu: number
  device: number
  bridge: number
}

export interface Frame {
  input: LevelReading
  output: LevelReading
  channels?: number[]
  dspLoad: number
  dspMaxLoad: number
  xruns: number
  dropouts: Dropouts
  blocks: { id: string; load: number }[]
  tuner: TunerReading | null
  player: PlayerState | null
  beat: number | null
  /** Keys held down now, as MIDI notes. */
  keys: number[]
  pedal: boolean
}

export type EngineEvent =
  | { type: 'deviceLost'; device: string }
  | { type: 'deviceBack'; device: string }
  | { type: 'fallback'; message: string }
  | { type: 'rateChanged'; sampleRate: number }
  | { type: 'error'; message: string }
  | { type: 'latencyMeasured'; ms: number | null; error?: string }

export interface MetronomeSettings {
  on: boolean
  bpm: number
  beats: number
  unit: number
  accents: ('accent' | 'normal' | 'mute')[]
  sound: 'click' | 'wood' | 'hat'
  volumeDb: number
}

export type PlayerCommand =
  | { op: 'loadStems'; path: string; start: number; end: number; levels: number[] }
  | { op: 'stemLevels'; path: string; levels: number[] }
  | { op: 'load'; path: string }
  | { op: 'play' }
  | { op: 'stop' }
  | { op: 'seek'; seconds: number }
  | { op: 'loop'; on: boolean }
  | { op: 'mode'; mode: 'chainInput' | 'backing' }
  | { op: 'gain'; db: number }

export const EVENTS = {
  frame: 'engine://frame',
  event: 'engine://event',
  midi: 'midi://event',
  menu: 'menu://action',
  settings: 'settings://changed',
  openFiles: 'app://open-files',
  deepLink: 'app://deep-link',
} as const

// Commands: name → [args, result]. Every invoke goes through bridge.ts with these names.
export type PracticeInstrument = 'guitar' | 'bass' | 'vocals' | 'piano' | 'drums'
export type PracticePart = 'mix' | 'solo' | 'backing' | 'guide'
export const practiceTrackNames = {
  vocal: '보컬', drums: '드럼', bass: '베이스', 'electric-guitar': '일렉기타', 'acoustic-guitar': '어쿠스틱 기타',
  piano: '피아노', synth: '신디', organ: '오르간', strings: '현악', wind: '관악', other: '나머지 악기',
} as const
export type PracticeStem = keyof typeof practiceTrackNames
export interface PracticeNote { start: number; end: number; midi: number; string: number | null; fret: number | null }
export interface PracticeResult { directory: string | null; peaks: number[][]; id: number; duration: number; notes: PracticeNote[]; stems: PracticeStem[] }

export interface Commands {
  practice_multi_available: [Record<string, never>, boolean]
  practice_export_stems: [{ id: number; folder: string }, string]
  practice_model_available: [Record<string, never>, boolean]
  practice_cancel: [Record<string, never>, null]
  practice_analyze: [{ req: { file: string | null; youtube: string | null; start: number; seconds: number | null; instrument: PracticeInstrument; method: 'all' | 'melody' | 'model' | 'track'; stem: string | null } }, PracticeResult]
  practice_preview: [{ id: number; part: PracticePart; start: number; end: number; speed: number; stems?: PracticeStem[] }, string]
  practice_export: [{ id: number; part: PracticePart | 'midi' | 'tab'; path: string; stem?: PracticeStem }, null]
  reference_clipboard_url: [{ allowBlocks: boolean }, string]
  engine_match_reference: [{ spec: ChainSpec; alternatives?: ChainSpec[]; file: string | null; youtube: string | null; start: number; di: string | null; bass: boolean }, { candidate: number; tone: import('../model/types').ReferenceTone; ranked: { candidate: number; tone: import('../model/types').ReferenceTone; beforeDb: number; afterDb: number }[] }]
  update_check: [Record<string, never>, string | null]
  update_install: [{ version: string }, null]
  engine_hosts: [Record<string, never>, HostInfo[]]
  engine_devices: [{ host?: string | null }, DeviceInfo[]]
  engine_start: [{ config: StreamConfig }, ActiveConfig]
  engine_stop: [Record<string, never>, null]
  engine_status: [Record<string, never>, EngineStatus]
  engine_set_chain: [{ spec: ChainSpec }, ChainReport]
  engine_legacy_params: [{ ids: string[] }, Record<string, ParamDef[]>]
  engine_set_param: [{ id: string; index: number; value: number }, null]
  engine_set_layer: [{ id: string; place: KeysPlace }, null]
  engine_key: [{ cmd: KeyCommand }, null]
  midi_ports: [Record<string, never>, MidiPort[]]
  midi_set_off: [{ names: string[] }, null]
  engine_set_bypass: [{ id: string; enabled: boolean }, null]
  engine_set_input_gain: [{ db: number }, null]
  engine_set_master: [{ db: number }, null]
  engine_set_mute: [{ muted: boolean }, null]
  engine_clear_clips: [Record<string, never>, null]
  engine_tuner: [{ on: boolean; a4: number }, null]
  engine_test_tone: [Record<string, never>, null]
  engine_measure_latency: [Record<string, never>, null]
  engine_metronome: [{ settings: MetronomeSettings }, null]
  engine_player: [{ cmd: PlayerCommand }, PlayerState]
  engine_frames: [{ on: boolean }, null]
  engine_open_driver_panel: [Record<string, never>, null]

  store_load: [{ name: StoreName }, string | null]
  store_save: [{ name: StoreName; json: string }, null]

  library_dir: [Record<string, never>, string]
  library_fetch: [{ urls: string[]; rel: string; headers?: Record<string, string> | null }, string]
  library_usage: [Record<string, never>, LibraryUsage]
  library_clear_cache: [Record<string, never>, LibraryUsage]
  library_import: [{ path: string; skipAudio?: boolean }, ImportedFile | null]
  library_files: [Record<string, never>, ImportedFile[]]
  library_reveal: [{ path?: string | null }, null]
  file_read_text: [{ path: string }, string]
  file_write_text: [{ path: string; text: string }, null]

  app_ready: [Record<string, never>, null]
  app_info: [Record<string, never>, AppInfo]
  open_window: [{ kind: 'settings' | 'credits' | 'about'; tab?: string | null }, null]
  menu_set: [{ menu: MenuNode[] }, null]
  menu_update: [{ items: MenuItemState[] }, null]
  window_set_title: [{ title: string; edited: boolean }, null]
  window_snap_overlay: [Record<string, never>, null]
  window_system_menu: [{ x: number; y: number }, null]
  set_zoom: [{ factor: number }, null]
  settings_changed: [{ json: string }, null]

  t3k_listen: [Record<string, never>, { redirectUri: string }]
  t3k_cancel: [Record<string, never>, null]
}

export type StoreName = 'settings' | 'presets' | 'edits' | 'session' | 'favorites' | 'recents' | 't3k' | 'midi'

export interface LibraryUsage {
  dir: string
  photos: number
  sounds: number
  irs: number
  files: number
  fileCount: number
}

export interface ImportedFile {
  id: string
  name: string
  kind: 'nam' | 'aidax' | 'proteus' | 'ir' | 'audio' | 'preset' | 'unknown'
  path: string
  bytes: number
}

export interface AppInfo {
  version: string
  build: string
  os: 'macos' | 'windows' | 'linux'
  fakeEngine: boolean
}

export type MenuNode =
  | { type: 'submenu'; id: string; text: string; items: MenuNode[] }
  | { type: 'item'; id: string; text: string; accel?: string; enabled?: boolean; checked?: boolean | null }
  | { type: 'separator' }
  | { type: 'predefined'; item: 'about' | 'services' | 'hide' | 'hideOthers' | 'showAll' | 'quit' | 'minimize' | 'zoom' | 'bringAllToFront' | 'cut' | 'copy' | 'paste' | 'selectAll' | 'fullscreen' }

export interface MenuItemState {
  id: string
  text?: string
  enabled?: boolean
  checked?: boolean
}
