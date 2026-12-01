import { removeBackground } from '@/utils/backgroundRemoval'
import type { BackgroundReport } from '@/utils/backgroundRemoval'

/**
 * Background removal on a worker thread, with the same maths on the page as a
 * fallback. If the worker cannot start, crashes or takes too long, the logo is
 * still processed (on the page) instead of the whole step failing.
 */

interface WorkerReply {
  id: number
  ok: boolean
  report?: BackgroundReport
  buffer?: ArrayBuffer
  message?: string
}

interface Pending {
  target: Uint8ClampedArray
  resolve: (report: BackgroundReport) => void
  reject: (error: Error) => void
  timer: number
}

const WORKER_TIMEOUT_MS = 20000

let worker: Worker | null = null
let workerUnavailable = false
let nextRequestId = 1
const pending = new Map<number, Pending>()

function rejectAll(error: Error) {
  for (const request of pending.values()) {
    window.clearTimeout(request.timer)
    request.reject(error)
  }
  pending.clear()
}

function getWorker(): Worker | null {
  if (workerUnavailable || typeof Worker === 'undefined') return null
  if (worker) return worker

  try {
    const created = new Worker(
      new URL('../workers/backgroundRemoval.worker.ts', import.meta.url),
      { type: 'module' },
    )
    created.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data
      const request = pending.get(reply.id)
      if (!request) return // It already timed out and was handled on the page.
      pending.delete(reply.id)
      window.clearTimeout(request.timer)
      if (reply.ok && reply.report && reply.buffer) {
        request.target.set(new Uint8ClampedArray(reply.buffer))
        request.resolve(reply.report)
      } else {
        request.reject(new Error(reply.message ?? 'Background removal failed.'))
      }
    }
    created.onerror = () => {
      workerUnavailable = true
      created.terminate()
      worker = null
      rejectAll(new Error('The background removal worker stopped.'))
    }
    worker = created
    return created
  } catch {
    workerUnavailable = true
    return null
  }
}

/** Removes the background in `data` in place and says what it found. */
export async function removeBackgroundOffThread(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<BackgroundReport> {
  const target = getWorker()
  if (!target) return removeBackground(data, width, height)

  try {
    return await new Promise<BackgroundReport>((resolve, reject) => {
      const id = nextRequestId
      nextRequestId += 1
      // The worker gets a copy, so `data` is untouched unless it succeeds.
      const copy = data.slice()
      const timer = window.setTimeout(() => {
        pending.delete(id)
        reject(new Error('Background removal took too long.'))
      }, WORKER_TIMEOUT_MS)
      pending.set(id, { target: data, resolve, reject, timer })
      target.postMessage({ id, width, height, buffer: copy.buffer }, [copy.buffer])
    })
  } catch (workerError) {
    console.warn('Background removal worker failed, doing it on the page instead.', workerError)
    return removeBackground(data, width, height)
  }
}
