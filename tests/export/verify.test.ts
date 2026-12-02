import assert from 'node:assert/strict'
import { shouldVerifyRender } from '../../src/utils/renderIntegrity.ts'

// Phones are always checked, at any size
assert.equal(shouldVerifyRender(1, 4000, 3000, false, true), true)
assert.equal(shouldVerifyRender(1, 1000, 800, true, true), true)
// Enlargements are always checked
assert.equal(shouldVerifyRender(2, 4000, 3000, false, false), true)
// Very large canvases are always checked
assert.equal(shouldVerifyRender(1, 8000, 6000, false, false), true)
// A plain 1x copy of a normal photo on desktop is not
assert.equal(shouldVerifyRender(1, 4000, 3000, false, false), false)
console.log('verify policy tests: all ok')
