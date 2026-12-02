import Pica from 'pica'
import type { ExportFormat, ExportScale } from '@/utils/watermarkKits'
import type { WatermarkSettings } from '@/utils/watermarkGeometry'
import { planExport } from '@/utils/exportPlan'
import { getUnsharpSettings } from '@/utils/clarity'
import { getLearnedMaxArea } from '@/utils/deviceLimits'
import { isBlobComplete } from '@/utils/blobIntegrity'
import { assertRenderIsIntact, CanvasRenderError, shouldVerifyRender } from '@/utils/renderIntegrity'
import {
  DEFAULT_TEXT,
  getFogShape,
  getFontPx,
  getMarkBase,
  getMarkBox,
  getTextShadow,
  relativeLuminance,
  rgba,
  TEXT_FONT_FAMILY,
  TEXT_FONT_WEIGHT,
  TEXT_SHADOW_COLOR,
} from '@/utils/watermarkGeometry'

/** A photo to draw from: a decoded image element, or a bitmap already decoded at the size we want. */
export type PhotoSource = HTMLImageElement | ImageBitmap

export function sourceSize(source: PhotoSource) {
  return source instanceof HTMLImageElement
    ? { width: source.naturalWidth, height: source.naturalHeight }
    : { width: source.width, height: source.height }
}

export function getLogoLuminance(logo: HTMLImageElement) {
  const sample = document.createElement('canvas')
  sample.width = 16
  sample.height = 16
  const context = sample.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Your browser could not analyze logo contrast.')
  context.drawImage(logo, 0, 0, sample.width, sample.height)
  const pixels = context.getImageData(0, 0, sample.width, sample.height).data
  let red = 0
  let green = 0
  let blue = 0
  let alpha = 0
  for (let index = 0; index < pixels.length; index += 4) {
    const weight = pixels[index + 3] / 255
    red += pixels[index] * weight
    green += pixels[index + 1] * weight
    blue += pixels[index + 2] * weight
    alpha += weight
  }
  return alpha === 0
    ? 1
    : relativeLuminance([red / alpha, green / alpha, blue / alpha])
}

export function drawWatermarkLayer(
  context: CanvasRenderingContext2D,
  settings: WatermarkSettings,
  autoFogColor: string,
  logo: HTMLImageElement | null,
) {
  const { width, height } = context.canvas
  if (width === 0 || height === 0) return

  const markBase = getMarkBase(width, height)
  const logoAspect = logo ? logo.naturalHeight / logo.naturalWidth : 1
  const mark = getMarkBox(settings, markBase, logoAspect)
  const x = settings.x / 100 * width
  const y = settings.y / 100 * height

  if (settings.fogEnabled) {
    const fog = getFogShape(mark, markBase, settings)
    const fogColor = settings.fogPreset === 'auto' ? autoFogColor : settings.fogColor
    context.save()
    context.translate(x, y)
    context.scale(fog.width / 2, fog.height / 2)
    const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1)
    gradient.addColorStop(0, rgba(fogColor, fog.alpha))
    gradient.addColorStop(0.45, rgba(fogColor, fog.alpha * 0.6))
    gradient.addColorStop(1, rgba(fogColor, 0))
    context.fillStyle = gradient
    context.fillRect(-1, -1, 2, 2)
    context.restore()
  }

  context.save()
  context.globalAlpha = settings.opacity / 100
  context.translate(x, y)
  context.rotate((settings.rotation * Math.PI) / 180)

  if (settings.mode === 'logo' && logo) {
    context.drawImage(logo, -mark.width / 2, -mark.height / 2, mark.width, mark.height)
  } else if (settings.mode === 'logo') {
    const fontSize = getFontPx(settings.size, markBase)
    context.beginPath()
    context.arc(0, 0, fontSize * 1.1, 0, Math.PI * 2)
    context.strokeStyle = settings.color
    context.lineWidth = Math.max(2, fontSize * 0.08)
    context.stroke()
    context.font = `${TEXT_FONT_WEIGHT} ${fontSize}px ${TEXT_FONT_FAMILY}`
    context.fillStyle = settings.color
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('W', 0, 0)
  } else {
    const fontSize = getFontPx(settings.size, markBase)
    const shadow = getTextShadow(fontSize)
    context.font = `${TEXT_FONT_WEIGHT} ${fontSize}px ${TEXT_FONT_FAMILY}`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillStyle = settings.color
    context.shadowColor = TEXT_SHADOW_COLOR
    context.shadowBlur = shadow.blur
    context.shadowOffsetY = shadow.offsetY
    context.fillText(settings.text || DEFAULT_TEXT, 0, 0)
  }

  context.restore()
}

/** JPEG/WebP quality. 0.98 keeps files visually identical to the source instead of visibly softening them. */
export const EXPORT_QUALITY = 0.98

export interface RenderedPhoto {
  blob: Blob
  /** Final size divided by the source size. */
  appliedScale: number
  width: number
  height: number
  /** What the browser really produced. Safari cannot make WebP and quietly returns PNG. */
  actualFormat: ExportFormat
}

