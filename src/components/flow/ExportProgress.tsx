interface ExportProgressProps {
  finished: number
  total: number
  currentLabel: string
  photoCountLabel: string
  sizeLabel: string
  isCancelling: boolean
  onCancel: () => void
}

/** The "adding your watermark" screen, with a progress bar that tells the truth and a Cancel that works. */
export default function ExportProgress({
  finished,
  total,
  currentLabel,
  photoCountLabel,
  sizeLabel,
  isCancelling,
  onCancel,
}: ExportProgressProps) {
  const percent = total === 0 ? 0 : Math.round((finished / total) * 100)
  const position = Math.min(finished + 1, total)

  return (
    <div className="wizard-processing">
      <div className="wizard-spinner" aria-hidden="true" />
      <h1>{isCancelling ? 'Stopping…' : 'Adding your watermark'}</h1>
      <p>{photoCountLabel} · {sizeLabel}</p>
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
      <small aria-live="polite">
        {isCancelling
          ? 'Finishing the photo in progress. Photos already done are kept.'
          : `Photo ${position} of ${total} · ${percent}%`}
      </small>
      {!isCancelling && currentLabel && <span className="export-progress-current">{currentLabel}</span>}
      <button className="wizard-cancel-button" onClick={onCancel} disabled={isCancelling}>
        {isCancelling ? 'Stopping…' : 'Cancel'}
      </button>
    </div>
  )
}
