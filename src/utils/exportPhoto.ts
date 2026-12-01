import type { ImageItem } from '@/contexts/ImagesContext'
import type { ProcessedPhoto } from '@/utils/batchExport'
import { createExportFileName } from '@/utils/exportFiles'
import { exportSizeLabel, planExport } from '@/utils/exportPlan'
import type { WatermarkSettings } from '@/utils/watermarkGeometry'
import { isIOSDevice, isMobileDevice, renderAtScale } from '@/utils/watermarkRenderer'
import type { ExportFormat, ExportScale } from '@/utils/watermarkKits'

export function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read this photo.'))
    image.src = url
  })
}

const RELEASED_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA='

function wait(milliseconds: number) {
  return new Promise<void>(resolve => setTimeout(resolve, milliseconds))
}

export interface ExportOnePhotoArgs {
  image: ImageItem
  index: number
  settings: WatermarkSettings
  logo: HTMLImageElement | null
  fogColor: string
  scale: ExportScale
  format: ExportFormat
}

/**
 * Exports one photo. The source is read straight from the file (not from a huge
 * base64 string), and if a big render fails once, the photo gets a second try at
 * the safest size that still reaches HD before it is reported as failed.
 */
export async function exportOnePhoto(args: ExportOnePhotoArgs): Promise<ProcessedPhoto> {
  const { image, index, settings, logo, fogColor, scale, format } = args
  const objectUrl = image.file ? URL.createObjectURL(image.file) : null
  let source: HTMLImageElement | null = null

  try {
    source = await loadImageElement(objectUrl ?? image.url)
    const plan = planExport(source.naturalWidth, source.naturalHeight, scale, isIOSDevice(), isMobileDevice())

    let appliedPlanScale = plan.scale
    let rendered
    try {
      rendered = await renderAtScale(source, settings, plan.scale, format, fogColor, logo)
    } catch (firstError) {
      const saferScale = Math.max(1, plan.hdFloorScale)
      if (saferScale >= plan.scale) throw firstError
      console.error('Large render failed, retrying this photo at a safer size.', firstError)
      await wait(120)
      appliedPlanScale = saferScale
      rendered = await renderAtScale(source, settings, saferScale, format, fogColor, logo)
    }

    const reducedFromRequest = plan.reducedFromRequest || appliedPlanScale < plan.scale
    const label = exportSizeLabel(scale, { ...plan, scale: appliedPlanScale, reducedFromRequest })
    return {
      blob: rendered.blob,
      width: rendered.width,
      height: rendered.height,
      reducedFromRequest,
      liftedToHd: plan.liftedToHd && appliedPlanScale === plan.scale,
      actualFormat: rendered.actualFormat,
      fileName: createExportFileName(image.file?.name, index, label, rendered.actualFormat),
    }
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    // Let go of the decoded pixels now. A 12 MP photo is about 48 MB, and Safari
    // keeps it until the element is released, which adds up fast over 100 photos.
    if (source) source.src = RELEASED_IMAGE
  }
}
