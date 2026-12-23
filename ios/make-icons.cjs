// Draws the app's icons from the frog: node ios/make-icons.cjs (needs Playwright). Only needed if the picture changes.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path')
const frog = fs.readFileSync(path.join(__dirname, '../art/frog.svg'), 'utf8'), info = { author: 'xcode', version: 1 }
const save = (dir, data) => fs.writeFileSync(path.join(dir, 'Contents.json'), JSON.stringify(data, null, 2))
;(async () => {
  const browser = await chromium.launch(), page = await browser.newPage()
  const draw = async (dir, w, h, name) => {
    await page.setViewportSize({ width: w, height: h })
    await page.setContent(`<style>body{margin:0;height:100vh;background:#ff9ac6;display:grid;place-items:center}svg{height:${h * .78}px;width:auto;rotate:-6deg}</style>${frog}`)
    await page.screenshot({ path: path.join(dir, name) })
  }
  for (const [target, set] of [['App', 'AppIcon.appiconset'], ['Messages', 'iMessage App Icon.stickersiconset']]) {
    const assets = path.join(__dirname, target, 'Assets.xcassets'), dir = path.join(assets, set)
    fs.mkdirSync(dir, { recursive: true }); save(assets, { info })
    if (target === 'App') {
      await draw(dir, 1024, 1024, 'icon.png')
      save(dir, { images: [{ filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }], info })
      continue
    }
    const images = []
    for (const [idiom, w, h, scale, platform] of [['iphone', 29, 29, 2], ['iphone', 29, 29, 3], ['iphone', 60, 45, 2], ['iphone', 60, 45, 3], ['ipad', 29, 29, 2], ['ipad', 67, 50, 2], ['ipad', 74, 55, 2], ['ios-marketing', 1024, 1024, 1], ['universal', 27, 20, 2, 'ios'], ['universal', 27, 20, 3, 'ios'], ['universal', 32, 24, 2, 'ios'], ['universal', 32, 24, 3, 'ios'], ['ios-marketing', 1024, 768, 1, 'ios']]) {
      const filename = `icon-${w * scale}x${h * scale}.png`
      await draw(dir, w * scale, h * scale, filename)
      images.push({ filename, idiom, scale: `${scale}x`, size: `${w}x${h}`, ...platform && { platform } })
    }
    save(dir, { images, info })
  }
  await browser.close()
})()
