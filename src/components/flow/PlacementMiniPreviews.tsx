import { useEffect, useMemo, useState } from 'react'
import type { ImageItem } from '@/contexts/ImagesContext'
import type { WatermarkSettings } from '@/utils/watermarkGeometry'
import { drawWatermarkLayer } from '@/utils/watermarkRenderer'

interface PlacementMiniPreviewsProps {
  images: ImageItem[]
  activeImageId: string
  logoUrl: string | null
  settings: WatermarkSettings
  autoFogColor: string
}

const previewShapes = [
  { label: 'Portrait', kind: 'portrait', width: 52, height: 68 },
  { label: 'Landscape', kind: 'landscape', width: 76, height: 50 },
  { label: 'Square', kind: 'square', width: 58, height: 58 },
] as const

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not load a placement preview.'))
    image.src = url
  })
}

function aspectKind(width: number, height: number) {
  const aspect = width / height
  if (aspect < 0.9) return 'portrait'
  if (aspect > 1.1) return 'landscape'
  return 'square'
}

function choosePreviewSources(images: ImageItem[], activeImageId: string) {
  const used = new Set<string>()
  const activeImage = images.find(image => image.id === activeImageId)

  return previewShapes.map(shape => {
    const candidates = images
      .filter(image => image.width > 0 && image.height > 0 && aspectKind(image.width, image.height) === shape.kind)
      .sort((a, b) => Math.abs(a.width / a.height - shape.width / shape.height) -
        Math.abs(b.width / b.height - shape.width / shape.height))
    const activeCandidate = candidates.find(image => image.id === activeImageId)
    const source = (activeCandidate && !used.has(activeCandidate.id) ? activeCandidate : undefined) ??
      candidates.find(image => !used.has(image.id)) ??
      activeImage ??
      images[0]

    if (source) used.add(source.id)
    return source ?? null
  })
}

export default function PlacementMiniPreviews({
  images,
  activeImageId,
  logoUrl,
  settings,
  autoFogColor,
}: PlacementMiniPreviewsProps) {
  const [previews, setPreviews] = useState<string[]>([])
  const previewSources = useMemo(
    () => choosePreviewSources(images, activeImageId),
    [activeImageId, images],
  )

  useEffect(() => {
    let active = true
    void Promise.all([
      Promise.all(previewSources.map(source => source ? loadImage(source.url) : Promise.resolve(null))),
      settings.mode === 'logo' && logoUrl ? loadImage(logoUrl) : Promise.resolve(null),
    ]).then(([sourceImages, logo]) => {
      const nextPreviews = previewShapes.map(({ width, height }, index) => {
        const image = sourceImages[index]
        if (!image) return ''
        const canvas = document.createElement('canvas')
        canvas.width = width * 2
        canvas.height = height * 2
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Your browser could not draw a placement preview.')
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)

        const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight)
        const sourceWidth = canvas.width / scale
        const sourceHeight = canvas.height / scale
        const sourceX = (image.naturalWidth - sourceWidth) / 2
        const sourceY = (image.naturalHeight - sourceHeight) / 2
        context.drawImage(
          image,
          sourceX,
          sourceY,
          sourceWidth,
          sourceHeight,
          0,
          0,
          canvas.width,
          canvas.height,
        )
        drawWatermarkLayer(context, settings, autoFogColor, logo)
        return canvas.toDataURL('image/jpeg', 0.78)
      })
      if (active) setPreviews(nextPreviews)
    }).catch(error => {
      console.error('Could not create placement previews.', error)
      if (active) setPreviews([])
    })

    return () => {
      active = false
    }
  }, [autoFogColor, logoUrl, previewSources, settings])

  return (
    <div className="placement-mini-previews" aria-label="Placement previews at different photo sizes">
      {previewShapes.map(({ label, width, height }, index) => (
        <div className="placement-mini-preview" key={label}>
          <div className="placement-mini-image" style={{ width, height }}>
            {previews[index] && <img src={previews[index]} alt="" />}
          </div>
          <span>{label}</span>
        </div>
      ))}
    </div>
  )
}
