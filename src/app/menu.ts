import { T3K_KEY } from '../t3k/config'
import type { MenuNode } from '../engine/contract'
import { isMac, isTauri } from '../platform'
import { checkUpdate } from './update'
import * as A from './actions'
import { historyLabels } from './edit'
import { currentPreset, getState, isEdited, selection, setUi, type AppState } from './store'
import { findBlock, findLayer, isFactory, slotOf, stompsOf } from '../model/types'
import { call } from '../engine/bridge'
import { getCurrentWindow } from '@tauri-apps/api/window'

export interface Item {
  id: string
  text: string
  accel?: string
  hint?: string
  enabled?: boolean
  checked?: boolean | null
}
export type Node = { type: 'submenu'; id: string; text: string; mnemonic: string; items: (Item | 'sep')[] }

const it = (id: string, text: string, accel?: string, extra: Partial<Item> = {}): Item => ({ id, text, accel, ...extra })

export function buildMenu(s: AppState): Node[] {
  const p = currentPreset(s)
  const sel = selection(s, p)
  const first = findBlock(p, sel[0])
  const zone = first ? slotOf(p, first.id) : null
  const layer = findLayer(p, sel[0])
  const stomp = zone === 'pre' || zone === 'post'
  const h = historyLabels()
  const edited = isEdited(s, s.cur)
  const text = (el: Element | null) => Boolean(el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement))
  void text
  const menus: Node[] = [
    {
      type: 'submenu',
      id: 'file',
      text: '파일',
      mnemonic: 'F',
      items: [
        it('file.new', '새 프리셋', 'CmdOrCtrl+N'),
        it('file.import', '프리셋 가져오기…', 'CmdOrCtrl+O'),
        it('file.export', '프리셋 내보내기…', 'CmdOrCtrl+E'),
        'sep',
        it('file.save', '저장', 'CmdOrCtrl+S', { enabled: edited || isFactory(s.cur) }),
        it('file.saveAs', '새 프리셋으로 저장…', 'CmdOrCtrl+Shift+S'),
        it('file.revert', '저장한 상태로 되돌리기', undefined, { enabled: edited }),
        'sep',
        it('file.loadGear', '장비 파일 불러오기…', 'CmdOrCtrl+Shift+O'),
        it('file.capture', '내 장비 캡처…', undefined, { enabled: false }),
        ...(isMac ? [] : (['sep', it('app.settings', '설정…', 'Ctrl+,'), it('app.quit', '끝내기', 'Alt+F4')] as (Item | 'sep')[])),
      ],
    },
    {
      type: 'submenu',
      id: 'edit',
      text: '편집',
      mnemonic: 'E',
      items: [
        it('edit.undo', h.undo ? `되돌리기: ${h.undo}` : '되돌리기', 'CmdOrCtrl+Z', { enabled: Boolean(h.undo) }),
        it('edit.redo', h.redo ? `다시 하기: ${h.redo}` : '다시 하기', isMac ? 'CmdOrCtrl+Shift+Z' : 'Ctrl+Y', { enabled: Boolean(h.redo) }),
        'sep',
        it('edit.cut', '잘라내기', 'CmdOrCtrl+X', { enabled: stomp }),
        it('edit.copy', '복사', 'CmdOrCtrl+C'),
        it('edit.paste', '붙여넣기', 'CmdOrCtrl+V', { enabled: isMac || A.hasClip() }),
        it('edit.pasteSettings', '설정만 붙여넣기', 'CmdOrCtrl+Shift+V', { enabled: A.hasClip() }),
        it('edit.duplicate', '복제', 'CmdOrCtrl+D', { enabled: stomp || Boolean(layer) }),
        it('edit.delete', '빼기', undefined, { hint: isMac ? '⌫' : 'Delete', enabled: stomp || (Boolean(layer) && p.layers!.length > 1) }),
        it('edit.selectAll', '모두 고르기', 'CmdOrCtrl+A', { enabled: stompsOf(p).length > 0 }),
        'sep',
        it('edit.find', '목록에서 찾기', 'CmdOrCtrl+F'),
      ],
    },
    {
      type: 'submenu',
      id: 'view',
      text: '보기',
      mnemonic: 'V',
      items: [
        it('view.sidebar', '사이드바 보이기', isMac ? 'Ctrl+Cmd+S' : 'Ctrl+B', { checked: s.ui.sidebar }),
        it('view.presets', '프리셋', 'CmdOrCtrl+1', { checked: s.ui.sidebar && s.ui.sideTab === 'presets' }),
        it('view.gear', '장비', 'CmdOrCtrl+2', { checked: s.ui.sidebar && s.ui.sideTab === 'gear' }),
        'sep',
        it('view.tuner', '튜너', 'CmdOrCtrl+T', { checked: s.ui.tuner }),
        it('view.metronome', '메트로놈', undefined, { hint: 'M', checked: s.metronome.on }),
        it('view.foot.stomp', '발 스위치 모드: 스톰프', undefined, { checked: s.footMode === 'stomp' }),
        it('view.foot.scene', '발 스위치 모드: 장면', undefined, { checked: s.footMode === 'scene' }),
        it('view.foot.preset', '발 스위치 모드: 프리셋', undefined, { checked: s.footMode === 'preset' }),
        'sep',
        it('view.zoomIn', '크게', 'CmdOrCtrl+='),
        it('view.zoomOut', '작게', 'CmdOrCtrl+-'),
        it('view.zoomReset', '원래 크기', 'CmdOrCtrl+0'),
        'sep',
        it('view.fullscreen', '전체 화면', isMac ? 'Ctrl+Cmd+F' : 'F11'),
      ],
    },
    {
      type: 'submenu',
      id: 'rig',
      text: '리그',
      mnemonic: 'R',
      items: [
        it('rig.insert', '블록 넣기…', undefined, { hint: 'I' }),
        it('rig.replace', '장비 바꾸기…', undefined, { hint: 'R', enabled: !layer }),
        it('rig.practice', '악기 분리 · 채보 연습실…', undefined, { enabled: isTauri }),
        it('rig.match', '레퍼런스 톤 맞추기…', undefined, { enabled: isTauri && !p.layers }),
        it('rig.sound', '소리 고르기…', undefined, { enabled: !layer }),
        ...(T3K_KEY ? [it('rig.t3k', 'TONE3000에서 고르기…', undefined, { enabled: !s.ui.offline })] : []),
        'sep',
        it('rig.toggle', '켜기/끄기', undefined, { hint: 'B' }),
        it('rig.reset', '처음 값으로'),
        'sep',
        it('rig.prevBlock', '이전 블록', undefined, { hint: '←' }),
        it('rig.nextBlock', '다음 블록', undefined, { hint: '→' }),
        it('rig.prevPreset', '이전 프리셋', 'CmdOrCtrl+Up'),
        it('rig.nextPreset', '다음 프리셋', 'CmdOrCtrl+Down'),
        'sep',
        ...[1, 2, 3, 4, 5, 6].map((n) => it(`rig.scene.${n}`, `장면 ${n}`, undefined, { hint: `${isMac ? '⇧' : 'Shift+'}${n}`, checked: p.scene === n - 1 })),
        it('rig.tap', '탭 템포', undefined, { hint: 'T' }),
        'sep',
        it('rig.guitar', '기타', undefined, { checked: s.instrument === 'guitar' }),
        it('rig.bass', '베이스', undefined, { checked: s.instrument === 'bass' }),
        it('rig.keys', '건반', undefined, { checked: s.instrument === 'keys' }),
      ],
    },
  ]
  if (isMac)
    menus.push({
      type: 'submenu',
      id: 'window',
      text: '윈도우',
      mnemonic: 'W',
      items: [it('window.minimize', '최소화', 'CmdOrCtrl+M'), it('window.zoom', '확대/축소'), 'sep', it('file.capture', '내 장비 캡처', undefined, { enabled: false }), it('help.credits', '만든 사람들·라이선스'), 'sep', it('window.front', '모두 앞으로 가져오기')],
    })
  menus.push({
    type: 'submenu',
    id: 'help',
    text: '도움말',
    mnemonic: 'H',
    items: [
      ...(!isMac ? [it('app.update', '업데이트 확인…')] : []),
      it('help.help', 'RIG 도움말'),
      it('help.shortcuts', '단축키 목록', 'CmdOrCtrl+/'),
      it('help.firstRun', '처음 설정 다시 하기'),
      it('help.credits', '만든 사람들·라이선스'),
      ...(isMac ? [] : [it('app.about', 'RIG에 관하여')]),
      it('help.report', '문제 알리기…'),
    ],
  })
  return menus
}

