export function defaultBuffer(sizes?: number[]) {
  const ok = (sizes ?? []).filter((b) => b >= 64)
  return ok.length ? Math.min(...ok) : 128
}

export const DEVICE_HEAVY_MS = 15
