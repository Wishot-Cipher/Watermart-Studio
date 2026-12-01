import assert from 'node:assert/strict'
import { planExport } from '../../src/utils/exportPlan.ts'
import { describeExportOutlook, formatOutlook } from '../../src/utils/exportPreview.ts'

const phone = { width: 4000, height: 3000 } // a normal 12 MP photo
const device = (isIOS: boolean, isMobile: boolean) =>
  (w: number, h: number, r: number) => planExport(w, h, r, isIOS, isMobile, null)
const line = (photos: typeof phone[], r: number, planner = device(false, false)) =>
  formatOutlook(describeExportOutlook(photos, r, planner), r)

// Desktop: 4x of 12 MP is capped by the 100 MP canvas, about 2.9x.
assert.equal(line([phone], 4), 'Your photo: about 2.9× on this device (11544×8658), not 4×')
// Desktop 2x fits, so the line is just the size.
assert.equal(line([phone], 2), 'Your photo: 8000×6000')
assert.equal(line([phone], 1), 'Your photo: 4000×3000')
// Android: the 50 MP cap makes 4x about 2.0x, and 2x just fits.
assert.equal(line([phone], 4, device(false, true)), 'Your photo: about 2.0× on this device (8164×6123), not 4×')
assert.equal(line([phone], 2, device(false, true)), 'Your photo: 8000×6000')
// iPhone: the 16.7 MP cap leaves both 2x and 4x at about 1.2x.
assert.match(line([phone], 2, device(true, true))!, /about 1\.2× on this device/)

// A batch speaks through its middle photo by size.
const small = { width: 1200, height: 800 }
const big = { width: 8000, height: 6000 }
assert.equal(
  line([small, phone, phone, big], 4),
  'Typical photo: about 2.9× on this device (11544×8658), not 4×',
)
// At Original size the small photo is lifted, and the line says so.
assert.equal(line([small, phone, phone, big], 1), 'Typical photo: 4000×3000 · 1 small photo lifted to HD')
// When the typical photo fits but another does not, the line counts the capped ones.
assert.equal(line([phone, phone, big], 2), 'Typical photo: 8000×6000 · 1 photo capped below 2×')

// Small photos are lifted to 1920 px at Original size.
assert.equal(line([small], 1), 'Your photo: 1920×1280 · 1 small photo lifted to HD')

// Unknown sizes: nothing to say, no crash.
assert.equal(formatOutlook(describeExportOutlook([null, null], 2, device(false, false)), 2), null)
assert.equal(formatOutlook(describeExportOutlook([], 2, device(false, false)), 2), null)

// A photo too big to draw at full size says so instead of promising its own size.
const huge = { width: 16000, height: 12000 } // 192 MP
assert.match(line([huge], 1, device(false, true))!, /shrunk to fit/)

console.log('outlook tests passed')
