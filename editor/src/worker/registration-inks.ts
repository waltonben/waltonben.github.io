import * as mupdf from "mupdf"
import { renderProcessPlates, renderSpotPlate } from "./coverage"
import type { SpotColorInfo } from "./messages"
import { preflightPdf } from "./preflight"

export const PROCESS_INKS = ["Cyan", "Magenta", "Yellow", "Black"]
const MAX_INK_SCAN_PIXELS = 5_000_000

export function collectRegistrationInks(document: mupdf.PDFDocument) {
  const preflight = preflightPdf("", document, () => {}, document.countPages())
  const process = new Set<string>()
  const spot = new Map<string, SpotColorInfo>()
  const candidates = preflight.spotColors.filter(({ status, role }) => status === "used" && role === "ink")

  for (let index = 0; index < preflight.totalPages; index += 1) {
    const page = document.loadPage(index)
    try {
      const [x0, y0, x1, y1] = page.getBounds("CropBox")
      const area = Math.max(1, (x1 - x0) * (y1 - y0))
      const scale = Math.min(1, Math.sqrt(MAX_INK_SCAN_PIXELS / area))
      const matrix = mupdf.Matrix.scale(scale, scale)
      const hasProcess = preflight.colorSpaces.some(({ type, name, pages }) =>
        pages.includes(index + 1) && (type === "CMYK" || type === "Gray" ||
          PROCESS_INKS.some((ink) => name.endsWith("," + ink + ")") || name.includes("," + ink + ","))),
      )
      if (hasProcess && process.size < PROCESS_INKS.length) {
        const raster = renderProcessPlates(page, matrix, { includeRegistration: false, includeRgb: false })
        try {
          const samples = raster.getPixels()
          const stride = raster.getStride()
          const width = raster.getWidth()
          const height = raster.getHeight()
          for (let channel = 0; channel < 4; channel += 1) {
            const name = PROCESS_INKS[channel]
            if (process.has(name)) continue
            for (let y = 0; y < height && !process.has(name); y += 1) {
              const limit = y * stride + width * 4
              for (let pixel = y * stride + channel; pixel < limit; pixel += 4) {
                if (samples[pixel] === 0) continue
                process.add(name)
                break
              }
            }
          }
        } finally {
          raster.destroy()
        }
      }
      for (const ink of candidates) {
        if (spot.has(ink.name) || !ink.pages.includes(index + 1)) continue
        const raster = renderSpotPlate(page, matrix, ink.name)
        try {
          if (raster.getPixels().some((tint) => tint !== 255)) spot.set(ink.name, ink)
        } finally {
          raster.destroy()
        }
      }
    } finally {
      page.destroy()
    }
  }
  return { process: PROCESS_INKS.filter((name) => process.has(name)), spots: [...spot.values()] }
}
