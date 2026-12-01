/**
 * How much finished export data a device can safely hold in memory.
 *
 * Photos that were moved to disk (see exportStore.ts) do not count. When a
 * browser cannot do that, the batch pauses once this much is waiting, so the
 * person can save a part and free the space before the tab runs out of memory.
 */

const MB = 1024 * 1024

export const MEMORY_BUDGET_BYTES = {
  ios: 300 * MB,
  mobile: 500 * MB,
  desktop: 1536 * MB,
} as const

export function getMemoryBudget(isIOS: boolean, isMobile: boolean) {
  if (isIOS) return MEMORY_BUDGET_BYTES.ios
  if (isMobile) return MEMORY_BUDGET_BYTES.mobile
  return MEMORY_BUDGET_BYTES.desktop
}

interface BudgetItem {
  status: string
  blob?: Blob
  onDisk?: boolean
}

/** Bytes of finished photos that are sitting in memory right now. */
export function bytesInMemory(items: BudgetItem[]) {
  let total = 0
  for (const item of items) {
    if (item.status === 'done' && item.blob && !item.onDisk) total += item.blob.size
  }
  return total
}
