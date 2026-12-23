import { clampCrop, drawRect, reshape, snap, wrap, packs, fileName, MAX_SECONDS } from './rules.js'
import { squiggle, wavyPill, step as moveAll } from './motion.js'
import { inspect, readFrames, filmstrip, makeCanvas } from './media.js'
import { zipSync, strToU8, qrcode } from './vendor/libs.js'
import { send, receive, readLink } from './share.js'
import * as store from './store.js'

const $ = id => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const OUT = 'cubic-bezier(.16, 1, .3, 1)'
let items = []     // every sticker in the pack
let queue = []     // stickers waiting to be cropped, and which one is showing
let at = 0
let editing = false // true when a sticker was opened from the pack

// ---------- small helpers ----------
let toastTimer
function toast(text) {
  // An open window covers the rest of the page, so the message goes inside it.
  ;(document.querySelector('dialog[open]') ?? document.body).append($('toast'))
  $('toast').hidden = false
  $('toast').textContent = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { $('toast').hidden = true }, 5000)
}
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id
  scrollTo(0, 0)
  play()
}
const move = (el, frames, ms) => calm.matches ? Promise.resolve() : el.animate(frames, { duration: ms, easing: OUT }).finished.catch(() => {})
const remember = item => store.save(item).catch(() => toast("This device couldn't remember the pack. Save it before leaving."))

// ---------- adding ----------
async function add(files) {
  files = [...files]
  if (!files.length || !$('busy').hidden) return
  const added = [], failed = []
  $('busy').hidden = false
  for (const [i, file] of files.entries()) {
    $('busy').textContent = files.length > 1 ? `Opening ${i + 1} of ${files.length}` : 'Opening your picture'
    try {
      const item = { id: Date.now() * 1000 + Math.floor(Math.random() * 1000), file, rev: 0, crop: { x: 0, y: 0, z: 1, r: 0 }, ...await inspect(file) }
      // Ids set the order, so they must always go up.
      item.id = Math.max(item.id, (items.at(-1)?.id ?? 0) + 1)
      items.push(item); added.push(item)
      await remember(item)
    } catch { failed.push(file.name) }
  }
  $('busy').hidden = true
  if (failed.length) toast(`Couldn't open ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}.`)
  if (!added.length) return
  if (!$('crop').hidden && !editing) { queue.push(...added); showCrop(); return }
  if (!$('crop').hidden) finish()
  queue = added; at = 0; editing = false
  showCrop()
}
$('files').onchange = e => { add(e.target.files); e.target.value = '' }
document.addEventListener('click', e => { if (e.target.closest('[data-add]')) $('files').click() })
addEventListener('dragover', e => e.preventDefault())
addEventListener('drop', e => { e.preventDefault(); add(e.dataTransfer.files) })

