import assert from 'node:assert/strict'
import { formatBytes } from '../../src/utils/formatBytes.ts'

assert.equal(formatBytes(0), '0 KB')
assert.equal(formatBytes(-5), '0 KB')
assert.equal(formatBytes(NaN), '0 KB')
assert.equal(formatBytes(100), '1 KB')
assert.equal(formatBytes(512 * 1024), '512 KB')
assert.equal(formatBytes(1.5 * 1024 * 1024), '1.5 MB')
assert.equal(formatBytes(36.2 * 1024 * 1024), '36 MB')
assert.equal(formatBytes(2.5 * 1024 ** 3), '2.5 GB')
console.log('formatBytes tests: all ok')
