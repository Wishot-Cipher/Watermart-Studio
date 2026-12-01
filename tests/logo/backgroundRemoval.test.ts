import assert from 'node:assert/strict'
import { removeBackground } from '../../src/utils/backgroundRemoval.ts'

function createImage(
  width: number,
  height: number,
  background: (x: number, y: number) => [number, number, number],
  foreground: (x: number, y: number) => boolean,
) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = (y * width + x) * 4
      const color = foreground(x, y) ? [20, 24, 32] : background(x, y)
      data.set([...color, 255], pixel)
    }
  }
  return data
}

const width = 128
const height = 96
const wordmark = (x: number, y: number) =>
  (x >= 24 && x <= 54 && y >= 27 && y <= 68 && Math.hypot(x - 39, y - 47) >= 10) ||
  (x >= 68 && x <= 74 && y >= 27 && y <= 68) ||
  (x >= 74 && x <= 102 && y >= 27 && y <= 34) ||
  (x >= 74 && x <= 96 && y >= 44 && y <= 51)

{
  const data = createImage(width, height, () => [255, 255, 255], wordmark)
  const result = removeBackground(data, width, height)
  assert.equal(result.status, 'removed')
  assert.equal(data[(5 * width + 5) * 4 + 3], 0, 'outer white background should be transparent')
  assert.equal(data[(47 * width + 39) * 4 + 3], 255, 'dark logo stroke should remain')
}

{
  const data = createImage(
    width,
    height,
    (x, y) => {
      const shade = Math.round(252 - (x / width) * 72 - (y / height) * 28)
      return [shade, shade, shade]
    },
    wordmark,
  )
  const result = removeBackground(data, width, height)
  assert.equal(result.status, 'removed', 'a gentle background gradient should be recognized')
  assert.equal(data[(8 * width + 8) * 4 + 3], 0, 'gradient outside the mark should be removed')
  assert.equal(data[(47 * width + 39) * 4 + 3], 255, 'foreground should remain opaque')
}

{
  const data = createImage(width, height, () => [255, 255, 255], (x, y) =>
    Math.hypot(x - 64, y - 48) < 39 && Math.hypot(x - 64, y - 48) > 27)
  const badgePixel = (48 * width + 64) * 4
  const result = removeBackground(data, width, height)
  assert.equal(result.status, 'removed')
  assert.equal(data[badgePixel + 3], 255, 'a substantial enclosed badge area must be retained')
}

{
  const data = new Uint8ClampedArray(width * height * 4)
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    data.set([12, 24, 36, 0], pixel * 4)
  }
  data.set([15, 20, 28, 255], (48 * width + 64) * 4)
  const original = Uint8ClampedArray.from(data)
  assert.equal(removeBackground(data, width, height).status, 'already-transparent')
  assert.deepEqual(data, original, 'an already-transparent logo must not be modified')
}

{
  let seed = 41
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  }
  const data = createImage(width, height, () => [
    Math.round(random() * 255),
    Math.round(random() * 255),
    Math.round(random() * 255),
  ], () => false)
  const original = Uint8ClampedArray.from(data)
  assert.equal(removeBackground(data, width, height).status, 'none-found')
  assert.deepEqual(data, original, 'busy artwork must be left intact when no plain background is detected')
}

console.log('logo background removal tests: all passed')