// ---------- cropping ----------
let item, preview, draft
let turned = 0 // the angle before it catches on straight
function showCrop() {
  item = queue[at]
  draft = { crop: { ...item.crop, r: item.crop.r || 0 }, start: item.start, len: item.len }
  turned = draft.crop.r
  $('cropTitle').textContent = queue.length > 1 ? `Crop ${at + 1} of ${queue.length}` : 'Crop'
  $('skipAll').textContent = editing ? '' : 'Skip all'
  $('skipAll').disabled = editing || queue.length - at < 2
  $('skipAll').style.visibility = $('skipAll').disabled ? 'hidden' : ''
  $('skip').textContent = editing ? 'Remove' : 'Skip'
  $('next').textContent = editing || at === queue.length - 1 ? 'Done' : 'Next'
  show('crop')
  setPreview()
  $('clip').hidden = item.kind === 'still'
  if (item.kind === 'moving') setClip()
  place()
  $('cropTitle').focus({ preventScroll: true })
}
function dropPreview() {
  if (!preview) return
  URL.revokeObjectURL(preview.src)
  if (preview.pause) { preview.pause(); preview.removeAttribute('src'); preview.load() }
  preview.remove(); preview = null
}
function setPreview() {
  dropPreview()
  // shortcut: a GIF preview plays the whole GIF, not just the chosen clip; draw it frame by frame if that confuses people.
  preview = document.createElement(item.type === 'video' ? 'video' : 'img')
  if (item.type === 'video') {
    const v = preview
    v.muted = v.playsInline = v.loop = true
    v.setAttribute('aria-hidden', 'true')
    v.onloadedmetadata = () => { v.currentTime = draft.start; v.play().catch(() => {}) }
    v.ontimeupdate = () => { if (v.currentTime > draft.start + draft.len || v.currentTime < draft.start - .3) v.currentTime = draft.start }
  } else { preview.alt = 'Your picture'; preview.draggable = false }
  preview.src = URL.createObjectURL(item.file)
  $('frame').append(preview)
}
function place() {
  draft.crop = clampCrop(item.w, item.h, draft.crop)
  const r = drawRect(item.w, item.h, draft.crop, 100)
  Object.assign(preview.style, { left: r.dx + '%', top: r.dy + '%', width: r.dw + '%', height: r.dh + '%', rotate: draft.crop.r + 'deg' })
  $('zoom').value = draft.crop.z * 100
  // Upside down is both ends of the slider, so stay at the end it is nearest.
  const flipped = Math.abs(draft.crop.r) === 180, turn = $('turn')
  turn.value = flipped ? (turn.value < 0 ? -180 : 180) : draft.crop.r
  turn.ariaValueText = `${turn.value} degrees`
  $('turnText').textContent = `Turn ${turn.value}°`
  if (calm.matches) play()
}
function zoomTo(z, turnBy = 0, px, py) {
  turned = wrap(turned + turnBy)
  draft.crop = reshape(draft.crop, z, turnBy ? snap(turned) : draft.crop.r, px, py)
  place()
}
const turnTo = deg => zoomTo(draft.crop.z, deg - turned)
$('zoom').oninput = e => zoomTo(e.target.value / 100)

$('turn').oninput = e => turnTo(+e.target.value)
// Arrow keys go 5 degrees at a time, because single degrees would never get away from straight.
$('turn').onkeydown = e => {
  const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]
  if (by) { turnTo(draft.crop.r + by); e.preventDefault() }
}

const fingers = new Map(), frame = $('frame')
const spot = () => {
  const p = [...fingers.values()], b = frame.getBoundingClientRect()
  const x = p.reduce((s, q) => s + q.x, 0) / p.length, y = p.reduce((s, q) => s + q.y, 0) / p.length
  return { x: (x - b.left) / b.width - .5, y: (y - b.top) / b.height - .5, gap: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, angle: p.length > 1 ? Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x) * 180 / Math.PI : 0 }
}
frame.onpointerdown = e => { frame.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }) }
frame.onpointermove = e => {
  if (!fingers.has(e.pointerId)) return
  const was = spot()
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  const now = spot()
  draft.crop.x += now.x - was.x; draft.crop.y += now.y - was.y
  if (was.gap && now.gap) zoomTo(draft.crop.z * now.gap / was.gap, wrap(now.angle - was.angle), now.x, now.y)
  else place()
}
frame.onpointerup = frame.onpointercancel = e => fingers.delete(e.pointerId)
frame.addEventListener('wheel', e => { e.preventDefault(); zoomTo(draft.crop.z * Math.exp(-e.deltaY / 500)) }, { passive: false })
frame.onkeydown = e => {
  const step = { ArrowLeft: [-.03, 0], ArrowRight: [.03, 0], ArrowUp: [0, -.03], ArrowDown: [0, .03] }[e.key]
  if (step) { draft.crop.x += step[0]; draft.crop.y += step[1]; place() }
  else if (e.key === '+' || e.key === '=') zoomTo(draft.crop.z * 1.1)
  else if (e.key === '-') zoomTo(draft.crop.z / 1.1)
  else if (e.key === '[') turnTo(draft.crop.r - 5)
  else if (e.key === ']') turnTo(draft.crop.r + 5)
  else return
  e.preventDefault()
}

