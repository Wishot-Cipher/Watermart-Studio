export type BackgroundStatus = 'removed' | 'already-transparent' | 'none-found'

export interface BackgroundReport {
  status: BackgroundStatus
  background?: [number, number, number]
}

type Rgb = [number, number, number]
/** Writes the estimated background colour at (x, y) into `out`, so the pixel loops allocate nothing. */
type BackgroundModel = (x: number, y: number, out: Rgb) => void

const OPAQUE_ALPHA = 16
const MIN_BORDER_AGREEMENT = 0.55

function colorDistance(a: Rgb, b: Rgb) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function solve3(matrix: number[][], values: number[]) {
  const rows = matrix.map((row, index) => [...row, values[index]])
  for (let column = 0; column < 3; column += 1) {
    let pivot = column
    for (let row = column + 1; row < 3; row += 1) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row
    }
    if (Math.abs(rows[pivot][column]) < 1e-9) return null
    ;[rows[column], rows[pivot]] = [rows[pivot], rows[column]]
    for (let row = 0; row < 3; row += 1) {
      if (row === column) continue
      const factor = rows[row][column] / rows[column][column]
      for (let index = column; index < 4; index += 1) {
        rows[row][index] -= factor * rows[column][index]
      }
    }
  }
  return [rows[0][3] / rows[0][0], rows[1][3] / rows[1][1], rows[2][3] / rows[2][2]]
}

function fitEdgeChannel(samples: (number | null)[]) {
  const count = samples.length
  const points = samples.flatMap((value, index) => value === null
    ? []
    : [{ t: count > 1 ? (index / (count - 1)) * 2 - 1 : 0, value }])
  if (points.length === 0) return samples.map(() => 255)

  let coefficients = [median(points.map(point => point.value)), 0, 0]
  for (let pass = 0; pass < 6; pass += 1) {
    const residuals = points.map(({ t, value }) =>
      value - (coefficients[0] + coefficients[1] * t + coefficients[2] * t * t))
    const scale = Math.max(2.5, 1.4826 * median(residuals.map(Math.abs)))
    const cutoff = 4.685 * scale
    const matrix = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    const values = [0, 0, 0]

    points.forEach((point, index) => {
      const ratio = residuals[index] / cutoff
      const weight = Math.abs(ratio) < 1 ? (1 - ratio * ratio) ** 2 : 0
      if (weight === 0) return
      const basis = [1, point.t, point.t * point.t]
      for (let row = 0; row < 3; row += 1) {
        values[row] += weight * basis[row] * point.value
        for (let column = 0; column < 3; column += 1) {
          matrix[row][column] += weight * basis[row] * basis[column]
        }
      }
    })

    const next = solve3(matrix, values)
    if (!next) break
    coefficients = next
  }

  return samples.map((_, index) => {
    const t = count > 1 ? (index / (count - 1)) * 2 - 1 : 0
    return Math.min(255, Math.max(0, coefficients[0] + coefficients[1] * t + coefficients[2] * t * t))
  })
}

function fitEdge(samples: (Rgb | null)[]) {
  const channels = [0, 1, 2].map(channel =>
    fitEdgeChannel(samples.map(sample => sample?.[channel] ?? null)))
  return samples.map((_, index) => [channels[0][index], channels[1][index], channels[2][index]] as Rgb)
}

function forEachBorderPixel(width: number, height: number, visit: (pixel: number) => void) {
  for (let x = 0; x < width; x += 1) visit(x)
  for (let y = 1; y < height; y += 1) visit(y * width + width - 1)
  if (height > 1) {
    for (let x = width - 2; x >= 0; x -= 1) visit((height - 1) * width + x)
  }
  for (let y = height - 2; y > 0; y -= 1) visit(y * width)
}

