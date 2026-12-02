/**
 * Catches a damaged render before it is saved.
 *
 * When a device cannot really handle a canvas of the size it was given, some
 * browsers do not fail: they quietly draw only parts of the photo, leaving
 * blank, black or scrambled tiles. This compares a tiny copy of the finished
 * canvas with a tiny copy of the original photo. A healthy render matches
 * closely, a broken one does not.
 *
 * Both copies are made the same way, by halving the size step by step. Shrinking
 * a 12 MP photo to 24 pixels in ONE step samples a canvas and an image
 * differently on some devices, which could make a healthy photo look damaged.
 */

const GRID = 24
/** Healthy renders differ by about 0.3 to 3 on a 0-255 scale; broken ones by far more. */
export const MAX_AVERAGE_DIFFERENCE = 10
/** A single damaged tile only moves the average a little, so cells that are far off are counted too. */
const BAD_CELL_DIFFERENCE = 70
const MAX_BAD_CELLS = 6

export class CanvasRenderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CanvasRenderError'
  }
}

export class RenderIntegrityError extends CanvasRenderError {
  readonly width: number
  readonly height: number
  readonly average: number
  readonly badCells: number

  constructor(width: number, height: number, average: number, badCells: number) {
    super('This device could not draw the photo cleanly at this size.')
    this.name = 'RenderIntegrityError'
    this.width = width
    this.height = height
    this.average = average
    this.badCells = badCells
  }
}

type Drawable = HTMLImageElement | HTMLCanvasElement | ImageBitmap

function sizeOf(source: Drawable) {
  return source instanceof HTMLImageElement
    ? { width: source.naturalWidth, height: source.naturalHeight }
    : { width: source.width, height: source.height }
}

/** Shrinks `source` to GRID x GRID by repeated halving and returns its pixels. */
function reduce(source: Drawable) {
  let current: CanvasImageSource = source
  let { width, height } = sizeOf(source)
  let temporary: HTMLCanvasElement | null = null

  while (width > GRID * 3 || height > GRID * 3) {
    const nextWidth = Math.max(GRID, Math.ceil(width / 2))
    const nextHeight = Math.max(GRID, Math.ceil(height / 2))
    const next = document.createElement('canvas')
    next.width = nextWidth
    next.height = nextHeight
    const context = next.getContext('2d')
    if (!context) {
      if (temporary) { temporary.width = 0; temporary.height = 0 }
      return null
    }
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(current, 0, 0, nextWidth, nextHeight)
    if (temporary) { temporary.width = 0; temporary.height = 0 }
    temporary = next
    current = next
    width = nextWidth
    height = nextHeight
  }

  const small = document.createElement('canvas')
  small.width = GRID
  small.height = GRID
  const context = small.getContext('2d', { willReadFrequently: true })
  if (!context) {
    if (temporary) { temporary.width = 0; temporary.height = 0 }
    return null
  }
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(current, 0, 0, GRID, GRID)
  const pixels = context.getImageData(0, 0, GRID, GRID).data
  if (temporary) { temporary.width = 0; temporary.height = 0 }
  return pixels
}

/** How far the render is from the photo: the average difference (0-255) and how many cells are far off. */
export function renderDifference(image: Drawable, canvas: HTMLCanvasElement) {
  const expected = reduce(image)
  const actual = reduce(canvas)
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

export function assertRenderIsIntact(image: Drawable, canvas: HTMLCanvasElement) {
  const { average, badCells } = renderDifference(image, canvas)
  if (average > MAX_AVERAGE_DIFFERENCE || badCells > MAX_BAD_CELLS) {
    throw new RenderIntegrityError(canvas.width, canvas.height, average, badCells)
  }
}

/** Largest canvas iPhones draw reliably. Anything bigger is where tiles can go missing. */
const SAFE_CANVAS_PIXELS = 16_777_216

/**
 * Whether a render needs the check at all. The check costs about as much as decoding the photo,
 * and a plain 1x copy on a desktop browser has nothing that can go wrong: it is the photo drawn
 * as it is, at a size the browser handles easily. Phones, enlargements and very large canvases
 * are always checked.
 */
export function shouldVerifyRender(scale: number, width: number, height: number, isIOS: boolean, isMobile: boolean) {
  if (isIOS || isMobile) return true
  if (scale !== 1) return true
  return width * height > SAFE_CANVAS_PIXELS
}
