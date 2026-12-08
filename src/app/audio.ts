import { call, onEngineEvent } from '../engine/bridge'
import type { StreamConfig } from '../engine/contract'
import { getState, setEngine, setState, type AudioSettings } from './store'
import { persist } from './persist'
import { toast } from './actions'

export function streamConfig(a: AudioSettings): StreamConfig {
  return {
    host: a.host,
    inputDevice: a.inputDevice,
    noInput: a.noInput,
    inputChannel: a.inputChannel,
    outputDevice: a.outputDevice,
    outputChannels: a.outputChannels,
    sampleRate: a.sampleRate,
    bufferSize: a.bufferSize,
    autoRestart: true,
  }
}

export async function refreshStatus() {
  const status = await call('engine_status')
  setEngine({ status })
  return status
}

export async function startAudio() {
  const a = getState().settings.audio
  try {
    await call('engine_start', { config: streamConfig(a) })
    setEngine({ error: null, deviceLost: null })
  } catch (e) {
    setEngine({ error: String(e) })
  }
  await refreshStatus().catch(() => undefined)
  await call('engine_set_input_gain', { db: a.inputTrimDb }).catch(() => undefined)
  await call('engine_set_master', { db: getState().settings.masterDb }).catch(() => undefined)
}

export async function setAudio(patch: Partial<AudioSettings>, restart = true) {
  const s = getState()
  const audio = { ...s.settings.audio, ...patch }
  setState({ settings: { ...s.settings, audio } })
  persist('settings')
  if (restart) await startAudio()
}

let started = false
export function installAudioEvents() {
  if (started) return
  started = true
  void onEngineEvent((ev) => {
    switch (ev.type) {
      case 'deviceLost':
        setEngine({ deviceLost: ev.device })
        break
      case 'deviceBack':
        setEngine({ deviceLost: null })
        void refreshStatus()
        break
      case 'fallback':
        setEngine({ fallback: ev.message })
        void refreshStatus()
        break
      case 'rateChanged':
        void refreshStatus()
        break
      case 'error':
        setEngine({ error: ev.message })
        break
      case 'latencyMeasured':
        if (ev.ms === null) toast(ev.error ?? '지연을 재지 못했어요. 출력과 입력을 케이블로 이어 주세요')
        setEngine({ measured: ev.ms })
        break
    }
  })
}
