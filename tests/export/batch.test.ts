import { runBatchExport, summarizeItems, describeExportError, type ExportItem } from '../../src/utils/batchExport.ts'
import assert from 'node:assert/strict'

const mk = (n: number): ExportItem[] => Array.from({ length: n }, (_, i) => ({ id: `${i}`, label: `p${i}.jpg`, status: 'queued' }))
const apply = (items: ExportItem[]) => (i: number, patch: Partial<ExportItem>) => { items[i] = { ...items[i], ...patch } }
const ok = (i: number) => ({ fileName: `p${i}.jpg`, blob: new Blob(['x']), width: 1, height: 1, reducedFromRequest: false, liftedToHd: false, actualFormat: 'JPG' as const })

// 1. One bad photo does not stop the batch
{
  const items = mk(5); const progress: number[] = []
  const r = await runBatchExport({ items, indices: [0,1,2,3,4], signal: new AbortController().signal,
    processPhoto: async i => { if (i === 2) throw new RangeError('Array buffer allocation failed'); return ok(i) },
    onItem: apply(items), onProgress: f => progress.push(f) })
  const s = summarizeItems(items)
  assert.equal(r.cancelled, false); assert.equal(s.done.length, 4); assert.equal(s.failed.length, 1)
  assert.match(items[2].error!, /ran out of memory/); assert.equal(progress.at(-1), 5)
  console.log('1 one failure keeps going: ok')

  // 2. Retry processes only the failed one
  const calls: number[] = []
  await runBatchExport({ items, indices: [2], signal: new AbortController().signal,
    processPhoto: async i => { calls.push(i); return ok(i) }, onItem: apply(items), onProgress: () => {} })
  assert.deepEqual(calls, [2]); assert.equal(summarizeItems(items).done.length, 5); assert.equal(items[2].error, undefined)
  console.log('2 retry only reruns failed: ok')
}

// 3. Cancel mid-batch keeps finished work and leaves the rest queued
{
  const items = mk(6); const ac = new AbortController()
  const r = await runBatchExport({ items, indices: [0,1,2,3,4,5], signal: ac.signal,
    processPhoto: async i => { if (i === 2) ac.abort(); return ok(i) }, onItem: apply(items), onProgress: () => {} })
  const s = summarizeItems(items)
  assert.equal(r.cancelled, true); assert.equal(s.done.length, 3); assert.equal(s.remaining.length, 3); assert.equal(s.failed.length, 0)
  console.log('3 cancel keeps finished, leaves rest queued: ok')

  // 4. Resume finishes the remaining ones
  const r2 = await runBatchExport({ items, indices: s.remaining.map(it => items.indexOf(it)), signal: new AbortController().signal,
    processPhoto: async i => ok(i), onItem: apply(items), onProgress: () => {} })
  assert.equal(r2.cancelled, false); assert.equal(summarizeItems(items).done.length, 6)
  console.log('4 resume after cancel: ok')
}

// 5. Cancel after the very last photo is not reported as cancelled
{
  const items = mk(2); const ac = new AbortController()
  const r = await runBatchExport({ items, indices: [0,1], signal: ac.signal,
    processPhoto: async i => { if (i === 1) ac.abort(); return ok(i) }, onItem: apply(items), onProgress: () => {} })
  assert.equal(r.cancelled, false); assert.equal(summarizeItems(items).done.length, 2)
  console.log('5 cancel on last photo = not cancelled: ok')
}
assert.equal(describeExportError(new Error('weird internal stack ' + 'x'.repeat(300))), 'This photo could not be processed.')
console.log('6 long internal errors are hidden: ok')
