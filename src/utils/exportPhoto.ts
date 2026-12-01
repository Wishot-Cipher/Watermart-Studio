import type { ImageItem } from '@/contexts/ImagesContext'
import type { ProcessedPhoto } from '@/utils/batchExport'
import { getLearnedMaxArea, recordCanvasFailure, recordCanvasSuccess } from '@/utils/deviceLimits'
import { createExportFileName } from '@/utils/exportFiles'
import { buildLadder, exportSizeLabel, planExport } from '@/utils/exportPlan'
import type { ExportPlan } from '@/utils/exportPlan'
import type { PixelGate } from '@/utils/exportPool'
import { CanvasRenderError, RenderIntegrityError } from '@/utils/renderIntegrity'
import type { WatermarkSettings } from '@/utils/watermarkGeometry'
import { isIOSDevice, isMobileDevice, renderAtScale } from '@/utils/watermarkRenderer'
import type { RenderedPhoto } from '@/utils/watermarkRenderer'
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
  /** Shared memory budget. When several photos run at once, big ones wait for room (see exportPool.ts). */
  gate?: PixelGate
}

/**
 * Decodes the photo straight at a smaller size. The browser shrinks JPEGs while
 * decoding, so a 108 MP phone photo never has to exist at full size in memory.
 */
async function decodeSmaller(file: File, orientedWidth: number, scale: number) {
  return createImageBitmap(file, {
    imageOrientation: 'from-image',
    resizeWidth: Math.max(1, Math.round(orientedWidth * scale)),
    resizeQuality: 'high',
  })
}

function failureMessage(error: unknown, width: number, height: number, plan: ExportPlan, lowestScale: number) {
  const lowest = `${Math.round(width * lowestScale)}×${Math.round(height * lowestScale)}`
  if (error instanceof RenderIntegrityError) {
    return `This ${width}×${height} photo could not be drawn cleanly on this device, even shrunk to ${lowest}. Close other tabs and retry.`
  }
  const reason = error instanceof Error ? error.message : ''
  return plan.downscaled || lowestScale < 1
    ? `This ${width}×${height} photo could not be processed, even shrunk to ${lowest}. ${reason}`.trim()
    : reason || 'This photo could not be processed.'
}

/**
 * Exports one photo, and does not give up on it easily.
 *
 * It first tries the size the person asked for. If the device cannot draw that
 * (or draws it damaged), it tries again a little smaller, step by step, down to
 * Full HD (1920 px). The device remembers what failed, so the rest of the batch
 * starts at a size that works instead of failing the same way again.
 */
export async function exportOnePhoto(args: ExportOnePhotoArgs): Promise<ProcessedPhoto> {
  const { image, index, settings, logo, fogColor, scale, format, gate } = args
  const objectUrl = image.file ? URL.createObjectURL(image.file) : null
  let source: HTMLImageElement | null = null

  try {
    // Loading the element reads the size without decoding every pixel.
    const loaded = await loadImageElement(objectUrl ?? image.url)
    source = loaded
    const width = loaded.naturalWidth
    const height = loaded.naturalHeight
    const plan = planExport(width, height, scale, isIOSDevice(), isMobileDevice(), getLearnedMaxArea())
    const ladder = buildLadder(plan)
    // The photo's pixels plus the canvas it is drawn on: what this photo costs in memory.
    const weight = width * height * (1 + plan.scale * plan.scale)

    const attemptAll = async () => {
      let rendered: RenderedPhoto | null = null
      let usedScale = plan.scale
      let lastError: unknown = null

      for (const attemptScale of ladder) {
        const area = width * height * attemptScale * attemptScale
        try {
          if (attemptScale < 0.999 && image.file) {
            const bitmap = await decodeSmaller(image.file, width, attemptScale)
            try {
              rendered = await renderAtScale(bitmap, settings, 1, format, fogColor, logo)
            } finally {
              bitmap.close()
            }
          } else {
            rendered = await renderAtScale(loaded, settings, attemptScale, format, fogColor, logo)
          }
          usedScale = attemptScale
          recordCanvasSuccess(area)
          break
        } catch (attemptError) {
          lastError = attemptError
          // Only canvas trouble teaches the device limit. A bad file or a read error says nothing about it.
          if (attemptError instanceof CanvasRenderError) recordCanvasFailure(area)
          console.error(`Render at ${Math.round(attemptScale * 100) / 100}x failed for "${image.file?.name ?? index}".`, attemptError)
          await wait(150)
        }
      }
      return { rendered, usedScale, lastError }
    }

    const { rendered, usedScale, lastError } = gate ? await gate.run(weight, attemptAll) : await attemptAll()

    if (!rendered) {
      throw new Error(failureMessage(lastError, width, height, plan, ladder[ladder.length - 1]))
    }

    const wanted = Math.max(scale, plan.hdFloorScale)
    const finalPlan: ExportPlan = {
      ...plan,
      scale: usedScale,
      downscaled: usedScale < 0.999,
      reducedFromRequest: usedScale < wanted - 0.001,
      liftedToHd: plan.liftedToHd && usedScale >= plan.hdFloorScale - 0.001,
    }
    const label = exportSizeLabel(scale, finalPlan)
    return {
      blob: rendered.blob,
      width: rendered.width,
      height: rendered.height,
      reducedFromRequest: finalPlan.reducedFromRequest,
      liftedToHd: finalPlan.liftedToHd,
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
