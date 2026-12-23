// Turns a stretch of a sound or video into the kind of sound WhatsApp plays with a sticker: Opus, up to 10 seconds.
// The rules are in github.com/WhatsApp/stickers. One bad sound makes WhatsApp refuse the whole pack, so they are checked here.
import { once } from './media.js'

const RATE = 48000
const LONGEST = 9.9 // The encoder rounds up a little, and WhatsApp refuses anything over 10 seconds.
const LEAD = 3528   // The encoder drops this much of the beginning, so give it silence to drop.
const SLICE = 960   // 20 ms at a time. The encoder adds one slice of silence at the end, so keep it short.
const BIGGEST = 256 * 1024

// Reads a file's sound. Works on sound files and videos.
export async function openSound(file) {
  const el = document.createElement('audio')
  el.preload = 'metadata'
  el.src = URL.createObjectURL(file)
  try {
    const known = once(el, 'loadedmetadata')
    el.load()
    await known
    // Opening a sound unpacks all of it, and an iPhone closes pages that use too much memory.
    if (Number.isFinite(el.duration) && el.duration > 600) throw new Error('Pick a sound shorter than 10 minutes.')
  } finally { URL.revokeObjectURL(el.src); el.removeAttribute('src') }
  return new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer())
}

export async function makeSound(file, start, len) {
  const source = await openSound(file)
  const ctx = new OfflineAudioContext(1, LEAD + Math.ceil(Math.max(.1, Math.min(len, LONGEST, source.duration - start)) * RATE), RATE)
  const player = new AudioBufferSourceNode(ctx, { buffer: source })
  player.connect(ctx.destination)
  player.start(LEAD / RATE, start)
  const samples = (await ctx.startRendering()).getChannelData(0)
  even(samples)
  const bytes = await encode(samples)
  if (bytes.length > BIGGEST || opusSeconds(bytes) > 10) throw new Error('This sound is too long. Pick a shorter part')
  return new Blob([bytes], { type: 'audio/ogg' })
}

// Brings quiet and loud sounds to about the same loudness, without letting the peaks crackle.
export function even(samples) {
  let peak = 0, sum = 0
  for (const s of samples) { peak = Math.max(peak, Math.abs(s)); sum += s * s }
  if (peak < .001) throw new Error('That part is silent. Pick another part')
  const gain = Math.min(.12 / Math.sqrt(sum / samples.length), .9 / peak)
  for (let i = 0; i < samples.length; i++) samples[i] *= gain
}

// Reads the length the way WhatsApp does: from the last page's position, less the part that is dropped.
export function opusSeconds(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  for (let i = bytes.length - 27; i >= 0; i--)
    if (view.getUint32(i) === 0x4f676753) return (Number(view.getBigUint64(i + 6, true)) - view.getUint16(38, true)) / RATE
  return Infinity
}

function encode(samples) {
  return new Promise((ok, no) => {
    const worker = new Worker('vendor/opus-encoder.js'), pages = []
    const end = (f, v) => { worker.terminate(); f(v) }
    worker.onerror = () => end(no, new Error('This sound could not be used'))
    worker.onmessage = async ({ data }) => {
      if (data.message === 'ready') {
        worker.postMessage({ command: 'getHeaderPages' })
        for (let i = 0; i < samples.length; i += SLICE) worker.postMessage({ command: 'encode', buffers: [samples.slice(i, i + SLICE)] })
        worker.postMessage({ command: 'done' })
      } else if (data.message === 'page') pages.push(data.page)
      else if (data.message === 'done') end(ok, new Uint8Array(await new Blob(pages).arrayBuffer()))
    }
    worker.postMessage({ command: 'init', originalSampleRate: RATE, encoderSampleRate: RATE, numberOfChannels: 1, encoderBitRate: 32000, bufferLength: SLICE })
  })
}
