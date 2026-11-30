/**
 * A small, crash-proof ZIP writer.
 *
 * Why not JSZip: it loads every file into memory, copies it again while
 * building, and compresses photos that are already compressed. On a phone that
 * is slow and it crashes big batches.
 *
 * This writer stores files with no compression (the right call for JPG, PNG
 * and WebP) and never holds more than one 4 MB chunk of a photo in memory.
 * The finished archive is a Blob made of small headers plus the original
 * photo Blobs, which the browser can keep on disk instead of in RAM.
 */

export interface ZipEntryInput {
  name: string
  blob: Blob
}

export interface ZipBuildOptions {
  signal?: AbortSignal
  /** Called after each file is added. */
  onProgress?: (done: number, total: number) => void
  now?: Date
}

/** Stay well under the 4 GB limit of a standard ZIP and what a phone can hold. */
export const ZIP_MAX_BYTES = 1.5 * 1024 * 1024 * 1024
export const ZIP_MAX_ENTRIES = 5000

const CHUNK_SIZE = 4 * 1024 * 1024
const ZIP32_MAX = 0xffffffff
const ZIP32_MAX_ENTRIES = 0xffff

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let value = n
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[n] = value >>> 0
  }
  return table
})()

/** Incremental CRC-32. Start with 0 and feed each chunk the previous result. */
export function updateCrc32(crc: number, bytes: Uint8Array) {
  let value = crc ^ 0xffffffff
  for (let index = 0; index < bytes.length; index += 1) {
    value = CRC_TABLE[(value ^ bytes[index]) & 0xff] ^ (value >>> 8)
  }
  return (value ^ 0xffffffff) >>> 0
}

async function crc32OfBlob(blob: Blob, signal?: AbortSignal) {
  let crc = 0
  for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
    if (signal?.aborted) throw new DOMException('Packing was cancelled.', 'AbortError')
    const chunk = await blob.slice(offset, offset + CHUNK_SIZE).arrayBuffer()
    crc = updateCrc32(crc, new Uint8Array(chunk))
  }
  return crc
}

function toDosDateTime(date: Date) {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

function writeName(buffer: ArrayBuffer, offset: number, nameBytes: Uint8Array) {
  new Uint8Array(buffer, offset, nameBytes.length).set(nameBytes)
}

function localHeader(nameBytes: Uint8Array, crc: number, size: number, stamp: { time: number; date: number }) {
  const buffer = new ArrayBuffer(30 + nameBytes.length)
  const view = new DataView(buffer)
  view.setUint32(0, 0x04034b50, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 0x0800, true) // UTF-8 file names
  view.setUint16(8, 0, true) // stored, no compression
  view.setUint16(10, stamp.time, true)
  view.setUint16(12, stamp.date, true)
  view.setUint32(14, crc, true)
  view.setUint32(18, size, true)
  view.setUint32(22, size, true)
  view.setUint16(26, nameBytes.length, true)
  view.setUint16(28, 0, true)
  writeName(buffer, 30, nameBytes)
  return buffer
}

function centralHeader(
  nameBytes: Uint8Array,
  crc: number,
  size: number,
  offset: number,
  stamp: { time: number; date: number },
) {
  const buffer = new ArrayBuffer(46 + nameBytes.length)
  const view = new DataView(buffer)
  view.setUint32(0, 0x02014b50, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 20, true)
  view.setUint16(8, 0x0800, true)
  view.setUint16(10, 0, true)
  view.setUint16(12, stamp.time, true)
  view.setUint16(14, stamp.date, true)
  view.setUint32(16, crc, true)
  view.setUint32(20, size, true)
  view.setUint32(24, size, true)
  view.setUint16(28, nameBytes.length, true)
  view.setUint16(30, 0, true)
  view.setUint16(32, 0, true)
  view.setUint16(34, 0, true)
  view.setUint16(36, 0, true)
  view.setUint32(38, 0, true)
  view.setUint32(42, offset, true)
  writeName(buffer, 46, nameBytes)
  return buffer
}

function endRecord(entryCount: number, centralSize: number, centralOffset: number) {
  const buffer = new ArrayBuffer(22)
  const view = new DataView(buffer)
  view.setUint32(0, 0x06054b50, true)
  view.setUint16(4, 0, true)
  view.setUint16(6, 0, true)
  view.setUint16(8, entryCount, true)
  view.setUint16(10, entryCount, true)
  view.setUint32(12, centralSize, true)
  view.setUint32(16, centralOffset, true)
  view.setUint16(20, 0, true)
  return buffer
}

/** Builds one stored (uncompressed) ZIP from the given files. */
export async function buildStoredZip(entries: ZipEntryInput[], options: ZipBuildOptions = {}): Promise<Blob> {
  if (entries.length > ZIP32_MAX_ENTRIES) throw new Error('Too many photos for one ZIP file.')

  const encoder = new TextEncoder()
  const stamp = toDosDateTime(options.now ?? new Date())
  const parts: BlobPart[] = []
  const central: ArrayBuffer[] = []
  let offset = 0

  for (let index = 0; index < entries.length; index += 1) {
    const { name, blob } = entries[index]
    if (blob.size > ZIP32_MAX) throw new Error(`"${name}" is too large to put in a ZIP file.`)

    const nameBytes = encoder.encode(name)
    const crc = await crc32OfBlob(blob, options.signal)
    const header = localHeader(nameBytes, crc, blob.size, stamp)

    central.push(centralHeader(nameBytes, crc, blob.size, offset, stamp))
    parts.push(header, blob)
    offset += header.byteLength + blob.size
    if (offset > ZIP32_MAX) throw new Error('This ZIP would be too large. Try fewer photos.')
    options.onProgress?.(index + 1, entries.length)
  }

  const centralSize = central.reduce((total, record) => total + record.byteLength, 0)
  parts.push(...central, endRecord(entries.length, centralSize, offset))
  return new Blob(parts, { type: 'application/zip' })
}

/** Splits files into groups that each fit safely in one ZIP. */
export function planArchives<T extends { blob: Blob }>(
  entries: T[],
  maxBytes = ZIP_MAX_BYTES,
  maxEntries = ZIP_MAX_ENTRIES,
): T[][] {
  const groups: T[][] = []
  let current: T[] = []
  let currentBytes = 0

  for (const entry of entries) {
    const wouldOverflow = current.length > 0 &&
      (currentBytes + entry.blob.size > maxBytes || current.length >= maxEntries)
    if (wouldOverflow) {
      groups.push(current)
      current = []
      currentBytes = 0
    }
    current.push(entry)
    currentBytes += entry.blob.size
  }

  if (current.length > 0) groups.push(current)
  return groups
}
