// Pure rules and maths. No page or browser features here, so it can be tested on its own.
export const SIZE = 512
export const LIMIT = { still: 100 * 1024, moving: 500 * 1024 }
export const MAX_SECONDS = 10
export const MIN_ZOOM = 0.4, MAX_ZOOM = 4

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// Where to draw a w×h picture inside a square. Zoom 1 fills the square exactly.
// crop.x and crop.y are shifts, as a fraction of the square, so they work at any screen size.
export function drawRect(w, h, crop, size) {
  const scale = size / Math.min(w, h) * crop.z
  const dw = w * scale, dh = h * scale
  return { dx: (size - dw) / 2 + crop.x * size, dy: (size - dh) / 2 + crop.y * size, dw, dh }
}

// Keeps at least a fifth of the square covered, so the picture can't be dragged out of reach.
// Measured along the picture's own sides, so it still holds when the picture is turned by r degrees.
export function clampCrop(w, h, { x, y, z, r = 0 }) {
  z = clamp(z, MIN_ZOOM, MAX_ZOOM)
  const { dw, dh } = drawRect(w, h, { x: 0, y: 0, z }, 1)
  const mx = (dw + 1) / 2 - 0.2, my = (dh + 1) / 2 - 0.2
  const c = Math.cos(r * Math.PI / 180), s = Math.sin(r * Math.PI / 180)
  const across = clamp(x * c + y * s, -mx, mx), down = clamp(y * c - x * s, -my, my)
  return { x: across * c - down * s, y: across * s + down * c, z, r }
}

// Zooms and turns around the point px, py, given as a fraction of the square measured from its middle.
export function reshape({ x, y, z, r }, newZ, newR, px = 0, py = 0) {
  newZ = clamp(newZ, MIN_ZOOM, MAX_ZOOM)
  const k = newZ / z, a = (newR - r) * Math.PI / 180, c = Math.cos(a) * k, s = Math.sin(a) * k
  return { x: px + (x - px) * c - (y - py) * s, y: py + (x - px) * s + (y - py) * c, z: newZ, r: newR }
}

// Keeps an angle between -180 and 180, and makes it catch when nearly straight.
export const wrap = deg => ((deg + 180) % 360 + 360) % 360 - 180
export function snap(deg) {
  const straight = Math.round(deg / 90) * 90
  return Math.round(wrap(Math.abs(deg - straight) < 5 ? straight : deg))
}

// Drops frames so at most `max` remain, giving their time to the frame before so speed is unchanged.
export function thin(frames, max) {
  const step = Math.ceil(frames.length / max)
  const out = []
  frames.forEach((f, i) => {
    if (i % step === 0) out.push({ ...f })
    else out[out.length - 1].ms += f.ms
  })
  return out
}

// After a file came out too big: try lower quality, then two thirds of the frames. null means give up.
export function nextTry({ quality, frames }, bytes, limit) {
  const q = Math.floor(Math.min(quality - 3, quality * (limit / bytes) ** 2))
  if (q >= 8) return { quality: q, frames }
  if (frames >= 4) return { quality: 50, frames: Math.ceil(frames * 2 / 3) }
  return quality > 1 ? { quality: 1, frames } : null
}

// WhatsApp wants 3 to 30 stickers per pack, all still or all moving.
export function packs(items) {
  return ['still', 'moving'].map(kind => {
    const list = items.filter(i => i.kind === kind), n = list.length
    const problem = n < 3 ? `Add ${3 - n} more ${kind} to make this pack.`
      : n > 30 ? `Packs hold 30. Remove ${n - 30} to make this pack.` : ''
    return { kind, items: list, problem }
  }).filter(p => p.items.length)
}

export const fileName = name => name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'Stickers'
