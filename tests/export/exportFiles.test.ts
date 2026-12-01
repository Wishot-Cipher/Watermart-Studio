import assert from 'node:assert/strict'
import { createExportFileName } from '../../src/utils/exportFiles.ts'

assert.equal(
  createExportFileName('portrait.jpeg', 0, '4x', 'JPG'),
  'Aplymac-portrait-watermarked-4x.jpg',
)
assert.equal(
  createExportFileName(undefined, 2, '', 'PNG'),
  'Aplymac-photo-3-watermarked.png',
)

console.log('Aplymac export filenames: ok')
