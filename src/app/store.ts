import { useRef, useSyncExternalStore } from 'react'
import type { Block, Instrument, Preset, Zone } from '../model/types'
import { USER_SLOTS, chainOf, findLayer, isFactory, keyIndex, mainId, presetNo } from '../model/types'
import { factoryAt } from '../model/factory'
import { blankPreset } from '../model/ops'
import type { ChainReport, EngineStatus, LibraryUsage, MetronomeSettings, MidiPort, PlayerState } from '../engine/contract'

export type FootMode = 'stomp' | 'scene' | 'preset'
export type SideTab = 'presets' | 'gear'

export interface AudioSettings {
  host: string | null
  inputDevice: string | null
  inputChannel: number
  outputDevice: string | null
  outputChannels: number[]
  sampleRate: number | null
  bufferSize: number | null
  noInput: boolean
  inputTrimDb: number
}

export interface Settings {
  audio: AudioSettings
  firstRunDone: boolean
  zoom: 'auto' | number
  knobPixels: 150 | 200 | 300
  wheelKnobs: boolean
  openLastPreset: boolean
  settingsTab: string
  masterDb: number
  a4: number
  pointerLock: boolean
  /** Letter keys play notes while a keyboard preset is open. */
  typing: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  audio: { host: null, inputDevice: null, inputChannel: 0, outputDevice: null, outputChannels: [0, 1], sampleRate: 48000, bufferSize: null, noInput: false, inputTrimDb: 0 },
  firstRunDone: false,
  zoom: 'auto',
  knobPixels: 200,
  wheelKnobs: true,
  openLastPreset: true,
  settingsTab: 'audio',
  masterDb: 0,
  a4: 440,
  pointerLock: true,
  typing: true,
}

export type Slot = { kind: 'insert'; zone: Zone; at: number } | { kind: 'replace'; id: string }

export type Sheet =
  | { kind: 'firstRun'; step: number }
  | { kind: 'saveAs'; factory?: boolean }
  | { kind: 'rename'; key: string }
  | { kind: 'shortcuts' }
  | { kind: 'referenceTone'; file?: string; link?: string; start?: number }
  | { kind: 'practice' }
  | { kind: 't3kWait'; blockId: string }
  | { kind: 't3kConfirm'; blockId: string; tone: T3kPick }
  | { kind: 'dropWhere'; paths: string[] }
  | null
  | { kind: 'settings' }

/** Pages take the place of the board. Every other sheet is a dialog above it. */
export const isPage = (sheet: Sheet) => sheet?.kind === 'practice' || sheet?.kind === 'referenceTone' || sheet?.kind === 'settings'

export interface T3kPick {
  toneId: number
  modelId: number
  title: string
  author?: string
  authorUrl?: string
  url?: string
  license?: string
  format: string
  gear: string
  image?: string
  modelUrl: string
}

export interface Toast {
  id: number
  text: string
  undo?: boolean | (() => void)
}

export interface UiState {
  updateReady?: string | null
  sidebar: boolean
  floor: boolean
  layoutV?: number
  sideTab: SideTab
  sideWidth: number
  tuner: boolean
  popover: null | 'metronome' | 'input' | 'sound' | 'filter' | 'foot-mode'
  sheet: Sheet
  toast: Toast | null
  slot: (Slot & { returnTo: SideTab | 'closed' }) | null
  linking: number | null
  bankView: number | null
  page: Record<string, number>
  search: string
  browseInstrument: 'guitar' | 'bass' | 'all' | 'auto'
  /** Note the A key plays. */
  typingBase: number
  /** What the next MIDI knob to move will be tied to. */
  learning: string | null
  browseSub: string | null
  chips: string[]
  brandFilter: string[]
  formatFilter: string[]
  sort: 'pick' | 'name' | 'brand'
  presetFilter: 'mine' | 'fav' | 'factory'
  presetSearch: string
  clipNoticeShown: boolean
  dragging: string | null
  offline: boolean
}

export interface EngineView {
  status: EngineStatus | null
  report: ChainReport | null
  deviceLost: string | null
  fallback: string | null
  error: string | null
  xrunBase: number
  measured: number | null
  loading: Record<string, 'loading' | 'error'>
  errors: Record<string, string>
}

export interface MidiState {
  ports: MidiPort[]
  /** Names of inputs the player turned off. */
  off: string[]
  /** Controller number and the knob it turns, as `instrument or gear:parameter`. */
  map: { cc: number; target: string }[]
}

export interface AppState {
  midi: MidiState
  ready: boolean
  user: (Preset | null)[]
  edits: Record<string, Preset>
  cur: string
  sel: Record<string, string[]>
  instrument: Instrument
  footMode: FootMode
  held: number[]
  favorites: string[]
  favPresets: string[]
  recents: string[]
  settings: Settings
  ui: UiState
  engine: EngineView
  metronome: MetronomeSettings
  player: PlayerState & { clip: string | null; source: 'live' | 'player' }
  usage: LibraryUsage | null
}

