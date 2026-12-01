# Aplymac

Aplymac is a browser-based photo watermarking studio built with React, TypeScript, and Vite. Make it yours with a mobile-first workflow that takes a batch from photo selection through watermark design, placement, export, and completion.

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
- When the batch contains portrait, landscape, or square photos, those previews use matching photos instead of repeating the active photo.
- Four-segment step progress, touch-sized controls, animated selection and completion feedback, and reduced-motion support.
- Look controls for size, opacity, and rotation.
- Fog on/off, automatic or preset colors (dark, light, navy), custom color, strength, and spread.
- Shared watermark geometry keeps text/logo sizing and fog consistent between the live preview, mini previews, and exported canvas.
- A contrast/readability estimate based on the selected photo and watermark settings.
- JPG, PNG, and WebP export at original, 2×, or 4× dimensions. A single photo downloads as an image; a multi-photo batch downloads as a ZIP with duplicate filenames disambiguated. 2×/4× use local Pica resampling; they increase pixel dimensions but do not recover detail absent from the source.
- Browser file sharing when supported, with a clear fallback to saving the export.
- Starter kits (“Studio text” and “Logo corner”), locally saved kits, and recent-batch settings for reuse.
- Photo intake creates compressed thumbnails with at most three decodes at once. The original `File` is kept for full-quality export; it is not expanded into a base64 string.
- The placement step creates a bounded-size preview only for the active photo. Exports run one photo at a time, cap canvas dimensions, and retry a failed large render at a safer size.

## Local data and privacy

Photo files are processed in the browser. The app keeps the original files in memory only for the current batch and does not persist them: reloading or reopening the app requires selecting them again. Brand kits and recent-batch settings are stored in the browser's local storage on the current device. Recent batches retain their settings, export options, photo count, and a small preview—not the source photos or exported files. Choosing **Run again** therefore starts a new batch with those settings and asks for photos.

## Project layout

- `src/App.tsx` — routes and shared image provider.
- `src/pages/Home.tsx` — dashboard, photo selection, starter/saved kits, and recent batches.
- `src/pages/Editor.tsx` — watermark, placement, export, processing, and completion steps.
- `src/contexts/ImagesContext.tsx` — in-memory photo selection and image loading errors.
- `src/utils/imageLoader.ts` — bounded photo thumbnails and on-demand placement previews.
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

## Search indexing

The production build generates `robots.txt`, `sitemap.xml`, canonical/Open Graph URLs, and WebApplication structured data using Vercel's `VERCEL_PROJECT_PRODUCTION_URL`. For another host or local SEO verification, set `VITE_SITE_URL` to the public HTTPS origin before building. The sitemap currently lists the public home page; it does not include the interactive editor route.

## Current limitations

- There is no AI upscaling service or credits backend. The 2× and 4× options resize the canvas export locally; they are not AI enhancement. Low-resolution source photos may still look soft when enlarged, even when the exported pixel dimensions are higher. PNG avoids additional lossy compression but does not restore missing detail.
- Logo background removal estimates a smooth background from the image edges, removes matching pixels connected to the outside, and softens edge contamination. It is a local approximation, not a general-purpose background-removal model; complex or edge-touching artwork may need manual correction.
- The readability label is an estimate based on sampled contrast, not a guarantee of legibility across every part of a photo.
- Sharing depends on the browser's Web Share API and support for sharing files. Use **Save to gallery** when sharing is unavailable.
- The browser must retain completed export files until they are downloaded. Extremely large batches or 4× exports can still reach device/browser limits; the app reports individual failures and may lower a render to a safe size rather than risk a broken file.
