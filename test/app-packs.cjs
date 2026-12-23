// The parts only the iPhone app shows: sounds, saved packs and pinching. Needs Playwright and ffmpeg: node test/app-packs.cjs
const { chromium, devices } = require('playwright'), { execFileSync: sh, spawn } = require('child_process')
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-')), f = n => path.join(dir, n), shots = process.env.SHOTS
const ff = (...a) => sh('ffmpeg', ['-v', 'error', '-y', ...a]), art = n => path.join(__dirname, `../art/${n}.svg`)
ff('-f', 'lavfi', '-i', 'sine=f=440:d=15', '-af', 'volume=0.05', f('long.wav'))
ff('-f', 'lavfi', '-i', 'testsrc=s=320x240:r=10:d=4', '-f', 'lavfi', '-i', 'sine=f=880:d=4', '-c:v', 'libvpx', '-c:a', 'libopus', f('loud.webm'))
ff('-f', 'lavfi', '-i', 'testsrc=s=320x240:r=10:d=2', '-c:v', 'libvpx', f('mute.webm'))
ff('-f', 'lavfi', '-i', 'anullsrc', '-t', '4', f('silent.wav'))
ff('-f', 'lavfi', '-i', 'sine=f=440:d=700', '-ar', '8000', f('hours.wav'))
const server = spawn('python3', ['-m', 'http.server', '8769'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' })
// What WhatsApp checks before it takes a pack, plus what the sound really contains.
function checkSound(b64, seconds, pitch) {
  const d = Buffer.from(b64, 'base64'); fs.writeFileSync(f('s.opus'), d)
  assert.ok(d.length <= 256 * 1024 && d.toString('latin1', 0, 4) === 'OggS' && d.toString('latin1', 28, 36) === 'OpusHead')
  const long = Number(d.readBigUInt64LE(d.lastIndexOf('OggS') + 6) - BigInt(d.readUInt16LE(38))) / 48000
  assert.ok(long <= 10 && Math.abs(long - seconds) < .15, `${long} seconds, wanted ${seconds}`)
  const times = sh('ffprobe', ['-v', 'error', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', f('s.opus')]).toString().trim().split('\n').map(l => l.split(',').map(Number))
  times.slice(1).forEach(([t], i) => assert.ok(Math.abs(t - times[i][0] - times[i][1]) < .002, 'no gaps'))
  const pcm = sh('ffmpeg', ['-v', 'error', '-i', f('s.opus'), '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1e8 }), x = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length))
  let ups = 0, sum = 0; for (let i = 1; i < x.length; i++) { ups += x[i - 1] < 0 && x[i] >= 0; sum += x[i] ** 2 }
  assert.ok(Math.abs(ups / (x.length / 48000) - pitch) < pitch * .04, 'the right sound'); assert.ok(Math.abs(Math.sqrt(sum / x.length) - .12) < .02, 'the right loudness')
  assert.ok(x.slice(0, 2400).some(v => Math.abs(v) > .05), 'the beginning is not cut off')
}
;(async () => {
  await new Promise(r => setTimeout(r, 700))
  const browser = await chromium.launch(), site = 'http://localhost:8769/', errors = []
  const ctx = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.setDefaultTimeout(15000)
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => m.type() === 'error' && errors.push(m.text()))
  const shot = n => shots && p.waitForTimeout(600).then(() => p.screenshot({ path: `${shots}/${n}.png` }))
  const count = t => p.waitForFunction(t => document.querySelector('#count').textContent.startsWith(t), t, { timeout: 40000 })
  const add = async files => { await p.setInputFiles('#files', files); await p.waitForSelector('#crop:not([hidden])') }
  // A pack from the first version of the app, which knew nothing about packs or sounds.
  await p.goto(site); await add(art('cat')); assert.ok(await p.isHidden('#sound') && await p.isVisible('#zoom')); await p.click('#next'); await count('1 still')
  await p.evaluate(() => new Promise(ok => { localStorage.setItem('name', 'Old pack'); const r = indexedDB.open('sticker-maker'); r.onsuccess = () => { const s = r.result.transaction('stickers', 'readwrite').objectStore('stickers'); s.getAll().onsuccess = e => { const it = e.target.result[0]; delete it.pack; s.put(it).onsuccess = () => { r.result.close(); ok() } } } }))
  await p.addInitScript(() => { window.sent = []; window.webkit = { messageHandlers: { app: { postMessage: async m => { sent.push(m) } } } } })
  await p.reload(); await count('1 still'); await p.waitForTimeout(1500); assert.equal(await p.inputValue('#name'), 'Old pack')
  // Its sticker can still be opened and gets no sound by itself.
  await p.click('#clear'); await p.click('#newPack'); assert.ok(await p.isVisible('#home'))

  await add([art('dog'), art('duck'), art('cake')])
  assert.ok(await p.isHidden('#zoom') && await p.isHidden('#turn') && await p.isVisible('text=Pinch to zoom')); assert.ok(await p.isHidden('#soundOwn'))
  // Two fingers, sent the way a touch screen sends them.
  const touch = await ctx.newCDPSession(p), box = await p.locator('#frame').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const fingers = (type, gap) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: gap ? [{ x: cx - gap, y: cy, id: 1 }, { x: cx + gap, y: cy, id: 2 }] : [] })
  const wide = () => p.evaluate(() => parseFloat(document.querySelector('#frame > *').style.width)), before = await wide()
  await fingers('touchStart', 30); for (const g of [40, 50, 60]) await fingers('touchMove', g); await fingers('touchEnd')
  assert.ok(Math.abs(await wide() / before - 2) < .1, 'pinching zooms')

  await p.setInputFiles('#soundFile', art('dog')); await p.waitForSelector("#toast >> text=Couldn't open a sound")
  await p.setInputFiles('#soundFile', f('hours.wav')); await p.waitForSelector('#toast >> text=10 minutes')
  await p.setInputFiles('#soundFile', f('long.wav')); await p.waitForSelector('#soundText >> text=0s to 10s')
  await p.selectOption('#soundLen', '3'); await p.fill('#soundStart', '5'); assert.equal(await p.textContent('#soundText'), 'Sound from 5s to 8s')
  await p.click('#hear'); await p.waitForSelector('#hear >> text=Stop'); await shot('sound'); await p.click('#hear'); assert.equal(await p.textContent('#hear'), 'Play')
  await p.click('#next'); await p.waitForSelector('text=Crop 2 of 3'); await p.waitForTimeout(500)
  await p.setInputFiles('#soundFile', f('long.wav')); await p.waitForSelector('#soundText >> text=0s to 10s'); await p.click('#next'); await p.waitForSelector('text=Crop 3 of 3'); await p.waitForTimeout(500)
  assert.equal(await p.textContent('#soundText'), 'Sound for WhatsApp'); await p.click('#next'); await count('3 still'); await shot('sound-pack')
  assert.equal(await p.locator('.loud').count(), 2)
  await p.fill('#name', 'Noisy'); await p.click('#whatsapp'); await p.click('text=Add still pack to WhatsApp'); await p.waitForFunction(() => sent.length === 1)
  const [{ pack }] = await p.evaluate(() => sent)
  checkSound(pack.stickers[0].sound_data, 3, 440); checkSound(pack.stickers[1].sound_data, 9.9, 440); assert.ok(!('sound_data' in pack.stickers[2]) && pack.name === 'Noisy')
  await p.click('#packs form button')

  // A third pack, with a video that has its own sound.
  await p.click('#clear'); await p.click('#newPack'); await add(f('mute.webm')); await p.click('#soundOwn'); await p.waitForSelector('#toast >> text=No sound was found')
  await p.click('#skip').then(() => p.waitForSelector('#pack:not([hidden])')); await add(Array(3).fill(f('loud.webm')))
  await p.click('#soundOwn'); await p.waitForSelector("text=The video's sound"); await shot('sound-video'); await p.click('#next'); await p.waitForSelector('text=Crop 2 of 3'); await p.click('#skipAll'); await count('4 moving')
  await p.click('#whatsapp'); await p.click('text=Add moving pack to WhatsApp'); await p.waitForFunction(() => sent.length === 2)
  checkSound(await p.evaluate(() => sent[1].pack.stickers.find(s => s.sound_data).sound_data), 3, 880); await p.click('#packs form button')

  // A choppy video from an older version is made again by itself, and nothing else is.
  const inStore = change => p.evaluate(change => new Promise(ok => { const r = indexedDB.open('sticker-maker'); r.onsuccess = () => { const s = r.result.transaction('stickers', 'readwrite').objectStore('stickers'); s.getAll().onsuccess = e => { const v = e.target.result.filter(i => i.type === 'video'); if (change) for (const i of v.slice(1)) { delete i.out.smooth; i.out.webp = new Blob(['old']); s.put(i) } s.count().onsuccess = () => { r.result.close(); ok(v.map(i => [!!i.out.smooth, i.out.webp.size > 99])) } } } }), change)
  await inStore(true); await p.reload(); await count('4 moving'); assert.deepEqual(await inStore(), Array(4).fill([true, true])); await p.waitForTimeout(1500)
  // A silent sound is reported on the sticker, not quietly left out.
  await p.waitForTimeout(800); await p.locator('.sticker').last().click({ force: true }); await p.setInputFiles('#soundFile', f('silent.wav')); await p.waitForSelector('#soundText >> text=0s to'); await p.click('#next')
  await p.waitForSelector('.sticker.bad >> text=silent'); await p.waitForTimeout(800); await p.locator('.sticker.bad').click({ force: true }); await p.click('#soundOff'); await p.click('#next'); await p.waitForFunction(() => document.querySelectorAll('.sticker img').length === 4)

  // Everything is still there after closing the app, and an old pack can be opened, added to and edited.
  await p.reload(); await count('4 moving'); await p.waitForTimeout(1500) // clicks land in the wrong place straight after a load
  await p.click('#clear'); await p.waitForSelector('#shelf:not([hidden])'); await shot('shelf')
  assert.deepEqual(await p.locator('.open').allTextContents(), ['My stickers 34 stickers', 'Noisy3 stickers', 'Old pack1 sticker'])
  await p.click('.open >> text=Noisy'); await count('3 still'); await add(art('frog')); await p.click('#next'); await count('4 still')
  await p.waitForTimeout(800); await p.locator('.sticker').first().click({ force: true }); await p.waitForSelector('text=Sound from 5s to 8s'); await p.click('#hear'); await p.waitForSelector('#hear >> text=Stop')
  await p.click('#soundOff'); await p.click('#next'); await p.waitForFunction(() => document.querySelectorAll('.sticker img').length === 4 && document.querySelectorAll('.loud').length === 1)
  await p.click('#clear'); await p.click('.open >> text=Old pack'); await count('1 still'); await p.click('#clear')
  // The quick delete button takes one sticker, and Undo puts it back where it was, also after a reload.
  await p.click('.open >> text=Noisy'); await count('4 still'); await p.waitForTimeout(1200); await shot('quick-delete')
  const looks = () => p.evaluate(() => Promise.all([...document.querySelectorAll('.sticker img')].map(async i => (await (await fetch(i.src)).blob()).size))), four = await looks()
  await p.click('#grid .delete >> nth=1', { force: true }); await count('3 still'); await shot('undo'); assert.deepEqual(await looks(), four.filter((_, i) => i !== 1))
  await p.click('text=Undo'); await count('4 still'); assert.deepEqual(await looks(), four); await p.reload(); await count('4 still'); assert.deepEqual(await looks(), four)
  await p.locator('#grid .delete').nth(1).dispatchEvent('click'); await count('3 still'); await p.reload(); await count('3 still'); await p.waitForTimeout(1500)
  // Undo also works after the last sticker of a pack is gone, and from the shelf.
  await p.click('#clear'); await p.click('.open >> text=Old pack'); await count('1 still'); await p.waitForTimeout(1200); await p.click('#grid .delete', { force: true }); await p.waitForSelector('#home:not([hidden])')
  await p.click('#toShelf'); await p.waitForFunction(() => document.querySelectorAll('.open').length === 2); await p.click('text=Undo'); await p.waitForFunction(() => document.querySelectorAll('.open').length === 3)
  // Deleting takes only that pack, and only after asking.
  await p.click('[aria-label="Delete Noisy"]'); await p.waitForSelector('text=Delete Noisy?'); await p.click('text=Keep pack'); assert.equal(await p.locator('.open').count(), 3)
  await p.click('[aria-label="Delete Noisy"]'); await p.click('#sure [value=yes]'); await p.waitForFunction(() => document.querySelectorAll('.open').length === 2)
  await p.click('[aria-label="Delete Old pack"]'); await p.click('#sure [value=yes]'); await p.waitForFunction(() => document.querySelectorAll('.open').length === 1)
  await p.reload(); await p.waitForSelector('#shelf:not([hidden])'); assert.deepEqual(await p.locator('.open').allTextContents(), ['My stickers 34 stickers'])
  await p.waitForTimeout(1500); await p.click('#shelfList .delete'); await p.click('#sure [value=yes]'); await p.waitForSelector('#home:not([hidden])'); assert.ok(await p.isHidden('#toShelf'))
  assert.deepEqual(errors, [])
  console.log('All good'); await browser.close()
})().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => { server.kill(); fs.rmSync(dir, { recursive: true }); setTimeout(() => process.exit(), 200) })
