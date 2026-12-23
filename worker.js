// Turns raw frames into files, away from the screen's own thread so animations stay smooth.
import WebP from './vendor/webp-wasm.js'
import { GIFEncoder, quantize, applyPalette } from './vendor/libs.js'
import { SIZE, LIMIT, nextTry, thin, join } from './rules.js'

// Long clips are made in parts and joined, because the encoder needs its own copy of every picture it is working on.
const PART = 60
function encode(webp, frames, quality) {
  if (frames.length <= PART) return encodePart(webp, frames, quality)
  const parts = []
  for (let i = 0; i < frames.length; i += PART) {
    const part = frames.slice(i, i + PART)
    // The encoder trims see-through edges. Nearly see-through corners stop that, so each part fully covers the one before.
    for (const at of [3, SIZE * SIZE * 4 - 1]) part[0].data[at] ||= 1
    parts.push({ file: encodePart(webp, part, quality), ms: part.reduce((s, f) => s + f.ms, 0) })
  }
  return join(parts)
}

function encodePart(webp, frames, quality) {
  const list = new webp.VectorWebPAnimationFrame()
  for (const f of frames) list.push_back({ duration: f.ms, data: f.data, config: { lossless: 0, quality }, has_config: true })
  const out = frames.length > 1
    ? webp.encodeAnimation(SIZE, SIZE, true, list)
    : webp.encode(frames[0].data, SIZE, SIZE, true, { lossless: 0, quality })
  list.delete()
  if (!out?.length) throw new Error('Could not make this sticker')
  return new Uint8Array(out)
}

function fitWebp(webp, frames, limit) {
  let attempt = { quality: 80, frames: frames.length }
  while (attempt) {
    const out = encode(webp, thin(frames, attempt.frames), attempt.quality)
    if (out.length <= limit) return out
    attempt = nextTry(attempt, out.length, limit)
  }
  throw new Error('Too detailed. Try a shorter clip')
}

// One colour set for the whole clip, chosen from a sample of its pixels: choosing per frame takes minutes on busy video.
function makeGif(frames) {
  const total = frames.length * SIZE * SIZE, every = Math.ceil(total / 12000)
  const sample = new Uint32Array(Math.ceil(total / every))
  const pixels = frames.map(f => new Uint32Array(f.data.buffer))
  for (let i = 0; i < sample.length; i++) {
    const at = i * every
    sample[i] = pixels[Math.floor(at / (SIZE * SIZE))][at % (SIZE * SIZE)]
  }
  const clear = pixels.some(p => p.some(c => c >>> 24 < 128))
  const format = clear ? 'rgba4444' : 'rgb565'
  // Colour 0 is kept free for see-through pixels.
  const palette = quantize(new Uint8Array(sample.buffer), clear ? 255 : 256, { format, oneBitAlpha: true })
  if (clear) palette.unshift([0, 0, 0, 0])
  const gif = GIFEncoder()
  frames.forEach(({ data, ms }, i) => {
    const index = applyPalette(data, palette, format)
    if (clear) pixels[i].forEach((c, k) => { if (c >>> 24 < 128) index[k] = 0 })
    gif.writeFrame(index, SIZE, SIZE, { palette: i ? undefined : palette, delay: ms, transparent: clear, transparentIndex: 0, dispose: clear ? 2 : 1 })
  })
  gif.finish()
  return gif.bytes()
}

onmessage = async ({ data: { id, kind, frames, video } }) => {
  try {
    // A fresh copy per sticker hands its memory back to the phone afterwards.
    const webp = await WebP()
    const list = frames.map(f => ({ ms: f.ms, data: new Uint8Array(f.data) }))
    // GIFs count time in hundredths of a second, so a fast video would play at the wrong speed, and be huge.
    const gifList = video ? thin(list, Math.ceil(list.reduce((s, f) => s + f.ms, 0) / 60)) : list
    postMessage({ id, webp: fitWebp(webp, list, LIMIT[kind]), gif: kind === 'moving' ? makeGif(gifList) : null })
  } catch (e) { postMessage({ id, error: e?.message || 'Could not make this sticker' }) }
}
