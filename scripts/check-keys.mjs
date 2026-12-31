import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  plugins: [{
    name: 'offline-keys', enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/bridge')) return '\0offline'
      if (id.endsWith('/platform')) return '\0platform'
    },
    load(id) {
      if (id === '\0platform') return 'export const isMac = true, isTauri = false, isWin = false'
      if (id === '\0offline') return `export const call = async (cmd, a = {}) => {
        globalThis.calls.push([cmd, a])
        if (cmd === 'store_save') globalThis.library[a.name] = JSON.parse(a.json)
        if (cmd === 'store_load') return JSON.stringify(globalThis.library[a.name])
        return []
      }
      export const onMidi = (f) => { globalThis.midi = f; return Promise.resolve(() => {}) }
      export const onEngineEvent = () => Promise.resolve(() => {})`
    },
  }],
})
globalThis.calls = []
globalThis.library = {}
globalThis.window = Object.assign(new EventTarget(), { setTimeout: () => 0 })
globalThis.document = { getElementById: () => null, activeElement: null }
globalThis.requestAnimationFrame = (f) => f()
const plain = (x) => JSON.parse(JSON.stringify(x))
try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const { factoryPresets } = await load('model/factory')
  const T = await load('model/types')
  const { normalizePreset } = await load('model/ops')
  const { loadAll, finishSaving } = await load('app/persist')
  const { presetRows } = await load('app/presets')
  const { currentPreset, getState, selection, setUi } = await load('app/store')
  const { resolveChain } = await load('engine/resolve')
  const { INSTRUMENT } = await load('keys/instruments')
  const A = await load('app/actions')
  const K = await load('app/keyboard')
  const factory = await factoryPresets()
  await loadAll(factory)
  const now = () => currentPreset(getState())
  const layers = () => now().layers

  const keys = factory.filter(p => p.instrument === 'keys')
  assert.equal(keys.length, T.STOCK.keys.count)
  assert.equal(new Set(keys.map(p => p.name)).size, keys.length)
  for (const p of keys) {
    const r = resolveChain(p, 0, 0, {})
    assert.deepEqual([r.pending, r.failed], [[], {}], p.name)
    assert.equal(r.spec.amp, null)
    assert.equal(r.spec.post.length, 0, 'stock keyboard presets use no pedals')
    for (const [i, l] of r.spec.keys.layers.entries()) {
      const { params } = INSTRUMENT[l.instrument]
      assert.equal(l.params.length, params.length)
      l.params.forEach((v, n) => assert.ok(v >= params[n].min && v <= params[n].max, `${p.name} ${params[n].id} ${v}`))
      for (const id of Object.keys(p.layers[i].values)) assert.ok(params.some(d => d.id === id), `${p.name} has no ${id}`)
    }
    assert.deepEqual(plain(normalizePreset(plain(p))), plain(p), p.name + ' survives saving')
  }

  A.setInstrument('keys')
  await new Promise(r => setTimeout(r, 20))
  assert.equal(now().name, 'GRAND PIANO')
  assert.equal(T.presetNo(getState().cur), 'K01')
  setUi({ presetFilter: 'factory' })
  assert.equal(presetRows(getState()).length, 18)
  setUi({ presetSearch: '오르간' })
  assert.equal(presetRows(getState()).length, 3)
  setUi({ presetSearch: '' })

  const first = layers()[0].id
  assert.deepEqual(selection(getState()), [first])
  A.addLayer('synth')
  const synth = layers()[1].id
  assert.deepEqual(selection(getState()), [synth])
  A.setLayer(synth, { hi: 59 }, 'range')
  A.setLayerParam(synth, 'cutoff', 3)
  assert.equal(resolveChain(now(), 0, 0, {}).spec.keys.layers[1].params[9], 3)
  A.duplicate()
  assert.equal(layers().length, 3)
  assert.equal(layers()[2].hi, 59)
  A.addLayer('organ')
  A.addLayer('organ')
  assert.equal(layers().length, T.MAX_LAYERS)
  A.changeLayer(layers()[3].id, 'epiano')
  assert.equal(layers()[3].kind, 'epiano')
  A.removeSelected()
  assert.equal(layers().length, 3)
  A.undo()
  assert.equal(layers().length, 4)
  A.toggleBlocks([synth])
  assert.equal(layers()[1].on, false)
  A.insertGear('boss-rv6', 'post', 0)
  assert.equal(now().post.length, 1)

  A.newPreset()
  assert.equal(now().instrument, 'keys')
  A.removeSelected()
  assert.equal(layers().length, 1, 'the last instrument stays')
  A.savePreset()
  await finishSaving()
  const saved = now()
  await loadAll(factory)
  assert.deepEqual(plain(now()), plain(saved))
  assert.equal(getState().instrument, 'keys')

  const key = (code, more = {}) => ({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, ...more })
  const played = () => globalThis.calls.filter(c => c[0] === 'engine_key').map(c => c[1].cmd)
  K.installKeyboard()
  assert.ok(K.typeNote(key('KeyA')))
  assert.ok(K.typeNote(key('KeyA', { repeat: true })))
  assert.ok(K.typeNote(key('KeyX')))
  window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyA' }))
  assert.deepEqual(played().map(c => [c.op, c.key]), [['on', 60], ['off', 60]], 'an octave change must not leave a note hanging')
  assert.equal(K.typeNote(key('KeyB')), false)
  assert.equal(K.typeNote(key('KeyS', { metaKey: true })), false)
  K.typeNote(key('KeyA'))
  window.dispatchEvent(new Event('blur'))
  assert.deepEqual(played().at(-1), { op: 'off', key: 72 })

  K.learn('piano:tone')
  globalThis.midi({ type: 'control', cc: 21, value: 64 })
  assert.equal(getState().ui.learning, null)
  globalThis.midi({ type: 'control', cc: 21, value: 127 })
  assert.equal(layers()[0].values.tone, 10)
  K.unlink('piano:tone')
  globalThis.midi({ type: 'control', cc: 21, value: 0 })
  assert.equal(layers()[0].values.tone, 10)
  A.setInstrument('guitar')
  await new Promise(r => setTimeout(r, 20))
  assert.equal(now().layers, undefined)
  assert.equal(K.typeNote(key('KeyA')), false)
  console.log('Keyboard presets, layers, saving, typing and MIDI links passed.')
} finally {
  await server.close()
}