function createBackgroundModel(data: Uint8ClampedArray, width: number, height: number) {
  const readPixel = (x: number, y: number): Rgb | null => {
    const index = (y * width + x) * 4
    return data[index + 3] < OPAQUE_ALPHA
      ? null
      : [data[index], data[index + 1], data[index + 2]]
  }
  const top = fitEdge(Array.from({ length: width }, (_, x) => readPixel(x, 0)))
  const bottom = fitEdge(Array.from({ length: width }, (_, x) => readPixel(x, height - 1)))
  const left = fitEdge(Array.from({ length: height }, (_, y) => readPixel(0, y)))
  const right = fitEdge(Array.from({ length: height }, (_, y) => readPixel(width - 1, y)))

  const corner = (a: Rgb, b: Rgb) =>
    [0, 1, 2].map(channel => (a[channel] + b[channel]) / 2) as Rgb
  const p00 = corner(top[0], left[0])
  const p10 = corner(top[width - 1], right[0])
  const p01 = corner(bottom[0], left[height - 1])
  const p11 = corner(bottom[width - 1], right[height - 1])

  const estimate: BackgroundModel = (x, y, out) => {
    const u = width > 1 ? x / (width - 1) : 0
    const v = height > 1 ? y / (height - 1) : 0
    const w00 = (1 - u) * (1 - v)
    const w10 = u * (1 - v)
    const w01 = (1 - u) * v
    const w11 = u * v
    const t = top[x]
    const b = bottom[x]
    const l = left[y]
    const r = right[y]
    for (let channel = 0; channel < 3; channel += 1) {
      const value =
        (1 - v) * t[channel] + v * b[channel] +
        (1 - u) * l[channel] + u * r[channel] -
        (w00 * p00[channel] + w10 * p10[channel] + w01 * p01[channel] + w11 * p11[channel])
      out[channel] = value < 0 ? 0 : value > 255 ? 255 : value
    }
  }

  const modelColor: Rgb = [0, 0, 0]
  let borderCount = 0
  let transparentCount = 0
  const residuals: number[] = []
  forEachBorderPixel(width, height, pixel => {
    const x = pixel % width
    const y = Math.floor(pixel / width)
    const index = pixel * 4
    if (data[index + 3] < OPAQUE_ALPHA) {
      transparentCount += 1
      return
    }
    borderCount += 1
    estimate(x, y, modelColor)
    residuals.push(colorDistance(
      [data[index], data[index + 1], data[index + 2]],
      modelColor,
    ))
  })

  if (borderCount + transparentCount === 0 || transparentCount / (borderCount + transparentCount) > 0.9) {
    return { status: 'transparent' as const }
  }

  const agreement = residuals.filter(distance => distance < 48).length / Math.max(1, residuals.length)
  const sortedResiduals = [...residuals].sort((a, b) => a - b)
  const p90 = sortedResiduals[Math.floor(sortedResiduals.length * 0.9)] ?? 0
  return { status: 'modeled' as const, estimate, agreement, p90 }
}

export function removeBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): BackgroundReport {
  if (width < 1 || height < 1 || data.length !== width * height * 4) {
    throw new Error('Logo pixels do not match the supplied dimensions.')
  }

  const found = createBackgroundModel(data, width, height)
  if (found.status === 'transparent') return { status: 'already-transparent' }
  if (found.agreement < MIN_BORDER_AGREEMENT) return { status: 'none-found' }

  const { estimate } = found
  const tolerance = Math.min(80, Math.max(30, found.p90 * 1.5 + 18))
  const pixelCount = width * height
  const scratch: Rgb = [0, 0, 0]
  const distanceFromModel = (pixel: number) => {
    const x = pixel % width
    estimate(x, (pixel - x) / width, scratch)
    const index = pixel * 4
    const red = data[index] - scratch[0]
    const green = data[index + 1] - scratch[1]
    const blue = data[index + 2] - scratch[2]
    return Math.sqrt(red * red + green * green + blue * blue)
  }

  const background = new Uint8Array(pixelCount)
  const queue = new Int32Array(pixelCount)
  let head = 0
  let tail = 0
  const enqueue = (pixel: number) => {
    if (background[pixel]) return
    background[pixel] = 1
    queue[tail] = pixel
    tail += 1
  }
  const visit = (next: number) => {
    if (!background[next] &&
      (data[next * 4 + 3] < OPAQUE_ALPHA || distanceFromModel(next) <= tolerance)) {
      enqueue(next)
    }
  }

  forEachBorderPixel(width, height, pixel => {
    if (data[pixel * 4 + 3] < OPAQUE_ALPHA || distanceFromModel(pixel) <= tolerance) enqueue(pixel)
  })

  while (head < tail) {
    const pixel = queue[head]
    head += 1
    const x = pixel % width
    if (x > 0) visit(pixel - 1)
    if (x < width - 1) visit(pixel + 1)
    if (pixel >= width) visit(pixel - width)
    if (pixel + width < pixelCount) visit(pixel + width)
  }

  removeSmallInteriorPockets(data, width, height, background, distanceFromModel, tolerance)
  softenBackgroundEdge(data, width, height, background, estimate, tolerance)

  estimate(Math.floor(width / 2), 0, scratch)
  return {
    status: 'removed',
    background: [Math.round(scratch[0]), Math.round(scratch[1]), Math.round(scratch[2])],
  }
}

