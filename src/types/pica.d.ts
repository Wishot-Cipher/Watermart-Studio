declare module 'pica' {
  interface PicaResizeOptions {
    quality?: 0 | 1 | 2 | 3
    unsharpAmount?: number
    unsharpRadius?: number
    unsharpThreshold?: number
    alpha?: boolean
  }

  export default class Pica {
    constructor(options?: { features?: string[]; tile?: number; concurrency?: number })
    resize(
      from: HTMLCanvasElement | HTMLImageElement | ImageBitmap,
      to: HTMLCanvasElement,
      options?: PicaResizeOptions,
    ): Promise<HTMLCanvasElement>
  }
}
