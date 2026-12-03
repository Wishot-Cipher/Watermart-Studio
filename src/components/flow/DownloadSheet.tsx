import { useEffect, useRef } from 'react'
import { Check, Download, X } from 'lucide-react'
import { formatBytes } from '@/utils/formatBytes'
import '@/styles/downloadSheet.css'

export interface DownloadPart {
  name: string
  size: number
  saved: boolean
}

export interface DownloadSheetState {
  phase: 'packing' | 'ready' | 'saved'
  done: number
  total: number
  parts: DownloadPart[]
}

interface DownloadSheetProps {
  state: DownloadSheetState
  onSavePart: (index: number) => void
  onClose: () => void
}

/**
 * Our own "saving your photos" sheet. While the ZIP is packed the logo's light
 * breathes; with several ZIP parts every part has its own Save button, so each
 * download starts from a tap and the browser has no reason to ask about
 * "multiple downloads".
 */
export default function DownloadSheet({ state, onSavePart, onClose }: DownloadSheetProps) {
  const { phase, done, total, parts } = state
  const closeRef = useRef<HTMLButtonElement>(null)
  const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
  const unsaved = parts.filter(part => !part.saved).length

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const title =
    phase === 'packing' ? 'Packing your photos'
    : phase === 'ready' ? `Save your ${parts.length} files`
    : 'All saved'

  return (
    <div className="download-sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className={`download-sheet is-${phase}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-sheet-title"
        onClick={event => event.stopPropagation()}
      >
        <button ref={closeRef} className="download-sheet-close" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>

        <div className="download-logo" aria-hidden="true">
          <span className="download-logo-glow" />
          <img src="/brand/mark-sign-dark.svg" alt="" width="64" height="64" />
          {phase === 'saved' && (
            <span className="download-logo-check"><Check size={14} strokeWidth={3} /></span>
          )}
        </div>

        <h2 id="download-sheet-title">{title}</h2>

        <div role="status" aria-live="polite" className="download-sheet-status">
          {phase === 'packing' && (
            <>
              <p>{total > 1 ? `${done} of ${total} photos` : 'Almost there…'}</p>
              <div className="download-progress" aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>
            </>
          )}
          {phase === 'ready' && (
            <p>Your photos are too many for one file. Tap each part to save it.</p>
          )}
          {phase === 'saved' && <p>Look in your Downloads folder.</p>}
        </div>

        {phase === 'ready' && (
          <ul className="download-parts">
            {parts.map((part, index) => (
              <li key={part.name}>
                <div>
                  <strong>Part {index + 1}</strong>
                  <span>{formatBytes(part.size)}</span>
                </div>
                <button
                  className={part.saved ? 'is-saved' : ''}
                  onClick={() => onSavePart(index)}
                  aria-label={`${part.saved ? 'Save again' : 'Save'} part ${index + 1}`}
                >
                  {part.saved ? <Check size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
                  {part.saved ? 'Saved' : 'Save'}
                </button>
              </li>
            ))}
          </ul>
        )}

        {phase !== 'packing' && (
          <button className="wizard-primary-button download-sheet-done" onClick={onClose}>
            {phase === 'ready' && unsaved > 0 ? 'Close' : 'Done'}
          </button>
        )}
      </section>
    </div>
  )
}
