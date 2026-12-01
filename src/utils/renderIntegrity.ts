/**
 * Catches a damaged render before it is saved.
 *
 * When a device cannot really handle a canvas of the size it was given, some
 * browsers do not fail: they quietly draw only parts of the photo, leaving
 * blank, black or scrambled tiles. This compares a tiny copy of the finished
 * canvas with a tiny copy of the original photo. A healthy render matches
 * closely, a broken one does not, and the photo is then retried at a safer
 * size instead of being saved damaged.
 */

const GRID = 24
/** Healthy renders differ by about 1 to 6 on a 0-255 scale; broken ones by far more. */
export const MAX_AVERAGE_DIFFERENCE = 10
/** A single damaged tile only moves the average a little, so cells that are far off are counted too. */
const BAD_CELL_DIFFERENCE = 70
const MAX_BAD_CELLS = 6

function thumbnail(source: CanvasImageSource) {
  const small = document.createElement('canvas')
  small.width = GRID
  small.height = GRID
  const context = small.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, GRID, GRID)
  return context.getImageData(0, 0, GRID, GRID).data
}

/** How far the render is from the photo: the average difference (0-255) and how many cells are far off. */
export function renderDifference(image: CanvasImageSource, canvas: HTMLCanvasElement) {
  const expected = thumbnail(image)
  const actual = thumbnail(canvas)
  if (!expected || !actual) return { average: 0, badCells: 0 } // Cannot check here, so do not block the export.

  let total = 0
  let badCells = 0
  for (let i = 0; i < expected.length; i += 4) {
    const cell = (
      Math.abs(expected[i] - actual[i]) +
      Math.abs(expected[i + 1] - actual[i + 1]) +
      Math.abs(expected[i + 2] - actual[i + 2])
    ) / 3
    total += cell
    if (cell > BAD_CELL_DIFFERENCE) badCells += 1
  }
  return { average: total / (GRID * GRID), badCells }
}

export function assertRenderIsIntact(image: CanvasImageSource, canvas: HTMLCanvasElement) {
  const { average, badCells } = renderDifference(image, canvas)
  if (average > MAX_AVERAGE_DIFFERENCE || badCells > MAX_BAD_CELLS) {
    throw new Error('This device could not draw the photo cleanly at this size.')
  }
}
