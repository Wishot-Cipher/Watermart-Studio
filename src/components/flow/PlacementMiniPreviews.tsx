import { useEffect, useState } from 'react'
import type { WatermarkSettings } from '@/utils/watermarkGeometry'
import { drawWatermarkLayer } from '@/utils/watermarkRenderer'

interface PlacementMiniPreviewsProps {
  imageUrl: string
  logoUrl: string | null
  settings: WatermarkSettings
  autoFogColor: string
}

const previewShapes = [
  { label: 'Portrait', width: 52, height: 68 },
  { label: 'Landscape', width: 76, height: 50 },
  { label: 'Square', width: 58, height: 58 },
] as const

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not load a placement preview.'))
    image.src = url
  })
}

export default function PlacementMiniPreviews({
  imageUrl,
  logoUrl,
  settings,
  autoFogColor,
}: PlacementMiniPreviewsProps) {
  const [previews, setPreviews] = useState<string[]>([])

  useEffect(() => {
    let active = true
    void Promise.all([
      loadImage(imageUrl),
      settings.mode === 'logo' && logoUrl ? loadImage(logoUrl) : Promise.resolve(null),
    ]).then(([image, logo]) => {
      const nextPreviews = previewShapes.map(({ width, height }) => {
        const canvas = document.createElement('canvas')
        canvas.width = width * 2
        canvas.height = height * 2
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Your browser could not draw a placement preview.')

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
  }, [autoFogColor, imageUrl, logoUrl, settings])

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
