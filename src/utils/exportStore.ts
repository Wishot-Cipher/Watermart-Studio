/**
 * Keeps finished photos out of memory.
 *
 * Browsers that allow it (Chrome, Edge, Firefox, Android) give every site a private
 * folder on disk. Each finished photo is written there and only a small
 * pointer to it is kept, so 100+ photos do not pile up in RAM. Where that is not
 * possible (for example iPhone Safari) the photo simply stays in memory and the
 * batch pauses at a safe size instead (see memoryBudget.ts).
 *
 * The files are private to this site, are not visible in the person's gallery and
 * are removed when the batch is finished with.
 */

const ROOT_FOLDER = 'watermart-exports'
const MAX_FAILURES = 2

export interface StoredFile {
  /** A disk-backed file when `onDisk` is true, otherwise the same in-memory blob that was passed in. */
  blob: Blob
  onDisk: boolean
  key?: string
}

export interface ExportStore {
  keep(name: string, blob: Blob): Promise<StoredFile>
  remove(key: string): Promise<void>
  dispose(): Promise<void>
}

async function openRoot(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.storage?.getDirectory !== 'function') return null
    const origin = await navigator.storage.getDirectory()
    return await origin.getDirectoryHandle(ROOT_FOLDER, { create: true })
  } catch {
    return null
  }
}

const STALE_AFTER_MS = 60 * 60 * 1000

/**
 * Removes leftovers from batches that were never cleaned up, such as a tab closed mid-export.
 * Only batches over an hour old are removed, so a second open tab is never disturbed.
 */
export async function removeStaleExports(keepBatch?: string) {
  try {
    const root = await openRoot()
    if (!root) return
    const stale: string[] = []
    const listable = root as unknown as { keys(): AsyncIterable<string> }
    for await (const name of listable.keys()) {
      if (name === keepBatch) continue
      const startedAt = parseInt(name.split('-')[1] ?? '', 36)
      if (Number.isFinite(startedAt) && Date.now() - startedAt < STALE_AFTER_MS) continue
      stale.push(name)
    }
    for (const name of stale) await root.removeEntry(name, { recursive: true })
  } catch (error) {
    console.warn('Could not clear old export files.', error)
  }
}

export function createExportStore(): ExportStore {
  const batchId = `batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  let folder: Promise<FileSystemDirectoryHandle | null> | null = null
  let failures = 0
  let counter = 0

  const openFolder = () => {
    folder ??= (async () => {
      const root = await openRoot()
      if (!root) return null
      try {
        return await root.getDirectoryHandle(batchId, { create: true })
      } catch {
        return null
      }
    })()
    return folder
  }

  const keepInMemory = (blob: Blob): StoredFile => ({ blob, onDisk: false })

  return {
    async keep(name, blob) {
      if (failures >= MAX_FAILURES) return keepInMemory(blob)

      try {
        const directory = await openFolder()
        if (!directory) {
          failures = MAX_FAILURES
          return keepInMemory(blob)
        }

        const key = `${counter}.bin`
        counter += 1
        const handle = await directory.getFileHandle(key, { create: true })
        if (typeof handle.createWritable !== 'function') {
          // Safari cannot write these files from the page. Nothing to retry.
          failures = MAX_FAILURES
          return keepInMemory(blob)
        }

        const writable = await handle.createWritable()
        try {
          await writable.write(blob)
          await writable.close()
        } catch (writeError) {
          await writable.abort().catch(() => undefined)
          throw writeError
        }

        const file = await handle.getFile()
        if (file.size !== blob.size) throw new Error('The saved copy of a photo has the wrong size.')

        failures = 0
        // Wrapping the disk file in a File gives it back its name and type without reading it into memory.
        return { blob: new File([file], name, { type: blob.type }), onDisk: true, key }
      } catch (error) {
        // Most often the device is out of storage. Keep this photo in memory; the batch pauses if that adds up.
        failures += 1
        console.warn('Could not move a finished photo to disk, keeping it in memory.', error)
        return keepInMemory(blob)
      }
    },

    async remove(key) {
      try {
        const directory = await openFolder()
        await directory?.removeEntry(key)
      } catch {
        // Already gone. Nothing to do.
      }
    },

    async dispose() {
      try {
        const root = await openRoot()
        await root?.removeEntry(batchId, { recursive: true })
      } catch {
        // Already gone. Nothing to do.
      }
    },
  }
}
