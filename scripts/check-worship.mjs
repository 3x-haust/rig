import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  plugins: [{
    name: 'worship-offline',
    enforce: 'pre',
    resolveId(id) {
      if (id === './persist') return '\0persistence'
      if (id.endsWith('/bridge')) return '\0bridge'
      if (id.endsWith('/platform')) return '\0platform'
    },
    load(id) {
      if (id === '\0persistence') return 'export const persist = () => {}'
      if (id === '\0bridge') return 'export const call = async cmd => { if(cmd !== "engine_metronome") throw Error(cmd) }'
      if (id === '\0platform') return 'export const isMac = true'
    },
  }],
})

try {
  const load = (name) => server.ssrLoadModule('/src/' + name + '.ts')
  globalThis.document = { getElementById: () => null }
  globalThis.window = { setTimeout: () => 0 }
  globalThis.requestAnimationFrame = () => 0
  const { currentPreset, getState, setState, setUi } = await load('app/store')
  const { factoryPresets } = await load('model/factory')
  const { onPresetCopy } = await load('app/edit')
  const { toneSession, chooseTone, validSession, copyToneSession } = await load('app/toneMatch')
  const { loadPreset, loadScene, setParam, setTempo, cycleDelay, undo, savePreset } = await load('app/actions')
  const { factoryKey, presetNo } = await load('model/types')
  const factory = (await factoryPresets()).filter(p => p.instrument !== 'keys')
  assert.equal(factory.length, 12)
  assert.equal(new Set(factory.map(p=>p.name)).size, 12)
  assert.equal(new Set(factory.map(p=>JSON.stringify(p.post.at(-1).values))).size, 12)
  for (const [i,p] of factory.entries()) {
    const eq=p.post.at(-1)
    assert.equal(eq.caption,'MAIN EQ')
    assert.equal(eq.on,true)
    assert.equal(eq.gear, i<6 ? 'boss-ge7' : 'boss-geb7')
    assert.equal(Object.keys(eq.values).filter(k=>k.startsWith('band_')).length,7)
    assert(p.scenes.every(s=>s[eq.id]))
    assert.equal(presetNo(factoryKey(i)),(i<6?'G0':'B0')+(1+i%6))
  }
  const group = factory.filter(p => p.id.startsWith('worship-'))
  assert.equal(group.length, 6)
  const current = () => currentPreset(getState())
  const delay = () => current().post.find(b => b.gear === 'boss-dd8')
  const milliseconds = () => Math.round(2500 ** (delay().values.time / 10))
  for (const p of group) {
    await loadPreset(factoryKey(factory.indexOf(p)))
    assert.equal(getState().metronome.bpm, p.tempo)
    assert.equal(milliseconds(), Math.round(60000 * delay().beat / p.tempo))
    assert.equal(new Set(p.scenes.map(s => JSON.stringify(s))).size, 6)
    const original = structuredClone(p)
    for (const i of [0, 1, 2, 3, 4, 5]) {
      loadScene(i)
      for (const b of [...current().pre, ...current().post]) assert.equal(b.on, p.scenes[i][b.id])
    }
    setTempo(100)
    assert.equal(milliseconds(), delay().beat * 600)
    cycleDelay(delay().id)
    assert.equal(milliseconds(), delay().beat * 600)
    assert(delay().on)
    setParam(delay().id, 'time', 3.2)
    setTempo(85)
    assert.equal(delay().values.time, 3.2)
    assert.deepEqual(p, original)
    undo()
    assert.equal(current().tempo, 100)
    assert.equal(getState().metronome.bpm, 100)
  }
  const bass = factory.filter(p => p.id.startsWith('bass-worship-'))
  assert.equal(bass.length, 6)
  for (const [i, p] of bass.entries()) {
    await loadPreset(factoryKey(factory.indexOf(p)))
    assert.equal(getState().instrument, 'bass')
    assert.equal(p.tempo, group[i].tempo)
    assert.equal(getState().metronome.bpm, p.tempo)
    assert.equal(new Set(p.scenes.map(s => JSON.stringify(s))).size, 6)
    assert.equal(new Set([...p.pre,...p.post].map(b => b.id)).size, 7)
    for (let j = 0; j < 6; j++) {
      loadScene(j)
      for (const b of [...current().pre, ...current().post]) assert.equal(b.on, p.scenes[j][b.id])
      assert.equal(current().pre[1].on, i === 3 || i === 4)
    }
  }
  const { pressFoot, stepPreset, setInstrument } = await load('app/actions')
  const tick = () => new Promise(r => setTimeout(r, 0))
  setState({ footMode: 'preset', edits: {} })
  pressFoot(2)
  await tick()
  assert.equal(current(),bass[2])
  setInstrument('guitar')
  await tick()
  assert.equal(current(),group[2])
  await loadPreset(factoryKey(5))
  stepPreset(1)
  await tick()
  assert.equal(current(),group[0])
  setState({ cur: 'u:0', user: [group[0]], edits: {} })
  const source = current()
  setUi({ sheet: { kind: 'referenceTone' } })
  const session = toneSession()
  const one = { rig: group[3], pedalIds: [group[3].pre[0].id] }
  const two = { rig: group[4], pedalIds: [] }
  session.results = [one, two]
  assert(chooseTone(session, one))
  assert.equal(current(), one.rig)
  assert(chooseTone(session, two))
  setUi({ sheet: null })
  assert.equal(current(), two.rig)
  undo()
  assert.equal(current(), source)
  assert(chooseTone(session, two))
  assert(chooseTone(session))
  assert.equal(current(), source)
  assert.deepEqual(getState().edits, {})
  setState({ user: [group[1]] })
  assert(!validSession(session, current(), 'u:0'))
  assert(!chooseTone(session, one))
  assert.equal(current(), group[1])
  assert(!validSession(session, source, 'u:1'))
  setState({ cur: factoryKey(0), user: [null, null], edits: {} })
  const comparison = { ...toneSession(), results: [one, two] }
  assert(chooseTone(comparison, two))
  let savedSession
  const stop = onPresetCopy(event => {
    savedSession = copyToneSession(comparison, event)
    assert.equal(copyToneSession(session, event), null)
  })
  savePreset()
  stop()
  const saved = current()
  assert.equal(savedSession.key, 'u:0')
  assert.equal(savedSession.results[1].rig, saved)
  assert(!chooseTone(comparison, one))
  assert(chooseTone(savedSession, savedSession.results[0]))
  assert.equal(current().id, saved.id)
  assert.equal(current().name, saved.name)
  undo()
  assert.equal(current(), saved)
  assert(chooseTone(savedSession))
  assert.equal(current().id, saved.id)
  assert.deepEqual(current().pre, group[0].pre)
  console.log('All worship scenes, tempo divisions, manual override, direct A/B sound changes and stale results passed.')
} finally {
  await server.close()
}