const initialUi: UiState = {
  sidebar: true,
  floor: false,
  layoutV: 4,
  sideTab: 'presets',
  sideWidth: 240,
  tuner: false,
  popover: null,
  sheet: null,
  toast: null,
  slot: null,
  linking: null,
  bankView: null,
  page: {},
  search: '',
  browseInstrument: 'auto',
  typingBase: 60,
  learning: null,
  browseSub: null,
  chips: [],
  brandFilter: [],
  formatFilter: [],
  sort: 'pick',
  presetFilter: 'mine',
  presetSearch: '',
  clipNoticeShown: false,
  dragging: null,
  offline: !navigator.onLine,
}

let state: AppState = {
  midi: { ports: [], off: [], map: [] },
  ready: false,
  user: Array(USER_SLOTS).fill(null),
  edits: {},
  cur: 'u:0',
  sel: {},
  instrument: 'guitar',
  footMode: 'stomp',
  held: [],
  favorites: [],
  favPresets: [],
  recents: [],
  settings: DEFAULT_SETTINGS,
  ui: initialUi,
  engine: { status: null, report: null, deviceLost: null, fallback: null, error: null, xrunBase: 0, measured: null, loading: {}, errors: {} },
  metronome: { on: false, bpm: 120, beats: 4, unit: 4, accents: ['accent', 'normal', 'normal', 'normal'], sound: 'click', volumeDb: -6 },
  player: { loaded: null, playing: false, positionSec: 0, lengthSec: 0, loop: true, clip: null, source: 'live' },
  usage: null,
}

const subs = new Set<() => void>()
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}

export const getState = () => state

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch
  const release = state.held.length && ((p.cur && p.cur !== state.cur) || (p.footMode && p.footMode !== state.footMode))
  state = { ...state, ...p }
  if (release) state.held = []
  subs.forEach((f) => f())
}

export function setUi(patch: Partial<UiState> | ((u: UiState) => Partial<UiState>)) {
  setState((s) => ({ ui: { ...s.ui, ...(typeof patch === 'function' ? patch(s.ui) : patch) } }))
}

export function setEngine(patch: Partial<EngineView>) {
  setState((s) => ({ engine: { ...s.engine, ...patch } }))
}

export const listen = subscribe

function shallowEqual(a: unknown, b: unknown) {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

export function useApp<T>(sel: (s: AppState) => T): T {
  const cache = useRef<{ state: AppState; value: T } | null>(null)
  const get = () => {
    const c = cache.current
    if (c && c.state === state) return c.value
    const value = sel(state)
    if (c && shallowEqual(c.value, value)) {
      cache.current = { state, value: c.value }
      return c.value
    }
    cache.current = { state, value }
    return value
  }
  return useSyncExternalStore(subscribe, get)
}

export function savedPreset(s: Pick<AppState, 'user'>, key: string): Preset | null {
  const i = keyIndex(key)
  return isFactory(key) ? (factoryAt(i) ?? null) : (s.user[i] ?? null)
}

const blanks = new Map<string, Preset>()

export function presetAt(s: Pick<AppState, 'user' | 'edits' | 'instrument'>, key: string): Preset {
  const p = s.edits[key] ?? savedPreset(s, key)
  if (p) return p
  let b = blanks.get(key)
  if (!b) {
    b = blankPreset(s.instrument)
    blanks.set(key, b)
  }
  return b
}

export const currentPreset = (s: AppState) => presetAt(s, s.cur)

// Holding a footswitch changes the live signal and LEDs only. Never write
// temporary states to the preset, the undo stack or the session on disk.
let sounding: { preset: Preset; held: number[]; live: Preset } | undefined
export function playingPreset(s: AppState) {
  const preset = currentPreset(s)
  if (!s.held.length) return preset
  if (sounding?.preset === preset && sounding.held === s.held) return sounding.live
  const active = new Set(s.held.flatMap(i => preset.stomps[i] ?? []))
  const apply = (b: Block) => active.has(b.id) && !b.on ? { ...b, on: true } : b
  const live = { ...preset, pre: preset.pre.map(apply), post: preset.post.map(apply) }
  sounding = { preset, held: s.held, live }
  return live
}

export const isEdited = (s: Pick<AppState, 'edits'>, key: string) => key in s.edits
export const isEmptySlot = (s: AppState, key: string) => !isFactory(key) && !s.user[keyIndex(key)] && !(key in s.edits)

export function selection(s: AppState, p = currentPreset(s)): string[] {
  const ids = new Set([...chainOf(p), ...(p.layers ?? [])].map((b) => b.id))
  const sel = (s.sel[s.cur] ?? []).filter((id) => ids.has(id))
  return sel.length ? sel : [mainId(p)]
}

export function selectedLayer(s: AppState) {
  const p = currentPreset(s)
  return findLayer(p, selection(s, p)[0])
}

export function displayName(p: Preset) {
  return p.instrument === 'bass' ? `베이스 · ${p.name}` : p.name
}

export const presetLabel = (s: AppState, key: string) => `${presetNo(key)} ${displayName(presetAt(s, key))}`
