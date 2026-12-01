import React, { useRef, useState, ReactNode, createContext, useContext } from 'react'
import { createPhotoThumbnail } from '@/utils/imageLoader'

export type ImageItem = {
  watermarkMeta?: Record<string, unknown>
  id: string
  /** Compressed thumbnail URL for the photo grid and temporary previews. */
  url: string
  /** Original photo used for full-resolution exports. */
  file?: File
  /** Source pixel dimensions parsed without decoding the full-resolution photo. */
  sourceWidth?: number
  sourceHeight?: number
  width: number
  height: number
  watermarkedUrl?: string
}

export type ImagesContextState = {
  images: ImageItem[]
  addImages: (files: File[], onProgress?: (done: number, total: number) => void) => Promise<void>
  setImages: (images: ImageItem[]) => void
  selectIndex: number
  setSelectIndex: (i: number) => void
  updateImage: (id: string, patch: Partial<ImageItem>) => void
  clear: () => void
}

const ImagesContext = createContext<ImagesContextState | undefined>(undefined)

// eslint-disable-next-line react-refresh/only-export-components
export function useImages() {
  const ctx = useContext(ImagesContext)
  if (!ctx) throw new Error('useImages must be used inside ImagesProvider')
  return ctx
}

export function ImagesProvider({ children }: { children?: ReactNode }) {
  const [images, setImagesState] = useState<ImageItem[]>([])
  const imagesRef = useRef(images)
  const [selectIndex, setSelectIndex] = useState(0)

  const releaseImage = (image: ImageItem) => {
    for (const url of [image.url, image.watermarkedUrl]) {
      if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
    }
  }

  const setImages = (nextImages: ImageItem[]) => {
    const retainedIds = new Set(nextImages.map(image => image.id))
    for (const image of imagesRef.current) {
      if (!retainedIds.has(image.id)) releaseImage(image)
    }
    imagesRef.current = nextImages
    setImagesState(nextImages)
  }

  const addImages = async (files: File[], onProgress?: (done: number, total: number) => void) => {
    if (!files || files.length === 0) return

    const results = new Array<PromiseSettledResult<ImageItem>>(files.length)
    let nextIndex = 0
    let completed = 0
    const workerCount = Math.min(3, files.length)
    const reportEvery = Math.max(1, Math.ceil(files.length / 30))

    await Promise.all(Array.from({ length: workerCount }, async () => {
      while (nextIndex < files.length) {
        const index = nextIndex
        nextIndex += 1
        const file = files[index]
        try {
          const thumbnail = await createPhotoThumbnail(file)
          results[index] = {
            status: 'fulfilled',
            value: {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
              file,
              url: thumbnail.url,
              width: thumbnail.width,
              height: thumbnail.height,
              sourceWidth: thumbnail.sourceWidth,
              sourceHeight: thumbnail.sourceHeight,
            },
          }
        } catch (reason) {
          results[index] = { status: 'rejected', reason }
        } finally {
          completed += 1
          if (completed % reportEvery === 0 || completed === files.length) {
            onProgress?.(completed, files.length)
          }
        }
      }
    }))

    const items = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
    const failedFiles = results.flatMap((result, index) =>
      result.status === 'rejected' ? [files[index].name] : [],
    )

    if (items.length > 0) {
      const nextImages = [...imagesRef.current, ...items]
      imagesRef.current = nextImages
      setImagesState(nextImages)
    }

    if (failedFiles.length > 0) {
      throw new Error(`Could not read ${failedFiles.join(', ')}.`)
    }
  }

  const updateImage = (id: string, patch: Partial<ImageItem>) => {
    const previous = imagesRef.current
    const next = previous.map(image => {
      if (image.id !== id) return image
      const updated = { ...image, ...patch }
      if (updated.url !== image.url && image.url.startsWith('blob:')) {
        URL.revokeObjectURL(image.url)
      }
      return updated
    })
    imagesRef.current = next
    setImagesState(next)
  }

  const clear = () => {
    for (const image of imagesRef.current) releaseImage(image)
    imagesRef.current = []
    setImagesState([])
    setSelectIndex(0)
  }

  return (
    <ImagesContext.Provider value={{ 
      images, 
      addImages, 
      setImages, 
      selectIndex, 
      setSelectIndex, 
      updateImage, 
      clear 
    }}>
      {children}
    </ImagesContext.Provider>
  )
}