import React, { useState, ReactNode, createContext, useContext } from 'react'

export type ImageItem = {
  watermarkMeta?: Record<string, unknown>
  id: string
  url: string
  file?: File
  watermarkedUrl?: string
}

export type ImagesContextState = {
  images: ImageItem[]
  addImages: (files: File[]) => Promise<void>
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
  const [images, setImages] = useState<ImageItem[]>([])
  const [selectIndex, setSelectIndex] = useState(0)

  const addImages = async (files: File[]) => {
    if (!files || files.length === 0) return

    const readFile = (file: File): Promise<ImageItem> => {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          if (typeof reader.result !== 'string') {
            reject(new Error(`Could not read "${file.name}".`))
            return
          }
          resolve({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            file,
            url: reader.result,
          })
        }
        reader.onerror = () => reject(new Error(`Could not read "${file.name}".`))
        reader.readAsDataURL(file)
      })
    }

    const results = await Promise.allSettled(files.map(readFile))
    const items = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
    const failedFiles = results.flatMap((result, index) => result.status === 'rejected' ? [files[index].name] : [])

    if (items.length > 0) {
      setImages(prev => [...prev, ...items])
      if (images.length === 0) {
        setSelectIndex(0)
      }
    }

    if (failedFiles.length > 0) {
      throw new Error(`Could not read ${failedFiles.join(', ')}.`)
    }
  }

  const updateImage = (id: string, patch: Partial<ImageItem>) => {
    setImages(prev => prev.map(img => (img.id === id ? { ...img, ...patch } : img)))
  }

  const clear = () => {
    setImages([])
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