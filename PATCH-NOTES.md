# Patch: crash-proof export, per-photo retry, cancel, HD floor

Branch it as `step2-crashproof-export`, based on `step1-logo-size-and-quality`.
Copy the `src/` folder over your repo (it keeps the same paths), then run the app.

## Replaced files (3)
- src/pages/Editor.tsx
- src/utils/watermarkRenderer.ts
- src/utils/exportFiles.ts   (createFileName still works; adds createExportFileName)

## New files (9)
- src/utils/zipWriter.ts         streaming ZIP, no compression, 4 MB chunks
- src/utils/batchExport.ts       one-photo-at-a-time runner: failure isolation, cancel, resume
- src/utils/exportPlan.ts        HD floor + per-device canvas limits
- src/utils/exportPhoto.ts       exports one photo, reads from the File, safe-size retry
- src/components/flow/ExportProgress.tsx
- src/components/flow/ExportIssues.tsx
- src/styles/exportFlow.css
- tests/export/*.test.ts         run with: node tests/export/zip.test.ts  (Node 22.18+)

## Cleanup you can do after it works
- JSZip is no longer imported by Editor.tsx. If nothing else uses it, run `npm uninstall jszip`.
