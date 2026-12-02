/**
 * How many photos are exported at the same time, and how much memory they may use together.
 *
 * Photos are exported one after another by default, which leaves the browser idle while it
 * waits for a decode, a resize or a file write. A few photos in flight at once hide those
 * waits. Two guards keep that safe on weak devices:
 *  - pickConcurrency: how many photos may run side by side (1 on iPhone).
 *  - createPixelGate: a shared pixel budget. A big photo takes a big share, so a 50 MP photo
 *    runs alone while small ones run together. A photo bigger than the whole budget still
 *    runs (alone), it is never refused.
 */

/** For testing and tuning only: localStorage "aplymac-export-workers" forces the number of photos in flight. */
function readOverride(): number | null {
  try {
    const value = Number(localStorage.getItem('aplymac-export-workers'))
    return Number.isInteger(value) && value >= 1 && value <= 12 ? value : null
  } catch {
    return null
  }
}

export function pickConcurrency(isIOS: boolean, isMobile: boolean, cores?: number): number {
  const forced = typeof localStorage !== 'undefined' ? readOverride() : null
  if (forced !== null) return forced
  const detected = cores ?? (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined)
  const count = typeof detected === 'number' && Number.isFinite(detected) && detected > 0 ? detected : 4
  if (isIOS) return 1
  if (isMobile) return count >= 6 ? 2 : 1
  return Math.min(3, Math.max(1, Math.floor(count / 2)))
}

/** Pixels (source + canvas) that may be in use at once. 4 bytes per pixel, so 60M is about 240 MB. */
export function getPixelCapacity(isIOS: boolean, isMobile: boolean): number {
  if (isIOS) return 24_000_000
  if (isMobile) return 60_000_000
  return 200_000_000
}

export interface PixelGate {
  /** Waits for room, runs the task, then gives the room back (also when the task throws). */
  run<T>(weight: number, task: () => Promise<T>): Promise<T>
}

export function createPixelGate(capacity: number): PixelGate {
  let inUse = 0
  const waiting: Array<{ weight: number; start: () => void }> = []

  // An idle gate always lets one task in, however big, so a huge photo can never get stuck.
  const fits = (weight: number) => inUse === 0 || inUse + weight <= capacity

  const drain = () => {
    // First come, first served: a big photo at the front is not overtaken forever by small ones.
    while (waiting.length > 0 && fits(waiting[0].weight)) {
      const next = waiting.shift()!
      inUse += next.weight
      next.start()
    }
  }

  return {
    async run(weight, task) {
      const share = Math.max(0, weight)
      if (waiting.length > 0 || !fits(share)) {
        await new Promise<void>(resolve => waiting.push({ weight: share, start: resolve }))
      } else {
        inUse += share
      }
      try {
        return await task()
      } finally {
        inUse -= share
        drain()
      }
    },
  }
}
