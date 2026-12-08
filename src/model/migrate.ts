import { ensureGear, PEDAL_BY_ID } from '../gear/catalog'
import { BOX_AMP, BOX_PEDAL } from '../gear/model'
import { remapParams } from '../gear/params'
import { makeBlock, normalizePreset, uid } from './ops'
import type { Block, Preset, SoundRef } from './types'

interface WebBlock {
  uid: string
  model: string
  on: boolean
  params: Record<string, number>
  asset?: string
}

interface WebPatch {
  name: string
  pre: WebBlock[]
  amp: WebBlock
  cab: WebBlock
  loop: WebBlock[]
  volume?: number
  instrument?: 'guitar' | 'bass'
  scenes?: (Record<string, boolean> | null)[]
  tap?: number
}

const PHOTO_OF_LEGACY: Record<string, string> = {
  'ibanez-ts808': 'ibanez-ts808',
  'klon-centaur': 'klon-centaur',
  'boss-bd2': 'boss-bd2',
  'proco-rat2': 'proco-rat-2',
  'boss-ds1': 'boss-ds1',
  'ehx-big-muff': 'ehx-big-muff-box',
  'dunlop-fuzz-face': 'dunlop-ffm1',
  'xotic-ep-booster': 'xotic-ep',
  'darkglass-b7k': 'darkglass-microtubes-b7k',
  'mxr-dyna-comp': 'mxr-m102',
  'boss-ge7': 'boss-ge7',
  'boss-geb7': 'boss-geb7',
  'dunlop-crybaby': 'dunlop-gcb95',
  'boss-ce2': 'boss-ce2w',
  'mxr-phase90': 'mxr-m101',
  'boss-tr2': 'boss-tr2',
  'mxr-m117r': 'mxr-m117r',
  'boss-dd3': 'boss-dd3',
  'mxr-carbon-copy': 'mxr-m169',
}

const BUILTIN_AMP: Record<string, string> = {
  'builtin:nam:deluxe': 'amp:fender-65-deluxe-reverb',
  'builtin:nam:jcm': 'amp:marshall-jcm800-2203',
  'builtin:nam:ac10': 'amp:vox-ac15c1',
  'builtin:nam:dumble': 'amp:two-rock-classic-reverb-signature',
  'builtin:nam:ampeg': 'amp:ampeg-svt-vr',
  'builtin:nam:5153': 'amp:evh-5150iii-50w-6l6',
  'builtin:nam:jc': 'amp:roland-jc-120',
}

const BUILTIN_CAB: Record<string, string> = {
  'builtin:ir:mesa': 'cab:mesa-rectifier-standard-4x12-straight',
  'builtin:ir:celestion': 'cab:marshall-1960av',
  'builtin:ir:eminence': 'cab:two-rock-212',
  'builtin:ir:ampeg': 'cab:ampeg-svt-810e',
}

const gearOfWeb = (b: WebBlock) => (b.model.startsWith('p:') ? b.model.slice(2) : (PHOTO_OF_LEGACY[b.model] ?? null))

const soundOf = (asset?: string): SoundRef | undefined => (asset?.startsWith('lib:') ? { type: 'capture', id: asset.slice(4) } : undefined)

function convert(b: WebBlock, slot: 'pedal' | 'amp' | 'cab'): Block | null {
  if (slot === 'amp') {
    const gear = b.model.startsWith('p:') ? b.model.slice(2) : (BUILTIN_AMP[b.asset ?? ''] ?? null)
    const blk = gear && PEDAL_BY_ID.has(gear) ? makeBlock(gear, {}, b.on, soundOf(b.asset)) : makeBlock(BOX_AMP, {}, b.on, soundOf(b.asset))
    return { ...blk, id: b.uid || uid() }
  }
  if (slot === 'cab') {
    const gear = b.model.startsWith('p:') ? b.model.slice(2) : (BUILTIN_CAB[b.asset ?? ''] ?? 'cab:marshall-1960av')
    const blk = makeBlock(PEDAL_BY_ID.has(gear) ? gear : 'cab:marshall-1960av', { lowcut: b.params.lowcut ?? 80, highcut: b.params.highcut ?? 8000 }, b.on)
    if (b.asset?.startsWith('lib:')) blk.ir = b.asset.slice(4)
    return { ...blk, id: b.uid || uid() }
  }
  if (b.model === 'nam-capture') return { ...makeBlock(BOX_PEDAL, {}, b.on, soundOf(b.asset)), id: b.uid || uid() }
  const gear = gearOfWeb(b)
  const p = gear ? PEDAL_BY_ID.get(gear) : undefined
  if (!p) return null
  return { ...makeBlock(p.id, remapParams(p, b.params), b.on, soundOf(b.asset)), id: b.uid || uid() }
}

export async function migrateWebPatch(w: WebPatch): Promise<Preset> {
  const all = [...w.pre, w.amp, w.cab, ...w.loop]
  const gear = all.map(gearOfWeb).filter((x): x is string => Boolean(x))
  await ensureGear([...gear, ...Object.values(BUILTIN_AMP), ...Object.values(BUILTIN_CAB)]).catch(() => undefined)
  const pre = w.pre.map((b) => convert(b, 'pedal')).filter((b): b is Block => Boolean(b))
  const post = w.loop.map((b) => convert(b, 'pedal')).filter((b): b is Block => Boolean(b))
  return normalizePreset({
    name: w.name,
    instrument: w.instrument ?? 'guitar',
    pre,
    amp: convert(w.amp, 'amp')!,
    cab: convert(w.cab, 'cab')!,
    post,
    volume: w.volume ?? 0,
    tempo: w.tap ? Math.round(60000 / w.tap) : 120,
    scenes: w.scenes,
  })
}
