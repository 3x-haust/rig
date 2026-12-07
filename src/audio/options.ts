export interface Effect {
  gainDb?: number
  inputDb?: number
  levelDb?: number
  bassDb?: number
  bassHz?: number
  midDb?: number
  midHz?: number
  trebleDb?: number
  presenceDb?: number
  hpf?: number
  lpf?: number
  clip?: 'hard' | 'asym'
  mod?: number
  octUp?: number
  trem?: number
  echo?: number
  mute?: boolean
  ratio?: number
  vibrato?: boolean
  freeze?: boolean
}

const NUMERIC: (keyof Effect)[] = ['gainDb', 'inputDb', 'levelDb', 'bassDb', 'midDb', 'trebleDb', 'presenceDb', 'mod', 'octUp', 'trem', 'echo']

const hz = (s: string) => {
  const m = s.match(/([\d.]+)\s*(k)?\s*hz/i) ?? s.match(/^([\d.]+)\s*(k)$/i)
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : 0
}

const GAIN_ROLES = new Set(['gain', 'gain_range', 'clip', 'crunch', 'boost', 'voltage'])

export function optionEffect(role: string, text: string): Effect | null {
  const o = text.trim().toLowerCase()
  if (!o) return null
  const e: Effect = {}
  const f = hz(o)
  if (f) {
    if (role === 'lpf') return { lpf: f }
    if (role === 'hpf') return { hpf: f }
    if (role === 'lomid_freq' || role === 'himid_freq' || role === 'mid_freq') e.midHz = f
    else if (role === 'bass_freq' || f < 150) e.bassHz = f
    else e.midHz = f
    return e
  }
  const ratio = o.match(/^(\d+)(?::1)?$/)
  if (ratio && role === 'ratio') {
    e.ratio = Number(ratio[1])
    return e
  }
  const volt = o.match(/^(\d+)\s*v$/)
  if (volt) {
    const v = Number(volt[1])
    e.gainDb = (9 - v) * 1.6
    e.lpf = v < 9 ? 5200 : undefined
    e.levelDb = (v - 9) * 0.8
    return e
  }
  if (GAIN_ROLES.has(role) && /^(lo|low|-|i|1|off|std|norm|normal)$/.test(o)) return { gainDb: role === 'boost' ? 0 : -5 }
  if (GAIN_ROLES.has(role) && /^(hi|high|\+|ii|2|on|max)$/.test(o)) return { gainDb: 6 }
  if (role === 'attack' && /boost/.test(o)) return { presenceDb: 5 }
  if (role === 'attack' && /cut/.test(o)) return { presenceDb: -5 }
  if (role === 'input' && /humbucker|hb/.test(o)) return { inputDb: -6 }
  if (role === 'input' && /single/.test(o)) return { inputDb: 0 }
  let hit = false
  const add = (k: keyof Effect, v: number | boolean | string) => {
    hit = true
    ;(e as Record<string, unknown>)[k] = v
  }
  if (/mute/.test(o)) return {}
  if (/\bclean\b/.test(o)) add('gainDb', -9)
  if (/crunch/.test(o)) add('gainDb', 4)
  if (/\bdrive\b|\bdirty\b|\bdist/.test(o)) add('gainDb', 8)
  if (/hot ?wired/.test(o)) add('gainDb', 10)
  else if (/\bhot\b|turbo|\bmore\b|hi ?gain|high ?gain|\bplus\b|^\+$/.test(o)) add('gainDb', 6)
  if (/boost/.test(o)) add('gainDb', 6)
  if (/bright|treble|\bhf\b|\bhi\b|\bhigh\b|presence|center/.test(o)) add('trebleDb', 5)
  if (/dark|warm|off ?axis/.test(o)) add('trebleDb', -5)
  if (/fat|thick|\bbass\b|\blf\b|\blow\b|\blo\b|deep|tweed/.test(o)) add('bassDb', 5)
  if (/thin|tight|\bcut\b/.test(o)) add('hpf', 180)
  if (/scoop|modern|mdn|california/.test(o)) {
    add('midDb', -6)
    add('midHz', 750)
  }
  if (/\bblk\b|black/.test(o)) {
    add('midDb', -4)
    add('midHz', 500)
  }
  if (/hump|\bmid\b|mids|vintage|vtg|classic|british|808|ts9|ts7|ts10|\bod1\b/.test(o)) {
    add('midDb', 4)
    add('midHz', 800)
  }
  if (/\bhp\b/.test(o) && !/\blp\b/.test(o)) {
    add('bassDb', 3)
    add('trebleDb', 2)
    add('gainDb', 2)
  }
  if (/hard|\bled\b|mosfet|\bhc\b|\bdist\b/.test(o)) add('clip', 'hard')
  if (/asym|germ|\bge\b/.test(o)) add('clip', 'asym')
  if (/wide|open|headroom/.test(o)) add('gainDb', -3)
  if (/analog|bucket|bbd|tape|lo-?fi|12 ?bit|ana\b|dtape|dbucket/.test(o)) add('lpf', 3200)
  if (/\bmod\b(?!\s*\+)|modulat|chorus|flerb|wobble/.test(o)) add('mod', 0.7)
  if (/vib/.test(o)) add('vibrato', true)
  if (/shim|crys|ice|\boct|octa/.test(o)) add('octUp', 0.5)
  if (/trem/.test(o)) add('trem', 0.6)
  if (/dual|pattern|multi|\+delay|\+rv|bounce/.test(o)) add('echo', 0.35)
  if (/humbucker/.test(o)) add('inputDb', -6)
  if (/keeley|jhs|msl|xr/.test(o) && !hit) {
    add('bassDb', 2)
    add('midDb', 1)
  }
  return hit ? e : null
}

export function diffEffect(a: Effect | null, b: Effect | null): Effect | null {
  if (!a && !b) return null
  const out: Effect = { ...(a ?? {}) }
  if (b)
    for (const k of NUMERIC) {
      const d = ((a?.[k] as number | undefined) ?? 0) - ((b[k] as number | undefined) ?? 0)
      ;(out as Record<string, unknown>)[k] = d
    }
  return out
}

export function indexEffect(role: string, i: number, n: number): Effect {
  const u = n > 1 ? i / (n - 1) : 0
  if (role === 'gain' || role === 'gain_range' || role === 'crunch' || role === 'boost') return { gainDb: u * 8 - (role === 'boost' || role === 'crunch' ? 0 : 3) }
  if (role === 'clip') return u > 0.66 ? { clip: 'hard', gainDb: 3 } : u > 0.33 ? { clip: 'asym' } : {}
  const steps: Effect[] = [{}, { midDb: 3, midHz: 800 }, { trebleDb: 3, gainDb: 2 }, { bassDb: 3, midDb: -2, midHz: 700 }, { gainDb: 4, midDb: 2, midHz: 1000 }, { trebleDb: -3, bassDb: 2 }]
  return steps[i % steps.length]
}
