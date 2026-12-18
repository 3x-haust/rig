import { captionName, pedalNames } from '../gear/model'
import { initials } from '../gear/search'
import { BANK, bankKey, chainOf, FACTORY_OFFSET, isFactory, isStock, keyIndex, presetNo, type Preset } from '../model/types'
import { presetAt, type AppState } from './store'

const descriptions = {
  guitar: ['맑은 클린', '점8분 딜레이', '가벼운 크런치', '두꺼운 오버드라이브', '선명한 리드', '긴 잔향의 스웰'],
  bass: ['둥글고 깊은 저음', '부드러운 핑거 톤', '또렷한 8비트', '거친 드라이브', '앞으로 나오는 필인', '공간감 있는 코러스'],
}

export function presetTitle(key: string, p: Preset) {
  if (!isStock(key)) return p.name
  return descriptions[p.instrument][(keyIndex(key) - FACTORY_OFFSET) % BANK] ?? p.name
}

export interface PresetRow {
  key: string
  group: '기본 프리셋' | '내 프리셋' | '이전 버전'
  title: string
  subtitle: string
}

const normalize = (s: string) => s.normalize('NFC').toLowerCase().replace(/[\s·-]/g, '')

function matches(q: string, field: string) {
  return normalize(field).includes(q) || initials(field).replace(/\s/g, '').includes(q)
}

// Navigation, number keys and the visible list must always use the same order.
// Blank storage slots are destinations for saving, never performance controls.
export function presetRows(s: Pick<AppState, 'user' | 'edits' | 'cur' | 'instrument' | 'favPresets' | 'ui'>): PresetRow[] {
  const rows: PresetRow[] = []
  const filter = s.ui.presetFilter
  const q = normalize(s.ui.presetSearch)
  const favorites = filter === 'fav' ? new Set(s.favPresets) : null
  const add = (key: string, group: PresetRow['group']) => {
    if (favorites && !favorites.has(key)) return
    const p = presetAt(s, key)
    if (p.instrument !== s.instrument) return
    const title = presetTitle(key, p)
    const subtitle = isStock(key) ? p.name : [presetNo(key), captionName(p.amp)].join(' · ')
    rows.push({ key, group, title, subtitle })
  }
  if (filter !== 'mine') {
    for (let i = 0; i < BANK; i++) add(bankKey(s.instrument, i), '기본 프리셋')
  }
  s.user.forEach((p, i) => {
    const key = 'u:' + i
    if (p || s.edits[key]) add(key, '내 프리셋')
  })
  for (const key of new Set([s.cur, ...Object.keys(s.edits), ...s.favPresets])) {
    if (isFactory(key) && !isStock(key)) add(key, '이전 버전')
  }
  if (!q) return rows
  const direct = rows.filter(row => [row.title, row.subtitle, presetNo(row.key)].some(field => matches(q, field)))
  if (direct.length) return direct

  // Fall back to equipment only if no preset name or description matched.
  // A bypassed pedal does not describe the sound.
  const byGear: PresetRow[] = []
  for (const row of rows) {
    for (const block of chainOf(presetAt(s, row.key))) {
      if (!block.on) continue
      const label = pedalNames[block.caption ?? block.gear] ?? captionName(block)
      if (![label, captionName(block), block.gear].some(field => matches(q, field))) continue
      byGear.push({ ...row, subtitle: label + ' 켜짐 · ' + row.subtitle })
      break
    }
  }
  return byGear
}
