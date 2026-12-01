/**
 * Runs an export one photo at a time and never lets a single bad photo
 * take the whole batch down. It knows nothing about canvases, so it can be
 * tested on its own: the caller supplies `processPhoto`.
 */

export type ExportItemStatus = 'queued' | 'working' | 'done' | 'failed'

export interface ExportItem {
  /** Same id as the source photo. */
  id: string
  /** Name shown to the person (the original file name). */
  label: string
  status: ExportItemStatus
  fileName?: string
  blob?: Blob
  width?: number
  height?: number
  /** Why it failed, in words a person can act on. */
  error?: string
  /** Saved smaller than asked because the device ran out of room. */
  reducedFromRequest?: boolean
  /** A small photo that was lifted up to HD. */
  liftedToHd?: boolean
  /** The format actually produced. Safari cannot make WebP and falls back to PNG. */
  actualFormat?: 'JPG' | 'PNG' | 'WebP'
  /** The finished file lives on disk (see exportStore.ts), so it does not count against memory. */
  onDisk?: boolean
  /** Where the disk copy is kept, so it can be deleted once the photo is saved. */
  storeKey?: string
  /** Already downloaded in an earlier ZIP. Its data has been released to free memory. */
  saved?: boolean
}

export interface ProcessedPhoto {
  fileName: string
  blob: Blob
  width: number
  height: number
  reducedFromRequest: boolean
  liftedToHd: boolean
  actualFormat: 'JPG' | 'PNG' | 'WebP'
  onDisk?: boolean
  storeKey?: string
}

export interface RunBatchOptions {
  items: ExportItem[]
  /** Which items to process. A retry passes only the ones that are not done. */
  indices: number[]
  signal: AbortSignal
  processPhoto: (index: number) => Promise<ProcessedPhoto>
  onItem: (index: number, patch: Partial<ExportItem>) => void
  onProgress: (finished: number, total: number, currentLabel: string) => void
  /**
   * Checked after every photo. Return true when the device is close to running out
   * of memory: the batch stops cleanly so the person can save a part and carry on.
   */
  shouldPause?: () => boolean
}

export interface RunBatchResult {
  cancelled: boolean
  /** Stopped early on purpose to protect memory. Everything finished is kept. */
  paused: boolean
}

/** Lets the page paint and handle taps (Cancel!) between photos. */
export function yieldToMain() {
  return new Promise<void>(resolve => setTimeout(resolve, 0))
}

/** Turns browser and canvas errors into something a person can act on. */
export function describeExportError(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const name = error instanceof Error ? error.name : ''

  if (name === 'RangeError' || /memory|allocation|too large|canvas/i.test(message)) {
    return 'Your device ran out of memory for this photo. Try a smaller size.'
  }
  if (/could not read|decode|image/i.test(message) && message.length < 120) return message
  if (message && message.length < 120) return message
  return 'This photo could not be processed.'
}

export async function runBatchExport(options: RunBatchOptions): Promise<RunBatchResult> {
  const { items, indices, signal, processPhoto, onItem, onProgress, shouldPause } = options
  let finished = 0
  onProgress(0, indices.length, items[indices[0]]?.label ?? '')

  for (const index of indices) {
    if (signal.aborted) return { cancelled: true, paused: false }

    const label = items[index].label
    onItem(index, { status: 'working', error: undefined })
    onProgress(finished, indices.length, label)

    try {
      const result = await processPhoto(index)
      onItem(index, { status: 'done', ...result, error: undefined })
    } catch (error) {
      console.error(`Could not export "${label}".`, error)
      onItem(index, { status: 'failed', error: describeExportError(error), blob: undefined })
    }

    finished += 1
    onProgress(finished, indices.length, label)
    await yieldToMain()

    if (finished < indices.length && shouldPause?.()) return { cancelled: false, paused: true }
  }

  return { cancelled: signal.aborted && finished < indices.length, paused: false }
}

export function summarizeItems(items: ExportItem[]) {
  const done = items.filter(item => item.status === 'done')
  const failed = items.filter(item => item.status === 'failed')
  const remaining = items.filter(item => item.status === 'queued' || item.status === 'working')
  return {
    done,
    failed,
    remaining,
    needsAttention: failed.length + remaining.length,
  }
}
