const BLUETOOTH = /airpods|bluetooth|블루투스|buds|beats|bose|wh-1000|wf-1000|jabra|powerbeats|headset|hands-free|핸즈프리|soundcore|marshall (major|minor|motif)|sennheiser momentum|sony wh|sony wf/i
const BUILT_IN = /macbook|built-in|내장|internal|imac|studio display|mac mini|mac studio/i

export const isBluetooth = (label?: string) => Boolean(label && BLUETOOTH.test(label))
export const isBuiltIn = (label?: string) => Boolean(label && BUILT_IN.test(label))

export async function outputLabel(id?: string) {
  try {
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
    const hit = list.find((d) => d.deviceId === (id || 'default')) ?? list[0]
    return hit?.label.replace(/^(default|기본값)\s*-\s*/i, '') || undefined
  } catch {
    return undefined
  }
}
