import assert from 'node:assert/strict'
import { buildLadder, exportSizeLabel, planExport } from '../../src/utils/exportPlan.ts'

const p = (w: number, h: number, r: number, ios = false, mobile = false, learned: number | null = null) =>
  planExport(w, h, r, ios, mobile, learned)

// --- unchanged behaviour: HD floor, 2x / 4x, never shrinking a photo the device can draw ---
let a = p(1280, 720, 1)
assert.equal(a.width, 1920); assert.equal(a.height, 1080); assert.ok(a.liftedToHd); assert.equal(exportSizeLabel(1, a), 'hd')
a = p(720, 1280, 1); assert.equal(a.height, 1920); assert.equal(a.width, 1080)
a = p(4000, 3000, 1); assert.equal(a.scale, 1); assert.ok(!a.liftedToHd && !a.downscaled); assert.equal(exportSizeLabel(1, a), '')
a = p(1920, 1080, 1); assert.equal(a.scale, 1)
a = p(4000, 3000, 2); assert.equal(a.width, 8000); assert.equal(exportSizeLabel(2, a), '2x')
a = p(1280, 720, 2); assert.equal(a.width, 2560); assert.ok(!a.liftedToHd)
a = p(4000, 3000, 4); assert.ok(a.reducedFromRequest); assert.ok(a.width * a.height <= 100_000_000); assert.ok(a.scale > 2 && !a.downscaled)
for (const [w, h] of [[1280, 720], [1000, 1000], [1919, 1080], [1500, 2000], [800, 600]]) {
  const r = p(w, h, 1); assert.ok(Math.max(r.width, r.height) >= 1920, `${w}x${h} -> ${r.width}x${r.height}`)
}

// --- a photo the device cannot draw is shrunk just enough, never below HD ---
a = p(8160, 6120, 1, true, true)
assert.ok(a.downscaled && a.reducedFromRequest); assert.ok(a.width * a.height <= 16_777_216, `${a.width}x${a.height}`)
assert.ok(Math.max(a.width, a.height) >= 1920); assert.equal(exportSizeLabel(1, a), 'fit')
a = p(12000, 9000, 1, false, true)
assert.ok(a.downscaled); assert.ok(a.width * a.height <= 50_000_000); assert.ok(a.width >= 8000)
a = p(4000, 3000, 1, false, true); assert.equal(a.scale, 1); assert.ok(!a.downscaled)
a = p(4000, 3000, 1, false, true, 6_000_000)
assert.ok(a.downscaled); assert.ok(a.width * a.height <= 6_000_000)
a = p(8000, 6000, 1, false, true, 4_000_000)
assert.ok(Math.max(a.width, a.height) >= 1920, `${a.width}x${a.height}`)
a = p(8000, 6000, 1, false, true, 100)
assert.ok(Math.max(a.width, a.height) >= 1920)
a = p(1920, 1080, 1, true, true, 100); assert.equal(a.scale, 1)
const land = p(8160, 6120, 1, true, true), port = p(6120, 8160, 1, true, true)
assert.equal(land.scale, port.scale)

// --- ladder ---
const ladder = buildLadder(p(8160, 6120, 2, false, true))
assert.ok(ladder.length >= 3); assert.equal(ladder[0], p(8160, 6120, 2, false, true).scale)
for (let i = 1; i < ladder.length; i++) assert.ok(ladder[i] < ladder[i - 1], 'ladder must strictly shrink')
assert.ok(Math.max(Math.round(8160 * ladder.at(-1)!), Math.round(6120 * ladder.at(-1)!)) >= 1920, 'ladder ends at HD, not below')
assert.deepEqual(buildLadder(p(1280, 720, 1)), [1.5])
assert.equal(buildLadder(p(1920, 1080, 1)).length, 1)
console.log('plan tests: all ok')
