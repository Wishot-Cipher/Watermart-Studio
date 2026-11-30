# Watermart Studio

Watermart Studio is a browser-based photo watermarking app built with React, TypeScript, and Vite. Its mobile-first workflow takes a batch from photo selection through watermark design, placement, export, and completion.

## Workflow

1. **Start a batch** from the dashboard, or choose a starter/saved brand kit or recent batch. Choosing a kit first opens photo selection; use **Add photos** to pick files. **Start** opens the file picker immediately, and photos can also be dropped onto the dashboard.
2. **Select photos** to include in the batch. More photos can be added before continuing.
3. **Choose a watermark**: enter text and select a color, or upload a logo. Logo files can optionally have a flat background removed.
4. **Position and style it** on the preview. Drag the mark, use the 3×3 placement grid or fine/coarse nudges, then adjust size, opacity, rotation, and fog.
5. **Export** at original, 2×, or 4× dimensions in JPG, PNG, or WebP. The app prepares files in the browser and shows a completion screen with share, download, and save-as-brand-kit actions.

## Features

- Batch photo selection with select-all/none, per-photo selection, and add-more controls.
- Text and logo watermarks, with White, Black, and Lime text colors.
- Placement guides, pointer dragging, nine snap positions, and fine (1%) or coarse (5%) nudges.
- While dragging, a 3× loupe and portrait, landscape, and square previews help check placement. Dragging snaps to the 12%, 50%, and 88% guides; keyboard arrows also move the mark.
- Four-segment step progress, touch-sized controls, animated selection and completion feedback, and reduced-motion support.
- Look controls for size, opacity, and rotation.
- Fog on/off, automatic or preset colors (dark, light, navy), custom color, strength, and spread.
- Shared watermark geometry keeps text/logo sizing and fog consistent between the live preview, mini previews, and exported canvas.
- A contrast/readability estimate based on the selected photo and watermark settings.
- JPG, PNG, and WebP export at original, 2×, or 4× dimensions. A single photo downloads as an image; a multi-photo batch downloads as a ZIP with duplicate filenames disambiguated.
- Browser file sharing when supported, with a clear fallback to saving the export.
- Starter kits (“Studio text” and “Logo corner”), locally saved kits, and recent-batch settings for reuse.

## Local data and privacy

Photo files are read and processed in the browser. The app does not persist the original photo files: reloading or reopening the app requires selecting them again. Brand kits and recent-batch settings are stored in the browser's local storage on the current device. Recent batches retain their settings, export options, photo count, and a small preview—not the source photos or exported files. Choosing **Run again** therefore starts a new batch with those settings and asks for photos.

## Project layout

- `src/App.tsx` — routes and shared image provider.
- `src/pages/Home.tsx` — dashboard, photo selection, starter/saved kits, and recent batches.
- `src/pages/Editor.tsx` — watermark, placement, export, processing, and completion steps.
- `src/contexts/ImagesContext.tsx` — in-memory photo selection and image loading errors.
- `src/utils/watermarkKits.ts` — starter-kit definitions and local storage for kits/recent batches.
- `src/utils/watermarkPresets.ts` — watermark preset configuration.
- `src/utils/watermarkGeometry.ts` and `src/utils/watermarkRenderer.ts` — shared watermark sizing, fog, placement, and canvas rendering.
- `src/utils/exportFiles.ts` — export filenames and unique ZIP entry names.
- `src/components/flow/` — shared progress, switch, and placement preview components.
- `src/App.css` and `src/index.css` — application and responsive workflow styling.

## Local development

Requirements: Node.js and npm.

```powershell
npm install
npm run dev
```

The Vite server prints its local URL when it starts.

## Validation and production build

```powershell
npm run lint
npm run build
npm run preview
```

`npm run build` runs the TypeScript project build before creating the Vite production bundle. Keep `noEmit` enabled in `tsconfig.json`: Vite handles bundling, and emitting JavaScript beside TypeScript source files can cause the dev server to resolve duplicate modules.

## Current limitations

- There is no AI upscaling service or credits backend. The 2× and 4× options resize the canvas export locally; they are not AI enhancement.
- Logo background removal is a local flat-color approximation based on the image's corner pixels, not a general-purpose background-removal model.
- The readability label is an estimate based on sampled contrast, not a guarantee of legibility across every part of a photo.
- Sharing depends on the browser's Web Share API and support for sharing files. Use **Save to gallery** when sharing is unavailable.
- Large source images or 4× exports may exceed browser canvas or memory limits; failed exports are reported in the interface.
