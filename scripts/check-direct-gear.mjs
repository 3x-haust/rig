import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  plugins: [{
    name: 'direct-gear-offline',
    enforce: 'pre',
    resolveId(id) {
      if (id === './persist') return '\0persistence'
      if (id.endsWith('/bridge')) return '\0bridge'
      if (id.endsWith('/platform')) return '\0platform'
    },
    load(id) {
      if (id === '\0persistence') return 'export const persist = () => {}'
      if (id === '\0bridge') return 'export const call = (cmd, args) => globalThis.mockCall(cmd, args)'
      if (id === '\0platform') return 'export const isMac = true, isTauri = false'
    },
  }],
})

try {
  globalThis.document = { getElementById: () => null }
  globalThis.window = { setTimeout: () => 0 }
  const load = (name) => server.ssrLoadModule('/src/' + name + '.ts')
  const { ensureGear } = await load('gear/catalog')
  const { blankPreset, makeBlock } = await load('model/ops')
  const { setState, getState, currentPreset, playingPreset, selection } = await load('app/store')
  const { historyLabels, undo, redo } = await load('app/edit')
  const actions = await load('app/actions')
  const { dropFiles } = await load('app/files')
  await ensureGear(['amp:fender-65-deluxe-reverb', 'cab:two-rock-212', 'ibanez-ts9', 'boss-bd2'])
  const base = blankPreset('guitar')
  const original = makeBlock('boss-bd2')
  base.pre = [original]
  base.stomps[0] = [original.id]
  setState({ user: [base], sel: { 'u:0': [original.id] } })
  const current = () => currentPreset(getState())
  const insert = { kind: 'insert', zone: 'post', at: 0 }
  actions.openSlot(insert)
  const added = actions.placeGear('ibanez-ts9', insert)
  const id = added.id
  assert.equal(current().post.length, 1)
  assert.equal(current().post[0].gear, 'ibanez-ts9')
  assert.deepEqual(selection(getState()), [id])
  assert.deepEqual(current().stomps.slice(0, 2), [[original.id], [id]])
  assert.ok(historyLabels().undo)
  actions.finishSlot()
  assert.equal(getState().ui.sideTab, 'presets')
  actions.openSlot(null)
  actions.openSlot(insert)
  actions.finishSlot()
  assert.equal(getState().ui.sideTab, 'gear')
  actions.closeSidebar()
  actions.openSlot(insert)
  actions.finishSlot()
  assert.equal(getState().ui.sidebar, false)
  assert.equal(getState().ui.slot, null)
  const applied = current()
  undo()
  assert.deepEqual(current(), base)
  redo()
  assert.deepEqual(current(), applied)

  const drag = actions.newGesture()
  actions.setParam(id, 'drive', 6, drag)
  actions.setParam(id, 'drive', 8, drag)
  assert.equal(current().post[0].values.drive, 8)
  undo()
  assert.deepEqual(current(), applied)

  const replace = { kind: 'replace', id: original.id }
  actions.openSlot(replace)
  actions.placeGear('ibanez-ts9', replace)
  actions.showPresets()
  assert.equal(current().pre[0].gear, 'ibanez-ts9')
  assert.equal(current().pre[0].id, original.id)
  assert.deepEqual(current().stomps, applied.stomps)
  assert.equal(getState().ui.sideTab, 'presets')
  assert.deepEqual(selection(getState()), [original.id])
  undo()
  assert.deepEqual(current(), applied)

  actions.moveTo(id, 'pre', 0)
  assert.deepEqual(current().pre.map(b => b.id), [id, original.id])
  assert.deepEqual(current().stomps, applied.stomps)
  const moved = current()
  actions.moveTo(id, 'pre', 1)
  assert.equal(current(), moved)
  actions.moveTo(id, 'post', 0, true)
  const copy = current().post[0]
  assert.notEqual(copy.id, id)
  assert.equal(copy.gear, 'ibanez-ts9')
  assert.deepEqual(current().stomps[2], [copy.id])
  undo()
  assert.deepEqual(current(), moved)
  undo()
  assert.deepEqual(current(), applied)
  actions.placeGear('cab:two-rock-212', replace)
  assert.equal(current(), applied)

  const buffer = new Map()
  const clipboard = {
    clipboardData: { setData: (k, v) => buffer.set(k, v), getData: k => buffer.get(k) },
    preventDefault() {},
  }
  actions.select(id)
  actions.copyBlocks(clipboard)
  actions.select(original.id)
  actions.pasteBlocks(clipboard)
  assert.equal(current().pre[1].gear, 'ibanez-ts9')
  assert.notEqual(current().pre[1].id, id)
  assert.deepEqual(current().stomps[2], [current().pre[1].id])
  undo()
  assert.deepEqual(current(), applied)

  const other = { ...base, name: 'OTHER' }
  setState({ user: [base, other], edits: { 'u:0': applied, 'u:1': { ...other, volume: 1 } } })
  actions.revertPreset('u:1')
  assert.equal(current(), applied)
  assert.equal(getState().edits['u:1'], undefined)
  setState({ cur: 'u:1' })
  undo()
  assert.equal(current().volume, 1)
  assert.equal(current().name, 'OTHER')
  actions.movePreset('u:1', 0)
  assert.equal(getState().cur, 'u:0')
  assert.equal(current().name, 'OTHER')
  redo()
  assert.equal(current().volume, other.volume)
  undo()
  assert.equal(current().volume, 1)
  actions.movePreset('u:0', 1)
  assert.equal(getState().cur, 'u:1')
  setState({ cur: 'u:0' })
  assert.deepEqual(current(), applied)

  const held = structuredClone(applied)
  held.pre[0].on = false
  held.momentary[0] = true
  setState({ edits: { 'u:0': held }, footMode: 'stomp' })
  const history = historyLabels()
  const release = actions.pressFoot(0)
  assert.ok(playingPreset(getState()).pre[0].on)
  assert.equal(current().pre[0].on, false)
  assert.equal(actions.pressFoot(0), undefined)
  release()
  assert.equal(playingPreset(getState()), held)
  assert.deepEqual(historyLabels(), history)
  actions.pressFoot(0)
  setState({ cur: 'u:1' })
  assert.equal(playingPreset(getState()), other)
  setState({ cur: 'u:0' })
  assert.equal(playingPreset(getState()), held)

  const { knobDrag } = await load('gear/format')
  const continuous = knobDrag({ min: 0, max: 10, step: 0.1 }, 4, 200)
  assert.equal(continuous(20, false), 5)
  assert.equal(continuous(2000, false), 10)
  assert.equal(continuous(-20, false), 9)
  assert.equal(continuous(20, true), 9.1)
  assert.equal(continuous(NaN, false), 9.1)
  assert.equal(continuous(-500, false), 0)
  assert.equal(continuous(4, false), 0.2)
  const stepped = knobDrag({ min: 1, max: 5, step: 1, kind: 'switch' }, 2, 160)
  assert.equal(stepped(12, false), 2)
  assert.equal(stepped(5, false), 3)
  assert.equal(stepped(200, false), 5)
  assert.equal(stepped(-18, false), 4)
  const log = knobDrag({ min: 20, max: 20000, step: 1, unit: 'Hz', taper: 'log' }, 20, 300)
  for (const hz of [200, 2000, 20000]) assert.equal(log(100, false), hz)

  const imports = []
  globalThis.mockCall = (cmd, args) => {
    assert.equal(cmd, 'library_import')
    imports.push(args)
    if (args.skipAudio && args.path === 'song.wav') return null
    return { id: 'lib-id', name: args.path, kind: 'ir', path: '/lib/' + args.path }
  }
  await dropFiles(['demo.mp3'], null)
  assert.deepEqual(getState().ui.sheet, { kind: 'referenceTone', file: 'demo.mp3' })
  assert.equal(imports.length, 0)
  await dropFiles(['song.wav'], null)
  assert.deepEqual(getState().ui.sheet, { kind: 'referenceTone', file: 'song.wav' })
  assert.equal(current(), held)
  await dropFiles(['short.wav'], null)
  assert.notDeepEqual(current().cab, held.cab)
  undo()
  assert.deepEqual(current(), held)
  await dropFiles(['song.wav'], { kind: 'block', id: held.cab.id })
  assert.deepEqual(imports.map(x => x.skipAudio), [true, true, false])
  assert.notDeepEqual(current().cab, held.cab)
  undo()

  const { youtubeVideo } = await load('app/youtube')
  const id11 = 'abc-def_123'
  for (const [url, start] of [
    ['https://youtu.be/' + id11 + '?t=1h2m3s', 3723],
    ['https://www.youtube.com/watch?si=a&v=' + id11 + '&t=80', 80],
    ['https://music.youtube.com/watch?v=' + id11 + '#t=90s', 90],
    ['https://m.youtube.com/shorts/' + id11, 0],
    ['https://youtube.com/embed/' + id11 + '?start=65', 65],
    ['https://youtube.com/live/' + id11 + '/?t=30s', 30],
  ]) assert.deepEqual(youtubeVideo(url), { id: id11, start })
  for (const bad of ['https://youtu.be/foo', 'https://not-youtube.com/watch?v=' + id11, 'https://youtube.com/playlist?list=' + id11, 'http://youtu.be/' + id11, '']) {
    assert.equal(youtubeVideo(bad), null)
  }
  console.log('Direct gear, clipboard, history, knob limits, momentary switches and timed links passed.')
} finally {
  await server.close()
}