export function nativeMenu(s: AppState): MenuNode[] {
  const nativeText = inText() || s.ui.sheet?.kind === 'referenceTone' || s.ui.sheet?.kind === 'practice'
  const conv = (x: Item | 'sep'): MenuNode => {
    if (x === 'sep') return { type: 'separator' }
    if (nativeText) {
      for (const item of ['cut', 'copy', 'paste', 'selectAll'] as const) {
        if (x.id === 'edit.' + item) return { type: 'predefined', item }
      }
    }
    return { type: 'item', id: x.id, text: x.text, accel: x.accel, enabled: x.enabled ?? true, checked: x.checked ?? null }
  }
  const app: MenuNode = {
    type: 'submenu',
    id: 'app',
    text: 'RIG',
    items: [
      { type: 'item', id: 'app.about', text: 'RIG에 관하여' },
      { type: 'item', id: 'app.update', text: '업데이트 확인…' },
      { type: 'separator' },
      { type: 'item', id: 'app.settings', text: '설정…', accel: 'CmdOrCtrl+,' },
      { type: 'separator' },
      { type: 'predefined', item: 'services' },
      { type: 'separator' },
      { type: 'predefined', item: 'hide' },
      { type: 'predefined', item: 'hideOthers' },
      { type: 'predefined', item: 'showAll' },
      { type: 'separator' },
      { type: 'predefined', item: 'quit' },
    ],
  }
  return [app, ...buildMenu(s).map((m): MenuNode => ({ type: 'submenu', id: m.id, text: m.text, items: m.items.map(conv) }))]
}

