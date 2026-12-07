import { capturesOf, type CatalogPedal, type CatalogSound } from './catalog'
import { controlIds, familyOf, roleOf } from './families'
import { t3kPool } from './t3kreg'

export interface Snapshot {
  sound: CatalogSound
  at: Record<string, number>
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

const LEVEL = new Set(['level', 'level2', 'dry', 'wet', 'util'])

function controlsOf(p: CatalogPedal) {
  const ids = controlIds(p)
  const fam = familyOf(p)
  const names = (p.controls ?? []).map((c, i) => c.param || ids[i] || '')
  return (p.controls ?? [])
    .map((c, i) => ({ c, id: ids[i], role: ids[i] ? roleOf(fam, c.param || ids[i]!, names, c.label, c.type) : '' }))
    .filter((x) => x.id)
}

function valueOf(raw: string, kind: string, n: number) {
  const r = raw.toLowerCase()
  if (r === 'on' || r === 'up') return 1
  if (r === 'off' || r === 'down') return 0
  const v = Number(r)
  if (!Number.isFinite(v)) return null
  return kind === 'knob' ? Math.min(1, Math.max(0, v / 10)) : n > 1 ? Math.min(1, v / (n - 1)) : v
}

export function parseSettings(p: CatalogPedal, s: CatalogSound): Record<string, number> {
  const ctl = controlsOf(p)
  const text = `${s.settings ?? ''}`.replace(/esr[_ ]?[\d.,]+/gi, ' ')
  const out: Record<string, number> = {}
  const find = (name: string) => {
    const n = norm(name)
    if (!n) return undefined
    return (
      ctl.find((x) => norm(x.c.label) === n) ??
      ctl.find((x) => norm(x.c.param ?? '') === n) ??
      ctl.find((x) => x.role === roleOf(familyOf(p), n, [], '', x.c.type)) ??
      (n === 'knob' && ctl.filter((x) => x.c.type === 'knob').length === 1 ? ctl.find((x) => x.c.type === 'knob') : undefined) ??
      (n === 'overdrive' || n === 'dist' || n === 'distortion' ? ctl.find((x) => x.role === 'gain') : undefined) ??
      (n === 'output' ? ctl.find((x) => x.role === 'level') : undefined)
    )
  }
  const put = (name: string, raw: string) => {
    const x = find(name)
    if (!x) return
    const n = (x.c.positions ?? 2) as number
    const v = valueOf(raw, x.c.type, n)
    if (v !== null) out[x.role] = v
  }
  for (const m of text.matchAll(/([a-z][a-z0-9 ]*?|\d+hz)\s*@\s*([\d.]+|on|off|up|down)/gi)) put(m[1].trim(), m[2])
  if (!Object.keys(out).length && s.ref)
    for (const m of text.matchAll(/([a-z][a-z.]*(?: [a-z.]+)?)\s*[:=]?\s*(\d+(?:\.\d+)?)(%?)/gi)) {
      const v = Number(m[2])
      put(m[1].trim(), String(m[3] || v > 10 ? v / 10 : v))
    }
  if (!Object.keys(out).length) {
    for (const tok of text.split(/[_\s-]+/)) {
      const m = tok.match(/^(max)?([a-z])(\d+(?:\.\d+)?)?$/i)
      if (!m || (!m[1] && !m[3])) continue
      const letter = m[2].toLowerCase()
      const x =
        ctl.find((c) => c.c.type === 'knob' && norm(c.c.label)[0] === letter) ??
        ctl.find((c) => c.c.type === 'knob' && norm(c.c.param ?? '')[0] === letter) ??
        (letter === 'o' ? ctl.find((c) => c.role === 'level') : undefined) ??
        (letter === 'g' || letter === 'd' ? ctl.find((c) => c.role === 'gain') : undefined)
      if (x) out[x.role] = m[1] ? 1 : Math.min(1, Number(m[3]) / 10)
    }
    const sw = text.match(/switch\s*(\d)/i)
    if (sw) {
      const x = ctl.find((c) => c.c.type === 'switch')
      if (x) out[x.role] = (Number(sw[1]) - 1) / Math.max(1, (x.c.positions ?? 3) - 1)
    }
    const word = text.toLowerCase()
    const g = ctl.find((c) => c.role === 'gain')
    if (g && out.gain === undefined) {
      if (/(full|max|high) ?(gain|drive|dist)|dimed|high gain/.test(word)) out.gain = 0.9
      else if (/(mid|medium) ?(gain|drive)/.test(word)) out.gain = 0.5
      else if (/(low|light) ?(gain|drive|dist)/.test(word)) out.gain = 0.2
    }
  }
  return out
}

const sizeRank = (s: CatalogSound) => {
  const n = `${s.id} ${s.settings ?? ''}`.toLowerCase()
  return /feather|nano/.test(n) ? 0 : /lite/.test(n) ? 1 : 2
}

export function snapshotsOf(p: CatalogPedal, chosen: CatalogSound): Snapshot[] {
  if (chosen.conditioning?.length) return [{ sound: chosen, at: parseSettings(p, chosen) }]
  const pool = chosen.ref ? t3kPool(p.id) : capturesOf(p).filter((s) => s.kind === chosen.kind && !s.conditioning?.length)
  const byKey = new Map<string, Snapshot>()
  for (const s of pool) {
    const at = Object.fromEntries(Object.entries(parseSettings(p, s)).filter(([r]) => !LEVEL.has(r)))
    if (!Object.keys(at).length) continue
    const key = Object.entries(at)
      .sort()
      .map(([r, v]) => `${r}=${v.toFixed(2)}`)
      .join(',')
    const prev = byKey.get(key)
    const better = !prev || s.id === chosen.id || (prev.sound.id !== chosen.id && sizeRank(s) > sizeRank(prev.sound))
    if (better) byKey.set(key, { sound: s, at })
  }
  const list = [...byKey.values()]
  const own = Object.fromEntries(Object.entries(parseSettings(p, chosen)).filter(([r]) => !LEVEL.has(r)))
  if (list.length < 2 || !list.some((x) => x.sound.id === chosen.id)) return [{ sound: chosen, at: own }]
  const roles = new Set(list.flatMap((x) => Object.keys(x.at)))
  for (const r of roles) if (list.some((x) => x.at[r] === undefined)) for (const x of list) delete x.at[r]
  return list.filter((x) => Object.keys(x.at).length).length >= 2 ? list : [{ sound: chosen, at: own }]
}

export function ranges(list: Snapshot[]): Map<string, [number, number]> {
  const m = new Map<string, [number, number]>()
  for (const s of list)
    for (const [r, v] of Object.entries(s.at)) {
      const cur = m.get(r)
      m.set(r, cur ? [Math.min(cur[0], v), Math.max(cur[1], v)] : [v, v])
    }
  return m
}

export function pick(list: Snapshot[], t: (role: string) => number): { a: number; b: number; w: number } {
  const rs = [...ranges(list)].filter(([, [lo, hi]]) => hi > lo)
  const d = list.map((s) => Math.hypot(...rs.map(([r, [lo, hi]]) => (Math.min(hi, Math.max(lo, t(r))) - s.at[r]) / (hi - lo))))
  const order = d.map((x, i) => [x, i] as const).sort((x, y) => x[0] - y[0])
  const [da, a] = order[0]
  const [db, b] = order[1] ?? order[0]
  const w = da + db > 1e-9 ? da / (da + db) : 0
  return { a, b, w }
}
