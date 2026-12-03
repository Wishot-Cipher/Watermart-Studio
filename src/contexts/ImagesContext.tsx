import React, { useRef, useState, ReactNode, createContext, useContext } from 'react'
import { createPhotoThumbnail, thumbnailSideFor } from '@/utils/imageLoader'
import { isIOSDevice, isMobileDevice } from '@/utils/watermarkRenderer'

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

    const results = new Array<PromiseSettledResult<ImageItem> | undefined>(files.length)
    const maxSide = thumbnailSideFor(files.length)
    let nextIndex = 0
    let completed = 0
    let committed = 0
    // Decoding a full photo is the heaviest step, so phones do fewer at once.
    const workerCount = Math.min(isIOSDevice() ? 1 : isMobileDevice() ? 2 : 3, files.length)
    const reportEvery = Math.max(1, Math.ceil(files.length / 30))
    const failedFiles: string[] = []

    // Shows finished photos while the rest are still being prepared, always in the order they were picked.
    const flush = (force = false) => {
      const ready: ImageItem[] = []
      let cursor = committed
      while (cursor < files.length && results[cursor]) {
        const result = results[cursor]!
        if (result.status === 'fulfilled') ready.push(result.value)
        else failedFiles.push(files[cursor].name)
        cursor += 1
      }
      if (cursor === committed) return
      if (!force && ready.length < 8 && cursor < files.length) return
      committed = cursor
      if (ready.length > 0) {
        const nextImages = [...imagesRef.current, ...ready]
        imagesRef.current = nextImages
        setImagesState(nextImages)
      }
    }

    await Promise.all(Array.from({ length: workerCount }, async () => {
      while (nextIndex < files.length) {
        const index = nextIndex
        nextIndex += 1
        const file = files[index]
        try {
          const thumbnail = await createPhotoThumbnail(file, maxSide)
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
          flush()
          if (completed % reportEvery === 0 || completed === files.length) {
            onProgress?.(completed, files.length)
          }
        }
        // Lets the page paint and breathe between photos, which keeps phones from stalling.
        await new Promise<void>(resolve => setTimeout(resolve, 0))
      }
    }))
    flush(true)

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