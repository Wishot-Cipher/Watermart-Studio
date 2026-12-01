import assert from 'node:assert/strict'
import { getMarkBase, getMarkBox } from '../../src/utils/watermarkGeometry.ts'

const landscapeBase = getMarkBase(4000, 3000)
const portraitBase = getMarkBase(3000, 4000)
assert.equal(landscapeBase, portraitBase)
assert.equal(getMarkBase(6000, 3375), getMarkBase(3375, 6000))

const landscapeLogo = getMarkBox({ mode: 'logo', size: 60, text: '' }, landscapeBase, 0.5)
const portraitLogo = getMarkBox({ mode: 'logo', size: 60, text: '' }, portraitBase, 0.5)
assert.deepEqual(portraitLogo, landscapeLogo)

console.log('logo scale tests: all passed')
