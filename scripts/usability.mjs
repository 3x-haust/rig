// PLAYWRIGHT=… CHROMIUM=… BASE=http://localhost:5173/ UI=new node scripts/usability.mjs
// Counts the actions a player needs for five common jobs, on the old (UI=old) or new (UI=new) screen, and checks each one worked.
const { chromium } = await import(process.env.PLAYWRIGHT)
const NEW = process.env.UI === 'new'
const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--autoplay-policy=no-user-gesture-required'] })
const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
const errs = []
p.on('pageerror', (e) => errs.push(e.message))
await p.goto(process.env.BASE)
await p.evaluate(() => localStorage.clear())
await p.reload()
await p.getByText('샘플 연주로 켜기').click()
await p.waitForTimeout(3000)
const state = () => p.evaluate(() => { const s = JSON.parse(localStorage.getItem('rig.v1')); return { cur: s.cur, patch: s.patches[s.cur] } })
// Keystroke-level model: think 1.35 s before each step, point 1.1 s, press 0.2 s, a drag adds 1.1 s of travel
const KLM = { click: 1.35 + 1.1 + 0.2, drag: 1.35 + 1.1 + 0.2 + 1.1 + 0.2 }
const out = []
async function job(name, fn, check) {
  const acts = []
  const t0 = Date.now()
  const click = async (loc) => { await loc.click(); acts.push('click') }
  const drag = async (loc, dx, dy) => {
    const r = await loc.boundingBox()
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await p.mouse.down()
    await p.mouse.move(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy, { steps: 8 })
    await p.mouse.up()
    acts.push('drag')
  }
  const dnd = async (from, to, opt) => { await from.dragTo(to, opt); acts.push('drag') }
  await fn({ click, drag, dnd })
  await p.waitForTimeout(400)
  const ok = await check(await state())
  const klm = acts.reduce((a, x) => a + KLM[x], 0)
  out.push({ job: name, actions: acts.length, kinds: acts.join('+'), klmSeconds: +klm.toFixed(1), runMs: Date.now() - t0, ok })
}

// (a) next patch, then pick patch 6 from the list
await job('a. 다음 패치', async ({ click }) => {
  await click(NEW ? p.locator('.bar-step').nth(1) : p.locator('.deck .fs').nth(1).or(p.getByTitle('다음 패치 (→)')).first())
}, (s) => s.cur === 1)
await job('a2. 6번 패치 고르기', async ({ click }) => {
  await click(NEW ? p.locator('button.bar-no') : p.locator('.skey').nth(1))
  await click(p.locator('.pt-row, .patches li button, .pl-row').filter({ hasText: 'DUMBLE' }).first().or(p.getByText('DUMBLE LEAD').last()).first())
}, (s) => s.patch.name === 'DUMBLE LEAD')
// back to TEXAS BLUES for the rest
await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('rig.v1')); s.cur = 0; localStorage.setItem('rig.v1', JSON.stringify(s)) })
await p.reload(); await p.getByText('샘플 연주로 켜기').click(); await p.waitForTimeout(3000)
const ts9 = NEW ? p.locator('.rv-b').filter({ has: p.locator('.pp[title*="TS9"]') }) : p.locator('.ch-block').filter({ hasText: 'TS9' })
const before = (await state()).patch.pre.find((x) => x.model.includes('ts9')).params.drive ?? 4
await job('b. TS9 드라이브 올리기', async ({ click, drag }) => {
  if (!NEW) await click(ts9)
  const knob = NEW ? ts9.locator('.pk[aria-label="DRIVE"]') : p.locator('.edit-photo .pk[aria-label="DRIVE"]')
  await drag(knob, 0, -60)
}, (s) => (s.patch.pre.find((x) => x.model.includes('ts9')).params.drive ?? 4) > before)
await job('c. 앰프 뒤에 딜레이 넣기', async ({ click }) => {
  if (NEW) await click(p.locator('.rv-loop .rv-add').first())
  else {
    await click(p.locator('.ch-loop .ch-add'))
    await click(p.locator('.br-cats button').filter({ hasText: '딜레이' }))
  }
  await click(p.locator('.br-models li button').filter({ has: p.locator('.br-sub', { hasText: '딜레이' }) }).first())
}, (s) => s.patch.loop.length === 2)
const order = async () => (await state()).patch.pre.map((x) => x.model)
const o0 = await order()
await job('d. 페달 두 개 순서 바꾸기', async ({ dnd }) => {
  if (NEW) await dnd(p.locator('.rv-pre .rv-b').nth(0).locator('.pp-photo, .rv-frame').first(), p.locator('.rv-pre .rv-gap').nth(2))
  else { const t = p.locator('.ch-pre .ch-block').nth(1); const r = await t.boundingBox(); await dnd(p.locator('.ch-pre .ch-block').nth(0), t, { targetPosition: { x: r.width * 0.85, y: r.height / 2 } }) }
}, async (s) => s.patch.pre[0].model === o0[1] && s.patch.pre[1].model === o0[0])
const rev = () => state().then((s) => s.patch.loop.find((x) => x.model.includes('marine')).on)
const r0 = await rev()
await job('e. 리버브 끄기 (화면에서)', async ({ click }) => {
  if (NEW) await click(p.locator('.rv-b').filter({ has: p.locator('.pp[title*="Marine"]') }).locator('.rv-led'))
  else {
    const t = p.locator('.ch-block').filter({ hasText: 'Marine' })
    await click(t)
    await click(t)
  }
}, (s) => s.patch.loop.find((x) => x.model.includes('marine')).on !== r0)
console.table(out)
console.log(JSON.stringify(out))
console.log('errors', errs)
await b.close()
