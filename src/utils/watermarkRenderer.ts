import type { ExportFormat, ExportScale } from '@/utils/watermarkKits'
import type { WatermarkSettings } from '@/utils/watermarkGeometry'
import {
  DEFAULT_TEXT,
  getFogShape,
  getFontPx,
  getMarkBox,
  getTextShadow,
  relativeLuminance,
  rgba,
  TEXT_FONT_FAMILY,
  TEXT_FONT_WEIGHT,
  TEXT_SHADOW_COLOR,
} from '@/utils/watermarkGeometry'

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

  const logoAspect = logo ? logo.naturalHeight / logo.naturalWidth : 1
  const mark = getMarkBox(settings, width, logoAspect)
  const x = settings.x / 100 * width
  const y = settings.y / 100 * height

  if (settings.fogEnabled) {
    const fog = getFogShape(mark, width, settings)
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
    const fontSize = getFontPx(settings.size, width)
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
    const fontSize = getFontPx(settings.size, width)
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

export async function renderWatermarkedPhoto(
  image: HTMLImageElement,
  settings: WatermarkSettings,
  scale: ExportScale,
  format: ExportFormat,
  autoFogColor: string,
  logo: HTMLImageElement | null,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth * scale
  canvas.height = image.naturalHeight * scale
  if (canvas.width === 0 || canvas.height === 0) {
    throw new Error('The selected photo has no readable image dimensions.')
  }
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Your browser could not prepare the exported image.')

  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  drawWatermarkLayer(context, settings, autoFogColor, logo)

  const mimeType = format === 'PNG' ? 'image/png' : format === 'WebP' ? 'image/webp' : 'image/jpeg'
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('The browser could not create an export file.')),
      mimeType,
      format === 'PNG' ? 1 : 0.94,
    )
  })
}
