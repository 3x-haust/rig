import { open, save } from '@tauri-apps/plugin-dialog'
import { call } from '../engine/bridge'
import type { ImportedFile } from '../engine/contract'
import { BOX_AMP, BOX_PEDAL } from '../gear/model'
import { normalizePreset } from '../model/ops'
import { migrateWebPatch } from '../model/migrate'
import type { Preset, SoundRef, Zone } from '../model/types'
import { findBlock, presetNo } from '../model/types'
import { persist } from './persist'
import { currentPreset, getState, setState, setUi, displayName } from './store'
import { firstEmptySlot, insertGear, loadPreset, replaceBlock, select, setSound, toast } from './actions'
import { resetHistory } from './edit'
import { isTauri } from '../platform'

const FORMAT: Record<string, string> = { nam: 'NAM', aidax: 'AIDA-X', proteus: 'Proteus' }

export function soundFromFile(f: ImportedFile): SoundRef | null {
  if (f.kind === 'nam' || f.kind === 'aidax' || f.kind === 'proteus') return { type: 'file', id: f.id, name: f.name.replace(/\.(nam|json|aidax)$/i, ''), format: FORMAT[f.kind], path: f.path }
  return null
}

export async function importPresetText(text: string, target?: number) {
  const j = JSON.parse(text) as { kind?: string; preset?: Preset; patches?: unknown[] } & Record<string, unknown>
  let p: Preset | null = null
  if (j.kind === 'rig-preset' && j.preset) p = normalizePreset(j.preset)
  else if ('amp' in j && 'pre' in j && 'loop' in j) p = await migrateWebPatch(j as never)
  if (!p) throw new Error('RIG 프리셋 파일이 아니에요')
  const slot = target ?? firstEmptySlot()
  const s = getState()
  if (slot < 0 || slot >= s.user.length) throw new Error('내 프리셋에 빈칸이 없어요')
  const user = [...s.user]
  user[slot] = p
  resetHistory('u:' + slot)
  setState({ user })
  persist('presets', true)
  setUi({ sidebar: true, sideTab: 'presets', presetSearch: '', presetFilter: 'mine' })
  await loadPreset('u:' + slot)
  toast(`${presetNo(`u:${slot}`)}에 가져왔어요 · ${displayName(p)}`)
}

export async function importPresetDialog() {
  if (!isTauri) return
  const path = await open({ multiple: false, filters: [{ name: 'RIG 프리셋', extensions: ['rigpreset', 'json'] }] })
  if (!path) return
  try {
    await importPresetText(await call('file_read_text', { path: String(path) }))
  } catch (e) {
    toast(String((e as Error).message ?? e))
  }
}

export function presetFileText(p = currentPreset(getState())) {
  return JSON.stringify({ kind: 'rig-preset', version: 1, preset: p }, null, 2)
}

export async function exportPresetDialog(p = currentPreset(getState())) {
  if (!isTauri) return
  const path = await save({ defaultPath: `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.rigpreset`, filters: [{ name: 'RIG 프리셋', extensions: ['rigpreset'] }] })
  if (!path) return
  await call('file_write_text', { path, text: presetFileText(p) })
  toast('내보냈어요')
}

export async function loadGearDialog() {
  if (!isTauri) return
  const paths = await open({ multiple: true, filters: [{ name: '캡처·IR', extensions: ['nam', 'json', 'aidax', 'wav'] }] })
  if (!paths) return
  await dropFiles((Array.isArray(paths) ? paths : [paths]).map(String), { kind: 'side' })
}

export type DropTarget = { kind: 'block'; id: string } | { kind: 'gap'; zone: Zone; at: number } | { kind: 'side' } | null

export async function dropFiles(paths: string[], target: DropTarget) {
  const key = getState().cur
  if (paths.length === 1 && /\.(mp3|flac|ogg|m4a|mp4)$/i.test(paths[0])) {
    setUi({ sheet: { kind: 'referenceTone', file: paths[0] }, popover: null })
    return
  }
  let offset = 0
  for (const path of paths) {
    const ext = path.split('.').pop()?.toLowerCase() ?? ''
    if (ext === 'txp') {
      toast('읽을 수 없는 파일이에요 (.txp는 잠긴 형식이라 못 열어요)')
      continue
    }
    if (ext === 'rigpreset') {
      try {
        await importPresetText(await call('file_read_text', { path }))
      } catch (e) {
        toast(String((e as Error).message ?? e))
      }
      continue
    }
    if (!['nam', 'json', 'aidax', 'wav'].includes(ext)) {
      toast('읽을 수 없는 파일이에요')
      continue
    }
    let f: ImportedFile | null
    try {
      const now = currentPreset(getState())
      const cab = !now.layers && target?.kind === 'block' && target.id === now.cab.id
      const skipAudio = ext === 'wav' && paths.length === 1 && !cab && target?.kind !== 'side'
      f = await call('library_import', { path, skipAudio })
      if (!f) {
        if (getState().cur === key && !now.layers) setUi({ sheet: { kind: 'referenceTone', file: path }, popover: null })
        return
      }
    } catch (e) {
      toast(`가져오지 못했어요 · ${String(e)}`)
      continue
    }
    if (f.kind === 'preset' && ext === 'json') {
      try {
        await importPresetText(await call('file_read_text', { path: f.path }))
      } catch {
        toast('읽을 수 없는 파일이에요')
      }
      continue
    }
    if (getState().cur !== key) return
    const p = currentPreset(getState())
    if (f.kind === 'ir' || f.kind === 'audio') {
      if (p.layers) {
        toast('IR은 기타·베이스 프리셋의 캐비닛에 넣을 수 있어요')
        continue
      }
      setSound(p.cab.id, undefined, `file:${f.path}|${f.name.replace(/\.wav$/i, '')}`)
      toast(`캐비닛 IR을 ${f.name}로 바꿨어요`)
      continue
    }
    const sound = soundFromFile(f)
    if (!sound) {
      toast('읽을 수 없는 파일이에요')
      continue
    }
    if (target?.kind === 'block') {
      const b = findBlock(p, target.id)
      if (b === p.cab) {
        toast('캐비닛에는 WAV 형식의 IR을 놓아 주세요')
      } else if (b) {
        setSound(b.id, sound)
        select(b.id)
      }
      continue
    }
    if (target?.kind === 'gap') {
      insertGear(BOX_PEDAL, target.zone, target.at + offset++, sound)
      continue
    }
    if (p.layers) {
      insertGear(BOX_PEDAL, 'post', p.post.length, sound)
      continue
    }
    setUi({ sheet: { kind: 'dropWhere', paths: [f.path] } })
    pendingDrop = sound
  }
}

let pendingDrop: SoundRef | null = null

export function placeDrop(where: 'amp' | 'pre' | 'post') {
  const sound = pendingDrop
  pendingDrop = null
  setUi({ sheet: null })
  if (!sound) return
  const p = currentPreset(getState())
  if (where === 'amp') replaceBlock(p.amp.id, BOX_AMP, sound)
  else insertGear(BOX_PEDAL, where, where === 'pre' ? p.pre.length : 0, sound)
}
