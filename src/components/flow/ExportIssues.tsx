import { AlertTriangle } from 'lucide-react'
import type { ExportItem } from '@/utils/batchExport'

interface ExportIssuesProps {
  failed: ExportItem[]
  remaining: ExportItem[]
  readyCount: number
  /** The batch stopped on purpose to protect the device's memory. */
  paused?: boolean
  onRetry: () => void
}

const VISIBLE_ROWS = 5

/** Shown on the done screen when some photos failed or the export was stopped early. */
export default function ExportIssues({ failed, remaining, readyCount, paused = false, onRetry }: ExportIssuesProps) {
  const total = failed.length + remaining.length
  if (total === 0) return null

  const rows = [...failed, ...remaining]
  const hiddenCount = Math.max(0, rows.length - VISIBLE_ROWS)
  const onlyStopped = failed.length === 0
  const heading = paused
    ? `Paused to protect your device · ${total} ${total === 1 ? 'photo' : 'photos'} left`
    : onlyStopped
    ? `Stopped early · ${total} ${total === 1 ? 'photo' : 'photos'} left`
    : `${total} ${total === 1 ? 'photo needs' : 'photos need'} another go`

  return (
    <section className="export-issues" role="alert">
      <div className="export-issues-heading">
        <AlertTriangle size={16} aria-hidden="true" />
        <strong>{heading}</strong>
      </div>
      <p>
        {readyCount === 1 ? 'The other photo is' : `The other ${readyCount} photos are`} ready to save now.
        {paused && ' Save them first to free up space, then carry on with the rest.'}
      </p>
      <ul className="export-issues-list">
        {rows.slice(0, VISIBLE_ROWS).map(item => (
          <li key={item.id}>
            <span className="export-issues-name">{item.label}</span>
            <span className="export-issues-reason">{item.error ?? 'Not processed yet'}</span>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && <p className="export-issues-more">and {hiddenCount} more</p>}
      <button className="wizard-primary-button" onClick={onRetry}>
        {onlyStopped ? `Finish the last ${total}` : `Retry ${total} ${total === 1 ? 'photo' : 'photos'}`}
      </button>
    </section>
  )
}
