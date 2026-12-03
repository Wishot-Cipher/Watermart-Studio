import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import {
  ArrowDown,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Upload,
} from 'lucide-react'
import StepProgress from '@/components/flow/StepProgress'
import PlacementMiniPreviews from '@/components/flow/PlacementMiniPreviews'
import ExportIssues from '@/components/flow/ExportIssues'
import DownloadSheet, { type DownloadSheetState } from '@/components/flow/DownloadSheet'
import ExportStats from '@/components/flow/ExportStats'
import ExportProgress from '@/components/flow/ExportProgress'
import type { ExportProgressPhoto } from '@/components/flow/ExportProgress'
import Switch from '@/components/flow/Switch'
import { useImages } from '@/contexts/ImagesContext'
import { getPresetById } from '@/utils/watermarkPresets'
import {
  ANCHOR_POSITIONS,
  DEFAULT_TEXT,
  FOG_COLORS,
  GUIDE_LINES,
  POSITION_LIMITS,
  TEXT_FONT_FAMILY,
  TEXT_SHADOW_COLOR,
  clamp,
  fogGradientCss,
  getFogShape,
  getFontPx,
  getMarkBase,
  getMarkBox,
  getTextShadow,
  hexToRgb,
  relativeLuminance,
  resolveFogColor,
  snapPosition,
} from '@/utils/watermarkGeometry'
import type { WatermarkSettings } from '@/utils/watermarkGeometry'
import { createId, getUniqueArchiveFileName } from '@/utils/exportFiles'
import { runBatchExport, summarizeItems } from '@/utils/batchExport'
import type { ExportItem } from '@/utils/batchExport'
import { exportOnePhoto } from '@/utils/exportPhoto'
import { createPixelGate, getPixelCapacity, pickConcurrency } from '@/utils/exportPool'
import { createExportStore, removeStaleExports } from '@/utils/exportStore'
import type { ExportStore } from '@/utils/exportStore'
import { bytesInMemory, getMemoryBudget } from '@/utils/memoryBudget'
import { HD_MIN_LONG_EDGE, planExport } from '@/utils/exportPlan'
import { describeExportOutlook, formatOutlook } from '@/utils/exportPreview'
import { getLearnedMaxArea } from '@/utils/deviceLimits'
import { buildStoredZip, planArchives } from '@/utils/zipWriter'
import { getLogoLuminance, isIOSDevice, isMobileDevice } from '@/utils/watermarkRenderer'
import { normalizeLogo, prepareLogo, prepareLogoWithReport } from '@/utils/logoPrep'
import { createPhotoPreview } from '@/utils/imageLoader'
import {
  ExportFormat,
  ExportScale,
  FogPreset,
  getStarterWatermarkKit,
  readRecentBatches,
  readWatermarkKits,
  saveRecentBatch,
  saveWatermarkKit,
  WatermarkKit,
} from '@/utils/watermarkKits'
import '@/styles/exportFlow.css'
import '@/styles/exportOutlook.css'

type WizardStep = 'watermark' | 'placement' | 'export' | 'processing' | 'complete'
type PlacementTab = 'move' | 'look' | 'fog'
type PreviewBounds = { left: number; top: number; width: number; height: number }
type ReadabilityLabel = 'Checking' | 'Great' | 'Good' | 'Low' | 'Unavailable'
type ReadyItem = ExportItem & { blob: Blob; fileName: string }
type ExportContext = {
  exportSettings: WatermarkSettings
  logo: HTMLImageElement | null
  fogColor: string
}

const colorOptions = [
  { label: 'White', value: '#ffffff' },
  { label: 'Black', value: '#101015' },
  { label: 'Lime', value: '#d5ff3f' },
]

const fogOptions: { label: string; value: FogPreset; color: string }[] = [
  { label: 'Auto fog', value: 'auto', color: FOG_COLORS.dark },
  { label: 'Dark fog', value: 'dark', color: FOG_COLORS.dark },
  { label: 'Light fog', value: 'light', color: FOG_COLORS.light },
  { label: 'Navy fog', value: 'navy', color: FOG_COLORS.navy },
]

function wait(milliseconds: number) {
  return new Promise<void>(resolve => window.setTimeout(resolve, milliseconds))
}

function isReadyItem(item: ExportItem): item is ReadyItem {
  return item.status === 'done' && item.blob !== undefined && item.fileName !== undefined
}

function triggerDownload(blob: Blob, fileName: string) {
  const downloadUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = downloadUrl
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Big ZIPs need time to start streaming to disk before the link is released.
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000)
}

async function analyzeReadability(
  image: HTMLImageElement,
  settings: WatermarkSettings,
  cachedLogo?: HTMLImageElement | null,
) {
  const sampleCanvas = document.createElement('canvas')
  sampleCanvas.width = 1
  sampleCanvas.height = 1
  const sampleContext = sampleCanvas.getContext('2d', { willReadFrequently: true })
  if (!sampleContext) throw new Error('Your browser could not analyze watermark contrast.')

  const sampleX = Math.floor(settings.x / 100 * Math.max(0, image.naturalWidth - 1))
  const sampleY = Math.floor(settings.y / 100 * Math.max(0, image.naturalHeight - 1))
  sampleContext.drawImage(image, -sampleX, -sampleY)
  const background = Array.from(sampleContext.getImageData(0, 0, 1, 1).data).slice(0, 3)

  let markLuminance = relativeLuminance(hexToRgb(settings.color))
  if (settings.mode === 'logo' && settings.logoUrl) {
    const logo = cachedLogo ?? await loadImage(settings.logoUrl)
    markLuminance = getLogoLuminance(logo)
  }

  const autoFogColor = resolveFogColor('auto', settings.fogColor, markLuminance)
  const fogColor = settings.fogPreset === 'auto' ? autoFogColor : settings.fogColor
  const fogAlpha = settings.fogEnabled ? settings.fogStrength / 100 * 0.9 : 0
  const fogRgb = hexToRgb(fogColor)
  const visibleBackground = background.map((channel, index) =>
    channel * (1 - fogAlpha) + fogRgb[index] * fogAlpha
  )
  const backgroundLuminance = relativeLuminance(visibleBackground)
  const contrast = (
    Math.max(markLuminance, backgroundLuminance) + 0.05
  ) / (
      Math.min(markLuminance, backgroundLuminance) + 0.05
    )

  return {
    autoFogColor,
    label: contrast >= 4.5 ? 'Great' : contrast >= 3 ? 'Good' : 'Low',
  } as const
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read one of the selected images.'))
    image.src = url
  })
}

async function createBatchThumbnail(sourceUrl: string) {
  const image = await loadImage(sourceUrl)
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Your browser could not create a batch preview.')

  const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight)
  const width = image.naturalWidth * scale
  const height = image.naturalHeight * scale
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
  return canvas.toDataURL('image/jpeg', 0.72)
}

function createKitSnapshot(id: string, name: string, settings: WatermarkSettings): WatermarkKit {
  return {
    id,
    name,
    mode: settings.mode,
    text: settings.text,
    logoUrl: settings.logoUrl,
    removeSolidBackground: settings.removeSolidBackground,
    color: settings.color,
    position: { x: settings.x, y: settings.y },
    size: settings.size,
    opacity: settings.opacity,
    rotation: settings.rotation,
    fogEnabled: settings.fogEnabled,
    fogPreset: settings.fogPreset,
    fogColor: settings.fogColor,
    fogStrength: settings.fogStrength,
    fogSpread: settings.fogSpread,
  }
}

