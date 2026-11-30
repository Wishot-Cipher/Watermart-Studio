import assert from 'node:assert/strict'
import { planExport, exportSizeLabel } from '../../src/utils/exportPlan.ts'

const p = (w: number, h: number, r: number, ios = false) => planExport(w, h, r, ios)

// Small photo is lifted to HD at "original size"
let a = p(1280, 720, 1)
assert.equal(a.width, 1920); assert.equal(a.height, 1080); assert.ok(a.liftedToHd); assert.equal(exportSizeLabel(1, a), 'hd')
// Tiny photo
a = p(640, 480, 1); assert.ok(Math.max(a.width, a.height) >= 1920); assert.ok(a.liftedToHd)
// Portrait small photo uses the long edge
a = p(720, 1280, 1); assert.equal(a.height, 1920); assert.equal(a.width, 1080)
// Already-HD photo is untouched at 1x, never shrunk
a = p(4000, 3000, 1); assert.equal(a.scale, 1); assert.equal(a.width, 4000); assert.ok(!a.liftedToHd); assert.equal(exportSizeLabel(1, a), '')
// Exactly 1920 is HD
a = p(1920, 1080, 1); assert.equal(a.scale, 1)
// 2x of a normal photo
a = p(4000, 3000, 2); assert.equal(a.width, 8000); assert.equal(exportSizeLabel(2, a), '2x'); assert.ok(!a.reducedFromRequest)
// Small photo with 2x: the 2x already clears HD, so no "lifted" flag
a = p(1280, 720, 2); assert.equal(a.width, 2560); assert.ok(!a.liftedToHd); assert.equal(exportSizeLabel(2, a), '2x')
// 4x of a 12MP photo is more than a desktop canvas allows -> reduced, flagged
a = p(4000, 3000, 4); assert.ok(a.reducedFromRequest); assert.ok(a.width * a.height <= 100_000_000); assert.ok(a.scale > 2)
// iPhone canvas limit
a = p(4000, 3000, 2, true); assert.ok(a.reducedFromRequest); assert.ok(a.width * a.height <= 16_777_216); assert.ok(a.scale >= 1)
// iPhone, small photo lifted to HD fits easily
a = p(1280, 720, 1, true); assert.equal(a.width, 1920); assert.ok(!a.reducedFromRequest)
// Huge source on iPhone: never shrinks, stays 1x (failure is handled per photo)
a = p(6000, 8000, 1, true); assert.equal(a.scale, 1)
for (const [w, h] of [[1280,720],[1000,1000],[1919,1080],[1500,2000],[800,600]]) {
  const r = p(w, h, 1); assert.ok(Math.max(r.width, r.height) >= 1920, `${w}x${h} -> ${r.width}x${r.height}`)
}
console.log('plan tests: all ok')
