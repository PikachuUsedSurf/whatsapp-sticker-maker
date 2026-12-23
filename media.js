// Opens photos, GIFs and videos, and reads the frames that end up in a sticker.
import { parseGIF, decompressFrame } from './vendor/libs.js'
import { SIZE, MAX_SECONDS, drawRect, thin } from './rules.js'

// shortcut: 180 frames is 180 MB of raw pixels; stream frames to the worker if iPhones run out of memory.
const MAX_FRAMES = 180
const MAX_SIDE = 4096

export const makeCanvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h })

export const once = (el, good, ms = 15000) => new Promise((ok, no) => {
  const stop = new AbortController(), end = (f, v) => { stop.abort(); clearTimeout(t); f(v) }
  const t = setTimeout(() => end(no, new Error('Took too long to open')), ms)
  el.addEventListener(good, () => end(ok), { signal: stop.signal })
  el.addEventListener('error', () => end(no, new Error('Could not open this file')), { signal: stop.signal })
})

// Finds how many pictures a second a video was filmed at, up to 60, by looking at which ones turn up over a few tiny steps.
async function filmedAt(v, start) {
  const seen = new Set()
  for (let i = 0; i <= 8; i++) seen.add(await seek(v, start + i / 60 + .004))
  seen.delete(undefined)
  const times = [...seen].sort((a, b) => a - b), rate = (times.length - 1) / (times.at(-1) - times[0])
  if (!(rate > 0)) return { rate: 30, first: start }
  return { rate: [10, 12, 15, 20, 24, 25, 30, 48, 50, 60].reduce((a, b) => Math.abs(b - rate) < Math.abs(a - rate) ? b : a), first: times[0] }
}

async function openImage(file) {
  const img = new Image()
  img.src = URL.createObjectURL(file)
  try { await img.decode() } finally { URL.revokeObjectURL(img.src) }
  if (!img.naturalWidth) throw new Error('Could not open this file')
  return img
}

async function openVideo(file) {
  const v = document.createElement('video')
  v.muted = v.playsInline = true
  v.preload = 'auto'
  v.src = URL.createObjectURL(file)
  try {
    const ready = once(v, 'loadeddata')
    v.load()
    await ready
    // Some recordings only learn their length once you jump to the end.
    if (!Number.isFinite(v.duration)) { const known = once(v, 'seeked'); v.currentTime = 1e7; await known }
    if (!v.videoWidth || !(v.duration > 0) || !Number.isFinite(v.duration)) throw new Error('Could not open this file')
    // Safari can hand back blank frames until a video has played once.
    await v.play().then(() => v.pause()).catch(() => {})
    return v
  } catch (e) { closeVideo(v); throw e }
}
function closeVideo(v) { URL.revokeObjectURL(v.src); v.removeAttribute('src'); v.load() }

// Gives the time of the picture now showing, if the browser tells.
async function seek(v, t) {
  const done = once(v, 'seeked'), shown = new Promise(ok => v.requestVideoFrameCallback?.((now, about) => ok(about.mediaTime)))
  v.currentTime = Math.min(t, v.duration - 0.01)
  await done
  // Safari can say it has moved while still showing the old picture. Not every jump reports a new one, so don't wait long.
  return Promise.race([shown, new Promise(ok => setTimeout(ok, 100))])
}

// Browsers treat GIF delays under 20 ms as 100 ms, so do the same.
const gifMs = f => { const d = (f.gce?.delay ?? 0) * 10; return d < 20 ? 100 : d }

function openGif(buffer) {
  const gif = parseGIF(buffer), { width: w, height: h } = gif.lsd
  const list = gif.frames.filter(f => f.image)
  if (!w || !h || w > MAX_SIDE || h > MAX_SIDE || !list.length) throw new Error('Could not open this file')
  return { w, h, list, gct: gif.gct, dur: list.reduce((s, f) => s + gifMs(f), 0) / 1000 }
}

// Plays the GIF onto a canvas, since each frame only stores what changed since the last one.
function* playGif({ w, h, list, gct }) {
  const full = makeCanvas(w, h), ctx = full.getContext('2d', { willReadFrequently: true })
  const patch = makeCanvas(1), pctx = patch.getContext('2d')
  let t = 0
  for (const raw of list) {
    const f = decompressFrame(raw, gct, true), { left, top, width, height } = f.dims
    const before = f.disposalType === 3 ? ctx.getImageData(0, 0, w, h) : null
    patch.width = width; patch.height = height
    pctx.putImageData(new ImageData(f.patch, width, height), 0, 0)
    ctx.drawImage(patch, left, top)
    const ms = gifMs(raw)
    yield { canvas: full, t, ms }
    t += ms / 1000
    if (f.disposalType === 2) ctx.clearRect(left, top, width, height)
    if (before) ctx.putImageData(before, 0, 0)
  }
}

