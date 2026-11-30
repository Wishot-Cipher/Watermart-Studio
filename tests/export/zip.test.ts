import { writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { buildStoredZip, planArchives } from '../../src/utils/zipWriter.ts'

const sizes = [0, 1, 1000, 4 * 1024 * 1024, 4 * 1024 * 1024 + 7, 9 * 1024 * 1024 + 123]
const names = ['empty.jpg', 'one.png', 'photo-1.jpg', 'exact-chunk.jpg', 'chunk-plus.webp', 'ünï-фото-写真.jpg']
const entries = sizes.map((size, i) => ({ name: names[i], blob: new Blob([randomBytes(size)]) }))

const hashes: Record<string, string> = {}
for (const e of entries) hashes[e.name] = createHash('sha256').update(Buffer.from(await e.blob.arrayBuffer())).digest('hex')

let progress = 0
const zip = await buildStoredZip(entries, { onProgress: done => { progress = done } })
writeFileSync('/tmp/out.zip', Buffer.from(await zip.arrayBuffer()))
writeFileSync('/tmp/hashes.json', JSON.stringify(hashes))
console.log('zip bytes', zip.size, 'progress', progress)

const groups = planArchives(entries, 5 * 1024 * 1024, 3)
console.log('plan sizes', groups.map(g => g.length), 'total', groups.flat().length)

const ac = new AbortController(); ac.abort()
try { await buildStoredZip(entries, { signal: ac.signal }); console.log('ABORT NOT HONOURED') } catch (e) { console.log('abort ok:', (e as Error).name) }
