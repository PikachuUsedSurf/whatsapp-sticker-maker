import { clampCrop, drawRect, reshape, snap, wrap, packs, fileName, MAX_SECONDS } from './rules.js'
import { squiggle, wavyPill, step as moveAll } from './motion.js'
import { inspect, readFrames, filmstrip, makeCanvas } from './media.js'
import { zipSync, strToU8, qrcode } from './vendor/libs.js'
import { send, receive, readLink } from './share.js'
import { openSound, makeSound } from './sound.js'
import * as store from './store.js'

const $ = id => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const OUT = 'cubic-bezier(.16, 1, .3, 1)'
let items = []     // every sticker in the open pack
let pack = 0       // which pack is open. The website only has pack 0; the app can keep many
let queue = []     // stickers waiting to be cropped, and which one is showing
let at = 0
let editing = false // true when a sticker was opened from the pack

// ---------- small helpers ----------
let toastTimer
function toast(text, undo) {
  // An open window covers the rest of the page, so the message goes inside it.
  ;(document.querySelector('dialog[open]') ?? document.body).append($('toast'))
  $('toast').hidden = false
  $('toast').textContent = text
  if (undo) {
    const b = document.createElement('button')
    b.className = 'link'; b.textContent = 'Undo'
    b.onclick = () => { $('toast').hidden = true; undo() }
    $('toast').append(b)
  }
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
      const item = { id: Date.now() * 1000 + Math.floor(Math.random() * 1000), pack, file, rev: 0, crop: { x: 0, y: 0, z: 1, r: 0 }, ...await inspect(file) }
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
  draft = { crop: { ...item.crop, r: item.crop.r || 0 }, start: item.start, len: item.len, sound: item.sound }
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
  $('sound').hidden = !native
  setSound(draft.sound)
  place()
  $('cropTitle').focus({ preventScroll: true })
}
function dropPreview() {
  hush(); heard = null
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
function fillLengths(select, longest, chosen, extra = chosen) {
  const choices = [...new Set([1, 2, 3, 5, 8].filter(n => n < longest - .05).concat(longest, extra))].sort((a, b) => a - b)
  select.replaceChildren(...choices.map(n => new Option(`${+n.toFixed(1)} seconds long`, n)))
  select.value = chosen
}
function setClip() {
  const longest = Math.min(MAX_SECONDS, item.dur)
  fillLengths($('len'), longest, draft.len, item.len)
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

// ---------- sounds, which only the app can give to WhatsApp ----------
// A sticker's sound is { id, own } for the video's own sound, or { id, file, dur, start, len } for a picked one.
let heard = null, speaker, playingSound = null // the opened sound, and what is playing now
function setSound(sound) {
  hush()
  draft.sound = sound
  const part = !!sound && !sound.own && sound.dur > 1
  $('soundText').textContent = !sound ? 'Sound for WhatsApp' : sound.own ? "The video's sound" : 'Your sound'
  $('soundOwn').hidden = !!sound || item.type !== 'video'
  $('soundPick').hidden = !!sound
  $('hear').hidden = $('soundOff').hidden = !sound
  $('soundPart').hidden = !part
  if (!part) return
  fillLengths($('soundLen'), Math.min(MAX_SECONDS, sound.dur), sound.len)
  placeSound()
}
function placeSound() {
  const { dur, len } = draft.sound, start = Math.min(draft.sound.start, dur - len)
  draft.sound = { ...draft.sound, start }
  $('soundStart').max = dur - len; $('soundStart').value = start
  $('soundText').textContent = `Sound from ${seconds(start)} to ${seconds(start + len)}`
}
async function chooseSound(file, own) {
  const mine = item
  $('soundOwn').disabled = $('soundPick').disabled = true
  try {
    const opened = await openSound(file)
    if (item !== mine || $('crop').hidden) return
    heard = opened
    setSound({ id: Date.now(), ...own ? { own } : { file, dur: heard.duration, start: 0, len: Math.min(MAX_SECONDS, heard.duration) } })
  } catch (e) { toast(/10 minutes/.test(e.message) ? e.message : own ? 'No sound was found in this video.' : "Couldn't open a sound in that file.") }
  finally { $('soundOwn').disabled = $('soundPick').disabled = false }
}
function hush() {
  playingSound?.stop(); playingSound = null
  $('hear').textContent = 'Play'
}
$('soundOwn').onclick = () => chooseSound(item.file, true)
$('soundPick').onclick = () => $('soundFile').click()
$('soundFile').onchange = e => { if (e.target.files[0]) chooseSound(e.target.files[0]); e.target.value = '' }
$('soundOff').onclick = () => { heard = null; setSound() }
$('soundStart').oninput = e => { hush(); draft.sound = { ...draft.sound, start: +e.target.value }; placeSound() }
$('soundLen').onchange = e => { hush(); draft.sound = { ...draft.sound, len: +e.target.value }; placeSound() }
$('hear').onclick = async () => {
  if (playingSound) return hush()
  speaker ??= new AudioContext()
  speaker.resume() // iPhones only allow this straight after a tap
  const mine = item
  try { heard ??= await openSound(draft.sound.own ? item.file : draft.sound.file) } catch { return toast("Couldn't play this sound.") }
  if (item !== mine || !draft.sound || playingSound) return
  const { start, len } = draft.sound.own ? draft : draft.sound, now = new AudioBufferSourceNode(speaker, { buffer: heard })
  now.connect(speaker.destination)
  now.onended = () => { if (playingSound === now) hush() }
  now.start(0, start, len)
  playingSound = now
  if (draft.sound.own && preview.readyState) preview.currentTime = start
  $('hear').textContent = 'Stop'
}

let leaving = false
async function step(keep) {
  if (leaving) return
  leaving = true
  if (keep && JSON.stringify(draft) !== JSON.stringify({ crop: item.crop, start: item.start, len: item.len, sound: item.sound })) {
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
// Videos made by older versions were choppy, so they are made once more. Until then the old one stays in place.
const waiting = () => items.filter(i => !i.fail && (!i.out || i.type === 'video' && i.out.smooth !== 3))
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
      const made = await ask({ kind, frames, video: one.type === 'video' })
      const files = {
        smooth: 3, // goes up when videos get smoother, so saved ones are made again
        webp: new Blob([made.webp], { type: 'image/webp' }),
        photo: photo || (made.gif ? new Blob([made.gif], { type: 'image/gif' }) : await new Promise(r => canvas.toBlob(r, 'image/png')))
      }
      if (one.sound) files.sound = await (one.sound.own ? makeSound(one.file, one.start, one.len) : makeSound(one.sound.file, one.sound.start, one.sound.len))
      if (rev === one.rev) one.kind = kind
      out = files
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
function showHome() {
  show('home')
  if (native) store.loadAll().then(all => { $('toShelf').hidden = !all.length }).catch(() => {})
}
function showPack() {
  if (!items.length) return showHome()
  show('pack')
  drawPack()
}
function quickDelete(gone) {
  items = items.filter(i => i !== gone)
  const removed = store.remove(gone.id).catch(() => {})
  showPack()
  toast('Sticker deleted.', async () => {
    await removed
    await remember(gone)
    if (packOf(gone) === pack) items = [...items, gone].sort((a, b) => a.id - b.id)
    if (!$('shelf').hidden) showShelf()
    else if ($('crop').hidden) showPack()
    convert()
  })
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
      if (it.out.sound) { b.insertAdjacentHTML('beforeend', '<svg class="loud" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM17 9c1.5 2 1.5 4 0 6"/></svg>'); img.alt += ', with sound' }
    } else {
      b.classList.add(it.fail ? 'bad' : 'wait')
      b.ariaLabel = it.fail ? `${name}: ${it.fail}. Edit it` : `${name}, getting ready`
      if (it.fail) b.textContent = it.fail
    }
    const x = document.createElement('button')
    x.className = 'delete'; x.ariaLabel = `Delete ${name.toLowerCase()}`
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
    x.onclick = () => quickDelete(it)
    const key = `${it.id}/${it.rev}/${!!it.out}`
    if (it.out && !seen.has(key)) {
      seen.add(key)
      // Slaps onto the sheet: arrives big, lands flat.
      if (!calm.matches) b.animate([{ opacity: 0, transform: 'scale(1.9) rotate(-18deg) translateY(-30px)' }, { transform: 'scale(.95)', offset: .75 }, { opacity: 1, transform: 'none' }], { duration: 460, easing: OUT, delay: Math.min(fresh, 8) * 70, fill: 'backwards' })
      if (!calm.matches) x.animate([{ scale: 0 }, { scale: 1.25, offset: .7 }, { scale: 1 }], { duration: 300, easing: OUT, delay: 380 + Math.min(fresh++, 8) * 70, fill: 'backwards' })
    }
    return [b, x]
  })
  const more = document.createElement('button')
  more.className = 'more'; more.dataset.add = ''; more.ariaLabel = 'Add more'
  more.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
  const focused = [...$('grid').children].findIndex(li => li.contains(document.activeElement))
  $('grid').replaceChildren(...[...tiles, [more]].map(parts => { const li = document.createElement('li'); li.append(...parts); return li }))
  if (focused >= 0) $('grid').children[focused]?.firstChild.focus()
  settle()

  const left = waiting().length, ready = items.filter(i => i.out)
  const moving = items.filter(i => i.kind === 'moving').length, still = items.length - moving
  $('count').textContent = left ? `Getting ready: ${items.length - left} of ${items.length} done`
    : `${[still && `${still} still`, moving && `${moving} moving`].filter(Boolean).join(', ')}. Tap one to edit it.`
  $('savePhotos').disabled = $('whatsapp').disabled = $('sendPhone').disabled = $('imessage').disabled = $('split').disabled = left > 0 || !ready.length
  $('savePhotos').lastElementChild.textContent = native ? 'Photos' : canShare(photoFiles(ready)) ? 'Save to Photos' : 'Download stickers'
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
    for (const b of $('save').children) if (b.clientWidth) b.firstElementChild.firstElementChild.setAttribute('d', wavyPill(b.clientWidth, b.clientHeight, time))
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
const nameOf = id => { try { return localStorage.getItem(id ? `name-${id}` : 'name') || 'My stickers' } catch { return 'My stickers' } }
function saveName(id, name) { try { localStorage.setItem(id ? `name-${id}` : 'name', name) } catch {} }
try { pack = +localStorage.getItem('pack') || 0 } catch {}
$('name').value = nameOf(pack)
$('name').onchange = () => {
  $('name').value = $('name').value.trim() || 'My stickers'
  saveName(pack, $('name').value)
}
$('name').onkeydown = e => { if (e.key === 'Enter') e.target.blur() }
let whenSure
function askFirst(act) { whenSure = act; $('sure').returnValue = ''; $('sure').showModal() }
$('sure').onclose = () => { if ($('sure').returnValue === 'yes') whenSure() }
$('clear').onclick = () => native ? showShelf() : askFirst(() => {
  items = []
  store.clear().catch(() => toast("This device couldn't clear the saved pack."))
  $('name').value = 'My stickers'
  try { localStorage.removeItem('name') } catch {}
  show('home')
})

// ---------- the shelf of saved packs, in the app ----------
// Every sticker is saved as it changes and knows its pack, so a pack exists as long as it has stickers.
const FACE = '<svg class="face" viewBox="0 0 72 26" aria-hidden="true"><path class="eyes" d="M18 8v3M54 8v3"/><path d="M29 14c0 6 7 6 7 0 0 6 7 6 7 0M2 12l8 2M2 21l8-2M70 12l-8 2M70 21l-8-2"/></svg>'
const packOf = it => it.pack ?? 0 // Stickers saved by the first version have no pack.
function openPack(id, stickers) {
  pack = id; items = stickers
  seen.clear() // so the stickers stamp themselves onto the sheet again
  try { localStorage.setItem('pack', id) } catch {}
  $('name').value = nameOf(id)
  showPack()
  convert()
}
async function showShelf() {
  if (!$('busy').hidden) return // still adding pictures to this pack
  const found = await fillShelf()
  if (found === 0) { items = []; showHome() }
  if (!found) return
  show('shelf')
  $('shelfTitle').focus({ preventScroll: true })
}
// Gives the number of saved stickers, or nothing if they couldn't be read.
async function fillShelf() {
  let all
  try { all = await store.loadAll() } catch { return toast("Your saved packs couldn't be opened. Please try again.") }
  const shelf = all.reduce((m, it) => m.set(packOf(it), [...m.get(packOf(it)) ?? [], it]), new Map())
  const oldest = [...shelf.keys()].sort((a, b) => a - b)
  // The pack with the newest sticker comes first.
  $('shelfList').replaceChildren(...[...shelf].sort((a, b) => b[1].at(-1).id - a[1].at(-1).id).map(([id, stickers]) => {
    const li = document.createElement('li'), open = document.createElement('button'), bin = document.createElement('button')
    const name = document.createElement('strong'), count = document.createElement('span'), covers = stickers.filter(i => i.out).slice(0, 3)
    // The pack's own stickers peek out from behind a cat.
    const peek = (covers.length ? covers.map(i => picture(i.out.webp)) : ['art/cat.svg']).map(src => Object.assign(new Image(), { alt: '', src }))
    li.className = `cat fur${oldest.indexOf(id) % 4}`
    li.style.setProperty('--wait', `${-(id % 47) / 10}s`) // so they don't all blink at once
    name.textContent = nameOf(id)
    count.textContent = `${stickers.length} sticker${stickers.length > 1 ? 's' : ''}`
    open.className = 'open'; open.append(...peek, name, count)
    open.insertAdjacentHTML('beforeend', FACE)
    open.onclick = async () => {
      if (leaving) return
      leaving = true
      // The cat ducks and its stickers jump out.
      move(li, [{ transform: 'none' }, { transform: 'scale(1.06, .88)', offset: .35 }, { transform: 'scale(.97, 1.05)' }], 340)
      await Promise.all(peek.map((img, i) => move(img, [{ transform: 'none' }, { transform: `translate(${(i - (peek.length - 1) / 2) * 24}px, -46px) scale(1.2)` }], 340)))
      leaving = false
      openPack(id, stickers)
    }
    bin.className = 'delete'; bin.ariaLabel = `Delete ${nameOf(id)}`
    bin.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
    bin.onclick = () => {
      $('sureTitle').textContent = `Delete ${nameOf(id)}?`
      $('sureText').textContent = 'This deletes the pack from this app. Stickers already in WhatsApp, iMessage or Photos stay there.'
      askFirst(async () => {
        if (id === pack) items = []
        try { await Promise.all(stickers.map(i => store.remove(i.id))) } catch { toast("The pack couldn't be deleted. Please try again.") }
        try { localStorage.removeItem(id ? `name-${id}` : 'name') } catch {}
        showShelf()
      })
    }
    li.append(open, bin)
    return li
  }))
  return all.length
}
$('toShelf').onclick = showShelf
$('newPack').onclick = () => {
  const id = Date.now(), n = $('shelfList').children.length + 1
  saveName(id, `My stickers ${n}`)
  openPack(id, [])
}

// ---------- swiping back, in the app: from a pack to My packs, and from there to the first page ----------
const behind = { pack: 'shelf', shelf: 'home' }
let swipe = null, swiped = false
function startSwipe(e) {
  const from = document.querySelector('.screen:not([hidden])')
  // Stickers have their own dragging.
  if (swipe || leaving || !e.isPrimary || e.button || !behind[from?.id] || !$('busy').hidden || e.target.closest('.sticker, input, dialog, #toast')) return
  swipe = { from, id: e.pointerId, x: e.clientX, y: e.clientY, by: 0, speed: 0, time: e.timeStamp }
}
function moveSwipe(e) {
  if (e.pointerId !== swipe?.id || swipe.ending) return
  const by = e.clientX - swipe.x, down = Math.abs(e.clientY - swipe.y)
  if (!swipe.to) {
    if (Math.max(Math.abs(by), down) < 10) return
    if (by < down) { swipe = null; return } // scrolling, or going left
    swipe.to = $(behind[swipe.from.id])
    swipe.ready = swipe.to.id === 'shelf' ? fillShelf() : 1
    if (swipe.to.id === 'home') $('toShelf').hidden = false
    swipe.to.hidden = false
    swipe.to.classList.add('under'); swipe.from.classList.add('over')
    swipe.from.setPointerCapture(e.pointerId)
    swiped = true
  }
  // Averaged over the last few readings, because a single one jumps about.
  const share = Math.min(1, (e.timeStamp - swipe.time) / 60)
  swipe.speed += ((by - swipe.by) / Math.max(1, e.timeStamp - swipe.time) - swipe.speed) * share
  swipe.by = Math.max(0, by); swipe.time = e.timeStamp
  slide(swipe.by)
}
// The page on top follows the finger. The one behind it moves a little too, so it seems further away.
function slide(by, ms) {
  for (const [el, at] of [[swipe.from, by], [swipe.to, (by - innerWidth) / 4]]) {
    const was = el.style.translate
    el.style.translate = `${at}px`
    if (ms) swipe.done = move(el, [{ translate: was }, { translate: `${at}px` }], ms)
  }
  return swipe.done
}
async function endSwipe(e) {
  if (e.pointerId !== swipe?.id || swipe.ending) return
  if (!swipe.to) { swipe = null; return }
  swipe.ending = true
  setTimeout(() => { swiped = false }) // after the click that can follow
  const { from, to, by, speed, ready } = swipe
  const far = e.type === 'pointerup' && (by > innerWidth * .35 && speed > -.3 || speed > .3), go = far && await ready
  await slide(go ? innerWidth : 0, 380)
  for (const el of [from, to]) { el.classList.remove('under', 'over'); el.style.translate = '' }
  swipe = null
  if (!go) to.hidden = true
  else if (to.id === 'home') $('newPack').onclick() // pictures added there start a new pack, instead of joining the last one
  else { show('shelf'); $('shelfTitle').focus({ preventScroll: true }) }
}

// ---------- saving and sharing ----------
const ready = () => items.filter(i => i.out)
const photoFiles = list => list.map((it, i) => new File([it.out.photo], `sticker-${i + 1}.${it.out.photo.type.split('/')[1]}`, { type: it.out.photo.type }))
const canShare = files => files.length > 0 && !!navigator.canShare?.({ files })
// Inside the iPhone app this talks to the app's own code. On the website it is undefined.
const native = window.webkit?.messageHandlers?.app
if (native) {
  document.body.classList.add('app')
  addEventListener('pointerdown', startSwipe); addEventListener('pointermove', moveSwipe)
  addEventListener('pointerup', endSwipe); addEventListener('pointercancel', endSwipe)
  addEventListener('click', e => { if (swiped) { e.stopPropagation(); e.preventDefault() } }, true)
  $('touchHelp').textContent = 'Pinch to zoom, twist to turn'
  $('clear').textContent = 'My packs'; $('clear').className = 'cat'
  // Asks the iPhone not to clear the saved packs when it runs low on space.
  navigator.storage?.persist?.().catch(() => {})
}
const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(blob) })
// Runs something in the app while the button waits. Gives true if it worked, and shows the reason if not.
async function inApp(button, action, makeData) {
  button.disabled = true
  try { await native.postMessage({ action, ...await makeData() }); hop(); return true }
  catch (e) { $('packs').close(); toast(e.message || 'That did not work. Please try again.'); return false }
  finally { button.disabled = false }
}
// Every sticker jumps for joy. They land back in place by themselves.
function hop() { for (const s of bodies.values()) { s.vy = -500; s.va = s.phase % 2 < 1 ? 90 : -90 } }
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
  const zip = { 'title.txt': strToU8(title), 'author.txt': strToU8('Meowstamp'), 'tray.png': await bytes(await trayPicture(list)) }
  for (const [i, it] of list.entries()) zip[`sticker_${String(i + 1).padStart(2, '0')}.webp`] = await bytes(it.out.webp)
  return new File([zipSync(zip, { level: 0 })], `${fileName(title)}.wastickers`, { type: 'application/octet-stream' })
}
// The shape WhatsApp expects from an app: github.com/WhatsApp/stickers
async function whatsappPack({ items: list, kind }, both) {
  return { pack: {
    // Named after its first sticker, so sending the pack again updates it instead of adding a twin.
    identifier: `pack-${list[0].id}-${kind}`, name: packTitle(kind, both), publisher: 'Meowstamp',
    tray_image: await base64(await trayPicture(list)),
    ...kind === 'moving' && { animated_sticker_pack: true },
    stickers: await Promise.all(list.map(async i => ({ image_data: await base64(i.out.webp), emojis: ['😀'], ...i.out.sound && { sound_data: await base64(i.out.sound) } })))
  } }
}
// In the app, Save pulls apart into two buttons. A tap does it as well as a hold, so nobody has to find out about holding.
let holding
function split(open) {
  $('save').classList.toggle('apart', open)
  if (open) $('savePhotos').focus({ preventScroll: true })
}
$('split').onclick = () => split(true)
$('split').onpointerdown = () => { holding = setTimeout(split, 300, true) }
$('split').onpointerup = $('split').onpointercancel = $('split').onpointerleave = () => clearTimeout(holding)
$('split').oncontextmenu = e => e.preventDefault()
addEventListener('pointerdown', e => { if (!$('save').contains(e.target)) split(false) })
$('save').onkeydown = e => { if (e.key === 'Escape' && $('save').classList.contains('apart')) { split(false); $('split').focus() } }
$('imessage').onclick = async () => {
  if (await inApp($('imessage'), 'imessage', stickerFiles)) toast('Done. In Messages, tap + and choose Meowstamp.')
}
if (native) {
  $('imessage').hidden = $('split').hidden = false
  $('savePhotos').ariaLabel = 'Save to Photos'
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

// The stickers on the first page wobble when poked.
document.querySelector('.sheet').onpointerdown = e => {
  if (e.target.matches('img')) move(e.target, [{ transform: 'none' }, { transform: 'scale(1.2, .8) rotate(-10deg)' }, { transform: 'scale(.9, 1.15) rotate(8deg)' }, { transform: 'scale(1.06) rotate(-4deg)' }, { transform: 'none' }], 600)
}

// The website's small sample: a cat's paw reaches in and stamps a sticker where the paper was tapped.
const paper = $('paper'), stamps = ['cat', 'ramen', 'duck', 'frog', 'cake', 'dog']
let stamped = 0
function stamp(x, y) {
  const sticker = new Image(), spot = { left: x + '%', top: y + '%' }
  sticker.src = `art/${stamps[stamped++ % stamps.length]}.svg`; sticker.alt = ''
  Object.assign(sticker.style, spot, { rotate: Math.random() * 40 - 20 + 'deg' })
  paper.append(sticker)
  if (paper.querySelectorAll('img').length > 12) paper.querySelector('img').remove()
  if (calm.matches) return
  paper.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 130 700"><path fill="#ffb45e" d="M22 0h86v618c14 8 20 22 18 38-2 20-16 32-32 30-8 10-18 14-29 14s-21-4-29-14c-16 2-30-10-32-30-2-16 4-30 18-38z"/><path fill="none" stroke="#e08a2e" stroke-width="9" stroke-linecap="round" d="M26 470h26M26 510h34M104 490h-26M104 530h-34M46 660v22M84 660v22"/></svg>')
  const paw = paper.lastChild, away = 'translateY(-720px) rotate(5deg)'
  Object.assign(paw.style, spot)
  paw.animate([{ transform: away, easing: 'cubic-bezier(.5, 0, .9, .6)' }, { transform: 'none', offset: .36 }, { transform: 'translateY(10px) scaleX(1.12)', offset: .46 }, { transform: 'none', offset: .56, easing: 'cubic-bezier(.5, 0, .3, 1)' }, { transform: away }], 760).onfinish = () => paw.remove()
  sticker.animate([{ transform: 'scale(1.25, .7)', opacity: 0 }, { transform: 'scale(1.25, .7)', opacity: 1, offset: .02 }, { transform: 'scale(.9, 1.14)', offset: .4 }, { transform: 'scale(1.05, .97)', offset: .7 }, { transform: 'none' }], { duration: 520, delay: 300, fill: 'backwards' })
}
paper.onclick = e => {
  if (!e.detail) return stamp(15 + Math.random() * 70, 20 + Math.random() * 60) // pressed with a keyboard
  stamp(e.offsetX / paper.offsetWidth * 100, e.offsetY / paper.offsetHeight * 100)
}
// It shows how it works by itself, the first time the paper is on screen.
new IntersectionObserver(([seen], me) => {
  if (!seen.isIntersecting) return
  me.disconnect()
  for (const [i, at] of [[22, 34], [72, 30], [46, 68]].entries()) setTimeout(stamp, i * 420, ...at)
}, { threshold: .6 }).observe(paper)

// ---------- start ----------
try {
  const all = await store.loadAll()
  items = all.filter(it => packOf(it) === pack)
  if (items.length && $('crop').hidden) showPack()
  else if (native && all.length) await showShelf()
  convert()
} catch { /* Private browsing can block storage. The site still works, it just won't remember. */ }
