import type { FogPreset, WatermarkMode } from '@/utils/watermarkKits'

export interface WatermarkSettings {
  mode: WatermarkMode
  text: string
  logoUrl: string | null
  removeSolidBackground: boolean
  color: string
  x: number
  y: number
  size: number
  opacity: number
  rotation: number
  fogEnabled: boolean
  fogPreset: FogPreset
  fogColor: string
  fogStrength: number
  fogSpread: number
}

export interface MarkBox {
  width: number
  height: number
}

export interface FogShape {
  width: number
  height: number
  alpha: number
}

export interface SnapResult {
  x: number
  y: number
  snapX: number | null
  snapY: number | null
}

export const DEFAULT_TEXT = 'YOUR BRAND'
export const TEXT_FONT_FAMILY = '"Space Grotesk", Inter, Arial, sans-serif'
export const TEXT_FONT_WEIGHT = 700
export const TEXT_SHADOW_COLOR = 'rgba(0, 0, 0, 0.3)'
export const FOG_COLORS = {
  dark: '#05060d',
  light: '#ffffff',
  navy: '#0b1d3a',
} as const
export const POSITION_LIMITS = { min: 3, max: 97 } as const
export const GUIDE_LINES = [12, 50, 88] as const
export const ANCHOR_POSITIONS = [14, 50, 86] as const
export const SNAP_THRESHOLD = 1.8
export const MARK_BASE_RATIO = 4 / 3

const TEXT_SIZE_FACTOR = 0.12
/** At size 100 a logo spans 60% of the photo width (it was 28%, so it never looked big). */
const LOGO_WIDTH_FACTOR = 0.6
const FOG_PAD_FACTOR = 0.067

let measureContext: CanvasRenderingContext2D | null | undefined

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function hexToRgb(color: string): [number, number, number] {
  const value = color.replace('#', '')
  const normalized = value.length === 3
    ? value.split('').map(channel => `${channel}${channel}`).join('')
    : value
  if (!/^[\da-f]{6}$/i.test(normalized)) return [255, 255, 255]
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ]
}

export function relativeLuminance(rgb: readonly number[]) {
  const [red, green, blue] = rgb.map(channel => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}

export function hexLuminance(color: string) {
  return relativeLuminance(hexToRgb(color))
}

export function rgba(color: string, alpha: number) {
  const [red, green, blue] = hexToRgb(color)
  return `rgba(${red}, ${green}, ${blue}, ${Math.round(alpha * 1000) / 1000})`
}

export function resolveFogColor(preset: FogPreset, customColor: string, markLuminance: number) {
  switch (preset) {
    case 'auto':
      return markLuminance > 0.45 ? FOG_COLORS.dark : FOG_COLORS.light
    case 'custom':
      return customColor
    default:
      return FOG_COLORS[preset]
  }
}

export function getFontPx(size: number, photoWidth: number) {
  return photoWidth * (size / 100) * TEXT_SIZE_FACTOR
}

export function getMarkBase(width: number, height: number) {
  return Math.min(width, height) * MARK_BASE_RATIO
}

export function measureTextWidth(text: string, fontPx: number) {
  if (measureContext === undefined) {
    measureContext = document.createElement('canvas').getContext('2d')
  }
  if (!measureContext) return text.length * fontPx * 0.6
  measureContext.font = `${TEXT_FONT_WEIGHT} ${fontPx}px ${TEXT_FONT_FAMILY}`
  return measureContext.measureText(text).width
}

export function getTextShadow(fontPx: number) {
  return { blur: fontPx * 0.26, offsetY: fontPx * 0.043 }
}

export function getMarkBox(
  look: Pick<WatermarkSettings, 'mode' | 'text' | 'size'>,
  photoWidth: number,
  logoAspect: number,
): MarkBox {
  if (look.mode === 'logo') {
    const width = photoWidth * (look.size / 100) * LOGO_WIDTH_FACTOR
    return { width, height: width * logoAspect }
  }
  const fontPx = getFontPx(look.size, photoWidth)
  return {
    width: measureTextWidth(look.text || DEFAULT_TEXT, fontPx),
    height: fontPx * 1.3,
  }
}

export function getFogShape(
  box: MarkBox,
  photoWidth: number,
  look: Pick<WatermarkSettings, 'fogStrength' | 'fogSpread'>,
): FogShape {
  const factor = 1.5 + (look.fogSpread / 100) * 1.8
  const pad = photoWidth * FOG_PAD_FACTOR
  return {
    width: box.width * factor + pad,
    height: box.height * factor + pad,
    alpha: (look.fogStrength / 100) * 0.9,
  }
}

export function fogGradientCss(color: string, alpha: number) {
  return `radial-gradient(closest-side, ${rgba(color, alpha)} 0%, ${rgba(color, alpha * 0.6)} 45%, ${rgba(color, 0)} 100%)`
}

function snapAxis(value: number) {
  for (const guide of GUIDE_LINES) {
    if (Math.abs(value - guide) < SNAP_THRESHOLD) {
      return { value: guide, guide }
    }
  }
  return { value, guide: null }
}

export function snapPosition(x: number, y: number): SnapResult {
  const limitedX = clamp(x, POSITION_LIMITS.min, POSITION_LIMITS.max)
  const limitedY = clamp(y, POSITION_LIMITS.min, POSITION_LIMITS.max)
  const snapX = snapAxis(limitedX)
  const snapY = snapAxis(limitedY)
  return {
    x: snapX.value,
    y: snapY.value,
    snapX: snapX.guide,
    snapY: snapY.guide,
  }
}
