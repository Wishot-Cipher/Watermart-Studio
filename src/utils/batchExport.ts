/**
 * Runs an export and never lets a single bad photo take the whole batch down.
 * By default one photo at a time; with `concurrency` a few run side by side.
 * It knows nothing about canvases, so it can be tested on its own: the caller
 * supplies `processPhoto`.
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
   * Photos already running finish first, so the batch can end a little over the limit.
   */
  shouldPause?: () => boolean
  /** How many photos run at the same time. Default 1 (one after another). */
  concurrency?: number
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

/**
 * Longest error text shown as it is. Longer text is usually an internal browser message,
 * so the person sees a plain sentence instead.
 */
const MAX_SHOWN_ERROR_LENGTH = 180

/** Turns browser and canvas errors into something a person can act on. */
export function describeExportError(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const name = error instanceof Error ? error.name : ''

  if (name === 'RangeError' || /memory|allocation|too large|canvas/i.test(message)) {
    return 'Your device ran out of memory for this photo. Try a smaller size.'
  }
  if (/could not read|decode|image/i.test(message) && message.length < MAX_SHOWN_ERROR_LENGTH) return message
  if (message && message.length < MAX_SHOWN_ERROR_LENGTH) return message
  return 'This photo could not be processed.'
}

export async function runBatchExport(options: RunBatchOptions): Promise<RunBatchResult> {
  const { items, indices, signal, processPhoto, onItem, onProgress, shouldPause } = options
  const runners = Math.max(1, Math.min(Math.floor(options.concurrency ?? 1), indices.length))
  let finished = 0
  let next = 0
  let paused = false
  onProgress(0, indices.length, items[indices[0]]?.label ?? '')

  const runner = async () => {
    // Each runner takes the next waiting photo. Cancel or pause only stops new photos from
    // starting; a photo already running is allowed to finish and is kept.
    while (!paused && !signal.aborted && next < indices.length) {
      const index = indices[next]
      next += 1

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

      if (finished < indices.length && shouldPause?.()) paused = true
    }
  }

  await Promise.all(Array.from({ length: runners }, runner))

  return {
    cancelled: signal.aborted && finished < indices.length,
    paused: paused && finished < indices.length,
  }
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