const seconds = n => `${+n.toFixed(1)}s`
function setClip() {
  const longest = Math.min(MAX_SECONDS, item.dur)
  const choices = [...new Set([1, 2, 3, 5, 8].filter(n => n < longest - .05).concat(longest, item.len))].sort((a, b) => a - b)
  $('len').replaceChildren(...choices.map(n => new Option(`${+n.toFixed(1)} seconds long`, n)))
  $('len').value = draft.len
  placeClip()
  const strip = $('strip'), mine = item
  strip.getContext('2d').clearRect(0, 0, strip.width, strip.height)
  filmstrip(mine, strip, () => item === mine && !$('crop').hidden).catch(() => {}) // The bar still works without pictures.
}
function placeClip() {
  draft.start = Math.min(draft.start, Math.max(0, item.dur - draft.len))
  $('start').max = Math.max(0, item.dur - draft.len)
  $('start').value = draft.start
  $('clipText').textContent = `Clip from ${seconds(draft.start)} to ${seconds(draft.start + draft.len)}`
  $('window').style.left = draft.start / item.dur * 100 + '%'
  $('window').style.width = draft.len / item.dur * 100 + '%'
  if (item.type === 'video' && preview.readyState) preview.currentTime = draft.start
}
$('start').oninput = e => { draft.start = +e.target.value; placeClip() }
$('len').onchange = e => { draft.len = +e.target.value; placeClip() }

