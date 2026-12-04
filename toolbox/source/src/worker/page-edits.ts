import * as mupdf from "mupdf"
import { BLEED_POINTS, POINTS_PER_MM, type PageEdits, type PdfBox } from "./messages"
import { nameAt, walkPdfObjects } from "./pdf-objects"

const PROCESS_INKS = ["Cyan", "Magenta", "Yellow", "Black"]
const MARK_OFFSET_MM = 4
const MARK_LENGTH_MM = 4
const MARK_SHEET_MARGIN_MM = 1
const MARK_WIDTH_POINTS = 0.25

function outset([left, bottom, right, top]: PdfBox, amount: number): PdfBox {
  return [left - amount, bottom - amount, right + amount, top + amount]
}

function union(first: PdfBox, second: PdfBox): PdfBox {
  return [
    Math.min(first[0], second[0]),
    Math.min(first[1], second[1]),
    Math.max(first[2], second[2]),
    Math.max(first[3], second[3]),
  ]
}

function writeBox(document: mupdf.PDFDocument, page: mupdf.PDFObject, name: string, values: PdfBox) {
  const array = document.newArray()
  try {
    for (const value of values) array.push(value)
    page.put(name, array)
  } finally {
    array.destroy()
  }
}

function addSpotMarkColorSpace(
  document: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  trailer: mupdf.PDFObject,
  name: string,
) {
  const spotSpaces: mupdf.PDFObject[] = []
  walkPdfObjects(trailer, (object) => {
    if (spotSpaces.length || !object.isArray() ||
      nameAt(object, 0) !== "Separation" || nameAt(object, 1) !== name) return
    spotSpaces.push(object.resolve())
  })
  const spotSpace = spotSpaces[0]
  if (!spotSpace) return null

  const originalResources = page.getInheritable("Resources")
  const originalSpaces = originalResources.get("ColorSpace")
  const resources = document.newDictionary()
  const spaces = document.newDictionary()
  try {
    const copyEntries = (source: mupdf.PDFObject, target: mupdf.PDFObject, skip?: string) => {
      source.forEach((value, key) => {
        try {
          if (typeof key === "string" && key !== skip) target.put(key, value)
        } finally {
          value.destroy()
        }
      })
    }
    copyEntries(originalResources, resources, "ColorSpace")
    copyEntries(originalSpaces, spaces)
    let resourceName = "ToolboxMarkInk"
    for (let suffix = 1; ; suffix += 1) {
      const entry = spaces.get(resourceName)
      const available = entry.isNull()
      entry.destroy()
      if (available) break
      resourceName = "ToolboxMarkInk" + suffix
    }
    spaces.put(resourceName, spotSpace)
    resources.put("ColorSpace", spaces)
    page.put("Resources", resources)
    return "/" + resourceName + " CS 1 SCN"
  } finally {
    spaces.destroy()
    resources.destroy()
    originalSpaces.destroy()
    originalResources.destroy()
    spotSpace.destroy()
  }
}

function markPaint(
  document: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  trailer: mupdf.PDFObject,
  inks: string[],
) {
  for (const ink of inks) {
    const channel = PROCESS_INKS.indexOf(ink)
    if (channel >= 0) return PROCESS_INKS.map((_, index) => index === channel ? 1 : 0).join(" ") + " K"
    const spotPaint = addSpotMarkColorSpace(document, page, trailer, ink)
    if (spotPaint) return spotPaint
  }
  throw new Error("Crop marks need an available process ink or a named spot ink.")
}

function appendMarks(
  document: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  trailer: mupdf.PDFObject,
  [left, bottom, right, top]: PdfBox,
  unitsPerPoint: number,
  inks: string[],
) {
  const offset = MARK_OFFSET_MM * POINTS_PER_MM * unitsPerPoint
  const length = MARK_LENGTH_MM * POINTS_PER_MM * unitsPerPoint
  const coordinate = (value: number) => value.toFixed(6)
  const stroke = (x1: number, y1: number, x2: number, y2: number) =>
    coordinate(x1) + " " + coordinate(y1) + " m " + coordinate(x2) + " " + coordinate(y2) + " l"
  const commands = ["\nQ\nq", markPaint(document, page, trailer, inks),
    coordinate(MARK_WIDTH_POINTS * unitsPerPoint) + " w", "0 J", "[] 0 d"]
  for (const [x, horizontal] of [[left, -1], [right, 1]]) {
    for (const [y, vertical] of [[bottom, -1], [top, 1]]) {
      commands.push(stroke(x + horizontal * offset, y, x + horizontal * (offset + length), y))
      commands.push(stroke(x, y + vertical * offset, x, y + vertical * (offset + length)))
    }
  }
  commands.push("S", "Q\n")

  const contents = page.get("Contents")
  const streams = document.newArray()
  const start = document.addStream("q\n", {})
  const end = document.addStream(commands.join("\n"), {})
  try {
    streams.push(start)
    if (contents.isArray()) {
      contents.forEach((stream) => {
        try {
          streams.push(stream)
        } finally {
          stream.destroy()
        }
      })
    } else if (contents.isStream()) {
      streams.push(contents)
    }
    streams.push(end)
    page.put("Contents", streams)
  } finally {
    end.destroy()
    start.destroy()
    streams.destroy()
    contents.destroy()
  }
}

export function applyPageEdits(
  document: mupdf.PDFDocument,
  trailer: mupdf.PDFObject,
  edits: PageEdits,
  inks: string[],
) {
  const page = document.loadPage(0)
  const object = page.getObject()
  try {
    const transform = page.getTransform()
    const unitsPerPoint = 1 / Math.hypot(transform[0], transform[1])
    const toPdf = mupdf.Matrix.invert(transform)
    const existing = (name: "CropBox" | "MediaBox" | "TrimBox") =>
      mupdf.Rect.transform(page.getBounds(name), toPdf)
    const mediaBox = existing("MediaBox")
    const cropBox = existing("CropBox")
    const trim = edits.trim ?? existing("TrimBox")
    if (!trim.every(Number.isFinite) || trim[0] >= trim[2] || trim[1] >= trim[3] ||
      !Number.isFinite(unitsPerPoint) || unitsPerPoint <= 0) {
      throw new Error("The trim has invalid dimensions.")
    }
    const bleed = outset(trim, BLEED_POINTS * unitsPerPoint)
    const sheet = edits.cropMarks
      ? outset(trim, (MARK_OFFSET_MM + MARK_LENGTH_MM + MARK_SHEET_MARGIN_MM) * POINTS_PER_MM * unitsPerPoint)
      : bleed

    writeBox(document, object, "MediaBox", union(mediaBox, sheet))
    writeBox(document, object, "CropBox", union(cropBox, sheet))
    writeBox(document, object, "TrimBox", trim)
    writeBox(document, object, "BleedBox", bleed)
    if (edits.cropMarks) appendMarks(document, object, trailer, trim, unitsPerPoint, inks)
  } finally {
    object.destroy()
    page.destroy()
  }
}
