// Full run in a phone-sized browser. Needs Playwright and ffmpeg: node test/browser.cjs
const { chromium, devices } = require('playwright'), { execFileSync: sh, spawn } = require('child_process')
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stickers-')), f = n => path.join(dir, n), shots = process.env.SHOTS
const ff = (...a) => sh('ffmpeg', ['-v', 'error', '-y', ...a])
ff('-f', 'lavfi', '-i', 'testsrc=s=900x600', '-frames:v', '1', f('photo.jpg'))
ff('-f', 'lavfi', '-i', 'testsrc=s=300x400:r=10:d=2', f('move.gif'))
ff('-f', 'lavfi', '-i', 'testsrc2=s=360x360:r=60:d=4', '-c:v', 'libvpx', '-b:v', '1M', f('fast.webm'))
ff('-f', 'lavfi', '-i', 'testsrc2=s=360x360:r=30:d=0.5,tpad=stop_mode=clone:stop_duration=5', '-c:v', 'libvpx', '-b:v', '1M', f('freeze.webm'))
ff('-f', 'lavfi', '-i', 'testsrc=s=300x300', '-frames:v', '1', f('one.gif'))
ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=12,noise=alls=60:allf=t', '-c:v', 'libvpx', '-b:v', '4M', '-deadline', 'realtime', f('noisy.webm'))
fs.writeFileSync(f('bad.jpg'), 'not a picture')
const root = path.join(__dirname, '..'), server = spawn('python3', ['-m', 'http.server', '8765'], { cwd: root, stdio: 'ignore' })
;(async () => {
  await new Promise(r => setTimeout(r, 700))
  const browser = await chromium.launch(), ctx = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined })
  const site = process.env.SITE || 'http://localhost:8765/' // set SITE to check the online copy
  const page = await ctx.newPage(), errors = [], outside = []
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  page.on('request', r => [site, 'blob:', 'data:'].some(s => r.url().startsWith(s)) || outside.push(r.url()))
  // A stand-in for the iPhone share sheet that records what it was given.
  await page.addInitScript(() => { window.shared = []; navigator.canShare = () => true; navigator.share = async ({ files }) => { shared.push(await Promise.all(files.map(async x => ({ name: x.name, type: x.type, data: x.name.endsWith('.wastickers') ? [...new Uint8Array(await x.arrayBuffer())] : null })))) } })
  const shot = n => shots && page.waitForTimeout(700).then(() => page.screenshot({ path: `${shots}/${n}.png` }))
  const settled = () => page.waitForFunction(() => /still|moving/.test(document.querySelector('#count').textContent), null, { timeout: 60000 })
  await page.goto(site); await shot('1-home')
  // Videos keep the speed they were filmed at. Long ones are joined from parts, also with see-through edges or when nothing moves.
  const other = await (await browser.newContext()).newPage()
  for (const [name, len, caught, fewest] of [['fast.webm', 3, 180, 90], ['freeze.webm', 5, 150, 2]]) {
    await other.goto(site); await other.setContent('<input type=file>'); await other.setInputFiles('input', f(name))
    const made = await other.evaluate(async len => {
      const { inspect, readFrames } = await import('/media.js'), file = document.querySelector('input').files[0]
      const { frames } = await readFrames({ ...await inspect(file), file, len, crop: { x: 0, y: 0, z: .6, r: 0 } }), all = frames.map(x => new Uint32Array(x.data))
      const different = all.filter((d, i) => !i || d.some((c, k) => c !== all[i - 1][k])).length
      const worker = new Worker('/worker.js', { type: 'module' }), out = await new Promise(ok => { worker.onmessage = e => ok(e.data); worker.postMessage({ id: 1, kind: 'moving', frames, video: true }) })
      return { caught: frames.length, different, error: out.error, webp: [...out.webp || []] }
    }, len)
    assert.equal(made.error, undefined); assert.equal(made.caught, caught); if (name === 'fast.webm') assert.equal(made.different, caught)
    fs.writeFileSync(f('joined.webp'), Buffer.from(made.webp))
    // Also gives how see-through the edge is, and whether the middle is filled, in the worst picture.
    const [frames, ms, edge, middle] = sh('python3', ['-c', 'import sys;from PIL import Image;i=Image.open(sys.argv[1]);t=0;e=0;m=255\nfor k in range(i.n_frames):\n  i.seek(k);a=i.convert("RGBA");t+=i.info["duration"];e=max(e,a.getpixel((256,20))[3]);m=min(m,a.getpixel((256,256))[3])\nprint(i.n_frames,t,e,m)', f('joined.webp')]).toString().trim().split(' ').map(Number)
    console.log(name, Math.round(made.webp.length / 1024) + ' KB, frames/ms/edge/middle:', frames, ms, edge, middle)
    assert.ok(made.webp.length <= 500 * 1024 && frames >= fewest && Math.abs(ms - len * 1000) < 20 && edge === 0 && middle === 255)
  }
  await other.close()
  const add = await page.locator('#home .big').boundingBox()
  assert.ok(add.y + add.height <= page.viewportSize().height, 'the Add button is on the first screen')
  await page.setInputFiles('#files', ['photo.jpg', 'bad.jpg', 'move.gif', 'one.gif', 'noisy.webm'].map(f))
  await page.waitForSelector('#crop:not([hidden])')
  assert.match(await page.textContent('#toast'), /bad\.jpg/)
  assert.equal(await page.textContent('#cropTitle'), 'Crop 1 of 4')
  const box = await page.locator('#frame').boundingBox(), left = () => page.evaluate(() => parseFloat(document.querySelector('#frame > *').style.left))
  const before = await left()
  await page.mouse.move(box.x + 100, box.y + 100); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 100, { steps: 4 }); await page.mouse.up()
  assert.ok(Math.abs(await left() - before - 60 / box.width * 100) < 1, 'dragging follows the finger')
  assert.ok(!await page.isVisible('#turn'), 'no turn slider on a phone')
  // Two fingers: a quarter turn while moving apart to twice the distance.
  const cdp = await ctx.newCDPSession(page), cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const touch = (type, r, deg) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: r ? [0, 180].map((o, id) => ({ id, x: cx + r * Math.cos((deg + o) * Math.PI / 180), y: cy + r * Math.sin((deg + o) * Math.PI / 180) })) : [] })
  const zoom = async () => +await page.inputValue('#zoom'), z0 = await zoom()
  await touch('touchStart', 40, 0); for (let i = 1; i <= 9; i++) await touch('touchMove', 40 + i * 40 / 9, i * 10)
  await touch('touchEnd')
  assert.equal(await page.evaluate(() => document.querySelector('#frame > *').style.rotate), '90deg'); assert.ok(Math.abs(await zoom() / z0 - 2) < .1, 'pinch zooms')
  await page.fill('#zoom', '50'); await shot('2-crop')
  const next = async t => { await page.click('#next'); if (t) await page.waitForFunction(t => document.querySelector('#cropTitle').textContent === t, t) }
  await next('Crop 2 of 4'); assert.ok(await page.isVisible('#clip')); await shot('3-gif')
  await next('Crop 3 of 4'); assert.ok(!await page.isVisible('#clip'), 'a one-frame GIF is still')
  await next('Crop 4 of 4')
  await page.fill('#start', '4'); await page.selectOption('#len', '5')
  assert.equal(await page.textContent('#clipText'), 'Clip from 4s to 9s'); await page.waitForTimeout(1500); await shot('4-video')
  const t0 = Date.now(); await next(); await settled(); console.log('noisy 5s video ready in', Date.now() - t0, 'ms'); await shot('5-pack')
  assert.match(await page.textContent('#count'), /2 still, 2 moving/)

  await page.click('#savePhotos'); await page.waitForSelector('#guide[open]'); await shot('6-guide')
  const photos = await page.evaluate(() => shared.pop())
  assert.deepEqual(photos.map(p => p.type), ['image/png', 'image/gif', 'image/png', 'image/gif'])
  await page.click('#guide button')
  await page.click('#whatsapp'); await page.waitForSelector('#packs[open]')
  assert.match(await page.textContent('#packList'), /Add 1 more still.*Add 1 more moving/)
  await page.click('#packs form button')

  await page.setInputFiles('#files', [f('photo.jpg'), f('move.gif')]); await page.click('#skipAll'); await settled()
  assert.match(await page.textContent('#count'), /3 still, 3 moving/)
  await page.fill('#name', 'Trip: ☀ 1'); await page.press('#name', 'Enter')
  await page.click('#whatsapp'); await page.waitForSelector('#packs[open]'); await shot('7-whatsapp')
  const { unzipSync } = await import(path.join(root, 'vendor/libs.js'))
  for (const kind of ['still', 'moving']) {
    await page.click(`text=Get ${kind} pack`); await page.waitForFunction(() => shared.length)
    const [z] = await page.evaluate(() => shared.pop()), zip = unzipSync(Uint8Array.from(z.data))
    assert.match(z.name, /^Trip .*\.wastickers$/)
    assert.deepEqual(Object.keys(zip), ['title.txt', 'author.txt', 'tray.png', 'sticker_01.webp', 'sticker_02.webp', 'sticker_03.webp'])
    for (const [n, d] of Object.entries(zip).filter(([n]) => n.endsWith('webp'))) {
      fs.writeFileSync(f(n), d)
      const info = sh('python3', ['-c', 'import sys;from PIL import Image;i=Image.open(sys.argv[1]);t=0\nfor k in range(i.n_frames):\n  i.seek(k);i.load();t+=i.info.get("duration",0)\nprint(*i.size,i.n_frames,t)', f(n)]).toString().trim()
      console.log(kind, n, Math.round(d.length / 1024) + ' KB, size/frames/ms:', info)
      const [w, h, frames, ms] = info.split(' ').map(Number)
      assert.ok(w === 512 && h === 512 && d.length <= (kind === 'still' ? 100 : 500) * 1024 && (frames > 1) === (kind === 'moving') && ms <= 10050 && (frames === 1 || frames / ms > .0049))
    }
  }
  await page.click('#packs form button')
  await page.reload(); await page.waitForSelector('#pack:not([hidden])')
  assert.equal(await page.locator('.sticker').count(), 6); assert.equal(await page.inputValue('#name'), 'Trip: ☀ 1')
  await page.waitForTimeout(900); await page.locator('.sticker').first().click({ force: true }); await page.click('#skip'); await page.waitForSelector('#pack:not([hidden])')
  assert.equal(await page.locator('.sticker').count(), 5)
  // Drag the first sticker over the second: it gets knocked away, nothing opens, and all go home.
  const spots = () => page.evaluate(() => [...document.querySelectorAll('.sticker')].map(b => { const r = b.parentElement.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }))
  await page.waitForTimeout(1500)
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), home = await spots()
  await page.mouse.move(...home[0]); await page.mouse.down(); await page.mouse.move(home[1][0] - 10, home[1][1], { steps: 8 }); await page.waitForTimeout(100)
  const during = await spots(); await shot('drag'); await page.mouse.up()
  assert.ok(far(during[0], home[0]) > 60 && far(during[1], home[1]) > 25, 'the second one is knocked away')
  assert.ok(await page.isVisible('#pack'), 'dragging does not open the sticker')
  await page.waitForTimeout(3500)
  for (const [i, s] of (await spots()).entries()) assert.ok(far(s, home[i]) < 14, 'they line up again')
  for (const [w, h] of [[320, 568], [375, 667], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.locator('.sticker').nth(1).click({ force: true }); await shot(`crop-${w}`)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${w}`)
    await page.click('#back'); await shot(`pack-${w}`)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${w}`)
  }
  await page.click('#clear'); await page.click('#sure [value=yes]'); await page.waitForSelector('#home:not([hidden])'); await shot('home-1280')
  await page.reload(); await page.waitForTimeout(400); assert.ok(await page.isVisible('#home'))
  assert.deepEqual(errors, []); assert.deepEqual(outside, [], 'nothing is sent anywhere')
  console.log('All good'); await browser.close()
})().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => { server.kill(); fs.rmSync(dir, { recursive: true }); setTimeout(() => process.exit(), 200) })