let leaving = false
async function step(keep) {
  if (leaving) return
  leaving = true
  if (keep && JSON.stringify(draft) !== JSON.stringify({ crop: item.crop, start: item.start, len: item.len })) {
    Object.assign(item, draft)
    item.rev++
    delete item.out; delete item.fail
    remember(item)
  }
  // The sticker peels off its sheet and heads for the pack.
  await move($('card'), [{ transform: 'none' }, { transform: 'rotate(-5deg) scale(1.05) translateY(-14px)', offset: .3 }, { transform: 'rotate(12deg) scale(.3) translateY(150%)', opacity: 0 }], 380)
  leaving = false
  if (++at < queue.length) {
    showCrop()
    move($('card'), [{ transform: 'translateX(60%) rotate(10deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420)
  } else finish()
  convert()
}
function finish() {
  dropPreview(); fingers.clear()
  queue = []; at = 0; item = null
  showPack()
}
$('next').onclick = () => step(true)
$('skipAll').onclick = () => { finish(); convert() }
$('skip').onclick = async () => {
  if (!editing) return step(false)
  if (leaving) return
  leaving = true
  const gone = item
  await move($('card'), [{ transform: 'none' }, { transform: 'perspective(600px) rotateX(-50deg) rotate(14deg) translate(60%, -110%)', opacity: 0 }], 420)
  leaving = false
  items = items.filter(i => i !== gone)
  store.remove(gone.id).catch(() => {})
  finish()
}
$('back').onclick = () => {
  if (leaving) return
  if (editing || at === 0) { finish(); convert() } else { at--; showCrop() }
}

// ---------- making the files, one sticker at a time, in the background ----------
const worker = new Worker('worker.js', { type: 'module' })
let working = false, broken = false, stopAsking = () => {}
worker.onerror = () => { broken = true; stopAsking(new Error('This browser could not make stickers')) }
const ask = msg => new Promise((ok, no) => {
  stopAsking = no
  if (broken) return worker.onerror()
  worker.onmessage = e => e.data.error ? no(new Error(e.data.error)) : ok(e.data)
  worker.postMessage(msg, msg.frames.map(f => f.data))
})
const waiting = () => items.filter(i => !i.out && !i.fail)
async function convert() {
  if (working) return
  working = true
  let one
  // Leave alone anything still queued for cropping.
  while ((one = waiting().find(i => !queue.includes(i) || queue.indexOf(i) < at))) {
    const rev = one.rev
    let out, fail
    try {
      const { canvas, frames } = await readFrames(one)
      const photo = one.kind === 'still' && await new Promise(r => canvas.toBlob(r, 'image/png'))
      const kind = frames.length > 1 ? 'moving' : 'still'
      const made = await ask({ kind, frames })
      out = {
        webp: new Blob([made.webp], { type: 'image/webp' }),
        photo: photo || (made.gif ? new Blob([made.gif], { type: 'image/gif' }) : await new Promise(r => canvas.toBlob(r, 'image/png')))
      }
      if (rev === one.rev) one.kind = kind
    } catch (e) { fail = e.message || 'Could not make this sticker' }
    // Skip the result if it was cropped again or removed meanwhile.
    if (rev === one.rev && items.includes(one)) {
      if (out) one.out = out; else one.fail = fail
      remember(one)
    }
    drawPack()
  }
  working = false
}

// ---------- the pack ----------
const pictures = new WeakMap() // keeps one address per finished sticker, so redraws don't flicker
const picture = blob => pictures.get(blob) ?? pictures.set(blob, URL.createObjectURL(blob)).get(blob)
const seen = new Set()
function showPack() {
  if (!items.length) return show('home')
  show('pack')
  drawPack()
}
function drawPack() {
  if ($('pack').hidden) return
  let fresh = 0
  const tiles = items.map((it, i) => {
    const b = document.createElement('button'), name = `${it.kind === 'moving' ? 'Moving sticker' : 'Sticker'} ${i + 1}`
    b.className = 'sticker'
    b.style.setProperty('--tilt', [-4, 3, -2, 5, -3, 2, 4][i % 7] + 'deg')
    b.onclick = () => { queue = [it]; at = 0; editing = true; showCrop() }
    if (it.out) {
      const img = new Image()
      img.src = picture(it.out.webp); img.alt = `Edit ${name.toLowerCase()}`
      b.append(img)
      if (it.kind === 'moving') b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>')
    } else {
      b.classList.add(it.fail ? 'bad' : 'wait')
      b.ariaLabel = it.fail ? `${name}: ${it.fail}. Edit it` : `${name}, getting ready`
      if (it.fail) b.textContent = it.fail
    }
    const key = `${it.id}/${it.rev}/${!!it.out}`
    if (it.out && !seen.has(key)) {
      seen.add(key)
      // Slaps onto the sheet: arrives big, lands flat.
      if (!calm.matches) b.animate([{ opacity: 0, transform: 'scale(1.9) rotate(-18deg) translateY(-30px)' }, { transform: 'scale(.95)', offset: .75 }, { opacity: 1, transform: 'none' }], { duration: 460, easing: OUT, delay: Math.min(fresh++, 8) * 70, fill: 'backwards' })
    }
    return b
  })
  const more = document.createElement('button')
  more.className = 'more'; more.dataset.add = ''; more.ariaLabel = 'Add more'
  more.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
  const focused = [...$('grid').children].findIndex(li => li.contains(document.activeElement))
  $('grid').replaceChildren(...[...tiles, more].map(b => { const li = document.createElement('li'); li.append(b); return li }))
  if (focused >= 0) $('grid').children[focused]?.firstChild.focus()
  settle()

  const left = waiting().length, ready = items.filter(i => i.out)
  const moving = items.filter(i => i.kind === 'moving').length, still = items.length - moving
  $('count').textContent = left ? `Getting ready: ${items.length - left} of ${items.length} done`
    : `${[still && `${still} still`, moving && `${moving} moving`].filter(Boolean).join(', ')}. Tap one to edit it.`
  $('savePhotos').disabled = $('whatsapp').disabled = $('sendPhone').disabled = $('imessage').disabled = left > 0 || !ready.length
  $('savePhotos').lastElementChild.textContent = native || canShare(photoFiles(ready)) ? 'Save to Photos' : 'Download stickers'
}

// ---------- everything that moves on its own ----------
const bodies = new Map() // where each sticker is right now, by its id
let held = null, hand, grab = null, bumpUntil = 0, box, dragged = false
// Notes where every sticker belongs. They glide there by themselves.
function settle() {
  if ($('pack').hidden) return
  const g = $('grid').getBoundingClientRect(), b = document.querySelector('.board').getBoundingClientRect()
  box = { left: b.left - g.left, top: b.top - g.top, right: b.right - g.left, bottom: b.bottom - g.top }
  $('grid').classList.toggle('fits', document.documentElement.scrollHeight <= innerHeight + 1)
  const old = new Map(bodies)
  bodies.clear()
  for (const [i, it] of items.entries()) {
    const li = $('grid').children[i]
    if (!li) break // still being added
    const r = li.offsetWidth / 2, homeX = li.offsetLeft + r, homeY = li.offsetTop + r
    const body = old.get(it.id) ?? { x: homeX, y: homeY, vx: 0, vy: 0, a: 0, va: 0, phase: i * 2.4 }
    bodies.set(it.id, Object.assign(body, { li, r, homeX, homeY }))
  }
  play()
}
new ResizeObserver(settle).observe($('grid'))

let playing = 0, last = 0
function play() { playing ||= requestAnimationFrame(draw) }
function draw(ms) {
  playing = 0
  const time = calm.matches ? 0 : ms / 1000
  if (!$('crop').hidden) {
    for (const slider of [$('zoom'), $('turn')]) {
      const w = slider.clientWidth, at = 16 + (slider.value - slider.min) / (slider.max - slider.min) * (w - 32), [straight, loose] = slider.previousElementSibling.children
      if (!w) continue // the turn slider is hidden on phones
      straight.setAttribute('d', `M4 22H${at}`)
      loose.setAttribute('d', squiggle(at, w - 4, 22, time))
    }
  } else if (!$('pack').hidden) {
    const b = $('savePhotos')
    b.firstElementChild.firstElementChild.setAttribute('d', wavyPill(b.clientWidth, b.clientHeight, time))
    if (!calm.matches) moveAll([...bodies.values()], (ms - last) / 1000, time, box, { held, hand, hits: held || ms < bumpUntil })
    for (const s of bodies.values()) {
      s.li.style.transform = calm.matches ? '' : `translate(${s.x - s.homeX}px, ${s.y - s.homeY}px) rotate(${s.a}deg)`
      s.li.classList.toggle('held', s === held)
    }
  } else return
  last = ms
  if (!calm.matches) play()
}
calm.onchange = play

// Drag a sticker to knock the others about. Listening on the grid survives stickers being redrawn mid-drag.
const grid = $('grid')
grid.onpointerdown = e => {
  const li = e.target.closest('.sticker')?.parentElement
  if (!li || grab || e.button || calm.matches) return
  const s = [...bodies.values()].find(s => s.li === li)
  grab = { id: e.pointerId, s, x: e.clientX, y: e.clientY, dx: s.x - e.clientX, dy: s.y - e.clientY, scroll: scrollY }
  dragged = false
}
grid.onpointermove = e => {
  if (e.pointerId !== grab?.id) return
  if (!e.buttons) return letGo(e)
  if (!held && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 6) return
  if (!held) { grid.setPointerCapture(e.pointerId); held = grab.s; dragged = true }
  hand = { x: e.clientX + grab.dx, y: e.clientY + grab.dy + scrollY - grab.scroll }
}
function letGo(e) {
  if (e.pointerId !== grab?.id) return
  // They stop bumping soon after, so none gets stuck on the wrong side of another.
  if (held) bumpUntil = performance.now() + 1500
  held = grab = null
  setTimeout(() => { dragged = false }) // after the click that follows a drag
}
grid.onpointerup = grid.onpointercancel = letGo
grid.addEventListener('click', e => { if (dragged) e.stopPropagation() }, true)
grid.ondragstart = e => e.preventDefault()

$('name').value = 'My stickers'
try { $('name').value = localStorage.getItem('name') || 'My stickers' } catch {}
$('name').onchange = () => {
  $('name').value = $('name').value.trim() || 'My stickers'
  try { localStorage.setItem('name', $('name').value) } catch {}
}
$('name').onkeydown = e => { if (e.key === 'Enter') e.target.blur() }
$('clear').onclick = () => { $('sure').returnValue = ''; $('sure').showModal() }
$('sure').onclose = () => {
  if ($('sure').returnValue !== 'yes') return
  items = []
  store.clear().catch(() => toast("This device couldn't clear the saved pack."))
  $('name').value = 'My stickers'
  try { localStorage.removeItem('name') } catch {}
  show('home')
}

// ---------- saving and sharing ----------
const ready = () => items.filter(i => i.out)
const photoFiles = list => list.map((it, i) => new File([it.out.photo], `sticker-${i + 1}.${it.out.photo.type.split('/')[1]}`, { type: it.out.photo.type }))
const canShare = files => files.length > 0 && !!navigator.canShare?.({ files })
// Inside the iPhone app this talks to the app's own code. On the website it is undefined.
const native = window.webkit?.messageHandlers?.app
const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(blob) })
// Runs something in the app while the button waits. Gives true if it worked, and shows the reason if not.
async function inApp(button, action, makeData) {
  button.disabled = true
  try { await native.postMessage({ action, ...await makeData() }); return true }
  catch (e) { $('packs').close(); toast(e.message || 'That did not work. Please try again.'); return false }
  finally { button.disabled = false }
}
const bytes = async blob => new Uint8Array(await blob.arrayBuffer())

function download(file) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file); a.download = file.name
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
// True once the person has picked somewhere to send the files. Some browsers say they can share a file and then refuse,
// so there is always a way to download instead.
async function share(files, save) {
  try { await navigator.share({ files }); return true }
  catch (e) { if (e.name !== 'AbortError') { await save(); toast('Saved to your downloads instead.') } return false }
}
const stickerFiles = async () => ({ files: await Promise.all(ready().map(i => base64(i.out.photo))) })
$('savePhotos').onclick = async () => {
  if (native) { if (await inApp($('savePhotos'), 'photos', stickerFiles)) $('guide').showModal(); return }
  const files = photoFiles(ready())
  const save = async () => {
    const zip = {}
    for (const f of files) zip[f.name] = await bytes(f)
    download(new File([zipSync(zip, { level: 0 })], `${fileName($('name').value)}.zip`, { type: 'application/zip' }))
  }
  if (!canShare(files)) await save()
  else if (await share(files, save)) $('guide').showModal()
}

