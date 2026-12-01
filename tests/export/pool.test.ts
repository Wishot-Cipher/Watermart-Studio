import assert from 'node:assert/strict'
import { runBatchExport, summarizeItems, describeExportError, type ExportItem } from '../../src/utils/batchExport.ts'
import { createPixelGate, getPixelCapacity, pickConcurrency } from '../../src/utils/exportPool.ts'

const mk = (n: number): ExportItem[] => Array.from({ length: n }, (_, i) => ({ id: `${i}`, label: `p${i}.jpg`, status: 'queued' }))
const apply = (items: ExportItem[]) => (i: number, patch: Partial<ExportItem>) => { items[i] = { ...items[i], ...patch } }
const ok = (i: number) => ({ fileName: `p${i}.jpg`, blob: new Blob(['x']), width: 1, height: 1, reducedFromRequest: false, liftedToHd: false, actualFormat: 'JPG' as const })
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

// 1. Runs side by side, never more than `concurrency`, and finishes everything
{
  const items = mk(12); let live = 0; let peak = 0
  const r = await runBatchExport({ items, indices: items.map((_, i) => i), signal: new AbortController().signal, concurrency: 3,
    processPhoto: async i => { live++; peak = Math.max(peak, live); await sleep(10 + (i % 3) * 5); live--; return ok(i) },
    onItem: apply(items), onProgress: () => {} })
  assert.equal(peak, 3); assert.equal(r.cancelled, false); assert.equal(r.paused, false)
  assert.equal(summarizeItems(items).done.length, 12)
  items.forEach((it, i) => assert.equal(it.fileName, `p${i}.jpg`)) // results land on the right photo
  console.log('1 parallel, capped, correct slots: ok')
}

// 2. Default is still one at a time
{
  const items = mk(4); let live = 0; let peak = 0
  await runBatchExport({ items, indices: [0, 1, 2, 3], signal: new AbortController().signal,
    processPhoto: async i => { live++; peak = Math.max(peak, live); await sleep(5); live--; return ok(i) },
    onItem: apply(items), onProgress: () => {} })
  assert.equal(peak, 1)
  console.log('2 default stays sequential: ok')
}

// 3. One failure does not stop the others
{
  const items = mk(6)
  await runBatchExport({ items, indices: [0, 1, 2, 3, 4, 5], signal: new AbortController().signal, concurrency: 3,
    processPhoto: async i => { await sleep(5); if (i === 2) throw new RangeError('Array buffer allocation failed'); return ok(i) },
    onItem: apply(items), onProgress: () => {} })
  const s = summarizeItems(items)
  assert.equal(s.done.length, 5); assert.equal(s.failed.length, 1); assert.match(items[2].error!, /ran out of memory/)
  console.log('3 failure isolated: ok')
}

// 4. Cancel: running photos finish and are kept, nothing new starts
{
  const items = mk(10); const ac = new AbortController(); let started = 0
  const r = await runBatchExport({ items, indices: items.map((_, i) => i), signal: ac.signal, concurrency: 3,
    processPhoto: async i => { started++; if (i === 3) ac.abort(); await sleep(15); return ok(i) },
    onItem: apply(items), onProgress: () => {} })
  const s = summarizeItems(items)
  assert.equal(r.cancelled, true)
  assert.ok(s.done.length >= 4 && s.done.length < 10, `done=${s.done.length}`)
  assert.equal(s.done.length, started) // everything that started was kept
  assert.equal(s.remaining.length, 10 - started)
  assert.ok(items.every(it => it.status !== 'working'))
  console.log('4 cancel keeps running photos, starts none: ok')
}

// 5. Pause: stops starting new photos, running ones finish, reported as paused
{
  const items = mk(10); let done = 0
  const r = await runBatchExport({ items, indices: items.map((_, i) => i), signal: new AbortController().signal, concurrency: 2,
    processPhoto: async i => { await sleep(10); done++; return ok(i) },
    onItem: apply(items), onProgress: () => {}, shouldPause: () => done >= 4 })
  const s = summarizeItems(items)
  assert.equal(r.paused, true); assert.equal(r.cancelled, false)
  assert.ok(s.done.length >= 4 && s.done.length <= 5, `done=${s.done.length}`)
  assert.ok(s.remaining.length > 0)
  console.log('5 pause stops cleanly: ok')
}

// 6. More runners than photos is fine, and an empty batch does not hang
{
  const items = mk(2)
  await runBatchExport({ items, indices: [0, 1], signal: new AbortController().signal, concurrency: 8,
    processPhoto: async i => ok(i), onItem: apply(items), onProgress: () => {} })
  assert.equal(summarizeItems(items).done.length, 2)
  const r = await runBatchExport({ items: [], indices: [], signal: new AbortController().signal, concurrency: 3,
    processPhoto: async () => { throw new Error('never') }, onItem: () => {}, onProgress: () => {} })
  assert.deepEqual(r, { cancelled: false, paused: false })
  console.log('6 edge sizes: ok')
}

// 7. Our own longer failure messages are shown, internal noise is still hidden
{
  const ours = 'This 8160×6120 photo could not be drawn cleanly on this device, even shrunk to 1920×1440. Close other tabs and retry.'
  assert.equal(describeExportError(new Error(ours)), ours)
  assert.equal(describeExportError(new Error('weird internal stack ' + 'x'.repeat(300))), 'This photo could not be processed.')
  console.log('7 error text: ok')
}

// 8. Pixel gate: respects the budget, never starves a huge photo, always releases
{
  const gate = createPixelGate(100)
  let peakWeight = 0; let inUse = 0
  const job = (w: number) => gate.run(w, async () => { inUse += w; peakWeight = Math.max(peakWeight, inUse); await sleep(10); inUse -= w })
  await Promise.all([job(40), job(40), job(40), job(40), job(40)])
  assert.ok(peakWeight <= 100, `peak=${peakWeight}`); assert.ok(peakWeight >= 80)

  // bigger than the whole budget: still runs, and alone
  let overlap = false; let hugeRunning = false
  await Promise.all([
    gate.run(500, async () => { hugeRunning = true; await sleep(15); hugeRunning = false }),
    sleep(2).then(() => gate.run(10, async () => { if (hugeRunning) overlap = true })),
  ])
  assert.equal(overlap, false)

  // a throwing task gives its room back
  await assert.rejects(gate.run(100, async () => { throw new Error('boom') }))
  let ran = false
  await gate.run(100, async () => { ran = true })
  assert.ok(ran)

  // first come, first served: a waiting big job is not overtaken forever
  const order: string[] = []
  const g2 = createPixelGate(100)
  const first = g2.run(60, async () => { order.push('a'); await sleep(20) })
  const big = g2.run(90, async () => { order.push('big') })
  const small = g2.run(10, async () => { order.push('small') })
  await Promise.all([first, big, small])
  assert.deepEqual(order, ['a', 'big', 'small'])
  console.log('8 pixel gate: ok')
}

// 9. Concurrency picks
assert.equal(pickConcurrency(true, true, 8), 1)
assert.equal(pickConcurrency(false, true, 4), 1)
assert.equal(pickConcurrency(false, true, 8), 2)
assert.equal(pickConcurrency(false, false, 2), 1)
assert.equal(pickConcurrency(false, false, 4), 2)
assert.equal(pickConcurrency(false, false, 16), 3)
assert.equal(pickConcurrency(false, false, 0), 2) // unknown core count falls back to 4
assert.ok(getPixelCapacity(true, true) < getPixelCapacity(false, true) && getPixelCapacity(false, true) < getPixelCapacity(false, false))
console.log('9 device picks: ok')
