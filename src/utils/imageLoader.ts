const THUMBNAIL_MAX_SIDE = 480
const PREVIEW_MAX_SIDE = 1600

const JPEG_DIMENSION_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
])

async function getEncodedDimensions(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
  if (bytes.length >= 24 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint32(16), height: view.getUint32(20) }
  }

  if (bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
  }

  if (bytes.length >= 30 && bytes[0] === 0x52 && bytes[1] === 0x49 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x58) {
      return {
        width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
        height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
      }
    }
    if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x20) {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      }
    }
    if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 &&
      bytes[15] === 0x4c && bytes[20] === 0x2f) {
      return {
        width: 1 + bytes[21] + ((bytes[22] & 0x3f) << 8),
        height: 1 + ((bytes[22] & 0xc0) >> 6) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10),
      }
    }
  }

  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1
        continue
      }
      while (bytes[offset] === 0xff) offset += 1
      const marker = bytes[offset]
      offset += 1
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 ||
        (marker >= 0xd0 && marker <= 0xd7)) continue
      if (offset + 2 > bytes.length) break
      const segmentLength = (bytes[offset] << 8) | bytes[offset + 1]
      if (JPEG_DIMENSION_MARKERS.has(marker) && offset + 7 <= bytes.length) {
        return {
          height: (bytes[offset + 3] << 8) | bytes[offset + 4],
          width: (bytes[offset + 5] << 8) | bytes[offset + 6],
        }
      }
      if (segmentLength < 2) break
      offset += segmentLength
    }
  }

  return null
}

async function decodeFile(
  file: File,
  maxSide: number,
  dimensions: { width: number; height: number } | null,
): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, {
      imageOrientation: 'from-image',
      resizeWidth: dimensions
        ? Math.min(maxSide, dimensions.width)
        : maxSide,
    }).catch(() => decodeFileWithImage(file))
  }

  return decodeFileWithImage(file)
}

function decodeFileWithImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`Could not decode "${file.name}".`))
    }
    image.src = url
  })
}

function toPreviewBlob(canvas: HTMLCanvasElement, fileName: string, preserveAlpha: boolean, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      blob => blob
        ? resolve(blob)
        : reject(new Error(`Could not create a preview for "${fileName}".`)),
      preserveAlpha ? 'image/png' : 'image/jpeg',
      quality,
    )
  })
}

async function createScaledPreview(file: File, maxSide: number, preserveAlpha: boolean, quality: number) {
  const sourceDimensions = await getEncodedDimensions(file)
  const image = await decodeFile(file, maxSide, sourceDimensions)
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))

  try {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not prepare a photo preview.')
    if (!preserveAlpha) {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await toPreviewBlob(canvas, file.name, preserveAlpha, quality)
    return {
      blob,
      width: canvas.width,
      height: canvas.height,
      sourceWidth: sourceDimensions?.width,
      sourceHeight: sourceDimensions?.height,
    }
  } finally {
    canvas.width = 0
    canvas.height = 0
    if ('close' in image && typeof image.close === 'function') image.close()
  }
}

/**
 * Big batches get smaller thumbnails: 400 photos at 480 px would be about half a gigabyte
 * of decoded pictures on screen at once, which phones cannot hold.
 */
export function thumbnailSideFor(photoCount: number) {
  if (photoCount > 250) return 240
  if (photoCount > 100) return 320
  return THUMBNAIL_MAX_SIDE
}

export async function createPhotoThumbnail(file: File, maxSide = THUMBNAIL_MAX_SIDE) {
  const preview = await createScaledPreview(file, maxSide, false, 0.76)
  return {
    url: URL.createObjectURL(preview.blob),
    width: preview.width,
    height: preview.height,
    sourceWidth: preview.sourceWidth,
    sourceHeight: preview.sourceHeight,
  }
}

export async function createPhotoPreview(file: File) {
  const preview = await createScaledPreview(file, PREVIEW_MAX_SIDE, true, 0.9)
  return URL.createObjectURL(preview.blob)
}