const packTitle = (kind, both) => $('name').value + (both && kind === 'moving' ? ' (moving)' : '')
async function trayPicture(list) {
  const img = new Image()
  img.src = picture(list[0].out.webp)
  await img.decode()
  const tray = makeCanvas(96)
  tray.getContext('2d').drawImage(img, 0, 0, 96, 96)
  return new Promise(r => tray.toBlob(r, 'image/png'))
}
async function packFile({ items: list, kind }, both) {
  const title = packTitle(kind, both)
  const zip = { 'title.txt': strToU8(title), 'author.txt': strToU8('Sticker maker'), 'tray.png': await bytes(await trayPicture(list)) }
  for (const [i, it] of list.entries()) zip[`sticker_${String(i + 1).padStart(2, '0')}.webp`] = await bytes(it.out.webp)
  return new File([zipSync(zip, { level: 0 })], `${fileName(title)}.wastickers`, { type: 'application/octet-stream' })
}
// The shape WhatsApp expects from an app: github.com/WhatsApp/stickers
async function whatsappPack({ items: list, kind }, both) {
  return { pack: {
    // Named after its first sticker, so sending the pack again updates it instead of adding a twin.
    identifier: `pack-${list[0].id}-${kind}`, name: packTitle(kind, both), publisher: 'Sticker maker',
    tray_image: await base64(await trayPicture(list)),
    ...kind === 'moving' && { animated_sticker_pack: true },
    stickers: await Promise.all(list.map(async i => ({ image_data: await base64(i.out.webp), emojis: ['😀'] })))
  } }
}
$('imessage').onclick = async () => {
  if (await inApp($('imessage'), 'imessage', stickerFiles)) toast('Done. In Messages, tap + and choose Sticker maker.')
}
if (native) {
  $('imessage').hidden = false
  $('packsHelp').textContent = 'WhatsApp keeps still and moving stickers in separate packs.'
}
// The file is made before the tap, because Safari only opens its share sheet straight after one.
function packButton(text, file) {
  const b = document.createElement('button')
  b.className = 'big dark'; b.textContent = text
  b.onclick = () => canShare([file]) ? share([file], () => download(file)) : download(file)
  return b
}
$('whatsapp').onclick = async () => {
  const list = packs(ready()), rows = []
  for (const p of list) {
    const row = document.createElement('div'), text = document.createElement('p'), both = list.length > 1
    row.className = 'packrow'
    text.textContent = `${p.kind === 'still' ? 'Still' : 'Moving'} stickers: ${p.items.length}. ${p.problem}`
    row.append(text)
    if (!p.problem) {
      if (native) {
        const b = document.createElement('button')
        b.className = 'big dark'
        b.textContent = `Add ${p.kind} pack to WhatsApp`
        b.onclick = () => inApp(b, 'whatsapp', () => whatsappPack(p, both))
        row.append(b)
      } else row.append(packButton(`Get ${p.kind} pack`, await packFile(p, both)))
    }
    rows.push(row)
  }
  $('packList').replaceChildren(...rows)
  $('packs').showModal()
}

