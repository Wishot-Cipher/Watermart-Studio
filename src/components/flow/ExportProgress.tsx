import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, Clock3, LoaderCircle } from 'lucide-react'
import type { ExportItemStatus } from '@/utils/batchExport'
import { estimateRemainingMs, formatRemainingTime } from '@/utils/progressEstimate'

export interface ExportProgressPhoto {
  id: string
  label: string
  status: ExportItemStatus
  sourceUrl?: string
  blob?: Blob
  error?: string
}

interface ExportProgressProps {
  finished: number
  total: number
  startedAt: number | null
  items: ExportProgressPhoto[]
  activity: ExportProgressPhoto[]
  photoCountLabel: string
  sizeLabel: string
  isCancelling: boolean
  onCancel: () => void
}

const statusLabels: Record<ExportItemStatus, string> = {
  queued: 'Waiting',
  working: 'Working',
  done: 'Done',
  failed: 'Failed',
}

function ExportPreview({ item }: { item: ExportProgressPhoto }) {
  const outputImageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const image = outputImageRef.current
    if (item.status !== 'done' || !item.blob || !image) return

    const url = URL.createObjectURL(item.blob)
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [item.blob, item.status])

  const Icon = item.status === 'done'
    ? Check
    : item.status === 'failed'
      ? AlertCircle
      : item.status === 'working'
        ? LoaderCircle
        : Clock3

  return (
    <article className={`export-preview-card is-${item.status}`} title={item.error || item.label}>
      <div className="export-preview-image">
        {item.status === 'done' && item.blob
          ? <img ref={outputImageRef} alt="" loading="lazy" />
          : item.sourceUrl
            ? <img src={item.sourceUrl} alt="" loading="lazy" />
          : <span className="export-preview-placeholder" aria-hidden="true" />}
        <span className="export-preview-status">
          <Icon size={13} aria-hidden="true" />
          {statusLabels[item.status]}
        </span>
      </div>
      <span className="export-preview-name">{item.label}</span>
    </article>
  )
}

function StatusIcon({ status }: { status: ExportItemStatus }) {
  const Icon = status === 'done'
    ? Check
    : status === 'failed'
      ? AlertCircle
      : status === 'working'
        ? LoaderCircle
        : Clock3

  return <Icon className={`export-status-icon is-${status}`} size={15} aria-hidden="true" />
}

export default function ExportProgress({
  finished,
  total,
  startedAt,
  items,
  activity,
  photoCountLabel,
  sizeLabel,
  isCancelling,
  onCancel,
}: ExportProgressProps) {
  const percent = total === 0 ? 0 : Math.round((finished / total) * 100)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (startedAt === null) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])

  const elapsedMs = startedAt === null ? 0 : Math.max(0, now - startedAt)
  const remainingMs = estimateRemainingMs(finished, total, elapsedMs)
  const counts = items.reduce<Record<ExportItemStatus, number>>((result, item) => {
    result[item.status] += 1
    return result
  }, { queued: 0, working: 0, done: 0, failed: 0 })

  return (
    <div className="wizard-processing">
      <header className="export-progress-header">
        <div className="export-progress-mark" aria-hidden="true">
          <img src="/brand/mark-sign-dark.svg" alt="" />
        </div>
        <h1>{isCancelling ? 'Stopping your export' : 'Adding your watermark'}</h1>
        <p>{photoCountLabel} · {sizeLabel}</p>
      </header>

      <section className="export-progress-overview" aria-label="Export progress">
        <div className="export-progress-metrics">
          <span><strong>{finished}</strong> of {total} photos processed</span>
          <span className="export-progress-eta" aria-live="off">
            {isCancelling
              ? 'Finishing photos in progress'
              : startedAt === null
                ? 'Preparing your export…'
                : remainingMs === null
                  ? finished === 0 ? 'Calculating time left…' : 'Updating estimate…'
                  : formatRemainingTime(remainingMs)}
          </span>
        </div>
        <div
          className="wizard-processing-track"
          role="progressbar"
          aria-label="Export progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
        <div className="export-progress-counts" aria-label="Photo status totals">
          <span><Check size={13} aria-hidden="true" /> {counts.done} done</span>
          <span><LoaderCircle size={13} aria-hidden="true" /> {counts.working} working</span>
          <span><Clock3 size={13} aria-hidden="true" /> {counts.queued} waiting</span>
          {counts.failed > 0 && <span className="has-failures"><AlertCircle size={13} aria-hidden="true" /> {counts.failed} failed</span>}
        </div>
      </section>

      <section className="export-progress-recent" aria-label="Recent photo previews">
        <div className="export-progress-section-heading">
          <h2>Recent photos</h2>
          <span>Previews update as each photo finishes</span>
        </div>
        <div className="export-progress-preview-grid">
          {activity.map(item => <ExportPreview key={item.id} item={item} />)}
        </div>
      </section>

      <section className="export-progress-status" aria-label="Photo-by-photo status">
        <div className="export-progress-section-heading">
          <h2>Photo status</h2>
          <span>{items.length} {items.length === 1 ? 'photo' : 'photos'}</span>
        </div>
        <ul className="export-progress-status-list">
          {items.map(item => (
            <li key={item.id} className={`is-${item.status}`}>
              <StatusIcon status={item.status} />
              <span className="export-progress-status-name" title={item.label}>{item.label}</span>
              <span className="export-progress-status-label">{statusLabels[item.status]}</span>
            </li>
          ))}
        </ul>
      </section>

      {isCancelling && (
        <p className="export-progress-cancel-note" aria-live="polite">
          Photos already completed are kept. Active photos will finish safely.
        </p>
      )}
      <button className="wizard-cancel-button" onClick={onCancel} disabled={isCancelling}>
        {isCancelling ? 'Stopping…' : 'Cancel export'}
      </button>
    </div>
  )
}
