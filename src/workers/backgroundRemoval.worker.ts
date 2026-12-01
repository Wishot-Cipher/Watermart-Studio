/**
 * Runs logo background removal away from the page, so tapping the switch never
 * freezes scrolling, dragging or the progress bar. The maths lives in
 * backgroundRemoval.ts and is shared with the tests.
 */
import { removeBackground } from '../utils/backgroundRemoval'

interface RemovalRequest {
  id: number
  width: number
  height: number
  buffer: ArrayBuffer
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RemovalRequest>) => void) | null
  postMessage(message: unknown, transfer: Transferable[]): void
}

scope.onmessage = event => {
  const { id, width, height, buffer } = event.data
  try {
    const report = removeBackground(new Uint8ClampedArray(buffer), width, height)
    scope.postMessage({ id, ok: true, report, buffer }, [buffer])
  } catch (error) {
    scope.postMessage({
      id,
      ok: false,
      message: error instanceof Error ? error.message : 'Background removal failed.',
    }, [])
  }
}