const FORMAT_HINTS = {
  JPG: 'Smallest files, great for photos. The best choice for most people.',
  PNG: 'Lossless, so it keeps every pixel. Files are much larger.',
  WebP: 'Small files with high quality. Safari saves PNG instead.',
} as const

export default function Editor() {
  const navigate = useNavigate()
  const prefersReducedMotion = useReducedMotion()
  const [searchParams] = useSearchParams()
  const { images } = useImages()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageFrameRef = useRef<HTMLDivElement>(null)
  const previewImageRef = useRef<HTMLImageElement>(null)
  const activePreviewRef = useRef<{ id: string; url: string } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const itemsRef = useRef<ExportItem[]>([])
  const exportContextRef = useRef<ExportContext | null>(null)
  const batchSavedRef = useRef(false)
  const storeRef = useRef<ExportStore | null>(null)
  const partRef = useRef(0)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [pausedForMemory, setPausedForMemory] = useState(false)
  const [step, setStep] = useState<WizardStep>('watermark')
  const [placementTab, setPlacementTab] = useState<PlacementTab>('move')
  const [nudgeAmount, setNudgeAmount] = useState(1)
  const [isDraggingMark, setIsDraggingMark] = useState(false)
  const [guidesOn, setGuidesOn] = useState(true)
  // 'auto' = plain backdrop for logos (to judge transparency), your photo for text, until the person chooses.
  const [sampleChoice, setSampleChoice] = useState<'auto' | 'photo' | 'plain'>('auto')
  const [snapX, setSnapX] = useState<number | null>(null)
  const [snapY, setSnapY] = useState<number | null>(null)
  const recentBatch = useMemo(() => {
    const id = searchParams.get('batch')
    return id ? readRecentBatches().find(batch => batch.id === id) : undefined
  }, [searchParams])
  const kitId = searchParams.get('kit')
  const savedKit = useMemo(() => {
    if (!kitId) return undefined
    return readWatermarkKits().find(kit => kit.id === kitId)
  }, [kitId])
  const starterKit = useMemo(() => getStarterWatermarkKit(kitId), [kitId])
  const preset = useMemo(() => getPresetById(searchParams.get('preset') ?? ''), [searchParams])
  const initialKit = recentBatch?.settings ?? savedKit ?? starterKit
  const [format, setFormat] = useState<ExportFormat>(recentBatch?.format ?? 'JPG')
  const [scale, setScale] = useState<ExportScale>(recentBatch?.scale ?? 1)
  const [items, setItems] = useState<ExportItem[]>([])
  const [progressInfo, setProgressInfo] = useState({ finished: 0, total: 0, startedAt: null as number | null })
  const [progressActivityIds, setProgressActivityIds] = useState<string[]>([])
  const [isCancelling, setIsCancelling] = useState(false)
  const [packing, setPacking] = useState<{ done: number; total: number } | null>(null)
  const [sheet, setSheet] = useState<DownloadSheetState | null>(null)
  const archivesRef = useRef<{ name: string; blob: Blob; saved: boolean }[]>([])
  const saveReleaseRef = useRef<(() => void) | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [isSaved, setIsSaved] = useState(false)
  const [readability, setReadability] = useState<ReadabilityLabel>('Checking')
  const [autoFogColor, setAutoFogColor] = useState('#101015')
  const [previewBounds, setPreviewBounds] = useState<PreviewBounds>({ left: 0, top: 0, width: 0, height: 0 })
  const [activePreview, setActivePreview] = useState<{ id: string; url: string } | null>(null)
  const [logoPreview, setLogoPreview] = useState<{
    sourceUrl: string
    url: string
    removeBackground: boolean
    image: HTMLImageElement
    status: 'removed' | 'already-transparent' | 'none-found' | 'unchanged'
  } | null>(null)

  const progressPhotos = useMemo<ExportProgressPhoto[]>(() => {
    const itemsById = new Map(items.map(item => [item.id, item]))
    const recent = progressActivityIds.flatMap(id => {
      const item = itemsById.get(id)
      return item ? [item] : []
    })
    const queued = items
      .filter(item => item.status === 'queued' && !progressActivityIds.includes(item.id))
      .slice(0, Math.max(0, 6 - recent.length))
    const sourceById = new Map(images.map(image => [image.id, image.url]))

    return [...recent, ...queued].map(item => ({
      id: item.id,
      label: item.label,
      status: item.status,
      blob: item.blob,
      error: item.error,
      sourceUrl: sourceById.get(item.id),
    }))
  }, [images, items, progressActivityIds])

  const [settings, setSettings] = useState<WatermarkSettings>(() => ({
    mode: initialKit?.mode ?? (preset ? 'text' : 'logo'),
    text: initialKit?.text ?? 'YOUR BRAND',
    logoUrl: initialKit?.logoUrl ?? null,
    removeSolidBackground: initialKit?.removeSolidBackground ?? true,
    color: initialKit?.color ?? preset?.config.color ?? '#ffffff',
    x: initialKit?.position.x ?? 84,
    y: initialKit?.position.y ?? 88,
    size: initialKit?.size ?? preset?.config.size ?? 28,
    opacity: initialKit?.opacity ?? preset?.config.opacity ?? 85,
    rotation: initialKit?.rotation ?? 0,
    fogEnabled: initialKit?.fogEnabled ?? true,
    fogPreset: initialKit?.fogPreset ?? 'auto',
    fogColor: initialKit?.fogColor ?? '#101015',
    fogStrength: initialKit?.fogStrength ?? 55,
    fogSpread: initialKit?.fogSpread ?? 50,
  }))

  const activeImage = images[currentIndex]
  const activePhotoUrl = activeImage &&
    activePreview?.id === activeImage.id &&
    activePreviewRef.current?.url === activePreview.url
    ? activePreview.url
    : activeImage?.url ?? ''
  const showSampleOnPhoto =
    Boolean(activePhotoUrl) && (sampleChoice === 'auto' ? settings.mode !== 'logo' : sampleChoice === 'photo')
  const photoCountLabel = `${images.length} ${images.length === 1 ? 'photo' : 'photos'}`
  const belowHdSourceCount = images.filter(image =>
    image.sourceWidth &&
    image.sourceHeight &&
    Math.max(image.sourceWidth, image.sourceHeight) < HD_MIN_LONG_EDGE,
  ).length
  // What each size really produces on this device, so 4× is never a surprise.
  const exportOutlooks = useMemo(() => {
    if (step !== 'export') return null
    const photos = images.map(image =>
      image.sourceWidth && image.sourceHeight
        ? { width: image.sourceWidth, height: image.sourceHeight }
        : null,
    )
    const planner = (width: number, height: number, requested: number) =>
      planExport(width, height, requested, isIOSDevice(), isMobileDevice(), getLearnedMaxArea())
    return {
      1: formatOutlook(describeExportOutlook(photos, 1, planner), 1),
      2: formatOutlook(describeExportOutlook(photos, 2, planner), 2),
      4: formatOutlook(describeExportOutlook(photos, 4, planner), 4),
    } as const
  }, [images, step])
  const sizeLabel = scale === 1 ? 'Source dimensions · 1920 px minimum' : `${scale}× export`
  const stepNumber = step === 'watermark' ? 2 : step === 'placement' ? 3 : step === 'export' ? 4 : 4
  const isComplete = step === 'complete'
  const summary = summarizeItems(items)
  const readyItems = items.filter(isReadyItem)
  const readyCount = readyItems.length
  const savedCount = items.filter(item => item.saved).length
  const readyCountLabel = `${readyCount} ${readyCount === 1 ? 'photo' : 'photos'}`
  const activeFogColor = settings.fogPreset === 'auto' ? autoFogColor : settings.fogColor
  const preparedLogo = logoPreview?.sourceUrl === settings.logoUrl &&
    logoPreview.removeBackground === settings.removeSolidBackground
    ? logoPreview
    : null
  const logoAspect = settings.mode === 'logo' && preparedLogo
    ? preparedLogo.image.naturalHeight / preparedLogo.image.naturalWidth
    : 1
  const markBase = getMarkBase(previewBounds.width, previewBounds.height)
  const visibleMarkBox = getMarkBox(settings, markBase, logoAspect)
  const previewFogShape = getFogShape(visibleMarkBox, markBase, settings)
  const previewFontSize = getFontPx(settings.size, markBase)
  const textShadow = getTextShadow(previewFontSize)

  const updatePreviewBounds = useCallback(() => {
    const frame = imageFrameRef.current
    const image = previewImageRef.current
    if (!frame || !image || image.naturalWidth === 0 || image.naturalHeight === 0) return

    const frameRect = frame.getBoundingClientRect()
    const imageRect = image.getBoundingClientRect()
    const imageScale = Math.min(
      imageRect.width / image.naturalWidth,
      imageRect.height / image.naturalHeight,
    )
    const width = image.naturalWidth * imageScale
    const height = image.naturalHeight * imageScale
    setPreviewBounds({
      left: imageRect.left - frameRect.left + (imageRect.width - width) / 2,
      top: imageRect.top - frameRect.top + (imageRect.height - height) / 2,
      width,
      height,
    })
  }, [])

  // Leaving the page mid-export stops the work instead of leaving it running unseen.
  useEffect(() => () => abortRef.current?.abort(), [])

  // Finished photos may be kept in a private folder on disk. Clear old leftovers on arrival,
  // and this batch's files a little after leaving (a download may still be reading them).
  useEffect(() => {
    void removeStaleExports()
    return () => {
      const store = storeRef.current
      if (store) window.setTimeout(() => void store.dispose(), 120000)
    }
  }, [])

  useEffect(() => {
    let isCurrent = true
    const activeImageId = activeImage?.id
    const activeImageFile = activeImage?.file
    if (!activeImageId || !activeImageFile || step !== 'placement') return

    void createPhotoPreview(activeImageFile)
      .then(url => {
        if (!isCurrent) {
          URL.revokeObjectURL(url)
          return
        }
        const previous = activePreviewRef.current
        if (previous) URL.revokeObjectURL(previous.url)
        const preview = { id: activeImageId, url }
        activePreviewRef.current = preview
        setActivePreview(preview)
      })
      .catch(previewError => {
        console.error('Could not prepare the full-resolution photo preview.', previewError)
        if (isCurrent) setNotice('Showing a smaller preview; the original photo will still be exported.')
      })

    return () => {
      isCurrent = false
      const preview = activePreviewRef.current
      if (preview?.id === activeImageId) {
        URL.revokeObjectURL(preview.url)
        activePreviewRef.current = null
      }
    }
  }, [activeImage?.file, activeImage?.id, step])

  useEffect(() => {
    let isCurrent = true
    if (!activeImage || step !== 'placement') return

    void loadImage(activePhotoUrl)
      .then(image => analyzeReadability(
        image,
        settings,
        settings.mode === 'logo' ? preparedLogo?.image : null,
      ))
      .then(result => {
        if (!isCurrent) return
        setAutoFogColor(result.autoFogColor)
        setReadability(result.label)
      })
      .catch(analysisError => {
        console.error('Could not assess watermark readability.', analysisError)
        if (isCurrent) setReadability('Unavailable')
      })

    return () => {
      isCurrent = false
    }
  }, [activeImage, activePhotoUrl, preparedLogo, settings, step])

  useEffect(() => {
    let isCurrent = true
    const sourceUrl = settings.logoUrl
    const removeBackground = settings.removeSolidBackground
    if (settings.mode !== 'logo' || !sourceUrl) return

    void (async () => {
      const prepared = await prepareLogoWithReport(sourceUrl, removeBackground)
      return { ...prepared, image: await loadImage(prepared.url) }
    })()
      .then(logo => {
        if (isCurrent) setLogoPreview({ sourceUrl, removeBackground, ...logo })
      })
      .catch(logoError => {
        console.error('Could not load the watermark logo preview.', logoError)
        if (isCurrent) setError('Could not load the selected logo preview.')
      })

    return () => {
      isCurrent = false
    }
  }, [settings.logoUrl, settings.mode, settings.removeSolidBackground])

  useEffect(() => {
    if (step !== 'placement') return
    const frame = imageFrameRef.current
    const image = previewImageRef.current
    if (!frame || !image) return

    const observer = new ResizeObserver(updatePreviewBounds)
    observer.observe(frame)
    observer.observe(image)
    updatePreviewBounds()
    return () => observer.disconnect()
  }, [activeImage, step, updatePreviewBounds])

  useEffect(() => {
    void document.fonts.ready.then(updatePreviewBounds)
  }, [updatePreviewBounds])

  const updateSettings = (patch: Partial<WatermarkSettings>) => {
    setReadability('Checking')
    setSettings(previous => ({ ...previous, ...patch }))
    setIsSaved(false)
  }

  const setPosition = (x: number, y: number) => {
    updateSettings({
      x: clamp(x, POSITION_LIMITS.min, POSITION_LIMITS.max),
      y: clamp(y, POSITION_LIMITS.min, POSITION_LIMITS.max),
    })
  }

  const updatePositionFromPointer = (event: PointerEvent<HTMLElement>) => {
    const frame = imageFrameRef.current
    if (!frame || previewBounds.width === 0 || previewBounds.height === 0) return
    const bounds = frame.getBoundingClientRect()
    const position = snapPosition(
      ((event.clientX - bounds.left - previewBounds.left) / previewBounds.width) * 100,
      ((event.clientY - bounds.top - previewBounds.top) / previewBounds.height) * 100,
    )
    setSnapX(position.snapX)
    setSnapY(position.snapY)
    setPosition(position.x, position.y)
  }

  const chooseFog = (option: typeof fogOptions[number]) => {
    const fogColor = option.value === 'auto'
      ? resolveFogColor('auto', settings.fogColor, relativeLuminance(hexToRgb(settings.color)))
      : option.color
    updateSettings({ fogPreset: option.value, fogColor })
  }

  const handleLogoFile = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file for your logo.')
      return
    }

    setError('')
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('Could not read the selected logo.'))
        reader.readAsDataURL(file)
      })
      updateSettings({ logoUrl: await normalizeLogo(dataUrl), mode: 'logo' })
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not load the selected logo.')
    }
  }

  const patchItem = (index: number, patch: Partial<ExportItem>) => {
    const itemId = itemsRef.current[index]?.id
    itemsRef.current = itemsRef.current.map((item, position) =>
      position === index ? { ...item, ...patch } : item
    )
    setItems(itemsRef.current)
    if (itemId) {
      setProgressActivityIds(current => [itemId, ...current.filter(id => id !== itemId)].slice(0, 6))
    }
  }

  /** The logo and fog colour are worked out once per batch, not once per photo. */
  const prepareExportContext = async (): Promise<ExportContext> => {
    const preparedExportUrl = settings.mode === 'logo' && settings.logoUrl
      ? preparedLogo?.url ?? await prepareLogo(settings.logoUrl, settings.removeSolidBackground)
      : settings.logoUrl
    const exportSettings = { ...settings, logoUrl: preparedExportUrl }
    const logo = exportSettings.mode === 'logo' && exportSettings.logoUrl
      ? await loadImage(exportSettings.logoUrl)
      : null
    const markLuminance = logo
      ? getLogoLuminance(logo)
      : relativeLuminance(hexToRgb(settings.color))
    return {
      exportSettings,
      logo,
      fogColor: resolveFogColor('auto', settings.fogColor, markLuminance),
    }
  }

  const finishExport = async (cancelled: boolean, paused = false) => {
    const result = summarizeItems(itemsRef.current)
    setPausedForMemory(paused)

    if (result.done.length === 0) {
      setStep('export')
      if (!cancelled) {
        const reason = result.failed[0]?.error
        setError(`None of the photos could be processed.${reason ? ` ${reason}` : ''}`)
      }
      return
    }

    const notes: string[] = []
    if (paused) {
      notes.push('Paused so your device does not run out of memory. Save these photos, then tap Finish to carry on.')
    }
    const reducedCount = result.done.filter(item => item.reducedFromRequest).length
    const liftedCount = result.done.filter(item => item.liftedToHd).length
    if (reducedCount > 0) {
      notes.push(`${reducedCount} ${reducedCount === 1 ? 'photo was' : 'photos were'} saved smaller than ${scale}× to keep the export reliable.`)
    }
    if (liftedCount > 0) {
      notes.push(`${liftedCount} small ${liftedCount === 1 ? 'photo was' : 'photos were'} resized to a 1920 px minimum long edge; this increases pixel dimensions, not captured detail.`)
    }
    if (format === 'WebP' && result.done.some(item => item.actualFormat !== 'WebP')) {
      notes.push('This browser cannot make WebP, so those files were saved as PNG.')
    }

    if (!batchSavedRef.current) {
      batchSavedRef.current = true
      const batchId = createId()
      let thumbnail: string | undefined
      try {
        thumbnail = await createBatchThumbnail(images[0].url)
      } catch (thumbnailError) {
        console.error('Could not create a recent-batch preview.', thumbnailError)
        notes.push('A preview could not be saved for this batch.')
      }

      try {
        saveRecentBatch({
          id: batchId,
          photoCount: result.done.length,
          createdAt: Date.now(),
          thumbnail,
          settings: createKitSnapshot(`${batchId}-look`, 'Recent look', settings),
          format,
          scale,
        })
      } catch (storageError) {
        console.error('Could not save this batch to recent history.', storageError)
        notes.push('Recent batch history could not be saved on this device.')
      }
    }

    setNotice(notes.join(' '))
    setStep('complete')
  }

  const runExport = async (indices: number[]) => {
    const controller = new AbortController()
    abortRef.current = controller
    setIsCancelling(false)
    setError('')
    setNotice('')
    setPausedForMemory(false)
    setProgressInfo({ finished: 0, total: indices.length, startedAt: null })
    setStep('processing')

    try {
      const context = exportContextRef.current ?? await prepareExportContext()
      exportContextRef.current = context
      const store = storeRef.current ?? (storeRef.current = createExportStore())
      const budget = getMemoryBudget(isIOSDevice(), isMobileDevice())
      const gate = createPixelGate(getPixelCapacity(isIOSDevice(), isMobileDevice()))
      const concurrency = pickConcurrency(isIOSDevice(), isMobileDevice())
      setProgressInfo(current => ({ ...current, startedAt: Date.now() }))

      const outcome = await runBatchExport({
        items: itemsRef.current,
        indices,
        signal: controller.signal,
        concurrency,
        processPhoto: async index => {
          const result = await exportOnePhoto({
            image: images[index],
            index,
            settings: context.exportSettings,
            logo: context.logo,
            fogColor: context.fogColor,
            scale,
            format,
            gate,
          })
          // Moves the finished file to disk when the browser allows, so 100+ photos do not pile up in memory.
          const kept = await store.keep(result.fileName, result.blob)
          return { ...result, blob: kept.blob, onDisk: kept.onDisk, storeKey: kept.key }
        },
        onItem: patchItem,
        onProgress: (finished, total) => setProgressInfo(current => ({ ...current, finished, total })),
        shouldPause: () => bytesInMemory(itemsRef.current) >= budget,
      })

      await finishExport(outcome.cancelled, outcome.paused)
    } catch (exportError) {
      console.error('Watermark export failed.', exportError)
      setError(exportError instanceof Error ? exportError.message : 'Could not export this batch.')
      setStep(summarizeItems(itemsRef.current).done.length > 0 ? 'complete' : 'export')
    }
  }

  const exportBatch = async () => {
    if (images.length === 0) {
      setError('Add at least one photo before exporting.')
      return
    }
    if (settings.mode === 'logo' && !settings.logoUrl) {
      setError('Choose a logo or switch to Text before continuing.')
      return
    }

    exportContextRef.current = null
    batchSavedRef.current = false
    partRef.current = 0
    setProgressActivityIds([])
    const previousStore = storeRef.current
    if (previousStore) window.setTimeout(() => void previousStore.dispose(), 120000)
    storeRef.current = null
    itemsRef.current = images.map((image, index) => ({
      id: image.id,
      label: image.file?.name ?? `Photo ${index + 1}`,
      status: 'queued' as const,
    }))
    setItems(itemsRef.current)
    await runExport(images.map((_, index) => index))
  }

  /** Re-runs only the photos that failed or were never reached. Finished photos are kept. */
  const retryUnfinished = () => {
    if (bytesInMemory(itemsRef.current) >= getMemoryBudget(isIOSDevice(), isMobileDevice())) {
      setError('Your device is nearly out of room. Tap "Save to gallery" first, then finish the rest.')
      return
    }
    const indices = itemsRef.current.flatMap((item, index) => item.status === 'done' ? [] : [index])
    if (indices.length > 0) void runExport(indices)
  }

  const cancelExport = () => {
    setIsCancelling(true)
    abortRef.current?.abort()
  }

  const downloadFiles = async () => {
    if (packing || readyItems.length === 0) return
    setError('')

    // Once a part is saved and the batch is not finished, its photos are let go to free memory.
    const releaseSaved = () => {
      if (summarizeItems(itemsRef.current).needsAttention === 0) return
      const savedIds = new Set(readyItems.map(item => item.id))
      const keys = readyItems.flatMap(item => item.storeKey ? [item.storeKey] : [])
      itemsRef.current = itemsRef.current.map(item =>
        savedIds.has(item.id) ? { ...item, blob: undefined, onDisk: false, storeKey: undefined, saved: true } : item
      )
      setItems(itemsRef.current)
      setPausedForMemory(false)
      // The download link is released after 60 s, so the disk copies stay a little longer.
      const store = storeRef.current
      if (store) window.setTimeout(() => keys.forEach(key => void store.remove(key)), 90000)
    }

    try {
      if (readyItems.length === 1) {
        triggerDownload(readyItems[0].blob, readyItems[0].fileName)
        releaseSaved()
        return
      }

      const usedNames = new Set<string>()
      const entries = readyItems.map((item, index) => ({
        name: getUniqueArchiveFileName(item.fileName, index, usedNames),
        blob: item.blob,
      }))
      const groups = planArchives(entries)
      let packedBefore = 0
      setPacking({ done: 0, total: entries.length })
      setSheet({ phase: 'packing', done: 0, total: entries.length, parts: [] })

      const archives: { name: string; blob: Blob; saved: boolean }[] = []
      for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
        const group = groups[groupIndex]
        const archive = await buildStoredZip(group, {
          onProgress: done => {
            const progress = { done: packedBefore + done, total: entries.length }
            setPacking(progress)
            setSheet(current => current ? { ...current, ...progress } : current)
          },
        })
        packedBefore += group.length
        const isOnlyArchive = groups.length === 1 && partRef.current === 0 && summarizeItems(itemsRef.current).needsAttention === 0
        partRef.current += 1
        archives.push({
          name: isOnlyArchive ? 'Aplymac-batch.zip' : `Aplymac-batch-part-${partRef.current}.zip`,
          blob: archive,
          saved: false,
        })
      }

      if (archives.length === 1) {
        triggerDownload(archives[0].blob, archives[0].name)
        releaseSaved()
        setSheet(current => current ? { ...current, phase: 'saved' } : current)
        if (summarizeItems(itemsRef.current).needsAttention > 0) {
          setNotice('Saved. Tap Finish to carry on with the rest of your photos.')
        }
        return
      }

      // Several parts: each one is saved from its own tap, so the browser never sees a burst of downloads.
      archivesRef.current = archives
      saveReleaseRef.current = releaseSaved
      setSheet({
        phase: 'ready',
        done: entries.length,
        total: entries.length,
        parts: archives.map(part => ({ name: part.name, size: part.blob.size, saved: false })),
      })
    } catch (downloadError) {
      console.error('Could not download the exported batch.', downloadError)
      setSheet(null)
      setError(downloadError instanceof Error ? downloadError.message : 'Could not download the exported batch.')
    } finally {
      setPacking(null)
    }
  }

  const saveSheetPart = (index: number) => {
    const part = archivesRef.current[index]
    if (!part) return
    triggerDownload(part.blob, part.name)
    part.saved = true
    setSheet(current => current ? {
      ...current,
      parts: current.parts.map((item, itemIndex) => itemIndex === index ? { ...item, saved: true } : item),
    } : current)
    if (archivesRef.current.every(item => item.saved)) {
      saveReleaseRef.current?.()
      saveReleaseRef.current = null
      setSheet(current => current ? { ...current, phase: 'saved' } : current)
      if (summarizeItems(itemsRef.current).needsAttention > 0) {
        setNotice('Saved. Tap Finish to carry on with the rest of your photos.')
      }
    }
  }

  const closeSheet = () => {
    // Closing while still packing would leave the ZIP to finish unseen; it simply completes in the background.
    setSheet(null)
  }

  const shareFiles = async () => {
    const files = readyItems.map(item => new File([item.blob], item.fileName, { type: item.blob.type }))
    const shareData = { title: 'Aplymac watermarked photos', files }
    if (!navigator.share || !navigator.canShare?.(shareData)) {
      setNotice('File sharing is not available in this browser. Save the batch to your device instead.')
      return
    }

    try {
      await navigator.share(shareData)
      setNotice('')
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return
      setError(shareError instanceof Error ? shareError.message : 'Could not share the exported photos.')
    }
  }

  const saveAsBrandKit = () => {
    try {
      const kitNumber = 2 + readWatermarkKits().length + 1
      const kit = createKitSnapshot(createId(), `Kit ${kitNumber}`, settings)
      saveWatermarkKit(kit)
      setIsSaved(true)
      setNotice('Saved to your brand kits.')
      setError('')
    } catch (saveError) {
      console.error('Could not save this brand kit.', saveError)
      setError('Could not save this look on this device.')
    }
  }

  const goBackToPhotos = () => {
    const params = new URLSearchParams({ select: '1' })
    const batchId = searchParams.get('batch')
    const currentKitId = searchParams.get('kit')
    const currentPreset = searchParams.get('preset')
    if (batchId) params.set('batch', batchId)
    if (currentKitId) params.set('kit', currentKitId)
    if (currentPreset) params.set('preset', currentPreset)
    navigate(`/?${params.toString()}`)
  }

  if (images.length === 0) {
    return (
      <div className="wizard-empty">
        <ImageIcon size={34} aria-hidden="true" />
        <h1>No photos selected</h1>
        <p>Choose photos first, then your watermark will be applied to the full batch.</p>
        <button className="wizard-primary-button" onClick={goBackToPhotos}>
          Go back to photos
        </button>
      </div>
    )
  }

  if (step === 'processing') {
    return (
      <ExportProgress
        finished={progressInfo.finished}
        total={progressInfo.total}
        startedAt={progressInfo.startedAt}
        items={items}
        activity={progressPhotos}
        photoCountLabel={progressInfo.total === images.length ? photoCountLabel : `${progressInfo.total} of ${photoCountLabel}`}
        sizeLabel={sizeLabel}
        isCancelling={isCancelling}
        onCancel={cancelExport}
      />
    )
  }

  if (isComplete) {
    return (
      <motion.div
        className="wizard-complete"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}
      >
        <div className="wizard-success-wrap">
          {!prefersReducedMotion && summary.needsAttention === 0 && (
            <div className="wizard-success-burst" aria-hidden="true">
              {[-1, -0.5, 0, 0.5, 1, -0.75, 0.75, 0].map((direction, index) => (
                <motion.span
                  key={index}
                  animate={{
                    x: direction * (26 + (index % 3) * 11),
                    y: index % 2 === 0 ? -42 - (index % 3) * 8 : 35 + (index % 3) * 8,
                    opacity: [0, 1, 0],
                    rotate: [0, 110 + index * 22],
                    scale: [0.6, 1, 0.4],
                  }}
                  transition={{ duration: 0.82, delay: index * 0.035, ease: 'easeOut' }}
                  style={{ backgroundColor: index % 2 ? '#f7f7fb' : '#d5ff3f' }}
                />
              ))}
            </div>
          )}
          <motion.div
            className="wizard-success-mark"
            initial={prefersReducedMotion ? false : { scale: 0.72 }}
            animate={{ scale: 1 }}
            transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 360, damping: 18 }}
          >
            <Check size={24} aria-hidden="true" />
          </motion.div>
        </div>
        <h1>{readyCount === 0 && savedCount > 0 && summary.needsAttention === 0 ? 'All saved' : `${readyCountLabel} ready`}</h1>
        <p>
          {summary.needsAttention === 0
            ? 'Your watermark is on every photo.'
            : 'Your watermark is on these photos. Save them now, then finish the rest.'}
        </p>
        {readyCount > 0 && (
          <ExportStats
            bytes={readyItems.reduce((total, item) => total + (item.blob?.size ?? 0), 0)}
            format={readyItems[0].actualFormat ?? format}
            width={readyItems[0].width}
            height={readyItems[0].height}
          />
        )}
        {savedCount > 0 && (
          <p className="wizard-notice">
            {savedCount} {savedCount === 1 ? 'photo is' : 'photos are'} already saved in earlier downloads.
          </p>
        )}
        {sheet && <DownloadSheet state={sheet} onSavePart={saveSheetPart} onClose={closeSheet} />}
        <ExportIssues
          failed={summary.failed}
          remaining={summary.remaining}
          readyCount={readyCount}
          paused={pausedForMemory}
          onRetry={retryUnfinished}
        />
        <div className="wizard-complete-actions">
          <button className="wizard-primary-button" disabled={packing !== null} onClick={() => void shareFiles()}>Share to WhatsApp</button>
          <button className="wizard-secondary-button" disabled={packing !== null} onClick={() => void downloadFiles()}>
            {packing ? `Packing ${packing.done} of ${packing.total}…` : 'Save to gallery'}
          </button>
          <button className="wizard-outline-button" disabled={isSaved} onClick={saveAsBrandKit}>
            {isSaved ? 'Saved to brand kits' : 'Save this look as a brand kit'}
          </button>
          <button className="wizard-text-button" onClick={() => navigate('/')}>Back to home</button>
        </div>
        {notice && <p className="wizard-notice" role="status">{notice}</p>}
        {error && <p className="wizard-error" role="alert">{error}</p>}
      </motion.div>
    )
  }

  return (
    <div className="watermark-wizard">
      <header className="wizard-header">
        <button
          className="wizard-back-button"
          aria-label={step === 'watermark' ? 'Back to photos' : 'Go back'}
          onClick={() => {
            if (step === 'watermark') goBackToPhotos()
            else setStep(step === 'placement' ? 'watermark' : 'placement')
          }}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div className="wizard-stage-name">
          <strong>{step === 'watermark' ? 'Watermark' : step === 'placement' ? 'Placement' : 'Export'}</strong>
          <span>Step {stepNumber} of 4</span>
        </div>
        <img className="flow-brand-mark" src="/brand/mark-sign-dark.svg" alt="Aplymac" />
      </header>
      <StepProgress currentStep={stepNumber} />

      {step === 'watermark' && (
        <motion.main
          className="wizard-content watermark-step"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
        >
          <div className="wizard-intro">
            <h1>Add your watermark</h1>
            <p>Add it once. We reuse it on every photo.</p>
          </div>

          <div className="wizard-segmented-tabs" role="tablist" aria-label="Watermark type">
            {(['logo', 'text'] as const).map(mode => (
              <button
                key={mode}
                role="tab"
                aria-selected={settings.mode === mode}
                className={settings.mode === mode ? 'is-active' : ''}
                onClick={() => updateSettings({ mode })}
              >
                {mode === 'logo' ? 'Logo' : 'Text'}
              </button>
            ))}
          </div>

          <div
            className={`watermark-sample ${showSampleOnPhoto ? 'is-on-photo' : 'checkerboard'}`}
            style={showSampleOnPhoto ? { backgroundImage: `url("${activePhotoUrl}")` } : undefined}
          >
            {settings.mode === 'logo' ? (
              settings.logoUrl
                ? <img src={preparedLogo?.url ?? settings.logoUrl} alt="Your logo" />
                : <span className="logo-placeholder">W</span>
            ) : (
              <span style={{ color: settings.color }}>{settings.text || 'YOUR BRAND'}</span>
            )}
            {activePhotoUrl && (
              <button
                className="sample-backdrop-toggle"
                aria-pressed={showSampleOnPhoto}
                onClick={() => setSampleChoice(showSampleOnPhoto ? 'plain' : 'photo')}
              >
                {showSampleOnPhoto ? 'On your photo' : 'On plain'}
              </button>
            )}
          </div>

          {settings.mode === 'logo' ? (
            <>
              <button className="logo-upload-button" onClick={() => fileInputRef.current?.click()}>
                <Upload size={15} aria-hidden="true" />
                {settings.logoUrl ? 'Choose a different logo' : 'Choose a logo from your gallery'}
              </button>
              <div className="wizard-checkbox-row">
                <span>Remove solid background</span>
                <Switch
                  checked={settings.removeSolidBackground}
                  label="Remove solid logo background"
                  onChange={removeSolidBackground => updateSettings({ removeSolidBackground })}
                />
              </div>
              {settings.logoUrl && (
                <p className="logo-preparation-status" role="status" aria-live="polite">
                  {!preparedLogo
                    ? 'Preparing logo…'
                    : preparedLogo.status === 'none-found'
                      ? 'No plain outer background was detected. The logo was kept intact.'
                      : preparedLogo.status === 'already-transparent'
                        ? 'This logo already has a transparent background.'
                        : preparedLogo.status === 'removed'
                          ? 'Background removed from the logo.'
                          : 'Background removal is off.'}
                </p>
              )}
            </>
          ) : (
            <div className="text-watermark-fields">
              <label htmlFor="watermark-text">Your name or brand</label>
              <input
                id="watermark-text"
                value={settings.text}
                maxLength={60}
                onChange={event => updateSettings({ text: event.currentTarget.value })}
              />
              <span className="field-label">Colour</span>
              <div className="watermark-color-options">
                {colorOptions.map(option => (
                  <button
                    key={option.label}
                    className={settings.color.toLowerCase() === option.value ? 'is-selected' : ''}
                    aria-label={option.label}
                    aria-pressed={settings.color.toLowerCase() === option.value}
                    style={{ backgroundColor: option.value }}
                    onClick={() => updateSettings({ color: option.value })}
                  />
                ))}
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            className="wizard-hidden-input"
            type="file"
            accept="image/*"
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              void handleLogoFile(file)
              event.currentTarget.value = ''
            }}
          />
          {error && <p className="wizard-error" role="alert">{error}</p>}
        </motion.main>
      )}

      {step === 'placement' && (
        <motion.main
          className="wizard-content placement-step"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
        >
          {/* The photo stays on screen while the controls below scroll, so every nudge can be seen. */}
          <div className={`placement-stage${placementTab === 'move' ? '' : ' is-compact'}`}>
          <div className="placement-topline">
            <span className="placement-watermark-name">
              {settings.mode === 'logo' ? 'Logo watermark' : settings.text || 'YOUR BRAND'}
            </span>
            <span className={`readability-pill readability-${readability.toLowerCase()}`}>
              <span />
              Readability: {readability}
            </span>
            <div className="guides-toggle-row">
              <span>Guides</span>
              <Switch checked={guidesOn} label="Show placement guides" onChange={setGuidesOn} />
            </div>
          </div>

          <p className="placement-hint">Drag the mark to move it.</p>
          <div className="placement-preview-wrap">
            <div className="placement-image-frame" ref={imageFrameRef}>
              <img
                ref={previewImageRef}
                src={activePhotoUrl}
                alt={activeImage.file?.name || 'Selected photo'}
                onLoad={updatePreviewBounds}
              />
              {guidesOn && (
                <div
                  className="placement-guide-lines"
                  style={{
                    left: `${previewBounds.left}px`,
                    top: `${previewBounds.top}px`,
                    width: `${previewBounds.width}px`,
                    height: `${previewBounds.height}px`,
                  }}
                  aria-hidden="true"
                >
                  {GUIDE_LINES.map(line => (
                    <span
                      key={`vertical-${line}`}
                      className={`placement-guide placement-guide-vertical${snapX === line ? ' is-snapped' : ''}`}
                      style={{ left: `${line}%` }}
                    />
                  ))}
                  {GUIDE_LINES.map(line => (
                    <span
                      key={`horizontal-${line}`}
                      className={`placement-guide placement-guide-horizontal${snapY === line ? ' is-snapped' : ''}`}
                      style={{ top: `${line}%` }}
                    />
                  ))}
                </div>
              )}
              <div
                className={`placed-watermark${isDraggingMark ? ' is-dragging' : ''}`}
                style={{
                  left: `${previewBounds.left + previewBounds.width * settings.x / 100}px`,
                  top: `${previewBounds.top + previewBounds.height * settings.y / 100}px`,
                  color: settings.color,
                  width: `${visibleMarkBox.width}px`,
                  height: `${visibleMarkBox.height}px`,
                  fontSize: `${previewFontSize}px`,
                  fontFamily: TEXT_FONT_FAMILY,
                  textShadow: settings.mode === 'text'
                    ? `0 ${textShadow.offsetY}px ${textShadow.blur}px ${TEXT_SHADOW_COLOR}`
                    : undefined,
                  transform: `translate(-50%, -50%) rotate(${settings.rotation}deg) scale(${isDraggingMark ? 1.04 : 1})`,
                  transition: prefersReducedMotion || isDraggingMark
                    ? 'none'
                    : 'left 200ms cubic-bezier(0.2, 0.8, 0.2, 1), top 200ms cubic-bezier(0.2, 0.8, 0.2, 1), transform 160ms ease',
                }}
                role="button"
                aria-label={`Watermark position: X ${settings.x.toFixed(1)} percent, Y ${settings.y.toFixed(1)} percent. Use arrow keys to move.`}
                tabIndex={0}
                onPointerDown={event => {
                  event.preventDefault()
                  event.currentTarget.setPointerCapture(event.pointerId)
                  setIsDraggingMark(true)
                  updatePositionFromPointer(event)
                }}
                onPointerMove={event => {
                  if (isDraggingMark) updatePositionFromPointer(event)
                }}
                onPointerUp={() => {
                  setIsDraggingMark(false)
                  setSnapX(null)
                  setSnapY(null)
                }}
                onPointerCancel={() => {
                  setIsDraggingMark(false)
                  setSnapX(null)
                  setSnapY(null)
                }}
                onKeyDown={event => {
                  const stepSize = event.shiftKey ? 5 : 1
                  const next = {
                    x: settings.x + (event.key === 'ArrowRight' ? stepSize : event.key === 'ArrowLeft' ? -stepSize : 0),
                    y: settings.y + (event.key === 'ArrowDown' ? stepSize : event.key === 'ArrowUp' ? -stepSize : 0),
                  }
                  if (next.x !== settings.x || next.y !== settings.y) {
                    event.preventDefault()
                    const snapped = snapPosition(next.x, next.y)
                    setSnapX(snapped.snapX)
                    setSnapY(snapped.snapY)
                    setPosition(snapped.x, snapped.y)
                  }
                }}
              >
                {settings.fogEnabled && (
                  <span
                    className="watermark-fog"
                    style={{
                      background: fogGradientCss(activeFogColor, previewFogShape.alpha),
                      width: `${previewFogShape.width}px`,
                      height: `${previewFogShape.height}px`,
                      transform: `translate(-50%, -50%) rotate(${-settings.rotation}deg)`,
                    }}
                  />
                )}
                {settings.mode === 'logo' && settings.logoUrl ? (
                  <img src={preparedLogo?.url ?? settings.logoUrl} alt="" draggable={false} style={{ opacity: settings.opacity / 100 }} />
                ) : settings.mode === 'logo' ? (
                  <span className="placed-logo-placeholder" style={{ opacity: settings.opacity / 100 }}>W</span>
                ) : (
                  <span className="placed-mark" style={{ opacity: settings.opacity / 100 }}>
                    {settings.text || DEFAULT_TEXT}
                  </span>
                )}
              </div>
              {isDraggingMark && (
                <div
                  className="placement-loupe"
                  style={{
                    left: `${previewBounds.left + previewBounds.width * settings.x / 100}px`,
                    top: `${previewBounds.top + previewBounds.height * settings.y / 100}px`,
                  }}
                  aria-hidden="true"
                >
                  <div
                    className="placement-loupe-image"
                    style={{
                      width: `${previewBounds.width * 3}px`,
                      height: `${previewBounds.height * 3}px`,
                      left: `${44 - previewBounds.width * settings.x / 100 * 3}px`,
                      top: `${44 - previewBounds.height * settings.y / 100 * 3}px`,
                      backgroundImage: `url("${activePhotoUrl}")`,
                    }}
                  />
                  {settings.fogEnabled && (
                    <span
                      className="placement-loupe-fog"
                      style={{
                        width: `${previewFogShape.width * 3}px`,
                        height: `${previewFogShape.height * 3}px`,
                        background: fogGradientCss(activeFogColor, previewFogShape.alpha),
                        transform: `translate(-50%, -50%) rotate(${-settings.rotation}deg)`,
                      }}
                    />
                  )}
                  <span
                    className="placement-loupe-mark"
                    style={{
                      color: settings.color,
                      fontSize: `${previewFontSize * 3}px`,
                      opacity: settings.opacity / 100,
                      width: `${visibleMarkBox.width * 3}px`,
                      height: `${visibleMarkBox.height * 3}px`,
                      transform: `translate(-50%, -50%) rotate(${settings.rotation}deg)`,
                    }}
                  >
                    {settings.mode === 'logo' && settings.logoUrl
                      ? <img src={preparedLogo?.url ?? settings.logoUrl} alt="" />
                      : settings.mode === 'logo' ? 'W' : settings.text || DEFAULT_TEXT}
                  </span>
                </div>
              )}
            </div>
          </div>
          </div>

          <p className="placement-hint placement-secondary-hint">Same spot on all {images.length} {images.length === 1 ? 'photo' : 'photos'}.</p>
          <PlacementMiniPreviews
            images={images}
            activeImageId={activeImage.id}
            logoUrl={preparedLogo?.url ?? settings.logoUrl}
            settings={settings}
            autoFogColor={activeFogColor}
          />
          {images.length > 1 && (
            <div className="wizard-photo-strip" aria-label="Choose a photo to preview">
              {images.map((image, index) => (
                <button
                  key={image.id}
                  aria-label={`Preview photo ${index + 1}`}
                  aria-pressed={index === currentIndex}
                  className={index === currentIndex ? 'is-selected' : ''}
                  onClick={() => {
                    setReadability('Checking')
                    setCurrentIndex(index)
                  }}
                >
                  <img src={image.url} alt="" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          )}

          <div className="placement-controls">
            <div className="wizard-segmented-tabs placement-tabs" role="tablist" aria-label="Placement controls">
              {(['move', 'look', 'fog'] as const).map(tab => (
                <button
                  key={tab}
                  role="tab"
                  aria-selected={placementTab === tab}
                  className={placementTab === tab ? 'is-active' : ''}
                  onClick={() => setPlacementTab(tab)}
                >
                  {tab === 'move' ? 'Move' : tab === 'look' ? 'Look' : 'Fog'}
                </button>
              ))}
            </div>

            {placementTab === 'move' && (
              <div className="move-controls">
                <div className="snap-grid" role="group" aria-label="Snap watermark to a position">
                  {[
                    [ANCHOR_POSITIONS[0], ANCHOR_POSITIONS[0], 'Top left'],
                    [ANCHOR_POSITIONS[1], ANCHOR_POSITIONS[0], 'Top centre'],
                    [ANCHOR_POSITIONS[2], ANCHOR_POSITIONS[0], 'Top right'],
                    [ANCHOR_POSITIONS[0], ANCHOR_POSITIONS[1], 'Middle left'],
                    [ANCHOR_POSITIONS[1], ANCHOR_POSITIONS[1], 'Centre'],
                    [ANCHOR_POSITIONS[2], ANCHOR_POSITIONS[1], 'Middle right'],
                    [ANCHOR_POSITIONS[0], ANCHOR_POSITIONS[2], 'Bottom left'],
                    [ANCHOR_POSITIONS[1], ANCHOR_POSITIONS[2], 'Bottom centre'],
                    [ANCHOR_POSITIONS[2], ANCHOR_POSITIONS[2], 'Bottom right'],
                  ].map(([x, y, label]) => (
                    <button
                      key={label}
                      aria-label={String(label)}
                      aria-pressed={settings.x === x && settings.y === y}
                      onClick={() => setPosition(Number(x), Number(y))}
                    >
                      <span />
                    </button>
                  ))}
                </div>
                <div className="nudge-panel">
                  <span className="nudge-caption">Nudge · X {settings.x.toFixed(1)}% · Y {settings.y.toFixed(1)}%</span>
                  <div className="nudge-grid">
                    <button aria-label="Nudge left" onClick={() => setPosition(settings.x - nudgeAmount, settings.y)}><ChevronLeft size={15} /></button>
                    <button aria-label="Nudge up" onClick={() => setPosition(settings.x, settings.y - nudgeAmount)}><ArrowDown className="rotate-180" size={15} /></button>
                    <button aria-label="Nudge down" onClick={() => setPosition(settings.x, settings.y + nudgeAmount)}><ArrowDown size={15} /></button>
                    <button aria-label="Nudge right" onClick={() => setPosition(settings.x + nudgeAmount, settings.y)}><ChevronRight size={15} /></button>
                  </div>
                  <div className="nudge-step">
                    <button className={nudgeAmount === 1 ? 'is-active' : ''} aria-pressed={nudgeAmount === 1} onClick={() => setNudgeAmount(1)}>Fine</button>
                    <button className={nudgeAmount === 5 ? 'is-active' : ''} aria-pressed={nudgeAmount === 5} onClick={() => setNudgeAmount(5)}>Coarse</button>
                  </div>
                </div>
              </div>
            )}

            {placementTab === 'look' && (
              <div className="look-controls">
                <label className="wizard-range-row">
                  <span>Size <strong>{settings.size}%</strong></span>
                  <input type="range" min="3" max="100" value={settings.size} onChange={event => updateSettings({ size: Number(event.currentTarget.value) })} />
                </label>
                <label className="wizard-range-row">
                  <span>Opacity <strong>{settings.opacity}%</strong></span>
                  <input type="range" min="10" max="100" value={settings.opacity} onChange={event => updateSettings({ opacity: Number(event.currentTarget.value) })} />
                </label>
                <label className="wizard-range-row">
                  <span>Rotation <strong>{settings.rotation}°</strong></span>
                  <input type="range" min="-45" max="45" value={settings.rotation} onChange={event => updateSettings({ rotation: Number(event.currentTarget.value) })} />
                </label>
              </div>
            )}

            {placementTab === 'fog' && (
              <div className="fog-controls">
                <div className="wizard-checkbox-row fog-checkbox-row">
                  <span>Soft fog behind the mark</span>
                  <Switch
                    checked={settings.fogEnabled}
                    label="Enable soft fog behind the mark"
                    onChange={fogEnabled => updateSettings({ fogEnabled })}
                  />
                </div>
                <div className="fog-options" role="group" aria-label="Fog colour">
                  {fogOptions.map(option => (
                    <button
                      key={option.value}
                      aria-label={option.label}
                      aria-pressed={settings.fogPreset === option.value}
                      className={settings.fogPreset === option.value ? 'is-selected' : ''}
                      style={{ background: option.value === 'auto' ? 'linear-gradient(135deg,#d5ff3f,#fff)' : option.color }}
                      onClick={() => chooseFog(option)}
                    />
                  ))}
                  <label className="custom-fog-swatch" aria-label="Pick a custom fog colour">
                    <input
                      type="color"
                      value={settings.fogColor}
                      onChange={event => updateSettings({ fogPreset: 'custom', fogColor: event.currentTarget.value })}
                    />
                  </label>
                  <span className="auto-fog-copy">Auto picks what keeps the mark readable</span>
                </div>
                <label className="wizard-range-row">
                  <span>Strength <strong>{settings.fogStrength}%</strong></span>
                  <input type="range" min="0" max="100" value={settings.fogStrength} onChange={event => updateSettings({ fogStrength: Number(event.currentTarget.value) })} />
                </label>
                <label className="wizard-range-row">
                  <span>Spread <strong>{settings.fogSpread}%</strong></span>
                  <input type="range" min="10" max="100" value={settings.fogSpread} onChange={event => updateSettings({ fogSpread: Number(event.currentTarget.value) })} />
                </label>
              </div>
            )}
          </div>
        </motion.main>
      )}

      {step === 'export' && (
        <motion.main
          className="wizard-content export-step"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
        >
          <div className="wizard-intro">
            <h1>Choose export size</h1>
            <p>{photoCountLabel} with your watermark in place.</p>
          </div>
          <div className="quality-options" role="radiogroup" aria-label="Export size">
            {([
              { value: 1, title: 'Original size', badge: 'Sharpest', description: 'No resizing, so nothing is softened. Photos under 1920 px are lifted to HD.' },
              { value: 2, title: '2× resolution', badge: '', description: 'A bigger file for print or large screens. Adds pixels, not detail.' },
              { value: 4, title: '4× resolution', badge: '', description: 'A very large file for big prints. Adds pixels, not detail.' },
            ] as const).map(option => (
              <button
                key={option.value}
                role="radio"
                aria-checked={scale === option.value}
                className={`quality-option${scale === option.value ? ' is-selected' : ''}`}
                onClick={() => setScale(option.value)}
              >
                <span className="quality-radio">{scale === option.value && <span />}</span>
                <span className="quality-option-copy">
                  <strong>{option.title}{option.badge && <em className="quality-option-badge">{option.badge}</em>}</strong>
                  <small>{option.description}</small>
                  {exportOutlooks?.[option.value] && (
                    <small className="quality-option-outlook">{exportOutlooks[option.value]}</small>
                  )}
                </span>
              </button>
            ))}
          </div>
          <div className="format-options">
            <span className="field-label">Format</span>
            <div role="group" aria-label="Export format">
              {(['JPG', 'PNG', 'WebP'] as const).map(option => (
                <button
                  key={option}
                  className={format === option ? 'is-selected' : ''}
                  aria-pressed={format === option}
                  onClick={() => setFormat(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
          <p className="format-hint" aria-live="polite">{FORMAT_HINTS[format]}</p>
          <details className="export-details">
            <summary>What do 2× and 4× do?</summary>
            <p>
              {belowHdSourceCount > 0 &&
                `${belowHdSourceCount} of ${photoCountLabel} have source dimensions below 1920 px on the long edge. `}
              2× and 4× increase pixel dimensions using local high-quality resizing; they cannot restore detail missing from the original, so low-resolution photos may still look soft when zoomed. PNG is lossless, but it does not add detail.
            </p>
          </details>
          {error && <p className="wizard-error" role="alert">{error}</p>}
        </motion.main>
      )}

      {error && step !== 'export' && <p className="wizard-error wizard-floating-error" role="alert">{error}</p>}

      <footer className="wizard-footer">
        {step === 'watermark' ? (
          <button className="wizard-primary-button" onClick={() => {
            if (settings.mode === 'logo' && !settings.logoUrl) setError('Choose a logo or switch to Text before continuing.')
            else {
              setError('')
              setReadability('Checking')
              setStep('placement')
            }
          }}>
            Place it on my photos
          </button>
        ) : step === 'placement' ? (
          <button className="wizard-primary-button" onClick={() => setStep('export')}>Looks good, next</button>
        ) : (
          <button className="wizard-primary-button" onClick={() => void exportBatch()}>
            Export {photoCountLabel}
          </button>
        )}
      </footer>
    </div>
  )
}