// On a computer: put the packs online for a day or so and show a QR code that opens them on a phone.
$('sendPhone').hidden = !!native
$('sendPhone').onclick = async () => {
  const all = packs(ready()), good = all.filter(p => !p.problem)
  if (!good.length) return $('whatsapp').onclick() // says what is missing
  $('sendPhone').disabled = true
  $('qr').replaceChildren(); $('phoneText').textContent = 'Getting your QR code ready'
  $('phone').showModal()
  try {
    const files = {}
    for (const p of good) { const f = await packFile(p, all.length > 1); files[f.name] = await bytes(f) }
    const code = qrcode(0, 'M')
    code.addData(await send(files)); code.make()
    $('qr').innerHTML = code.createSvgTag({ scalable: true, margin: 0, alt: 'QR code that opens your stickers' })
    $('phoneText').textContent = ['Point your phone\'s camera at the code and tap the link.', ...all.filter(p => p.problem).map(p => `Your ${p.kind} stickers are not included. ${p.problem}`)].join(' ')
  } catch (e) { $('phoneText').textContent = e.message || 'The stickers could not be sent. Please try again.' }
  finally { $('sendPhone').disabled = false }
}
// On the phone: the link from the QR code.
const link = readLink(location.hash)
if (link) {
  $('packsTitle').textContent = 'Your stickers are here'
  $('packsHelp').textContent = 'Loading them now'
  $('packs').showModal()
  receive(link).then(files => {
    $('packsHelp').textContent = 'Tap a pack, then pick Sticker Maker from the list. Add it to WhatsApp from there.'
    $('getApp').hidden = false
    $('packList').replaceChildren(...Object.entries(files).map(([name, data]) => {
      const row = document.createElement('div')
      row.className = 'packrow'
      row.append(packButton(`Open ${name.replace(/\.wastickers$/, '')}`, new File([data], name, { type: 'application/octet-stream' })))
      return row
    }))
  }).catch(e => { $('packsHelp').textContent = e.name === 'OperationError' ? 'This link is damaged. Scan the code again.' : e.message })
  // Closing goes back to the ordinary site.
  $('packs').addEventListener('close', () => location.replace('/'), { once: true })
}

// ---------- start ----------
try {
  items = await store.loadAll()
  if (items.length && $('crop').hidden) showPack()
  convert()
} catch { /* Private browsing can block storage. The site still works, it just won't remember. */ }
