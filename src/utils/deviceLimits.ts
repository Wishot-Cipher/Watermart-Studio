/**
 * What this device has shown it can draw.
 *
 * Browsers do not tell us how big a canvas they can really handle, and a phone
 * that cannot draw a huge canvas often fails silently (blank or scrambled
 * pixels). So the app learns: when a size fails, sizes above ~70% of it are
 * avoided for the rest of the batch (and the next day).
 */

const KEY = 'watermart:canvas-limit'
const MAX_AGE_MS = 24 * 60 * 60 * 1000
/** Never learn a limit too small to hold a Full HD photo (1920 x 1920). */
export const MIN_LEARNED_AREA = 4_000_000

let learned: number | null | undefined

function load(): number | null {
  try {
    const stored = window.localStorage.getItem(KEY)
    if (!stored) return null
    const value = JSON.parse(stored) as { area?: unknown; at?: unknown }
    if (typeof value.area !== 'number' || typeof value.at !== 'number') return null
    return Date.now() - value.at > MAX_AGE_MS ? null : value.area
  } catch {
    return null
  }
}

function save(area: number | null) {
  try {
    if (area === null) window.localStorage.removeItem(KEY)
    else window.localStorage.setItem(KEY, JSON.stringify({ area, at: Date.now() }))
  } catch {
    // Storage full or blocked: the in-memory value still protects this session.
  }
}

/** The largest canvas area (in pixels) this device is known to handle, or null if nothing failed yet. */
export function getLearnedMaxArea(): number | null {
  if (learned === undefined) learned = load()
  return learned
}

/** A canvas of this many pixels failed or came out damaged. */
export function recordCanvasFailure(area: number) {
  const next = Math.max(MIN_LEARNED_AREA, Math.floor(area * 0.7))
  const current = getLearnedMaxArea()
  learned = current === null ? next : Math.min(current, next)
  save(learned)
}

/** A canvas of this many pixels worked, so a lower learned limit was too cautious. */
export function recordCanvasSuccess(area: number) {
  const current = getLearnedMaxArea()
  if (current !== null && area > current) {
    learned = area
    save(learned)
  }
}

/** For tests. */
export function resetLearnedLimit() {
  learned = null
  save(null)
}
