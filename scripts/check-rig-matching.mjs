// Verify catalog knobs and cabinet placement reach the same specs used for live playback.
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  plugins: [{
    name: 'reference-matching-offline',
    enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/bridge')) return '\0test-bridge'
      if (id.endsWith('/platform')) return '\0test-platform'
    },
    load(id) {
      if (id === '\0test-bridge') return 'export const call=async()=>{throw Error("Unexpected IPC")};export const onFrame=async()=>()=>{}'
      if (id === '\0test-platform') return "export const isMac=true,isWin=false,isTauri=true,MOD='⌘',SHIFT='⇧',ALT='⌥',OS='macos'"
    },
  }],
})
try {
  const load = (name) => server.ssrLoadModule('/src/' + name + '.ts')
  const { ensureGear } = await load('gear/catalog')
  const { blankPreset, makeBlock } = await load('model/ops')
  const { rigChoices } = await load('engine/rigChoices')
  const { referenceChain } = await load('engine/sync')
  await ensureGear(['amp:fender-65-deluxe-reverb', 'cab:two-rock-212', 'ibanez-ts9'])
  const preset = blankPreset('guitar')
  preset.amp.sound = { type: 'circuit' }
  preset.cab.ir = 'file:/test/cab.wav'
  const snapshot = structuredClone(preset)
  const pedals = await rigChoices(preset)
  assert(pedals.length > 6 && pedals.length <= 16)
  assert(pedals.every(c => c.pedalIds.length && c.pedalIds.every(id =>
    [...c.spec.pre, ...c.spec.post].some(b => b.id === id && b.enabled && b.pedal) &&
    c.preset.stomps.some(binding => binding?.includes(id)))))
  assert(pedals.some(c => c.spec.cab.params[4] === 65))
  const choices = await rigChoices(preset, 'free')
  assert.deepEqual(preset, snapshot)
  assert.equal(choices[0].preset, preset)
  assert(choices.length > 6 && choices.length <= 16)
  const drive = choices.find(c => c.name === '오버드라이브')
  assert.equal(drive.preset.pre.find(b => b.gear === 'ibanez-ts9').values.drive, 4)
  assert(drive.spec.pre.some(b => b.pedal?.id === 'ibanez-ts9'))
  assert.deepEqual(referenceChain(drive.preset), drive.spec)
  const edge = choices.find(c => c.name === '가장자리 마이킹')
  assert.deepEqual(edge.spec.cab.params.slice(4, 7), [65, 10, 0])
  const existing = makeBlock('ibanez-ts9', {}, true, { type: 'circuit' })
  preset.pre = [existing]
  preset.stomps[0] = ['custom']
  const repeat = await rigChoices(preset, 'free')
  assert.deepEqual(repeat.find(c => c.name === '오버드라이브').preset.stomps.slice(0,2), [['custom'],[existing.id]])
  assert.equal(repeat.find(c => c.name === '오버드라이브').preset.pre[0].id, existing.id)
  assert.equal(repeat.find(c => c.name === '클린').preset.pre[0].on, false)
  const { MAX_PRE, MAX_POST } = await load('model/types')
  await ensureGear(['boss-bd2'])
  const full = { ...preset,
    pre: Array.from({length: MAX_PRE}, () => makeBlock('boss-bd2', {}, true, { type: 'circuit' })),
    post: Array.from({length: MAX_POST}, () => makeBlock('boss-bd2', {}, true, { type: 'circuit' })),
  }
  assert.equal((await rigChoices(full)).length, 0)
  assert((await rigChoices(full, 'free')).length > 0)
  console.log('Reference candidates preserve the source preset, reuse pedals and map actual settings into the live rack.')
} finally {
  await server.close()
}
