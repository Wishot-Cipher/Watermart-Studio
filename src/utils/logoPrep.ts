import type { BackgroundStatus } from '@/utils/backgroundRemoval'
import { removeBackgroundOffThread } from '@/utils/backgroundRemovalClient'

/**
 * Logo preparation: everything that happens to a logo before it is placed.
 * - normalizeLogo: shrinks huge phone images so they are cheap to store and draw.
 * - prepareLogo: optionally removes a plain background, then trims empty
 *   edges, so the visible logo fills its box and "size" means what it says.
 */

const MAX_LOGO_SIDE = 1024
const TRIM_ALPHA_THRESHOLD = 8

export interface PreparedLogo {
  url: string
  status: BackgroundStatus | 'unchanged'
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read the selected logo.'))
    image.src = url
  })
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** Scales a logo down to at most 1024px on its long side and stores it as PNG (keeps transparency). */
export async function normalizeLogo(dataUrl: string): Promise<string> {
  const image = await loadImage(dataUrl)
  const longSide = Math.max(image.naturalWidth, image.naturalHeight)
  const scale = Math.min(1, MAX_LOGO_SIDE / longSide)
  const canvas = createCanvas(image.naturalWidth * scale, image.naturalHeight * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Your browser could not process the logo image.')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

function findContentBounds(data: Uint8ClampedArray, width: number, height: number) {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > TRIM_ALPHA_THRESHOLD) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

export async function prepareLogoWithReport(
  sourceUrl: string,
  shouldRemoveBackground: boolean,
): Promise<PreparedLogo> {
  const image = await loadImage(sourceUrl)
  const canvas = createCanvas(image.naturalWidth, image.naturalHeight)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Your browser could not process the logo image.')

  context.drawImage(image, 0, 0)
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
  const status = shouldRemoveBackground
    ? (await removeBackgroundOffThread(imageData.data, canvas.width, canvas.height)).status
    : 'unchanged'
  context.putImageData(imageData, 0, 0)

  const bounds = findContentBounds(imageData.data, canvas.width, canvas.height)
  const isAlreadyTight = !bounds || (
    bounds.x === 0 && bounds.y === 0 &&
    bounds.width === canvas.width && bounds.height === canvas.height
  )
  if (isAlreadyTight) return { url: canvas.toDataURL('image/png'), status }

  const trimmed = createCanvas(bounds.width, bounds.height)
  const trimmedContext = trimmed.getContext('2d')
  if (!trimmedContext) throw new Error('Your browser could not process the logo image.')
  trimmedContext.drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height)
  return { url: trimmed.toDataURL('image/png'), status }
}

/** Returns a PNG data URL with optional background removal and transparent-edge trimming. */
export async function prepareLogo(sourceUrl: string, shouldRemoveBackground: boolean): Promise<string> {
  return (await prepareLogoWithReport(sourceUrl, shouldRemoveBackground)).url
}
