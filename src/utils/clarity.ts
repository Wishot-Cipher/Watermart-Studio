/**
 * Sharpening settings for enlarged photos.
 *
 * Measured on 8 sample photos (shrunk, enlarged again, compared with the original):
 * - up to 2x the old setting (amount 90, radius 0.6) was already the best of the
 *   classical options. Stronger sharpening added halos and scored worse.
 * - at 4x a wider radius helped a little (SSIM 0.759 -> 0.766).
 * Even then a resize recovers only about 73% of the original edge detail at 4x.
 * Making enlarged photos truly clear needs an AI upscaler, not a better filter.
 */

export interface UnsharpSettings {
  amount: number
  radius: number
  threshold: number
}

const NO_SHARPEN: UnsharpSettings = { amount: 0, radius: 0.6, threshold: 2 }

export function getUnsharpSettings(scale: number): UnsharpSettings {
  // Shrinking or keeping the size: any sharpening would only add halos.
  if (scale <= 1.0001) return NO_SHARPEN

  // The wider the enlargement, the wider the blur it causes, so the radius follows it.
  const radius = Math.min(1.2, Math.max(0.6, 0.6 + (scale - 2) * 0.3))
  const amount = scale >= 3 ? 100 : 90
  return { amount, radius: Math.round(radius * 100) / 100, threshold: 2 }
}