export function isIOSDevice() {
  return /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** Phones and tablets run out of memory long before desktops do, so they get smaller canvas limits. */
export function isMobileDevice() {
  const hints = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData
  return hints?.mobile === true || /Android|Mobi|iP(hone|ad|od)/i.test(navigator.userAgent) || isIOSDevice()
}

/** The scale this device can safely export for a photo, including the HD floor. */
export function getAppliedScale(width: number, height: number, requestedScale: ExportScale) {
  return planExport(width, height, requestedScale, isIOSDevice(), isMobileDevice(), getLearnedMaxArea()).scale
}

function formatFromMime(mimeType: string, fallback: ExportFormat): ExportFormat {
  if (mimeType === 'image/png') return 'PNG'
  if (mimeType === 'image/webp') return 'WebP'
  if (mimeType === 'image/jpeg') return 'JPG'
  return fallback
}

let sharedPica: Pica | null = null

/**
 * Lanczos resampling with a light sharpen. This is far crisper than the browser's
 * bilinear stretch. It is not AI super-resolution: it cannot invent new detail.
 */
async function resizeSharp(source: PhotoSource, canvas: HTMLCanvasElement, scale: number) {
  const sharpen = getUnsharpSettings(scale)
  try {
    // Batches are sequential; two resize workers limit peak memory for large photos.
    sharedPica ??= new Pica({ concurrency: 2 })
    await sharedPica.resize(source, canvas, {
      quality: 3,
      unsharpAmount: sharpen.amount,
      unsharpRadius: sharpen.radius,
      unsharpThreshold: sharpen.threshold,
    })
  } catch (resizeError) {
    // If the high-quality resize cannot run (blocked worker, out of memory), one
    // photo must not fail for it: fall back to the browser's own resize instead.
    console.error('High-quality resize failed, using the browser resize instead.', resizeError)
    sharedPica = null
    const context = canvas.getContext('2d')
    if (!context) throw new CanvasRenderError('Your browser could not prepare the exported image.')
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
  }
}

/** Renders one photo at an exact scale. The caller decides the scale (see planExport). */
export async function renderAtScale(
  source: PhotoSource,
  settings: WatermarkSettings,
  scale: number,
  format: ExportFormat,
  autoFogColor: string,
  logo: HTMLImageElement | null,
): Promise<RenderedPhoto> {
  const size = sourceSize(source)
  if (size.width === 0 || size.height === 0) {
    throw new Error('The selected photo has no readable image dimensions.')
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(size.width * scale)
  canvas.height = Math.round(size.height * scale)

  try {
    if (scale === 1) {
      const context = canvas.getContext('2d')
      if (!context) throw new CanvasRenderError('Your browser could not prepare the exported image.')
      context.drawImage(source, 0, 0)
    } else {
      await resizeSharp(source, canvas, scale)
    }

    // Before anything is drawn on top: make sure the browser really produced the whole photo.
    if (shouldVerifyRender(scale, canvas.width, canvas.height, isIOSDevice(), isMobileDevice())) {
      assertRenderIsIntact(source, canvas)
    }

    const context = canvas.getContext('2d')
    if (!context) throw new CanvasRenderError('Your browser could not prepare the exported image.')

    if (format === 'JPG') {
      // JPEG has no transparency. Without this, a transparent PNG photo turns black.
      context.save()
      context.globalCompositeOperation = 'destination-over'
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.restore()
    }

    // The mark is drawn after resizing, at the final size, so it stays crisp at any scale.
    drawWatermarkLayer(context, settings, autoFogColor, logo)

    const mimeType = format === 'PNG' ? 'image/png' : format === 'WebP' ? 'image/webp' : 'image/jpeg'
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        result => result ? resolve(result) : reject(new CanvasRenderError('The browser could not create an export file. Try a smaller size.')),
        mimeType,
        format === 'PNG' ? undefined : EXPORT_QUALITY,
      )
    })

    // A file written out short opens as a photo that stops halfway. Never hand one over.
    if (!(await isBlobComplete(blob))) {
      throw new CanvasRenderError('The browser could not finish writing this photo. Try a smaller size.')
    }

    return {
      blob,
      appliedScale: scale,
      width: canvas.width,
      height: canvas.height,
      actualFormat: formatFromMime(blob.type, format),
    }
  } finally {
    // Free the pixel memory right away. Large batches otherwise pile up canvases.
    canvas.width = 0
    canvas.height = 0
  }
}

/** Plans the size for this device (HD floor included) and renders. */
export async function renderWatermarkedPhoto(
  source: PhotoSource,
  settings: WatermarkSettings,
  scale: ExportScale,
  format: ExportFormat,
  autoFogColor: string,
  logo: HTMLImageElement | null,
): Promise<RenderedPhoto> {
  const size = sourceSize(source)
  const plan = planExport(size.width, size.height, scale, isIOSDevice(), isMobileDevice(), getLearnedMaxArea())
  return renderAtScale(source, settings, plan.scale, format, autoFogColor, logo)
}
