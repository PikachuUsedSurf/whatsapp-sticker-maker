// A computer shows a QR code, and a phone that reads it gets the packs: node test/send-to-phone.cjs
// With SITE set to the online address it uses the real storage. Otherwise a stand-in keeps the pieces.
const { chromium, devices } = require('playwright'), jsqr = require('jsqr'), { spawn } = require('child_process'), path = require('path'), assert = require('assert')
const site = process.env.SITE || 'http://localhost:8768/', shots = process.env.SHOTS, picture = path.join(__dirname, '../art/dog.svg')
const server = spawn('python3', ['-m', 'http.server', '8768'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' })
;(async () => {
  await new Promise(r => setTimeout(r, 700))
  const browser = await chromium.launch(), errors = [], kept = new Map()
  let fail = false
  const standIn = async context => {
    if (!process.env.SITE) await context.route('**/api/share?*', route => {
      const r = route.request(), key = new URL(r.url()).search
      if (fail) return route.fulfill({ status: 500 })
      if (r.method() === 'POST') { kept.set(key, r.postDataBuffer()); return route.fulfill({ status: 204 }) }
      return kept.has(key) ? route.fulfill({ body: kept.get(key) }) : route.fulfill({ status: 404 })
    })
  }
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await standIn(desk)
  const d = await desk.newPage(); d.on('pageerror', e => errors.push(String(e)))
  await d.goto(site); await d.setInputFiles('#files', [picture, picture]); await d.click('#skipAll')
  await d.waitForFunction(() => /2 still/.test(document.querySelector('#count').textContent))
  await d.click('#sendPhone'); await d.waitForSelector('#packs[open] >> text=Add 1 more still'); await d.click('#packs form button')
  await d.setInputFiles('#files', picture); await d.click('#skip'); await d.waitForFunction(() => /3 still/.test(document.querySelector('#count').textContent))
  if (!process.env.SITE) {
    fail = true; await d.click('#sendPhone'); await d.waitForSelector('#phoneText >> text=could not be sent'); await d.click('#phone form button'); fail = false
  }
  const asked = []; d.on('request', r => asked.push(r.url()))
  await d.click('#sendPhone'); await d.waitForSelector('#qr svg'); await d.waitForTimeout(500)
  if (shots) await d.screenshot({ path: `${shots}/qr.png` })
  // Read the code the way a camera would, from what is on the screen.
  const photo = 'data:image/png;base64,' + (await d.locator('#phone').screenshot()).toString('base64')
  const { data, width, height } = await d.evaluate(async src => {
    const i = new Image(); i.src = src; await i.decode()
    const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }), x = c.getContext('2d')
    x.drawImage(i, 0, 0); return { data: [...x.getImageData(0, 0, i.width, i.height).data], width: i.width, height: i.height }
  }, photo)
  const link = jsqr(Uint8ClampedArray.from(data), width, height)?.data
  assert.ok(link?.startsWith(site + '#get='), 'the QR code can be read')
  assert.ok(asked.some(u => u.includes('/api/share')) && !asked.some(u => u.includes(link.split('.').pop())), 'the key is never sent')

  const phone = await browser.newContext(devices['iPhone 13']); await standIn(phone)
  const p = await phone.newPage(); p.on('pageerror', e => errors.push(String(e)))
  await p.addInitScript(() => { window.shared = []; navigator.canShare = () => true; navigator.share = async ({ files }) => { for (const f of files) shared.push([f.name, [...new Uint8Array(await f.arrayBuffer()).slice(0, 2)], f.size]) } })
  await p.goto(link); await p.click('text=Open My stickers'); await p.waitForFunction(() => shared.length)
  const [[name, start, size]] = await p.evaluate(() => shared)
  assert.ok(name === 'My stickers.wastickers' && start.join() === '80,75' && size > 10000, 'the pack file arrives whole')
  assert.ok(await p.isVisible('#getApp'))
  if (shots) await p.screenshot({ path: `${shots}/arrived.png` })
  await p.click('#packs form button'); await p.waitForURL(site); await p.waitForSelector('#home:not([hidden])')
  assert.ok(await p.isHidden('#sendPhone'))
  await p.goto('about:blank'); await p.goto(link.replace(/#get=.{4}/, '#get=0000')); await p.waitForSelector('#packsHelp >> text=expired')
  await p.goto('about:blank'); await p.goto(link.slice(0, -4) + (link.endsWith('0000') ? '1111' : '0000')); await p.waitForSelector('#packsHelp >> text=damaged')
  assert.deepEqual(errors, [])
  console.log('All good'); await browser.close()
})().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => { server.kill(); setTimeout(() => process.exit(), 200) })
