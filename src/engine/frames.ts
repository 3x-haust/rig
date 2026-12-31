import type { Frame } from './contract'
import { onFrame } from './bridge'

const SILENT = { peak: 0, rms: 0, clip: false }

export const frame: { current: Frame; at: number } = {
  current: { input: SILENT, output: SILENT, dspLoad: 0, dspMaxLoad: 0, xruns: 0, dropouts: { cpu: 0, device: 0, bridge: 0 }, blocks: [], tuner: null, player: null, beat: null, keys: [], pedal: false },
  at: 0,
}

const subs = new Set<(f: Frame) => void>()

export function subscribeFrames(f: (fr: Frame) => void) {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}

let started = false
export function startFrames() {
  if (started) return
  started = true
  void onFrame((f) => {
    frame.current = f
    frame.at = performance.now()
    subs.forEach((s) => s(f))
  })
}

export const toDb = (x: number) => (x > 1e-6 ? 20 * Math.log10(x) : -120)