const isGif = async file => new TextDecoder().decode(await file.slice(0, 4).arrayBuffer()) === 'GIF8'
const isVideo = file => file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name)

// Looks at a file and says what it is. Throws if it can't be opened.
// shortcut: animated WebP and PNG files count as still pictures; add a reader for them if people ask.
export async function inspect(file) {
  if (isVideo(file)) {
    const v = await openVideo(file)
    const info = { type: 'video', kind: 'moving', w: v.videoWidth, h: v.videoHeight, dur: v.duration, start: 0, len: Math.min(3, v.duration) }
    closeVideo(v)
    return info
  }
  if (await isGif(file)) {
    const { w, h, list, dur } = openGif(await file.arrayBuffer())
    if (list.length > 1) return { type: 'gif', kind: 'moving', w, h, dur, start: 0, len: Math.min(MAX_SECONDS, dur) }
  }
  const img = await openImage(file)
  return { type: 'image', kind: 'still', w: img.naturalWidth, h: img.naturalHeight }
}

function painter(item) {
  const canvas = makeCanvas(SIZE), ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  const { dx, dy, dw, dh } = drawRect(item.w, item.h, item.crop, SIZE)
  return {
    canvas,
    paint(source) {
      ctx.clearRect(0, 0, SIZE, SIZE)
      ctx.save()
      ctx.translate(dx + dw / 2, dy + dh / 2)
      ctx.rotate((item.crop.r || 0) * Math.PI / 180) // Packs saved before turning existed have no r.
      ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh)
      ctx.restore()
      return ctx.getImageData(0, 0, SIZE, SIZE).data.buffer
    }
  }
}

// Returns the cropped frames as raw pixels, plus the canvas holding the last one.
export async function readFrames(item) {
  const { canvas, paint } = painter(item)
  if (item.type === 'image') return { canvas, frames: [{ data: paint(await openImage(item.file)), ms: 0 }] }

  const end = item.start + item.len
  if (item.type === 'gif') {
    const gif = openGif(await item.file.arrayBuffer())
    let t = 0
    const wanted = gif.list.map((f, i) => { const at = t; t += gifMs(f) / 1000; return { i, at, ms: gifMs(f) } })
      .filter(f => f.at + f.ms / 1000 > item.start + .001 && f.at < end - .001)
    const keep = new Map(thin(wanted, MAX_FRAMES).map(f => [f.i, f.ms]))
    const frames = []
    let i = 0
    for (const f of playGif(gif)) {
      if (keep.has(i)) frames.push({ data: paint(f.canvas), ms: keep.get(i) })
      if (++i > Math.max(...keep.keys())) break
    }
    return { canvas, frames }
  }

  const v = await openVideo(item.file)
  try {
    // The speed it was filmed at, or an even part of that, so the movement doesn't stutter.
    let { rate, first } = await filmedAt(v, item.start)
    while (item.len * rate > MAX_FRAMES) rate /= 2
    const n = Math.max(2, Math.round(item.len * rate)), at = i => Math.round(i * 1000 / rate)
    const frames = []
    for (let i = 0; i < n; i++) {
      await seek(v, first + i / rate + .008) // just inside a picture, because landing on its edge can give the one before
      frames.push({ data: paint(v), ms: at(i + 1) - at(i) })
    }
    return { canvas, frames }
  } finally { closeVideo(v) }
}

// Draws small pictures across the clip bar. Stops early once `current()` turns false.
export async function filmstrip(item, canvas, current) {
  const n = 7, ctx = canvas.getContext('2d'), w = canvas.width / n, h = canvas.height
  const put = (src, i) => {
    const s = Math.max(w / item.w, h / item.h), cw = w / s, ch = h / s
    ctx.drawImage(src, (item.w - cw) / 2, (item.h - ch) / 2, cw, ch, i * w, 0, w, h)
  }
  const at = i => (i + .5) / n * item.dur
  if (item.type === 'gif') {
    let i = 0
    for (const f of playGif(openGif(await item.file.arrayBuffer())))
      while (i < n && at(i) < f.t + f.ms / 1000) put(f.canvas, i++)
    return
  }
  const v = await openVideo(item.file)
  try { for (let i = 0; i < n && current(); i++) { await seek(v, at(i)); if (current()) put(v, i) } }
  finally { closeVideo(v) }
}
