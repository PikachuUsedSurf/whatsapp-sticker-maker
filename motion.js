// The maths behind the moving parts. No page features here, so it can be tested on its own.
const path = points => 'M' + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')

// A line that is straight up to `from` and squiggly after it, so moving `from` along pulls it straight.
export function squiggle(from, width, middle, time) {
  const points = []
  for (let x = from; x <= width; x += 2) {
    const size = 5 * Math.min(1, (x - from) / 60, (width - x) / 16)
    points.push([x, middle + size * Math.sin(x / 8 - time * 1.6)])
  }
  return points.length ? path(points) : ''
}

// The outline of a round-ended button, with waves travelling along its edge.
export function wavyPill(width, height, time) {
  const wave = 1.6, r = height / 2 - wave, flat = width - height, end = Math.PI * r, total = 2 * (flat + end)
  const waves = Math.round(total / 24), points = []
  for (let s = 0; s < total; s += 2) {
    const half = flat + end, d = s % half, side = s < half ? 1 : -1
    // Which way is outwards here, and how far along the flat part we are.
    const turn = Math.max(0, d - flat) / r - Math.PI / 2, along = Math.min(d, flat) - flat / 2
    const out = r + wave * Math.sin(s / total * waves * 2 * Math.PI - time * 1.3)
    points.push([width / 2 + side * (along + Math.cos(turn) * out), height / 2 + side * Math.sin(turn) * out])
  }
  return path(points) + 'Z'
}

const STEPS = 4, FASTEST = 800
// Moves every sticker on by `dt` seconds. A sticker is { x, y, vx, vy, a, va, r, homeX, homeY, phase }.
// `held` follows `hand`. While `hits` is true they knock each other about; otherwise they just drift home.
// shortcut: stickers count as circles, so square corners can overlap a little; use real boxes if that looks wrong.
export function step(all, dt, time, box, { held, hand, hits }) {
  dt = Math.min(dt, 1 / 30) / STEPS
  if (!dt) return
  for (let n = 0; n < STEPS; n++) {
    for (const b of all) {
      if (b === held) {
        const dx = (hand.x - b.x) / (STEPS - n), dy = (hand.y - b.y) / (STEPS - n)
        b.x += dx; b.y += dy; b.vx = dx / dt; b.vy = dy / dt
      } else {
        b.vx += ((b.homeX + 3 * Math.sin(time * 1.1 + b.phase) - b.x) * 50 - b.vx * 8) * dt
        b.vy += ((b.homeY + 4 * Math.sin(time * 1.5 + b.phase * 2) - b.y) * 50 - b.vy * 8) * dt
      }
      b.va += ((3 * Math.sin(time * 1.3 + b.phase) - b.a) * 50 - b.va * 8) * dt
      const fast = Math.hypot(b.vx, b.vy) / FASTEST
      if (fast > 1) { b.vx /= fast; b.vy /= fast }
      if (b !== held) { b.x += b.vx * dt; b.y += b.vy * dt }
      b.a += b.va * dt
    }
    if (hits) for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) bump(all[i], all[j], held)
    for (const b of all) {
      for (const [at, v, lo, hi] of [['x', 'vx', box.left, box.right], ['y', 'vy', box.top, box.bottom]]) {
        const kept = Math.max(lo + b.r, Math.min(hi - b.r, b[at]))
        if (kept !== b[at]) { b[at] = kept; b[v] *= -.7 }
      }
    }
  }
}

function bump(a, b, held) {
  let nx = b.x - a.x, ny = b.y - a.y
  const gap = Math.hypot(nx, ny), over = a.r + b.r - gap
  if (over <= 0) return
  if (gap) { nx /= gap; ny /= gap } else nx = 1
  // The held one doesn't budge; two free ones share the push.
  const pa = a === held ? 0 : b === held ? 1 : .5, pb = 1 - pa
  a.x -= nx * over * pa; a.y -= ny * over * pa
  b.x += nx * over * pb; b.y += ny * over * pb
  const vx = b.vx - a.vx, vy = b.vy - a.vy, into = vx * nx + vy * ny
  if (into >= 0) return
  const push = -1.35 * into, spin = (vy * nx - vx * ny) * .1
  a.vx -= nx * push * pa; a.vy -= ny * push * pa; a.va += spin * pa
  b.vx += nx * push * pb; b.vy += ny * push * pb; b.va += spin * pb
}