function removeSmallInteriorPockets(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  background: Uint8Array,
  distanceFromModel: (pixel: number) => number,
  tolerance: number,
) {
  const pixelCount = width * height
  const visited = new Uint8Array(pixelCount)
  const queue = new Int32Array(pixelCount)
  const limit = Math.max(40, Math.round(pixelCount * 0.02))

  for (let start = 0; start < pixelCount; start += 1) {
    if (background[start] || visited[start] || distanceFromModel(start) > tolerance * 0.8) continue
    let head = 0
    let tail = 0
    let touchesBorder = false
    queue[tail++] = start
    visited[start] = 1

    while (head < tail) {
      const pixel = queue[head++]
      const x = pixel % width
      const y = Math.floor(pixel / width)
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) touchesBorder = true
      const grow = (next: number) => {
        if (visited[next] || background[next] ||
          distanceFromModel(next) > tolerance * 0.8) return
        visited[next] = 1
        queue[tail++] = next
      }
      if (x > 0) grow(pixel - 1)
      if (x < width - 1) grow(pixel + 1)
      if (y > 0) grow(pixel - width)
      if (y < height - 1) grow(pixel + width)
    }

    if (!touchesBorder && tail <= limit) {
      for (let index = 0; index < tail; index += 1) {
        background[queue[index]] = 1
      }
    }
  }
}

function softenBackgroundEdge(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  background: Uint8Array,
  estimate: BackgroundModel,
  tolerance: number,
) {
  const pixelCount = width * height
  const edge = new Uint8Array(pixelCount)
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    if (background[pixel]) continue
    const x = pixel % width
    const y = Math.floor(pixel / width)
    if ((x > 0 && background[pixel - 1]) ||
      (x < width - 1 && background[pixel + 1]) ||
      (y > 0 && background[pixel - width]) ||
      (y < height - 1 && background[pixel + width])) {
      edge[pixel] = 1
    }
  }

  const low = tolerance * 0.5
  const high = tolerance * 2
  const model: Rgb = [0, 0, 0]
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const index = pixel * 4
    if (background[pixel]) {
      data[index + 3] = 0
      continue
    }
    if (!edge[pixel]) continue

    const x = pixel % width
    estimate(x, Math.floor(pixel / width), model)
    const distance = colorDistance(
      [data[index], data[index + 1], data[index + 2]],
      model,
    )
    const coverage = Math.min(1, Math.max(0, (distance - low) / (high - low)))
    if (coverage >= 1) continue
    if (coverage < 0.12) {
      data[index + 3] = 0
      continue
    }

    data[index] = Math.min(255, Math.max(0, model[0] + (data[index] - model[0]) / coverage))
    data[index + 1] = Math.min(255, Math.max(0, model[1] + (data[index + 1] - model[1]) / coverage))
    data[index + 2] = Math.min(255, Math.max(0, model[2] + (data[index + 2] - model[2]) / coverage))
    data[index + 3] = Math.round(data[index + 3] * coverage)
  }
}
