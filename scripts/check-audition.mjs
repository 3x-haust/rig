import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  plugins: [{
    name: 'audition-offline',
    enforce: 'pre',
    resolveId(id) {
      if (id === './persist') return '\0persistence'
      if (id.endsWith('/bridge')) return '\0bridge'
      if (id.endsWith('/platform')) return '\0platform'
    },
    load(id) {
      if (id === '\0persistence') return 'export const persist = () => {}'
      if (id === '\0bridge') return 'export const call = () => { throw Error("Unexpected IPC") }'
      if (id === '\0platform') return 'export const isMac = true'
    },
  }],
})

try {
  const load = (name) => server.ssrLoadModule('/src/' + name + '.ts')
  const { ensureGear } = await load('gear/catalog')
  const { blankPreset, makeBlock } = await load('model/ops')
  const { setState, getState, currentPreset, selection } = await load('app/store')
  const { historyLabels, undo, redo } = await load('app/edit')
  const actions = await load('app/actions')
  await ensureGear(['amp:fender-65-deluxe-reverb', 'cab:two-rock-212', 'ibanez-ts9', 'boss-bd2'])
  const base = blankPreset('guitar')
  const original = makeBlock('boss-bd2')
  base.pre = [original]
  base.stomps[0] = [original.id]
  setState({ user: [base], sel: { 'u:0': [original.id] } })
  const current = () => currentPreset(getState())
  const insert = { kind: 'insert', zone: 'post', at: 0 }
  actions.openSlot(insert)
  actions.startAudition(insert, 'ibanez-ts9')
  actions.setParam(current().post[0].id, 'drive', 6)
  assert.equal(current().post[0].values.drive, 6)
  assert.deepEqual(getState().edits, {})
  assert.equal(historyLabels().undo, null)
  actions.closeSidebar()
  assert.equal(current(), base)
  assert.deepEqual(selection(getState()), [original.id])
  assert.equal(getState().ui.slot, null)

  actions.openSlot(insert)
  actions.startAudition(insert, 'boss-bd2')
  actions.startAudition(insert, 'ibanez-ts9')
  const id = current().post[0].id
  actions.setParam(id, 'drive', 8)
  actions.confirmAudition()
  assert.equal(current().post.length, 1)
  assert.equal(current().post[0].values.drive, 8)
  assert.deepEqual(current().stomps.slice(0, 2), [[original.id], [id]])
  assert.equal(getState().ui.audition, null)
  const applied = current()
  undo()
  assert.deepEqual(current(), base)
  redo()
  assert.deepEqual(current(), applied)

  const replace = { kind: 'replace', id: original.id }
  actions.openSlot(replace)
  actions.startAudition(replace, 'ibanez-ts9')
  assert.equal(current().pre[0].gear, 'ibanez-ts9')
  actions.showPresets()
  assert.deepEqual(current(), applied)
  assert.equal(getState().ui.sideTab, 'presets')
  console.log('Audition cancel, apply, selection, undo and redo preserve the correct pedal settings and footswitches.')
} finally {
  await server.close()
}
