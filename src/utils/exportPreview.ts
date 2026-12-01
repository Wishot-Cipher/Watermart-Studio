import type { ExportPlan } from '@/utils/exportPlan'

/**
 * Tells the person what each export size will really produce on this device.
 *
 * Devices cap how big a canvas can be, so a "4×" export of a 12 MP phone photo
 * is often about 2× to 3× in practice. This turns the same plan the exporter
 * uses (planExport) into one plain sentence, so the result is never a surprise.
 * It has no imports of its own beyond a type, so it can be tested in plain Node.
 */

export interface PhotoDimensions {
  width: number
  height: number
}

/** Same signature as planExport with the device flags already filled in. */
export type ExportPlanner = (width: number, height: number, requested: number) => ExportPlan

export interface ExportOutlook {
  /** Photos in the batch, and how many have known dimensions. */
  total: number
  known: number
  /** The middle photo by size, so one huge or tiny photo does not speak for the batch. */
  typical: {
    width: number
    height: number
    scale: number
    reducedFromRequest: boolean
  } | null
  /** Photos that will come out smaller than asked because of this device's limit. */
  reducedCount: number
  /** Small photos that will be lifted up to HD. */
  liftedCount: number
}

export function describeExportOutlook(
  photos: ReadonlyArray<PhotoDimensions | null>,
  requested: number,
  planner: ExportPlanner,
): ExportOutlook {
  const planned = photos
    .flatMap(photo => photo && photo.width > 0 && photo.height > 0 ? [photo] : [])
    .map(photo => ({ photo, plan: planner(photo.width, photo.height, requested) }))
    .sort((a, b) => a.photo.width * a.photo.height - b.photo.width * b.photo.height)

  const middle = planned[Math.floor((planned.length - 1) / 2)]
  return {
    total: photos.length,
    known: planned.length,
    typical: middle
      ? {
          width: middle.plan.width,
          height: middle.plan.height,
          scale: middle.plan.scale,
          reducedFromRequest: middle.plan.reducedFromRequest,
        }
      : null,
    reducedCount: planned.filter(item => item.plan.reducedFromRequest).length,
    liftedCount: planned.filter(item => item.plan.liftedToHd).length,
  }
}

function roundScale(scale: number) {
  return (Math.round(scale * 10) / 10).toFixed(1)
}

function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many
}

/** One short line for the export screen, or null when no photo size is known. */
export function formatOutlook(outlook: ExportOutlook, requested: number): string | null {
  const { typical } = outlook
  if (!typical) return null

  const size = `${typical.width}×${typical.height}`
  const subject = outlook.total > 1 ? 'Typical photo' : 'Your photo'
  const parts: string[] = []

  if (typical.scale < 0.999) {
    parts.push(`${subject}: ${size}, shrunk to fit what this device can draw`)
  } else if (requested > 1 && typical.reducedFromRequest) {
    parts.push(`${subject}: about ${roundScale(typical.scale)}× on this device (${size}), not ${requested}×`)
  } else {
    parts.push(`${subject}: ${size}`)
  }

  if (outlook.total > 1 && outlook.reducedCount > 0 && !typical.reducedFromRequest) {
    parts.push(`${outlook.reducedCount} ${plural(outlook.reducedCount, 'photo', 'photos')} capped below ${requested}×`)
  }
  if (outlook.liftedCount > 0) {
    parts.push(`${outlook.liftedCount} small ${plural(outlook.liftedCount, 'photo', 'photos')} lifted to HD`)
  }
  return parts.join(' · ')
}
