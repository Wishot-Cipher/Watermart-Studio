import '@/styles/homeMotion.css'
import '@/styles/credits.css'
import { CREDITS_LIVE } from '@/config/features'
import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowLeft, Check, Image as ImageIcon, Plus, Upload } from 'lucide-react'
import StepProgress from '@/components/flow/StepProgress'
import { useImages } from '@/contexts/ImagesContext'
import { fogGradientCss, hexLuminance, resolveFogColor } from '@/utils/watermarkGeometry'
import {
  readRecentBatches,
  readWatermarkKits,
  STARTER_WATERMARK_KITS,
} from '@/utils/watermarkKits'

export default function Home() {
  const navigate = useNavigate()
  const prefersReducedMotion = useReducedMotion()
  const [searchParams] = useSearchParams()
  const { images, addImages, setImages } = useImages()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedPreset, setSelectedPreset] = useState(searchParams.get('preset') ?? '')
  const [selectedKitId, setSelectedKitId] = useState<string | null>(searchParams.get('kit') ?? STARTER_WATERMARK_KITS[0].id)
  const [selectedBatchId, setSelectedBatchId] = useState(searchParams.get('batch'))
  const [isDragging, setIsDragging] = useState(false)
  const [isSelectingPhotos, setIsSelectingPhotos] = useState(searchParams.get('select') === '1')
  const [unselectedIds, setUnselectedIds] = useState<Set<string>>(() => new Set())
  const [fileError, setFileError] = useState('')
  const [previewProgress, setPreviewProgress] = useState<{ done: number; total: number } | null>(null)
  const [savedKits] = useState(readWatermarkKits)
  const [recentBatches] = useState(readRecentBatches)
  const selectedImages = images.filter(image => !unselectedIds.has(image.id))
  const photoLabel = `${selectedImages.length} ${selectedImages.length === 1 ? 'photo' : 'photos'}`

  const editorPath = () => {
    if (selectedBatchId) return `/editor?batch=${encodeURIComponent(selectedBatchId)}`
    if (selectedKitId) return `/editor?kit=${encodeURIComponent(selectedKitId)}`
    return `/editor?preset=${encodeURIComponent(selectedPreset)}`
  }

  const openBatch = () => {
    setSelectedBatchId(null)
    setSelectedKitId(STARTER_WATERMARK_KITS[0].id)
    setSelectedPreset('')
    setFileError('')
    if (images.length > 0) {
      setIsSelectingPhotos(true)
      return
    }

    fileInputRef.current?.click()
  }

  const handleFiles = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter(file => file.type.startsWith('image/'))
    if (imageFiles.length === 0) {
      setFileError('Choose image files to continue.')
      return
    }

    setFileError(
      imageFiles.length === files.length
        ? ''
        : 'Some files were skipped because they are not images.',
    )
    setIsSelectingPhotos(true)
    setPreviewProgress({ done: 0, total: imageFiles.length })
    try {
      await addImages(imageFiles, (done, total) => setPreviewProgress({ done, total }))
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : 'Could not load the selected photos.'
      setFileError(message)
    } finally {
      setPreviewProgress(null)
    }
  }

  if (isSelectingPhotos) {
    const allSelected = images.length > 0 && selectedImages.length === images.length

    return (
      <div className="photo-step">
        <header className="flow-header">
          <button className="flow-back-button" aria-label="Go back" onClick={() => {
            setIsSelectingPhotos(false)
            navigate('/')
          }}>
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className="flow-step-heading">
            <strong>Photos</strong>
            <span>Step 1 of 4</span>
          </div>
          <img className="flow-brand-mark" src="/brand/mark-sign-dark.svg" alt="Aplymac" />
        </header>
        <StepProgress currentStep={1} />

        <main className="photo-step-main">
          <div className="photo-step-title">
            <div>
              <h1>Pick your photos</h1>
              <p>Your watermark goes on every one you select.</p>
            </div>
            <button
              className="select-all-button"
              disabled={images.length === 0}
              onClick={() => setUnselectedIds(allSelected ? new Set(images.map(image => image.id)) : new Set())}
            >
              {allSelected ? 'Select none' : 'Select all'}
            </button>
          </div>
          {images.length === 0 && (
            <p className="photo-step-empty-copy">
              No photos selected yet. Add photos to use this watermark.
            </p>
          )}
          {previewProgress && (
            <div className="photo-loading-progress" role="status" aria-live="polite">
              <span>Preparing photo previews · {previewProgress.done} of {previewProgress.total}</span>
              <progress
                aria-label="Preparing photo previews"
                max={previewProgress.total}
                value={previewProgress.done}
              />
            </div>
          )}
          <div className="photo-step-grid">
            {images.map((image, index) => {
              const isSelected = !unselectedIds.has(image.id)
              return (
                <motion.button
                  key={image.id}
                  className={`photo-choice${isSelected ? ' is-selected' : ''}`}
                  animate={{ scale: isSelected ? 1 : 0.97 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
                  aria-label={`Photo ${index + 1}${isSelected ? ', selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setUnselectedIds(previous => {
                      const next = new Set(previous)
                      if (isSelected) next.add(image.id)
                      else next.delete(image.id)
                      return next
                    })
                  }}
                >
                  <img src={image.url} alt="" loading="lazy" decoding="async" />
                  {isSelected && (
                    <motion.span
                      className="photo-choice-check"
                      initial={prefersReducedMotion ? false : { scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                    >
                      <Check size={12} aria-hidden="true" />
                    </motion.span>
                  )}
                </motion.button>
              )
            })}
            <motion.button className="photo-add-button" disabled={Boolean(previewProgress)} whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }} onClick={() => fileInputRef.current?.click()} aria-label="Add photos">
              <Plus size={22} aria-hidden="true" />
            </motion.button>
          </div>
          {fileError && <p className="home-error" role="alert">{fileError}</p>}
        </main>

        <footer className="photo-step-footer">
          <button
            className="photo-continue-button"
            disabled={selectedImages.length === 0 || Boolean(previewProgress)}
            onClick={() => {
              setImages(selectedImages)
              setUnselectedIds(new Set())
              navigate(editorPath())
            }}
          >
            Continue with {photoLabel}
          </button>
        </footer>

        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          accept="image/*"
          multiple
          disabled={Boolean(previewProgress)}
          onChange={event => {
            if (event.currentTarget.files) void handleFiles(event.currentTarget.files)
            event.currentTarget.value = ''
          }}
        />
      </div>
    )
  }

  return (
    <div className="watermart-home">
      <header className="home-header">
        <div className="home-brand">
          <img
            className="home-brand-mark"
            src="/brand/mark-sign-dark.svg"
            alt=""
          />
          <span className="home-brand-name">Aplymac</span>
        </div>
        <Link className="home-credits-chip" to="/credits" aria-label="Credits">
          Credits
          {!CREDITS_LIVE && <small>Soon 🚧</small>}
        </Link>
      </header>

      <main className="home-content">
        <section
          className={`new-batch-card${isDragging ? ' is-dragging' : ''}`}
          onDragOver={event => {
            event.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={event => {
            event.preventDefault()
            setIsDragging(false)
          }}
          onDrop={event => {
            event.preventDefault()
            setIsDragging(false)
            void handleFiles(event.dataTransfer.files)
          }}
        >
          <div className="new-batch-label">New batch</div>
          <h1>Mark a whole shoot in a minute.</h1>
          <button className="batch-start-button" onClick={openBatch}>Start</button>
          <input
            ref={fileInputRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            multiple
            onChange={event => {
              if (event.currentTarget.files) void handleFiles(event.currentTarget.files)
              event.currentTarget.value = ''
            }}
          />
          <div className="batch-hint">
            <Upload size={13} aria-hidden="true" />
            Or drop photos here
          </div>
          {fileError && <p className="home-error" role="alert">{fileError}</p>}
        </section>

        <section className="home-section">
          <div className="section-heading">
            <h2>Your brand kits</h2>
            <p>One tap brings back your watermark, fog and position.</p>
          </div>
          <div className="brand-kit-list">
            {STARTER_WATERMARK_KITS.map((kit, index) => {
              const isSelected = selectedKitId === kit.id && !selectedBatchId
              return (
                <motion.button
                  key={kit.id}
                  className={`brand-kit-card${isSelected ? ' is-selected' : ''}`}
                  aria-pressed={isSelected}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                  onClick={() => {
                    setSelectedKitId(kit.id)
                    setSelectedPreset('')
                    setSelectedBatchId(null)
                    setUnselectedIds(new Set())
                    setFileError('')
                    setIsSelectingPhotos(true)
                  }}
                >
                  <span className={`brand-kit-preview brand-kit-preview-${index + 1}`}>
                    {kit.fogEnabled && (
                      <span
                        className="brand-kit-fog"
                        style={{
                          background: fogGradientCss(
                            resolveFogColor(kit.fogPreset, kit.fogColor, hexLuminance(kit.color)),
                            kit.fogStrength / 100 * 0.9,
                          ),
                        }}
                      />
                    )}
                    {kit.mode === 'logo'
                      ? <span className="starter-logo-mark" aria-hidden="true">W</span>
                      : <span>{kit.text}</span>}
                    {isSelected && <Check size={14} aria-hidden="true" />}
                  </span>
                  <span className="brand-kit-copy">
                    <strong>{kit.name}</strong>
                    <span>{kit.mode === 'logo' ? 'Logo' : 'Text'} · {kit.fogEnabled ? 'fog on' : 'no fog'}</span>
                  </span>
                </motion.button>
              )
            })}
            {savedKits.map(kit => {
              const isSelected = selectedKitId === kit.id && !selectedBatchId
              return <motion.button
                key={kit.id}
                className={`brand-kit-card${isSelected ? ' is-selected' : ''}`}
                aria-pressed={isSelected}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                onClick={() => {
                  setSelectedKitId(kit.id)
                  setSelectedPreset('')
                  setSelectedBatchId(null)
                  setUnselectedIds(new Set())
                  setFileError('')
                  setIsSelectingPhotos(true)
                }}
              >
                <span className="brand-kit-preview">
                  {kit.fogEnabled && (
                    <span
                      className="brand-kit-fog"
                      style={{
                        background: fogGradientCss(
                          resolveFogColor(kit.fogPreset, kit.fogColor, hexLuminance(kit.color)),
                          kit.fogStrength / 100 * 0.9,
                        ),
                      }}
                    />
                  )}
                  {kit.mode === 'logo' && kit.logoUrl
                    ? <img src={kit.logoUrl} alt="" />
                    : <span>{kit.text || 'YOUR BRAND'}</span>}
                  {isSelected && <Check size={14} aria-hidden="true" />}
                </span>
                <span className="brand-kit-copy">
                  <strong>{kit.name}</strong>
                  <span>{kit.mode === 'logo' ? 'Logo' : 'Text'} · {kit.fogEnabled ? 'fog on' : 'no fog'}</span>
                </span>
              </motion.button>
            })}
          </div>
        </section>

        <section className="home-section recent-section">
          <div className="section-heading">
            <h2>Recent batches</h2>
          </div>
          {recentBatches.length > 0 ? (
            <div className="recent-batch-list">
              {recentBatches.slice(0, 3).map((batch, index) => {
                const finishedAt = new Date(batch.createdAt).toLocaleDateString()
                return (
                  <button
                    key={batch.id}
                    className="recent-batch-card"
                    onClick={() => {
                      setSelectedBatchId(batch.id)
                      setSelectedKitId(null)
                      setSelectedPreset('')
                      setUnselectedIds(new Set())
                      setFileError('')
                      setIsSelectingPhotos(true)
                    }}
                  >
                    {batch.thumbnail
                      ? <img className="recent-batch-thumbnail" src={batch.thumbnail} alt="" />
                      : <span className="recent-batch-icon"><ImageIcon size={18} aria-hidden="true" /></span>}
                    <span className="recent-batch-copy">
                      <strong>Batch {recentBatches.length - index}</strong>
                      <span>{batch.photoCount} {batch.photoCount === 1 ? 'photo' : 'photos'} · {finishedAt}</span>
                    </span>
                    <span className="recent-batch-action">Run again</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="recent-empty">
              Finished batches will show up here, so you can run the same watermark on your next shoot.
            </p>
          )}
        </section>
      </main>
    </div>
  )
}
