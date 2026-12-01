import assert from 'node:assert/strict'
import { runBatchExport, type ExportItem } from '../../src/utils/batchExport.ts'
import { bytesInMemory, getMemoryBudget, MEMORY_BUDGET_BYTES } from '../../src/utils/memoryBudget.ts'
import { getUnsharpSettings } from '../../src/utils/clarity.ts'
import { maxSafeScale, MAX_CANVAS_AREA_MOBILE, planExport } from '../../src/utils/exportPlan.ts'

const mk = (n: number): ExportItem[] => Array.from({ length: n }, (_, i) => ({ id: `${i}`, label: `p${i}.jpg`, status: 'queued' }))
const apply = (items: ExportItem[]) => (i: number, patch: Partial<ExportItem>) => { items[i] = { ...items[i], ...patch } }
const ok = (i: number, onDisk = false) => ({ fileName: `p${i}.jpg`, blob: new Blob([new Uint8Array(100)]), width: 1, height: 1, reducedFromRequest: false, liftedToHd: false, actualFormat: 'JPG' as const, onDisk })

// 1. Pauses when the budget is reached, keeps finished work, and resumes the rest
{
  const items = mk(10)
  const r = await runBatchExport({ items, indices: [0,1,2,3,4,5,6,7,8,9], signal: new AbortController().signal,
    processPhoto: async i => ok(i), onItem: apply(items), onProgress: () => {},
    shouldPause: () => bytesInMemory(items) >= 400 })
  assert.equal(r.paused, true); assert.equal(r.cancelled, false)
  assert.equal(items.filter(i => i.status === 'done').length, 4)
  assert.equal(items.filter(i => i.status === 'queued').length, 6)
  console.log('1 pauses at budget: ok')
}

// 2. Never pauses after the last photo
{
  const items = mk(3)
  const r = await runBatchExport({ items, indices: [0,1,2], signal: new AbortController().signal,
    processPhoto: async i => ok(i), onItem: apply(items), onProgress: () => {}, shouldPause: () => true })
  assert.equal(r.paused, true); assert.equal(items.filter(i => i.status === 'done').length, 1)
  const items2 = mk(1)
  const r2 = await runBatchExport({ items: items2, indices: [0], signal: new AbortController().signal,
    processPhoto: async i => ok(i), onItem: apply(items2), onProgress: () => {}, shouldPause: () => true })
  assert.equal(r2.paused, false)
  console.log('2 no pause on last photo: ok')
}

// 3. Disk-backed photos do not count, released ones neither
{
  const items = mk(4)
  items.forEach((_, i) => { items[i] = { ...items[i], status: 'done', blob: new Blob([new Uint8Array(100)]), onDisk: i < 2 } })
  items[3] = { ...items[3], blob: undefined, saved: true }
  assert.equal(bytesInMemory(items), 100)
  console.log('3 memory counting: ok')
}

// 4. Budgets are ordered iOS < mobile < desktop
assert.ok(getMemoryBudget(true, true) < getMemoryBudget(false, true))
assert.ok(getMemoryBudget(false, true) < getMemoryBudget(false, false))
assert.equal(getMemoryBudget(false, false), MEMORY_BUDGET_BYTES.desktop)
console.log('4 budgets: ok')

// 5. Mobile canvas cap fits 2x of a 12 MP photo but not 4x
assert.ok(4000 * 3000 * 4 <= MAX_CANVAS_AREA_MOBILE)
assert.equal(maxSafeScale(4000, 3000, false, true) >= 2, true)
assert.ok(maxSafeScale(4000, 3000, false, true) < 4)
assert.equal(planExport(1000, 800, 2, false, true).scale, 2)
console.log('5 mobile cap: ok')

// 6. Sharpening: none at 1x, wider and stronger as scale grows
assert.equal(getUnsharpSettings(1).amount, 0)
assert.ok(getUnsharpSettings(4).radius >= getUnsharpSettings(2).radius)
assert.ok(getUnsharpSettings(4).amount >= getUnsharpSettings(2).amount)
console.log('6 sharpening: ok')
console.log('memory tests: all ok')
