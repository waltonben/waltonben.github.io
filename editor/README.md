# Harlequin Artwork Editor

This is the starting point for the Harlequin artwork editor, copied from the [Harlequin PDF Toolbox](../toolbox/source/). It uses React, TypeScript, Vite and MuPDF in a Web Worker.

The editor includes the Toolbox's PDF viewer, separations, vector measurement and prepress controls. PDFs are processed in the browser.

## Edit PDF paths

Open a PDF and turn on **Edit paths**. Click a supported vector path or choose it from the sidebar. Drag the selected path to move it, drag a corner handle to resize it, or switch to **Edit nodes** to adjust anchors and Bézier handles. Undo, Redo and Delete path apply to artwork edits across all pages. Use **Export PDF** to save a copy and reopen it to refresh the ink coverage and trim tools.

Path editing covers supported vectors in the page content stream. The editor preserves colour operators and the existing paint order when it changes geometry. Clipping masks, nested Form XObjects, images, text, layer editing and SVG, EPS and AI import are outside the current editing tools.

## Inherited PDF tools

### Milestone 1 — local rendering

- Drag-and-drop and file-picker PDF opening.
- Transfer of the source `ArrayBuffer` into a dedicated Web Worker.
- MuPDF WebAssembly rendering off the main thread, with previous/next controls and direct page-number entry for multi-page PDFs.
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

- Worker-side coverage analysis for the displayed page at 72 dpi.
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
- Page-coordinate geometry stays independent of render resolution and is extracted for the displayed page.
- `react-konva` interaction layer above the rendered PDF canvas.
- Screen-space spatial index for responsive node snapping on large cutter paths.
- Start/end coordinates, X/Y deltas, and absolute line length in millimetres.
- Measurement geometry remains aligned through fit, zoom, pan, and 90-degree rotation.
- Selectable named-separation target with clear/reset controls; CMYK process plates are excluded, while both technical and Pantone/spot inks can provide measurement geometry.

The current named-ink analysis covers vector paths, text, and image masks. Some shading and multichannel content limits separation editing. Complex overprints that mix process and spot inks can differ from a RIP’s proof.

### Fit trim and add crop marks

- On any page, choose a named vector separation under **Separations**, select **Fit trim to outline**, then click a cut outline. Closed outlines and connected segments within the same stroke are selectable. The bounds, including Bézier extrema, define a shared TrimBox placed at the same offsets from each page’s original visible edges. The selection survives switching off its separation.
- An edit to the page boxes saves only the MediaBox and TrimBox. By default the media extends 3 mm past the trim. **Add crop marks** places eight vector strokes outside the bleed area and extends the media to fit. Detected **Original crop marks** can be switched off independently.
- **Fix bleed** reveals existing off-page artwork and can widen page-sized rectangular clips, including artboard clips repeated across Illustrator groups, and directly placed page-sized forms. Inspect each page in the preview for any remaining gaps. Without a fitted outline, Fix bleed uses each page’s existing trim or visible page size.
- The solid trim and dashed 3 mm bleed guides are preview overlays.
- New marks are overprinted at full tint on the job’s retained process and spot inks with visible artwork. Technical inks are excluded. Jobs without a retained printing ink keep the 3 mm media margin.

### Convert RGB artwork to CMYK

In **Colour profile**, select **Convert RGB to CMYK**. The app retrieves and verifies the Coated FOGRA39 (ISO 12647-2:2004) ICC profile from Adobe Consulting Services’ public repository. It uses this fixed destination and records it as the output intent. The first conversion in a session requires access to GitHub’s raw content host. It converts supported RGB vectors, text and images while preserving existing process and named spot inks. Review the updated separation list before export. **Undo CMYK conversion** restores the original colour data. RGB gradients, some transparency and unsupported image encodings can block conversion.

## Export without a separation

Switch ink swatches off under **Separations** or untick crop marks under **Printer’s marks**. Use **Export PDF** to save the edited proof. **Solo** temporarily isolates an ink for inspection. Exit Solo to export your swatch settings.

Standalone spot and technical inks, including single-ink DeviceN colours, can be removed from supported artwork. Process export supports simple device-CMYK and gray vector/text artwork and unmasked lossless 8-bit CMYK images. If complex masks, shadings or colour spaces block a process removal, the app displays an approximate separation preview and explains why export is unavailable for that selection.

## Run locally

```sh
cd editor
npm ci
npm run dev
```

Open <http://localhost:5173/editor/> or use the address Vite prints if that port is busy.

Build and lint:

```sh
npm run build
npm run lint
```

## Licensing

The `mupdf` package is distributed under AGPL-3.0-or-later and commercial licensing terms. Confirm that the chosen license is compatible with the intended product before distribution.
