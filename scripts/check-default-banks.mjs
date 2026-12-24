import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  plugins: [{
    name: 'offline-banks', enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/bridge')) return '\0offline'
      if (id.endsWith('/platform')) return '\0platform'
    },
    load(id) {
      if (id === '\0platform') return 'export const isMac = true'
      if (id === '\0offline') return `export const call = async (cmd, { name, json }) => {
        if (cmd === 'store_save') { globalThis.library[name] = JSON.parse(json); return }
        if (cmd !== 'store_load') throw Error(cmd)
        return JSON.stringify(globalThis.library[name])
      }`
    },
  }],
})
try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const { factoryPresets, factoryAt } = await load('model/factory')
  const { factoryKey, USER_SLOTS } = await load('model/types')
  const { loadAll, finishSaving } = await load('app/persist')
  const { presetRows } = await load('app/presets')
  const { currentPreset, getState, setState, setUi } = await load('app/store')
  const factory = await factoryPresets()
  globalThis.library = {}
  await loadAll(factory)
  assert.equal(currentPreset(getState()), factory[0])
  assert.equal(getState().metronome.bpm, factory[0].tempo)
  assert.equal(getState().user.filter(Boolean).length, 0)
  const rows = () => presetRows(getState())
  const keys = () => rows().map(r => r.key)
  assert.deepEqual(keys(), factory.slice(0, 6).map((_, i) => factoryKey(i)))
  assert.equal(getState().footMode, 'stomp')
  assert.equal(getState().ui.presetFilter, 'factory')
  setUi({ presetSearch: '딜레이' })
  assert.deepEqual(keys(), [factoryKey(1)])
  setUi({ presetSearch: 'ㅁㅇㅋㄹ' })
  assert.deepEqual(keys(), [factoryKey(0)])
  setUi({ presetSearch: 'glass-clean' })
  assert.deepEqual(keys(), [factoryKey(0)])
  setUi({ presetSearch: 'boss-dd8' })
  assert.ok(rows().length > 0 && !keys().includes(factoryKey(0)))
  setUi({ presetSearch: '', presetFilter: 'mine' })
  assert.deepEqual(keys(), [])
  const old = { ...factoryAt(11), id: 'u11' }
  const custom = { ...factoryAt(8), id: 'personal', name: 'My tone', volume: -3 }
  globalThis.library = {
    presets: { slots: { 11:old, 8:custom } },
    edits: { edits: { 'u:8': { ...custom, volume: -5 }, 'f:3': { ...factoryAt(3), volume: 2 } } },
    session: { cur:'u:11', instrument:'bass', ui:{presetFilter:'all'} },
  }
  await loadAll(factory)
  assert.equal(currentPreset(getState()), factory[6])
  // A library with saved presets opens on that list.
  assert.equal(getState().ui.presetFilter, 'mine')
  assert.equal(getState().ui.sidebar, true)
  assert.equal(getState().ui.sideTab, 'presets')
  assert.equal(getState().edits['f:3'].volume, 2)
  assert.equal(getState().edits['u:8'].volume, -5)
  assert.equal(getState().user[8].volume, -3)
  assert.equal(getState().user[11].name, old.name)
  globalThis.library.session.cur = 'u:8'
  await loadAll(factory)
  assert.equal(currentPreset(getState()).volume, -5)
  globalThis.library.session = {factoryVersion:2, cur:factoryKey(10), instrument:'bass'}
  await loadAll(factory)
  assert.equal(currentPreset(getState()),factory[10])
  const a = await load('app/actions')
  const { firstEmptySlot, newPreset, duplicatePreset } = a
  const slots = Array(USER_SLOTS).fill(custom)
  slots[7] = null
  slots[14] = null
  setState({ user: slots, edits: { 'u:7': old } })
  assert.equal(firstEmptySlot(), 14)
  const full = slots.with(14, old)
  setState({ user: full })
  assert.equal(firstEmptySlot(), -1)
  globalThis.window = { setTimeout: () => 0 }
  const before = getState().cur
  newPreset()
  duplicatePreset(before)
  assert.equal(getState().cur, before)
  assert.equal(getState().user, full)
  assert.equal(getState().user.at(-1), custom)
  a.savePreset()
  assert.equal(getState().user, full)
  assert.equal(getState().ui.sheet.kind, 'saveAs')
  setUi({ sheet: null })

  // A factory save is one action. Undo/redo stays with the new copy.
  globalThis.document = { getElementById: () => null }
  globalThis.library = {}
  await loadAll(factory)
  const original = currentPreset(getState())
  const originalKey = getState().cur
  const name = original.name
  const pedal = original.pre[0]
  a.toggleBlocks([pedal.id])
  a.savePreset()
  assert.equal(getState().cur, 'u:0')
  assert.equal(getState().ui.sheet, null)
  assert.equal(getState().user[0].name, name)
  assert.equal(getState().user[0].pre[0].on, !pedal.on)
  assert.equal(getState().edits[originalKey], undefined)
  assert.equal(getState().ui.presetFilter, 'mine')
  assert.deepEqual(keys(), ['u:0'])
  const copied = currentPreset(getState())
  a.undo()
  assert.equal(currentPreset(getState()).pre[0].on, pedal.on)
  assert.equal(currentPreset(getState()).id, copied.id)
  a.redo()
  assert.deepEqual(currentPreset(getState()), copied)
  assert.ok(!getState().edits['u:0'])
  a.savePreset()
  assert.equal(getState().user.filter(Boolean).length, 1)
  await a.loadPreset(originalKey)
  assert.equal(currentPreset(getState()), original)
  a.savePreset()
  assert.equal(getState().user[1].name, name + ' 2')
  a.renamePreset('u:0', '작은 무대')
  a.toggleFavPreset('u:0')
  assert.equal(getState().cur, 'u:1')
  assert.equal(currentPreset(getState()).name, name + ' 2')
  setUi({ presetFilter: 'fav' })
  assert.deepEqual(keys(), ['u:0'])
  a.movePreset('u:0', 1)
  assert.equal(getState().cur, 'u:0')
  assert.deepEqual(keys(), ['u:1'])
  assert.equal(rows()[0].title, '작은 무대')
  setUi({ sideWidth: 304, sidebar: false, floor: true })
  const { persist } = await load('app/persist')
  persist('session')
  await finishSaving()
  await loadAll(factory)
  assert.equal(getState().ui.sidebar, false)
  assert.equal(getState().ui.sideWidth, 304)
  assert.equal(getState().ui.floor, true)
  assert.deepEqual(keys(), ['u:1'])
  assert.equal(rows()[0].title, '작은 무대')
  await a.loadPreset('u:1')
  a.deletePreset('u:1')
  assert.ok(!getState().favPresets.includes('u:1'))
  assert.equal(getState().cur, originalKey)
  assert.equal(getState().ui.presetFilter, 'mine')
  assert.equal(firstEmptySlot(), 1)
  await finishSaving()
  console.log('Instrument lists, Korean search, migration, quick save, undo, favorites, reorder, restore and full storage passed.')
} finally {
  await server.close()
}
