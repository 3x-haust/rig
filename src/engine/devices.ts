/** A shared duplex device prefers 64 frames. Other configurations prefer 128. */
export function defaultBuffer(sizes?: number[], duplex = false) {
  if (duplex && sizes?.includes(64)) return 64
  const all = sizes ?? []
  const ok = all.filter((b) => b >= 128)
  return ok.length ? Math.min(...ok) : all.length ? Math.max(...all) : 128
}

export const DEVICE_HEAVY_MS = 15

export type DropoutCause = 'cpu' | 'device' | 'bridge'

/** Why the newest dropouts happened and what to do, for the status display and the audio settings. */
export const DROPOUT_HELP: Record<DropoutCause, { fix: string; why: string }> = {
  cpu: { fix: '버퍼 키우기', why: '처리가 버퍼 시간을 넘어 끊겼어요. 버퍼를 한 단계 키우세요.' },
  device: { fix: '버퍼 키우기', why: '장치나 다른 앱 때문에 끊겼어요. 버퍼를 한 단계 키우세요.' },
  bridge: { fix: '같은 장치로', why: '입력과 출력 장치가 달라서 끊겼어요. 같은 인터페이스로 들으면 안 끊겨요. 아니면 버퍼를 키우세요.' },
}

/** The cause that grew between two readings (processing first: a bigger buffer fixes it for sure). */
export function newestCause(prev: Record<DropoutCause, number>, next: Record<DropoutCause, number>): DropoutCause | null {
  const order: DropoutCause[] = ['cpu', 'bridge', 'device']
  return order.find((c) => next[c] > prev[c]) ?? null
}
