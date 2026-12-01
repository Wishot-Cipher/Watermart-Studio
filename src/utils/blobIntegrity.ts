/**
 * Is the finished file complete? A render can look fine on the canvas and still be
 * written out short (low memory while encoding). A cut-off file opens as a photo
 * that stops halfway or shows scrambled blocks, so check the file's own ending.
 */

async function readBytes(blob: Blob, start: number, end: number) {
  return new Uint8Array(await blob.slice(Math.max(0, start), Math.max(0, end)).arrayBuffer())
}

export async function isBlobComplete(blob: Blob): Promise<boolean> {
  if (blob.size < 64) return false

  if (blob.type === 'image/jpeg') {
    const tail = await readBytes(blob, blob.size - 8, blob.size)
    for (let i = tail.length - 2; i >= 0; i -= 1) {
      if (tail[i] === 0xff && tail[i + 1] === 0xd9) return true
    }
    return false
  }

  if (blob.type === 'image/png') {
    // The last chunk of every PNG is IEND followed by its fixed CRC.
    const tail = await readBytes(blob, blob.size - 12, blob.size)
    const iend = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]
    return iend.every((byte, i) => tail[tail.length - 8 + i] === byte)
  }

  if (blob.type === 'image/webp') {
    // RIFF header: bytes 4-7 hold the file size minus 8.
    const head = await readBytes(blob, 0, 12)
    if (head.length < 12 || head[0] !== 0x52 || head[1] !== 0x49 || head[2] !== 0x46 || head[3] !== 0x46) return false
    const declared = (head[4] | (head[5] << 8) | (head[6] << 16) | (head[7] << 24)) >>> 0
    return declared + 8 === blob.size || declared + 9 === blob.size // WebP pads odd sizes
  }

  return true
}
