import type { GearRow } from './catalog'
import { SUB_BY_ID, VOICING_BY_ID, CAB_TAG_KO, fitsMode } from './taxonomy'

const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']

export function initials(s: string) {
  let out = ''
  for (const ch of s) {
    const c = ch.charCodeAt(0)
    if (c >= 0xac00 && c <= 0xd7a3) out += CHO[Math.floor((c - 0xac00) / 588)]
    else if (/[ㄱ-ㅎ]/.test(ch)) out += ch
    else if (/\s/.test(ch)) out += ' '
  }
  return out
}

const isInitials = (s: string) => /^[ㄱ-ㅎ]+$/.test(s)

export const BRAND_KO: Record<string, string> = {
  boss: '보스',
  ibanez: '아이바네즈',
  mxr: '엠엑스알',
  'electro-harmonix': '일렉트로하모닉스 이에이치엑스',
  ehx: '이에이치엑스',
  fender: '펜더',
  marshall: '마샬',
  vox: '복스',
  mesa: '메사부기',
  'mesa/boogie': '메사부기',
  orange: '오렌지',
  peavey: '피베이',
  roland: '롤랜드',
  strymon: '스트라이먼',
  'tc electronic': '티씨일렉트로닉',
  dunlop: '던롭',
  'jim dunlop': '던롭',
  xotic: '엑조틱',
  klon: '클론',
  'pro co': '프로코',
  proco: '프로코',
  darkglass: '다크글래스',
  ampeg: '앰펙',
  friedman: '프리드먼',
  soldano: '솔다노',
  engl: '엥글',
  diezel: '디젤',
  evh: '이브이에이치',
  walrus: '월러스',
  'walrus audio': '월러스',
  'earthquaker devices': '어스퀘이커',
  jhs: '제이에이치에스',
  'jhs pedals': '제이에이치에스',
  keeley: '킬리',
  'chase bliss': '체이스블리스',
  chasebliss: '체이스블리스',
  catalinbread: '카탈린브레드',
  'way huge': '웨이휴즈',
  analogman: '아날로그맨',
  'tech 21': '테크21',
  tech21: '테크21',
  aguilar: '아귈라',
  digitech: '디지텍',
  zvex: '지벡스',
  'z.vex': '지벡스',
  wampler: '웜플러',
  fulltone: '풀톤',
  'origin effects': '오리진',
  behringer: '베링거',
  danelectro: '댄일렉트로',
  'two-rock': '투락',
  'bad cat': '배드캣',
}

const ALIASES: [RegExp, string][] = [
  [/tube screamer|ts-?9|ts-?808|ts mini/i, 'ts 튜브스크리머 튜브 스크리머 티에스'],
  [/big muff/i, '빅머프 머프 muff'],
  [/klon|centaur/i, '클론 켄타우르 klone'],
  [/\brat\b/i, '랫 rat'],
  [/blues ?driver|bd-?2/i, '블루스드라이버 bd2'],
  [/crybaby|cry baby|gcb/i, '크라이베이비 와우 wah'],
  [/carbon copy/i, '카본카피'],
  [/fuzz face/i, '퍼즈페이스'],
  [/dyna ?comp/i, '다이나컴프'],
  [/deluxe reverb/i, '디럭스리버브 디럭스'],
  [/twin reverb/i, '트윈리버브 트윈'],
  [/jcm ?800/i, '제이씨엠800 jcm'],
  [/plexi|1959/i, '플렉시'],
  [/5150|6505/i, '5150 6505 피베이'],
  [/rectifier|recto/i, '렉티파이어 렉토'],
  [/ac ?30|ac ?15/i, '에이씨30 에이씨15 ac30 ac15'],
  [/jc-?120|jazz chorus/i, '재즈코러스 jc120'],
  [/sansamp/i, '산스앰프'],
  [/b7k|microtubes/i, '마이크로튜브 b7k'],
  [/svt/i, '에스브이티'],
  [/big ?sky/i, '빅스카이'],
  [/timeline/i, '타임라인'],
  [/holy grail/i, '홀리그레일'],
]

export interface Indexed {
  row: GearRow
  hay: string
  cho: string
}

let built: Indexed[] | null = null
let builtFrom: GearRow[] | null = null

export function buildIndex(rows: GearRow[]) {
  if (built && builtFrom === rows) return built
  builtFrom = rows
  built = rows.map((row) => {
    const sub = row.kind === 'amp' ? (VOICING_BY_ID.get(row.sub)?.ko ?? '') + ' 앰프' : row.kind === 'cab' ? `캐비닛 ${row.sub} ${row.tags.map((t) => CAB_TAG_KO.get(t) ?? '').join(' ')}` : (SUB_BY_ID.get(row.sub)?.ko ?? '')
    const brandKo = BRAND_KO[row.brand.toLowerCase()] ?? ''
    const alias = ALIASES.filter(([re]) => re.test(row.name)).map(([, a]) => a).join(' ')
    const ko = `${brandKo} ${sub} ${alias}`
    const hay = `${row.brand} ${row.name} ${row.sub} ${ko}`.toLowerCase()
    return { row, hay, cho: initials(ko) }
  })
  return built
}

const squash = (s: string) => s.replace(/[\s\-_.·']+/g, '')

export function matches(ix: Indexed, terms: string[]) {
  for (const t of terms) {
    if (isInitials(t)) {
      if (!ix.cho.replace(/\s/g, '').includes(t)) return false
    } else if (!ix.hay.includes(t) && !squash(ix.hay).includes(squash(t))) return false
  }
  return true
}

export interface Query {
  text: string
  instrument: 'guitar' | 'bass' | 'all'
  sub: string | null
  kind?: 'pedal' | 'amp' | 'cab' | null
  favorites?: Set<string> | null
  recents?: string[] | null
  photo?: boolean
  captures?: boolean
  brands?: string[]
  sort: 'pick' | 'name' | 'brand'
}

export function search(ix: Indexed[], q: Query): GearRow[] {
  const terms = q.text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const brands = q.brands?.length ? new Set(q.brands) : null
  const out: GearRow[] = []
  for (const it of ix) {
    const r = it.row
    if (q.kind && r.kind !== q.kind) continue
    if (q.sub && !(r.kind === 'pedal' ? r.sub === q.sub : q.sub === r.kind || q.sub === `${r.kind}:${r.sub}`)) continue
    if (!fitsMode(r.inst, q.instrument)) continue
    if (q.favorites && !q.favorites.has(r.id)) continue
    if (q.recents && !q.recents.includes(r.id)) continue
    if (q.photo && !r.photo) continue
    if (q.captures && !r.caps) continue
    if (brands && !brands.has(r.brand)) continue
    if (terms.length && !matches(it, terms)) continue
    out.push(r)
  }
  if (q.recents) out.sort((a, b) => q.recents!.indexOf(a.id) - q.recents!.indexOf(b.id))
  else if (q.sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name))
  else if (q.sort === 'brand') out.sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name))
  else out.sort((a, b) => Number(b.photo) - Number(a.photo) || b.caps - a.caps || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name))
  return out
}
