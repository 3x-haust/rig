/// <reference lib="webworker" />
import { CaptureTrainer, type TrainOptions, type TrainProgress, type TrainerState, type TrainingData } from 'rig-engine/capture'

export type ToWorker =
  | { type: 'start'; data: TrainingData; options: TrainOptions; resume?: TrainerState; name: string }
  | { type: 'stop' }

export type FromWorker =
  | { type: 'ready'; backend: 'webgpu' | 'cpu'; device: string; options: Required<TrainOptions>; params: number }
  | { type: 'progress'; p: TrainProgress }
  | { type: 'done'; state: TrainerState; esr: number; perPass: number[]; model: string; finished: boolean }
  | { type: 'error'; message: string }

let stop = false
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer)

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'stop') {
    stop = true
    return
  }
  stop = false
  let trainer: CaptureTrainer | null = null
  try {
    trainer = await CaptureTrainer.create(m.data, m.options, m.resume)
    const P = trainer.state().params.length
    post({ type: 'ready', backend: trainer.backend, device: trainer.device, options: trainer.options, params: P })
    const state = await trainer.run(
      (p) => post({ type: 'progress', p }),
      () => stop,
    )
    const v = await trainer.validate(state.bestEsr !== null ? state.best : state.params)
    const model = trainer.exportModel({ name: m.name })
    post({ type: 'done', state, esr: v.esr, perPass: v.perPass, model, finished: state.step >= state.options.steps })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  } finally {
    trainer?.dispose()
  }
}
