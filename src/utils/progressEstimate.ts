const MIN_COMPLETIONS_FOR_ESTIMATE = 2
const MIN_ELAPSED_MS_FOR_ESTIMATE = 2000

export function estimateRemainingMs(finished: number, total: number, elapsedMs: number) {
  if (
    !Number.isFinite(finished)
    || !Number.isFinite(total)
    || !Number.isFinite(elapsedMs)
    || finished < MIN_COMPLETIONS_FOR_ESTIMATE
    || total <= finished
    || elapsedMs < MIN_ELAPSED_MS_FOR_ESTIMATE
  ) {
    return null
  }

  return Math.ceil(((total - finished) * elapsedMs) / finished)
}

export function formatRemainingTime(milliseconds: number) {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return ''

  const seconds = Math.ceil(milliseconds / 1000)
  if (seconds < 60) return `About ${seconds} sec left`

  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `About ${minutes} min left`

  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return remainingMinutes === 0
    ? `About ${hours} hr left`
    : `About ${hours} hr ${remainingMinutes} min left`
}
