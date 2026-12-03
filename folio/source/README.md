# Folio

A Nuxt 4 PDF flipbook reader with animated page turns, an optional two-page spread, a thumbnail sidebar, full-text search, PDF bookmarks, zoom, fullscreen and download. The included **Contour** field guide is an original eight-page sample.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the local URL printed in the terminal. Use **Open PDF** or drop a PDF onto the reader. Local files are read in the browser. Drag inward from an outer page edge, use the arrow keys or swipe a page to turn it, Home or End to jump to the beginning or end, and Ctrl/Cmd+F to search. Search uses the PDF's text layer. Scanned images need an OCR text layer to produce matches.

## Publish updates

GitHub Pages serves the built viewer from `/folio/` on www.benwalton.co.uk. Run this from the `folio/source/` directory after editing the viewer.

```sh
npm ci
NUXT_APP_BASE_URL=/folio/ npm run generate
```

Copy the contents of `.output/public/` into the parent `folio/` directory. For a fresh build, replace the generated `_nuxt/` directory while keeping `source/`. Commit the updated source and generated files to the site repository. The deployed viewer loads the pinned PDF.js engine from jsDelivr.

## Open a published PDF

Copy a PDF into `public/` for same-origin hosting. Link to it with `?pdf=brochure.pdf` and optionally `&page=3`. You can use a URL-encoded HTTPS URL for an external PDF when its host allows cross-origin requests. To replace the bundled sample, update `public/contour.pdf` and the sample filename in `app/components/FlipbookReader.vue`.

## Project files

- `app/components/FlipbookReader.vue` holds the reader UI, navigation and page turns.
- `app/components/PdfCanvas.vue` renders visible pages and lazy thumbnails.
- `app/composables/usePdfDocument.js` loads the PDF engine, documents, searchable text and bookmarks.
- `app/assets/reader.css` contains the interface styles.
