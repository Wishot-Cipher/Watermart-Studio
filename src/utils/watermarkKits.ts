export type WatermarkMode = 'text' | 'logo'

export type FogPreset = 'auto' | 'dark' | 'light' | 'navy' | 'custom'
export type ExportFormat = 'JPG' | 'PNG' | 'WebP'
export type ExportScale = 1 | 2 | 4

export interface WatermarkKit {
  id: string
  name: string
  mode: WatermarkMode
  text: string
  logoUrl: string | null
  removeSolidBackground: boolean
  color: string
  position: { x: number; y: number }
  size: number
  opacity: number
  rotation: number
  fogEnabled: boolean
  fogPreset: FogPreset
  fogColor: string
  fogStrength: number
  fogSpread: number
}

export interface RecentBatch {
  id: string
  photoCount: number
  createdAt: number
  thumbnail?: string
  settings?: WatermarkKit
  format?: ExportFormat
  scale?: ExportScale
}

const KITS_KEY = 'watermart:brand-kits'
const BATCHES_KEY = 'watermart:recent-batches'

export const STARTER_WATERMARK_KITS: WatermarkKit[] = [
  {
    id: 'starter-studio-text',
    name: 'Studio text',
    mode: 'text',
    text: 'YOUR BRAND',
    logoUrl: null,
    removeSolidBackground: true,
    color: '#ffffff',
    position: { x: 84, y: 88 },
    size: 28,
    opacity: 85,
    rotation: 0,
    fogEnabled: true,
    fogPreset: 'auto',
    fogColor: '#101015',
    fogStrength: 55,
    fogSpread: 50,
  },
  {
    id: 'starter-logo-corner',
    name: 'Logo corner',
    mode: 'logo',
    text: '',
    logoUrl: null,
    removeSolidBackground: true,
    color: '#ffffff',
    position: { x: 88, y: 88 },
    size: 28,
    opacity: 85,
    rotation: 0,
    fogEnabled: false,
    fogPreset: 'auto',
    fogColor: '#101015',
    fogStrength: 55,
    fogSpread: 50,
  },
]

export function getStarterWatermarkKit(id: string | null | undefined): WatermarkKit | undefined {
  return STARTER_WATERMARK_KITS.find(kit => kit.id === id)
}

function readArray<T>(key: string, isItem: (value: unknown) => value is T): T[] {
  try {
    const stored = window.localStorage.getItem(key)
    if (!stored) return []

    const value: unknown = JSON.parse(stored)
    if (!Array.isArray(value)) {
      console.error(`Ignoring invalid Watermart storage data for "${key}".`)
      return []
    }

    return value.filter(isItem)
  } catch (error) {
    console.error(`Could not read Watermart storage key "${key}".`, error)
    return []
  }
}

function isWatermarkKit(value: unknown): value is WatermarkKit {
  if (!value || typeof value !== 'object') return false
  const kit = value as Partial<WatermarkKit>
  return (
    typeof kit.id === 'string' &&
    typeof kit.name === 'string' &&
    (kit.mode === 'text' || kit.mode === 'logo') &&
    typeof kit.text === 'string' &&
    (typeof kit.logoUrl === 'string' || kit.logoUrl === null) &&
    typeof kit.removeSolidBackground === 'boolean' &&
    (kit.fogPreset === 'auto' || kit.fogPreset === 'dark' || kit.fogPreset === 'light' || kit.fogPreset === 'navy' || kit.fogPreset === 'custom') &&
    typeof kit.color === 'string' &&
    typeof kit.size === 'number' &&
    typeof kit.opacity === 'number' &&
    typeof kit.rotation === 'number' &&
    typeof kit.position?.x === 'number' &&
    typeof kit.position?.y === 'number' &&
    typeof kit.fogEnabled === 'boolean' &&
    typeof kit.fogColor === 'string' &&
    typeof kit.fogStrength === 'number' &&
    typeof kit.fogSpread === 'number'
  )
}

function isRecentBatch(value: unknown): value is RecentBatch {
  if (!value || typeof value !== 'object') return false
  const batch = value as Partial<RecentBatch>
  return (
    typeof batch.id === 'string' &&
    typeof batch.photoCount === 'number' &&
    typeof batch.createdAt === 'number' &&
    (batch.thumbnail === undefined || typeof batch.thumbnail === 'string') &&
    (batch.settings === undefined || isWatermarkKit(batch.settings)) &&
    (batch.format === undefined || batch.format === 'JPG' || batch.format === 'PNG' || batch.format === 'WebP') &&
    (batch.scale === undefined || batch.scale === 1 || batch.scale === 2 || batch.scale === 4)
  )
}

export function readWatermarkKits(): WatermarkKit[] {
  return readArray(KITS_KEY, isWatermarkKit)
}

export function saveWatermarkKit(kit: WatermarkKit): void {
  const kits = readWatermarkKits().filter(existing => existing.id !== kit.id)
  window.localStorage.setItem(KITS_KEY, JSON.stringify([kit, ...kits].slice(0, 12)))
}

export function readRecentBatches(): RecentBatch[] {
  return readArray(BATCHES_KEY, isRecentBatch)
}

export function saveRecentBatch(batch: RecentBatch): void {
  const batches = readRecentBatches().filter(existing => existing.id !== batch.id)
  window.localStorage.setItem(BATCHES_KEY, JSON.stringify([batch, ...batches].slice(0, 8)))
}
