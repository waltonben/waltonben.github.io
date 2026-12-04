import * as mupdf from "mupdf"
import { walkPdfObjects } from "./pdf-objects"
import { removeProcessPlate } from "./process-plate-export"

const CHANNELS = ["Cyan", "Magenta", "Yellow", "Black"]

export function hasNonzeroOverprint(document: mupdf.PDFDocument) {
  const trailer = document.getTrailer()
  let active = false
  try {
    walkPdfObjects(trailer, (object) => {
      if (active || !object.isDictionary()) return
      const mode = object.get("OPM")
      try {
        active = mode.isNumber() && mode.asNumber() === 1
      } finally {
        mode.destroy()
      }
    })
    return active
  } finally {
    trailer.destroy()
  }
}

// Rendering one process plate at a time lets overprinting zero-tint paints
// leave that plate's backdrop visible before the plates are composited.
export function renderProcessOverprint(
  bytes: ArrayBuffer,
  page: mupdf.Page,
  pageIndex: number,
  matrix: mupdf.Matrix,
  removed: string[],
) {
  const [x0, y0, x1, y1] = mupdf.Rect.transform(page.getBounds("CropBox"), matrix)
  const bounds: mupdf.Rect = [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)]
  const composite = new mupdf.Pixmap(mupdf.ColorSpace.DeviceCMYK, bounds, false)
  composite.clear(255)

  try {
    for (const [channel, name] of CHANNELS.entries()) {
      if (removed.includes(name)) continue
      const proof = new mupdf.PDFDocument(bytes)
      const trailer = proof.getTrailer()
      let platePage: mupdf.PDFPage | null = null
      let plate: mupdf.Pixmap | null = null
      try {
        for (let other = 0; other < CHANNELS.length; other += 1) {
          if (other !== channel && !removed.includes(CHANNELS[other])) removeProcessPlate(proof, trailer, other)
        }
        platePage = proof.loadPage(pageIndex)
        plate = platePage.toPixmap(matrix, mupdf.ColorSpace.DeviceCMYK, false, true)
        if (plate.getWidth() !== composite.getWidth() || plate.getHeight() !== composite.getHeight()) {
          throw new Error("The process proof geometry differs from the edited page.")
        }
        const source = plate.getPixels()
        const target = composite.getPixels()
        const sourceStride = plate.getStride()
        const targetStride = composite.getStride()
        const width = plate.getWidth()
        const height = plate.getHeight()
        for (let y = 0; y < height; y += 1) {
          let input = y * sourceStride + channel
          let output = y * targetStride + channel
          for (let x = 0; x < width; x += 1) {
            target[output] = source[input]
            input += 4
            output += 4
          }
        }
      } finally {
        plate?.destroy()
        platePage?.destroy()
        trailer.destroy()
        proof.destroy()
      }
    }
    return composite.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, false)
  } finally {
    composite.destroy()
  }
}
