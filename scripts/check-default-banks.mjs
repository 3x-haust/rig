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
      if (id === '\0offline') return 'export const call = async (cmd, {name}) => { if (cmd !== "store_load") throw Error(cmd); return JSON.stringify(globalThis.library[name]) }'
    },
  }],
})
try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const { factoryPresets, factoryAt } = await load('model/factory')
  const { factoryKey, USER_SLOTS } = await load('model/types')
  const { loadAll } = await load('app/persist')
  const { currentPreset, getState, setState } = await load('app/store')
  const factory = await factoryPresets()
  globalThis.library = {}
  await loadAll(factory)
  assert.equal(currentPreset(getState()), factory[0])
  assert.equal(getState().metronome.bpm, factory[0].tempo)
  assert.equal(getState().user.filter(Boolean).length, 0)
  const old = { ...factoryAt(11), id: 'u11' }
  const custom = { ...factoryAt(8), id: 'personal', name: 'My tone', volume: -3 }
  globalThis.library = {
    presets: { slots: { 11:old, 8:custom } },
    edits: { edits: { 'u:8': { ...custom, volume: -5 }, 'f:3': { ...factoryAt(3), volume: 2 } } },
    session: { cur:'u:11', instrument:'bass', ui:{presetFilter:'all'} },
  }
  await loadAll(factory)
  assert.equal(currentPreset(getState()), factory[6])
  assert.equal(getState().ui.presetFilter, 'factory')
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
  const { firstEmptySlot, newPreset, duplicatePreset } = await load('app/actions')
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
  delete globalThis.window
  console.log('Default banks, first launch, user presets, edits, session restore and full storage passed.')
} finally {
  await server.close()
}
