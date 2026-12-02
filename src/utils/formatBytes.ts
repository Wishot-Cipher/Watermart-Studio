/** "36.2 MB" style sizes for people, using 1024-based units like the rest of the device does. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  const KB = 1024
  const MB = KB * 1024
  const GB = MB * 1024
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / KB))} KB`
  if (bytes < GB) return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`
  return `${(bytes / GB).toFixed(1)} GB`
}