let lastRun = { id: '', at: 0, from: '' }

const inText = () => {
  const el = document.activeElement
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable
}

export function runAction(id: string, from: 'key' | 'menu' | 'ui' = 'ui') {
  const now = performance.now()
  if (lastRun.id === id && lastRun.from !== from && now - lastRun.at < 80) return
  lastRun = { id, at: now, from }
  if ((id === 'file.save' || id === 'file.saveAs') && document.activeElement instanceof HTMLInputElement &&
    document.activeElement.matches('.knob-entry, .preset-rename, .strip-name')) document.activeElement.blur()
  const s = getState()
  const p = currentPreset(s)
  const sel = selection(s, p)
  const block = findBlock(p, sel[0]) ?? p.amp
  const layer = findLayer(p, sel[0])
  const zone = slotOf(p, block.id)
  if (inText() && /^edit\.(undo|redo|cut|copy|paste|selectAll)$/.test(id)) {
    document.execCommand(id.slice(5) === 'selectAll' ? 'selectAll' : id.slice(5))
    return
  }
  const scene = id.match(/^rig\.scene\.(\d)$/)
  if (scene) return A.loadScene(Number(scene[1]) - 1)
  switch (id) {
    case 'file.new':
      return A.newPreset()
    case 'file.save':
      return A.savePreset()
    case 'file.saveAs':
      return setUi({ sheet: { kind: 'saveAs', factory: isFactory(s.cur) } })
    case 'file.revert':
      return A.revertPreset()
    case 'file.import':
      return void import('./files').then((m) => m.importPresetDialog())
    case 'file.export':
      return void import('./files').then((m) => m.exportPresetDialog())
    case 'file.loadGear':
      return void import('./files').then((m) => m.loadGearDialog())
    case 'edit.undo':
      return A.undo()
    case 'edit.redo':
      return A.redo()
    case 'edit.cut':
      return A.copyBlocks(undefined, true)
    case 'edit.copy':
      return A.copyBlocks()
    case 'edit.paste':
      if (isMac && isTauri && !s.ui.sheet) {
        return void call('reference_clipboard_url', { allowBlocks: true }).then(link => {
          const now = getState()
          if (now.cur !== s.cur || now.ui.sheet || inText()) return
          if (link) setUi({ sheet: { kind: 'referenceTone', link }, popover: null })
          else A.pasteBlocks()
        }).catch(() => A.toast('장비를 복사하거나 유튜브 영상 링크를 붙여넣어 주세요.'))
      }
      return A.pasteBlocks()
    case 'edit.pasteSettings':
      return A.pasteBlocks(undefined, true)
    case 'edit.duplicate':
      return A.duplicate()
    case 'edit.delete':
      return A.removeSelected()
    case 'edit.selectAll':
      return A.selectAll()
    case 'edit.find':
      return A.focusSearch()
    case 'view.sidebar':
      return s.ui.sidebar ? A.closeSidebar() : setUi({ sidebar: true })
    case 'view.presets':
      return A.showPresets()
    case 'view.gear':
      return A.focusSearch('gear')
    case 'view.tuner':
      return A.setTuner(!s.ui.tuner)
    case 'view.metronome':
      return A.setMetronome({ on: !s.metronome.on })
    case 'view.foot.stomp':
      return A.setFootMode('stomp')
    case 'view.foot.scene':
      return A.setFootMode('scene')
    case 'view.foot.preset':
      return A.setFootMode('preset')
    case 'view.zoomIn':
      return A.stepZoom(1)
    case 'view.zoomOut':
      return A.stepZoom(-1)
    case 'view.zoomReset':
      return A.stepZoom(0)
    case 'view.fullscreen':
      return void getCurrentWindow()
        .isFullscreen()
        .then((f) => getCurrentWindow().setFullscreen(!f))
        .catch(() => undefined)
    case 'rig.insert': {
      if (p.layers && zone !== 'post') return A.openSlot({ kind: 'insert', zone: 'post', at: layer ? 0 : p.post.length })
      const z = zone === 'pre' || zone === 'post' ? zone : zone === 'cab' ? 'post' : 'pre'
      const list = z === 'pre' ? p.pre : p.post
      const at = zone === z ? list.findIndex((b) => b.id === block.id) + 1 : z === 'post' ? 0 : list.length
      return A.openSlot({ kind: 'insert', zone: z, at })
    }
    case 'rig.replace':
      if (layer) return
      return A.openSlot({ kind: 'replace', id: block.id })
    case 'rig.practice':
      return setUi({ sheet: { kind: 'practice' } })
    case 'rig.match':
      if (p.layers) return
      return setUi({ sheet: { kind: 'referenceTone' } })
    case 'rig.sound':
      if (layer) return
      return setUi({ popover: 'sound' })
    case 'rig.t3k':
      return void import('./t3k').then((m) => m.pickFromT3k(block.id))
    case 'rig.toggle':
      return A.toggleBlocks()
    case 'rig.reset':
      return A.resetBlock()
    case 'rig.prevBlock':
      return A.stepBlock(-1)
    case 'rig.nextBlock':
      return A.stepBlock(1)
    case 'rig.prevPreset':
      return A.stepPreset(-1)
    case 'rig.nextPreset':
      return A.stepPreset(1)
    case 'rig.tap':
      return A.tapTempo()
    case 'rig.guitar':
      return A.setInstrument('guitar')
    case 'rig.bass':
      return A.setInstrument('bass')
    case 'rig.keys':
      return A.setInstrument('keys')
    case 'window.minimize':
      return void getCurrentWindow().minimize()
    case 'window.zoom':
      return void getCurrentWindow().toggleMaximize()
    case 'help.shortcuts':
      return setUi({ sheet: { kind: 'shortcuts' } })
    case 'help.firstRun':
      return setUi({ sheet: { kind: 'firstRun', step: 0 } })
    case 'help.credits':
      return void call('open_window', { kind: 'credits', tab: null })
    case 'help.help':
      return void import('@tauri-apps/plugin-opener').then((m) => m.openUrl('https://rig.3xhaust.dev/help')).catch(() => undefined)
    case 'help.report':
      return void import('@tauri-apps/plugin-opener').then((m) => m.openUrl('https://github.com/3x-haust/rig/issues/new')).catch(() => undefined)
    case 'app.about':
      return void call('open_window', { kind: 'about', tab: null })
    case 'app.settings':
      return setUi({ sheet: { kind: 'settings' }, popover: null })
    case 'app.update':
      return void checkUpdate(true)
    case 'app.quit':
      return void getCurrentWindow().close()
  }
}
