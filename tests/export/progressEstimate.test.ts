import assert from 'node:assert/strict'
import { estimateRemainingMs, formatRemainingTime } from '../../src/utils/progressEstimate.ts'

assert.equal(estimateRemainingMs(1, 10, 10_000), null)
assert.equal(estimateRemainingMs(2, 10, 1_999), null)
assert.equal(estimateRemainingMs(4, 12, 20_000), 40_000)
assert.equal(estimateRemainingMs(12, 12, 20_000), null)

assert.equal(formatRemainingTime(45_100), 'About 46 sec left')
assert.equal(formatRemainingTime(3_001_000), 'About 51 min left')
assert.equal(formatRemainingTime(4_800_000), 'About 1 hr 20 min left')
assert.equal(formatRemainingTime(0), '')

console.log('progress ETA estimates and formatting: ok')
