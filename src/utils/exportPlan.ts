/**
 * Decides how big each exported photo should be.
 *
 * Output-size rule: nothing leaves the app below 1920 pixels on its long edge.
 * This is a pixel-dimension floor, not a promise that upscaling restores detail.
 * Bigger photos are never shrunk, and 2x / 4x multiply the original size on top.
 */

export const HD_MIN_LONG_EDGE = 1920

/** Browsers silently fail or crash on oversized canvases, so exports are capped per device. */
export const MAX_CANVAS_SIDE = 16384
export const MAX_CANVAS_AREA = 100_000_000
export const MAX_CANVAS_AREA_IOS = 16_777_216
/**
 * Android and other phones. A canvas is 4 bytes per pixel, so this is about 200 MB:
 * enough for a 2x export of a 12 MP photo, far below what crashes a mid-range browser tab.
 */
export const MAX_CANVAS_AREA_MOBILE = 50_000_000

export interface ExportPlan {
  /** Final canvas size divided by the source size. */
  scale: number
  width: number
  height: number
  /** The scale this photo needs to reach HD. 1 when it is already HD or bigger. */
  hdFloorScale: number
  /** The size is larger than the person asked for only because the photo was below HD. */
  liftedToHd: boolean
  /** The device could not make a canvas as large as wanted. */
  reducedFromRequest: boolean
}

export function maxSafeScale(width: number, height: number, isIOS: boolean, isMobile = false) {
  const maxArea = isIOS ? MAX_CANVAS_AREA_IOS : isMobile ? MAX_CANVAS_AREA_MOBILE : MAX_CANVAS_AREA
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
): ExportPlan {
  const longEdge = Math.max(width, height)
  const hdFloorScale = longEdge < HD_MIN_LONG_EDGE
    ? Math.ceil((HD_MIN_LONG_EDGE / longEdge) * 1000) / 1000
    : 1
  const wanted = Math.max(requested, hdFloorScale)
  const limit = maxSafeScale(width, height, isIOS, isMobile)

  let scale = Math.min(wanted, limit)
  if (scale !== wanted) scale = Math.floor(scale * 1000) / 1000
  // We never go below the original. A sliver above 1x is not worth a resize pass,
  // unless the photo needs it to reach HD.
  if (scale < 1 || (scale < 1.02 && hdFloorScale <= 1)) scale = 1

  return {
    scale,
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    hdFloorScale,
    liftedToHd: hdFloorScale > requested && scale >= hdFloorScale - 0.001,
    reducedFromRequest: scale < wanted - 0.001,
  }
}

/** The bit added to the file name, so people can tell the sizes apart. */
export function exportSizeLabel(requested: number, plan: ExportPlan) {
  if (plan.liftedToHd) return 'hd'
  if (requested > 1) {
    return plan.reducedFromRequest ? `${Math.round(plan.scale * 10) / 10}x` : `${requested}x`
  }
  return ''
}
