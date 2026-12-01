import type { ExportFormat } from '@/utils/watermarkKits'

/** Kept for older callers. New code uses createExportFileName. */
export function createFileName(
  originalName: string | undefined,
  index: number,
  scale: number,
  format: ExportFormat,
) {
  return createExportFileName(originalName, index, scale > 1 ? `${scale}x` : '', format)
}

/** `sizeLabel` is '', 'hd', '2x', '4x' or a reduced size such as '1.5x'. */
export function createExportFileName(
  originalName: string | undefined,
  index: number,
  sizeLabel: string,
  format: ExportFormat,
) {
  const baseName = originalName?.replace(/\.[^/.]+$/, '') || `photo-${index + 1}`
  const sizePart = sizeLabel ? `-${sizeLabel}` : ''
  return `Aplymac-${baseName}-watermarked${sizePart}.${format.toLowerCase()}`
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
