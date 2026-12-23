import test from 'node:test'
import assert from 'node:assert/strict'
import { drawRect, clampCrop, reshape, snap, thin, nextTry, packs, fileName } from '../rules.js'
import { squiggle, wavyPill, step } from '../motion.js'
import { lock, readLink, unlock } from '../share.js'

const mid = { x: 0, y: 0, z: 1 }
test('a wide picture fills the square and is centred', () =>
  assert.deepEqual(drawRect(1000, 500, mid, 512), { dx: -256, dy: 0, dw: 1024, dh: 512 }))
test('the same crop looks the same at any screen size', () => {
  const crop = { x: .1, y: -.2, z: 1.7 }, a = drawRect(300, 700, crop, 100), b = drawRect(300, 700, crop, 512)
  for (const k in a) assert.ok(Math.abs(a[k] * 5.12 - b[k]) < 1e-6)
})
test('zooming out leaves an empty edge', () => assert.equal(drawRect(100, 100, { ...mid, z: .5 }, 512).dx, 128))
test('a picture cannot be dragged out of the square', () => {
  const r = drawRect(100, 100, clampCrop(100, 100, { x: 99, y: -99, z: 1 }), 1)
  assert.ok(r.dx <= .8001 && r.dy >= -.8001)
})
test('thinning keeps the total length', () => {
  const out = thin(Array.from({ length: 25 }, () => ({ ms: 40 })), 10)
  assert.ok(out.length <= 10)
  assert.equal(out.reduce((s, f) => s + f.ms, 0), 1000)
})
test('shrinking lowers quality first, then frames, and always stops', () => {
  assert.deepEqual(nextTry({ quality: 75, frames: 40 }, 600, 500).frames, 40)
  let t = { quality: 75, frames: 80 }, n = 0
  while ((t = nextTry(t, 9e6, 5e5))) assert.ok(++n < 40)
})
const list = (still, moving) => [...Array(still).fill({ kind: 'still' }), ...Array(moving).fill({ kind: 'moving' })]
test('mixed stickers become two packs', () => assert.deepEqual(packs(list(5, 3)).map(p => [p.kind, p.problem]), [['still', ''], ['moving', '']]))
test('pack size limits', () => {
  assert.equal(packs(list(5, 1))[1].problem, 'Add 2 more moving to make this pack.')
  assert.equal(packs(list(30, 0))[0].problem, '')
  assert.equal(packs(list(32, 0))[0].problem, 'Packs hold 30. Remove 2 to make this pack.')
})
test('file names are safe', () => {
  assert.equal(fileName('../Été: 2026/x'), 'Été 2026x')
  assert.equal(fileName('///'), 'Stickers')
})
test('turning around a point keeps that point still', () => {
  const c = reshape({ x: .2, y: 0, z: 1, r: 0 }, 2, 90, .1, 0)
  assert.ok(Math.abs(c.x - .1) < 1e-9 && Math.abs(c.y - .2) < 1e-9)
})
test('a turned picture stays in reach', () => {
  for (const r of [0, 30, 45, 90, -135]) {
    const c = clampCrop(1000, 100, { x: 50, y: -50, z: .4, r }), a = r * Math.PI / 180
    // Distance from the middle of the square to the picture, along the picture's own sides.
    const gx = Math.max(0, Math.abs(c.x * Math.cos(a) + c.y * Math.sin(a)) - 2), gy = Math.max(0, Math.abs(c.y * Math.cos(a) - c.x * Math.sin(a)) - .2)
    assert.ok(Math.hypot(gx, gy) < .5)
  }
})
test('angles catch when nearly straight', () => assert.deepEqual([3, -3, 5, 88, 178, 200].map(snap).map(Math.abs), [0, 0, 5, 90, 180, 160]))
test('drawn lines are valid at every size', () => {
  for (const w of [0, 100, 700]) assert.ok(!/NaN|Infinity/.test(squiggle(16, w, 22, 1) + wavyPill(w + 70, 66, 1)))
  assert.equal(squiggle(300, 300 - 4, 22, 0), '')
})
test('knocked stickers bounce, stay on the board and go home', () => {
  const box = { left: 0, top: 0, right: 330, bottom: 330 }
  const all = Array.from({ length: 9 }, (_, i) => { const x = 55 + i % 3 * 110, y = 55 + Math.floor(i / 3) * 110; return { x, y, homeX: x, homeY: y, vx: 0, vy: 0, a: 0, va: 0, r: 46, phase: i } })
  let t = 0, most = 0
  const run = (seconds, state) => { for (const end = t + seconds; t < end; t += 1 / 60) { step(all, 1 / 60, t, box, state()); for (const b of all) assert.ok(b.x >= 0 && b.x <= 330 && b.y >= 0 && b.y <= 330); most = Math.max(most, Math.abs(all[4].x - all[4].homeX)) } }
  run(3, () => ({ held: all[0], hand: { x: 165 + 150 * Math.sin(t * 9), y: 165 + 150 * Math.cos(t * 7) }, hits: true }))
  assert.ok(most > 30)
  run(1.5, () => ({ hits: true })); run(2.5, () => ({ hits: false }))
  for (const b of all) assert.ok(Math.hypot(b.x - b.homeX, b.y - b.homeY) < 8)
})
test('a pack sent to a phone comes back the same, and only with its key', async () => {
  const big = new Uint8Array(5e6).map((_, i) => i * 7), { id, parts, hash } = await lock({ 'Trip ☀.wastickers': big })
  assert.equal(parts.length, 2)
  const link = readLink(hash)
  assert.deepEqual([link.id, link.count], [id, 2])
  assert.deepEqual({ ...await unlock(parts, link.key) }, { 'Trip ☀.wastickers': big })
  await assert.rejects(unlock(parts, new Uint8Array(16)))
  for (const bad of ['', '#get=', hash + '0', hash.replace('.2.', '.11.')]) assert.equal(readLink(bad), null)
  await assert.rejects(lock({ a: new Uint8Array(41e6) }), /too big/)
})
