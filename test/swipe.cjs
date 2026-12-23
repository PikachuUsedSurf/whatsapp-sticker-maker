// Swiping back in the iPhone app, with touches sent the way a touch screen sends them. Needs Playwright: node test/swipe.cjs
const { chromium, devices } = require('playwright'), { spawn } = require('child_process'), path = require('path'), assert = require('assert')
const root = path.join(__dirname, '..'), art = n => `${root}/art/${n}.svg`, shots = process.env.SHOTS
const server = spawn('python3', ['-m', 'http.server', '8770'], { cwd: root, stdio: 'ignore' })
;(async () => {
  await new Promise(r => setTimeout(r, 700))
  const browser = await chromium.launch(), errors = [], ctx = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, viewport: { width: 390, height: 844 } })
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(String(e)))
  await p.addInitScript(() => { window.webkit = { messageHandlers: { app: { postMessage: async () => {} } } } })
  const cdp = await ctx.newCDPSession(p), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })
  const drag = async (x, y, dx, dy, { pause = 0, name, steps = 8 } = {}) => {
    await touch('touchStart', x, y)
    for (let i = 1; i <= steps; i++) { await touch('touchMove', x + dx * i / steps, y + dy * i / steps); await p.waitForTimeout(16) }
    if (pause) { await p.waitForTimeout(pause); await touch('touchMove', x + dx + .5, y + dy) }
    assert.equal(await p.evaluate(() => innerWidth), 390, 'the page stays as wide as the screen')
    if (name && shots) await p.screenshot({ path: `${shots}/${name}.png` })
    await touch('touchEnd')
  }
  const at = async id => { await p.waitForFunction(id => { const s = [...document.querySelectorAll('.screen:not([hidden])')]; return s.length === 1 && s[0].id === id && !s[0].matches('.over, .under') && !s[0].style.translate }, id); assert.ok(await p.evaluate(() => scrollX === 0 && document.documentElement.scrollWidth <= innerWidth)) }
  const add = async (...n) => { await p.setInputFiles('#files', n.map(art)); await p.waitForSelector('#crop:not([hidden])'); await p.click(n.length > 1 ? '#skipAll' : '#next'); await p.waitForFunction(n => document.querySelector('#count').textContent.startsWith(`${n} still`), n.length) }
  await p.goto('http://localhost:8770/'); await add('dog', 'duck', 'cake'); await p.waitForTimeout(1500)
  await drag(60, 600, 60, 0, { pause: 150 }); await at('pack')          // too short: springs back
  await drag(200, 600, -150, 0); await at('pack')                       // the wrong way
  await drag(200, 600, 40, -200); await at('pack')                      // scrolling
  const dog = await p.locator('.sticker').first().boundingBox()
  await drag(dog.x + 40, dog.y + 50, 200, 0); await p.waitForTimeout(300); await at('pack') // throws the sticker instead
  await drag(100, 770, 120, 0, { steps: 3 }); await at('shelf')     // a flick, also when it starts on a button
  await p.click('.open'); await at('pack'); await p.waitForTimeout(1500)
  await drag(60, 600, 200, 0, { pause: 150, name: 'swipe-1' }); await at('shelf'); assert.equal(await p.locator('.open').count(), 1)
  await drag(100, 280, 200, 0, { pause: 150, name: 'swipe-2' }); await at('home')            // starting on a pack does not open it
  assert.ok(await p.isVisible('#toShelf')); await drag(100, 500, 200, 0); await at('home')
  await add('cat'); await p.click('#clear'); await at('shelf')                               // a new pack, not one more in the old one
  assert.deepEqual(await p.locator('.open').allTextContents(), ['My stickers 21 sticker', 'My stickers3 stickers'])
  await p.emulateMedia({ reducedMotion: 'reduce' }); await drag(60, 600, 200, 0); await at('home')
  assert.deepEqual(errors, []); console.log('All good'); await browser.close()
})().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => { server.kill(); setTimeout(() => process.exit(), 200) })
