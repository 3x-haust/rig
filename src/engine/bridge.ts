import { invoke } from '@tauri-apps/api/core'
import { listen, emit, type UnlistenFn } from '@tauri-apps/api/event'
import type { Commands, EngineEvent, Frame, MidiEvent } from './contract'
import { EVENTS } from './contract'

export function call<K extends keyof Commands>(cmd: K, ...args: Commands[K][0] extends Record<string, never> ? [] : [Commands[K][0]]): Promise<Commands[K][1]> {
  return invoke<Commands[K][1]>(cmd, (args[0] ?? {}) as Record<string, unknown>)
}

export const onFrame = (f: (fr: Frame) => void): Promise<UnlistenFn> => listen<Frame>(EVENTS.frame, (e) => f(e.payload))
export const onEngineEvent = (f: (ev: EngineEvent) => void): Promise<UnlistenFn> => listen<EngineEvent>(EVENTS.event, (e) => f(e.payload))
export const onMidi = (f: (ev: MidiEvent) => void): Promise<UnlistenFn> => listen<MidiEvent>(EVENTS.midi, (e) => f(e.payload))
export const onMenu = (f: (id: string) => void): Promise<UnlistenFn> => listen<string>(EVENTS.menu, (e) => f(e.payload))
export const onSettingsChanged = (f: (json: string) => void): Promise<UnlistenFn> => listen<string>(EVENTS.settings, (e) => f(e.payload))
export const onOpenFiles = (f: (paths: string[]) => void): Promise<UnlistenFn> => listen<string[]>(EVENTS.openFiles, (e) => f(e.payload))
export const onDeepLink = (f: (url: string) => void): Promise<UnlistenFn> => listen<string>(EVENTS.deepLink, (e) => f(e.payload))

export { emit }
