import type { ExportFormat } from '@/utils/watermarkKits'

export function createFileName(
  originalName: string | undefined,
  index: number,
  scale: number,
  format: ExportFormat,
) {
  const baseName = originalName?.replace(/\.[^/.]+$/, '') || `watermarked-${index + 1}`
  const scalePart = scale > 1 ? `-${Number(scale.toFixed(1))}x` : ''
  return `${baseName}-watermarked${scalePart}.${format.toLowerCase()}`
}

export function getUniqueArchiveFileName(name: string, index: number, usedNames: Set<string>) {
  const extensionIndex = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length
  const baseName = name.slice(0, extensionIndex)
  const extension = name.slice(extensionIndex)
  let candidate = name
  let suffix = index + 1

  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${baseName}-${suffix}${extension}`
    suffix += 1
  }

  usedNames.add(candidate.toLowerCase())
  return candidate
}

export function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}
