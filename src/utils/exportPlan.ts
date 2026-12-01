/**
 * Decides how big each exported photo should be.
 *
 * Output-size rule: nothing leaves the app below 1920 pixels on its long edge.
 * This is a pixel-dimension floor, not a promise that upscaling restores detail.
 * Photos are kept at their own size, and 2x / 4x multiply it on top.
 *
 * The one exception: a photo too big for this device to draw (a 108 MP phone
 * photo, say) is shrunk just enough to be drawn cleanly, and never below the
 * 1920 pixel floor. Saving it smaller beats failing, or saving a damaged file.
 */

export const HD_MIN_LONG_EDGE = 1920

/** Browsers silently fail or crash on oversized canvases, so exports are capped per device. */
export const MAX_CANVAS_SIDE = 16384
export const MAX_CANVAS_AREA = 100_000_000
export const MAX_CANVAS_AREA_IOS = 16_777_216
/**
 * Android and other phones. A canvas is 4 bytes per pixel, so this is about 200 MB:
 * enough for a 2x export of a 12 MP photo, far below what crashes a mid-range browser tab.
 * It is only the starting guess: deviceLimits.ts lowers it if the device shows it cannot keep up.
 */
export const MAX_CANVAS_AREA_MOBILE = 50_000_000

export interface ExportPlan {
  /** Final canvas size divided by the source size. Below 1 only when the device cannot draw the photo at full size. */
  scale: number
  width: number
  height: number
  /** The scale this photo needs to reach HD. 1 when it is already HD or bigger. */
  hdFloorScale: number
  /** The smallest scale that still keeps the photo at HD (1920 px on its long edge). */
  minScale: number
  /** The size is larger than the person asked for only because the photo was below HD. */
  liftedToHd: boolean
  /** The device could not make a canvas as large as wanted. */
  reducedFromRequest: boolean
  /** Saved below the photo's own size because the device could not draw it at full size. */
  downscaled: boolean
}

export function maxSafeScale(
  width: number,
  height: number,
  isIOS: boolean,
  isMobile = false,
  learnedMaxArea: number | null = null,
) {
  const staticArea = isIOS ? MAX_CANVAS_AREA_IOS : isMobile ? MAX_CANVAS_AREA_MOBILE : MAX_CANVAS_AREA
  const maxArea = learnedMaxArea === null ? staticArea : Math.min(staticArea, learnedMaxArea)
  return Math.min(
    Math.sqrt(maxArea / (width * height)),
    MAX_CANVAS_SIDE / Math.max(width, height),
  )
}

export function planExport(
  width: number,
  height: number,
  requested: number,
  isIOS = false,
  isMobile = false,
  learnedMaxArea: number | null = null,
): ExportPlan {
  const longEdge = Math.max(width, height)
  const hdFloorScale = longEdge < HD_MIN_LONG_EDGE
    ? Math.ceil((HD_MIN_LONG_EDGE / longEdge) * 1000) / 1000
    : 1
  // The smallest scale that still reaches HD: above 1 for a small photo, below 1 for a huge one.
  const minScale = Math.ceil((HD_MIN_LONG_EDGE / longEdge) * 1000) / 1000
  const wanted = Math.max(requested, hdFloorScale)
  const limit = maxSafeScale(width, height, isIOS, isMobile, learnedMaxArea)

  let scale = Math.min(wanted, limit)
  if (scale !== wanted) scale = Math.floor(scale * 1000) / 1000
  // A photo the device cannot draw is shrunk just enough, but never below HD.
  if (scale < minScale) scale = minScale
  // A sliver above 1x is not worth a resize pass, unless the photo needs it to reach HD.
  if (scale >= 1 && scale < 1.02 && hdFloorScale <= 1) scale = 1

  return {
    scale,
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    hdFloorScale,
    minScale,
    liftedToHd: hdFloorScale > requested && scale >= hdFloorScale - 0.001,
    reducedFromRequest: scale < wanted - 0.001,
    downscaled: scale < 0.999,
  }
}

/** The bit added to the file name, so people can tell the sizes apart. */
export function exportSizeLabel(requested: number, plan: ExportPlan) {
  if (plan.liftedToHd) return 'hd'
  if (plan.downscaled) return 'fit'
  if (requested > 1) {
    return plan.reducedFromRequest ? `${Math.round(plan.scale * 10) / 10}x` : `${requested}x`
  }
  return ''
}

/**
 * Scales to try, biggest first, when a render fails: each step is about 36% fewer pixels,
 * ending at the smallest size that still keeps the photo at HD.
 */
export function buildLadder(plan: ExportPlan): number[] {
  const steps: number[] = [plan.scale]
  let next = plan.scale * 0.8
  while (next > plan.minScale + 0.001) {
    steps.push(Math.floor(next * 1000) / 1000)
    next *= 0.8
  }
  if (plan.minScale < plan.scale - 0.001) steps.push(plan.minScale)
  return steps
}
