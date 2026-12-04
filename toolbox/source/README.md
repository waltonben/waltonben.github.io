# Pressproof

Pressproof is a local-first pre-press PDF workspace built with React, TypeScript, Web Workers, WebAssembly, and MuPDF.js.

The app is configured for the existing `/toolbox/` GitHub Pages subdirectory. Vite's local server and preview expose the same path.

## Implemented milestones

### Milestone 1 — local rendering

- Drag-and-drop and file-picker PDF upload.
- Transfer of the source `ArrayBuffer` into a dedicated Web Worker.
- MuPDF WebAssembly document loading and first-page rendering off the main thread.
- Transferable RGBA pixel buffers painted onto the bottom canvas.
- Responsive high-DPI rendering with stale-request protection and pixel limits.
- In-memory lifecycle only; replacing, closing, or refreshing discards the document.

### Milestone 2 — color preflight

- PDF/X declaration and OutputIntent inspection, including detection of declaration-only files with no document profile.
- Embedded object-profile discovery, including ICC description and version.
- Observed document classification as CMYK, RGB, Gray, Mixed, or Unknown.
- Color-space inventory from MuPDF's interpreted page drawing operations.
- Used named-separation discovery for vector, text, image-mask, and transparency operations.
- Declared-but-unused ink discovery from PDF/X MixingHints metadata.
- Process and technical/spot separation display.
- Warnings for RGB-only process artwork and named separations with RGB alternate color spaces.
- Click-to-sample rendered CMYK or RGB channel values and physical page coordinates.

### Milestone 3 — ink coverage and separation preview

- Worker-side page-one coverage analysis at 72 dpi.
- Mean tint percentage for every CMYK, spot, and technical separation.
- Equivalent 100% solid-ink area in square millimetres.
- Coverage values shown alongside the existing process-first separation list.
- Deterministic cleanup of MuPDF callback objects so analysis cannot invalidate the active document.
- Per-separation visibility controls for process, spot, and technical inks.
- One-click Solo isolation and Show all reset controls.
- Worker-side process/spot plate caching at the current render scale for responsive repeated toggles.
- Clear filtered-proof state with composite pixel sampling paused until all inks are restored.
- Solo inspection and an edited preview tied to the PDF export settings.
- MediaBox, TrimBox, and BleedBox reporting, including per-edge bleed measurements in millimetres.

### Milestone 4 — vector measurement

- Worker-side extraction of move, line, and Bézier endpoint nodes from used technical separations.
- Page-coordinate geometry stays independent of render resolution and is extracted once per document.
- `react-konva` interaction layer above the rendered PDF canvas.
- Screen-space spatial index for responsive node snapping on large cutter paths.
- Start/end coordinates, X/Y deltas, and absolute line length in millimetres.
- Measurement geometry remains aligned through fit, zoom, pan, and 90-degree rotation.
- Selectable named-separation target with clear/reset controls; CMYK process plates are excluded, while both technical and Pantone/spot inks can provide measurement geometry.

The current named-ink analysis covers vector paths, text, and image masks. Some shading and multichannel content limits separation editing. Complex overprints that mix process and spot inks can differ from a RIP’s proof.

### Fit trim and add crop marks

- On page 1, choose a named vector separation under **Separations**, select **Fit trim to outline**, then click a closed cut outline. The proposed TrimBox uses the path bounds, including Bézier extrema, and the BleedBox extends 3 mm around it.
- The solid trim and dashed bleed guides are preview overlays. **Add crop marks** places eight vector strokes outside the bleed area in the exported PDF. **Original crop marks**, when detected, can be switched off independently.
- The outline selection survives switching off its separation. Other pages retain their page boxes and do not receive generated marks. The original page areas are kept and expanded if the bleed or marks need more room.
- The BleedBox describes the extent of existing artwork. The Toolbox cannot extend missing bleed artwork.

## Export without a separation

Switch ink swatches off under **Separations** or untick crop marks under **Printer’s marks**. Use **Export PDF** to save the edited proof. **Solo** temporarily isolates an ink for inspection. Exit Solo to export your swatch settings.

Standalone spot and technical inks, including single-ink DeviceN colours, can be removed from supported artwork. Process export supports simple device-CMYK and gray vector/text artwork and unmasked lossless 8-bit CMYK images. Multichannel spot colours, inline images, and certain masks, blending, and colour spaces can block export. The app retains the original PDF and reports why a copy could not be created.

## Run locally

```sh
npm install --cache ./work/npm-cache
npm run dev
```

Build and lint:

```sh
npm run build
npm run lint
```

## Licensing

The `mupdf` package is distributed under AGPL-3.0-or-later and commercial licensing terms. Confirm that the chosen license is compatible with the intended product before distribution.
