import * as mupdf from "mupdf"
import { BLEED_POINTS, POINTS_PER_MM, type PageEdits, type PdfBox } from "./messages"
import { recoverPageBleed } from "./bleed-recovery"
import { TOOLBOX_MARKS_KEY } from "./crop-marks"
import { copyDictionaryEntries, nameAt, walkPdfObjects } from "./pdf-objects"
import { collectRegistrationInks, PROCESS_INKS } from "./registration-inks"

const MARK_OFFSET_MM = 4
const MARK_LENGTH_MM = 4
const MARK_WIDTH_POINTS = 0.25

function outset([left, bottom, right, top]: PdfBox, amount: number): PdfBox {
  return [left - amount, bottom - amount, right + amount, top + amount]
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

type RegistrationInks = ReturnType<typeof collectRegistrationInks>

function availableName(dictionary: mupdf.PDFObject, prefix: string) {
  let suffix = 0
  while (true) {
    const name = prefix + (suffix || "")
    const existing = dictionary.get(name)
    const available = existing.isNull()
    existing.destroy()
    if (available) return name
    suffix += 1
  }
}

function markPaint(
  document: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  trailer: mupdf.PDFObject,
  inks: RegistrationInks,
) {
  const original = page.getInheritable("Resources")
  const originalSpaces = original.isDictionary() ? original.get("ColorSpace") : document.newNull()
  const originalStates = original.isDictionary() ? original.get("ExtGState") : document.newNull()
  const resources = document.newDictionary()
  const spaces = document.newDictionary()
  const states = document.newDictionary()
  const namedSpaces = new Map<string, mupdf.PDFObject>()
  const requested = new Set(inks.spots.map(({ name }) => name))
  try {
    copyDictionaryEntries(original, resources, ["ColorSpace", "ExtGState"])
    copyDictionaryEntries(originalSpaces, spaces)
    copyDictionaryEntries(originalStates, states)
    if (requested.size > 0) {
      walkPdfObjects(trailer, (object) => {
        if (!object.isArray() || nameAt(object, 0) !== "Separation") return
        const name = nameAt(object, 1)
        if (requested.has(name) && !namedSpaces.has(name)) namedSpaces.set(name, object.resolve())
      })
    }
    const overprint = availableName(states, "ToolboxMarkOverprint")
    states.put(overprint, { OP: true, OPM: 1 })
    const paint: string[] = []
    if (inks.process.length) {
      paint.push(PROCESS_INKS.map((name) => inks.process.includes(name) ? 1 : 0).join(" ") + " K")
    }
    for (const { name, previewColor } of inks.spots) {
      const key = availableName(spaces, "ToolboxMarkInk")
      const existing = namedSpaces.get(name)
      if (existing) {
        spaces.put(key, existing)
      } else {
        // A colorant embedded only in DeviceN can still be addressed by name.
        const rgb = (previewColor ?? "#444444").slice(1).match(/.{2}/g)!
          .map((value) => Number.parseInt(value, 16) / 255)
        spaces.put(key, ["Separation", name, "DeviceRGB",
          { FunctionType: 2, Domain: [0, 1], C0: [1, 1, 1], C1: rgb, N: 1 }])
      }
      paint.push("/" + key + " CS 1 SCN")
    }
    resources.put("ColorSpace", spaces)
    resources.put("ExtGState", states)
    page.put("Resources", resources)
    return { overprint, paint }
  } finally {
    for (const space of namedSpaces.values()) space.destroy()
    states.destroy()
    spaces.destroy()
    resources.destroy()
    originalStates.destroy()
    originalSpaces.destroy()
    original.destroy()
  }
}

function appendMarks(
  document: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  trailer: mupdf.PDFObject,
  [left, bottom, right, top]: PdfBox,
  unitsPerPoint: number,
  inks: RegistrationInks,
) {
  const offset = MARK_OFFSET_MM * POINTS_PER_MM * unitsPerPoint
  const length = MARK_LENGTH_MM * POINTS_PER_MM * unitsPerPoint
  const coordinate = (value: number) => value.toFixed(6)
  const stroke = (x1: number, y1: number, x2: number, y2: number) =>
    coordinate(x1) + " " + coordinate(y1) + " m " + coordinate(x2) + " " + coordinate(y2) + " l"
  const { overprint, paint } = markPaint(document, page, trailer, inks)
  const commands = ["\nQ\nq", "/" + overprint + " gs",
    coordinate(MARK_WIDTH_POINTS * unitsPerPoint) + " w", "0 J", "[] 0 d"]
  const segments: string[] = []
  for (const [x, horizontal] of [[left, -1], [right, 1]]) {
    for (const [y, vertical] of [[bottom, -1], [top, 1]]) {
      segments.push(stroke(x + horizontal * offset, y, x + horizontal * (offset + length), y))
      segments.push(stroke(x, y + vertical * offset, x, y + vertical * (offset + length)))
    }
  }
  for (const color of paint) commands.push(color, ...segments, "S")
  commands.push("Q\n")

  const contents = page.get("Contents")
  const streams = document.newArray()
  const start = document.addStream("q\n", {})
  const end = document.addStream(commands.join("\n"), { [TOOLBOX_MARKS_KEY]: true })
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

function trimTemplate(document: mupdf.PDFDocument, selection: NonNullable<PageEdits["trim"]>): PdfBox {
  const page = document.loadPage(selection.pageIndex)
  try {
    const crop = page.getBounds("CropBox")
    const placed = mupdf.Rect.transform(selection.bounds, page.getTransform())
    return [placed[0] - crop[0], placed[1] - crop[1], placed[2] - crop[0], placed[3] - crop[1]]
  } finally {
    page.destroy()
  }
}

function removeInheritedCropBoxes(trailer: mupdf.PDFObject) {
  const pages = trailer.get("Root", "Pages")
  const stack = [pages]
  const seen = new Set<number>()
  try {
    while (stack.length) {
      const node = stack.pop()!
      try {
        if (node.isIndirect()) {
          const id = node.asIndirect()
          if (seen.has(id)) continue
          seen.add(id)
        }
        if (nameAt(node, "Type") !== "Pages") continue
        node.delete("CropBox")
        const kids = node.get("Kids")
        try {
          kids.forEach((child) => stack.push(child))
        } finally {
          kids.destroy()
        }
      } finally {
        node.destroy()
      }
    }
  } finally {
    for (const node of stack) node.destroy()
  }
}

export function applyPageEdits(
  document: mupdf.PDFDocument,
  trailer: mupdf.PDFObject,
  edits: PageEdits,
) {
  const template = edits.trim && trimTemplate(document, edits.trim)
  const pages = document.countPages()
  const pageTrims: { trim: PdfBox; unitsPerPoint: number }[] = []
  for (let index = 0; index < pages; index += 1) {
    const page = document.loadPage(index)
    const object = page.getObject()
    try {
      const transform = page.getTransform()
      const unitsPerPoint = 1 / Math.hypot(transform[0], transform[1])
      const toPdf = mupdf.Matrix.invert(transform)
      const originalCrop = page.getBounds("CropBox")
      const originalTrim = page.getBounds("TrimBox")
      const [x, y] = originalCrop
      const trim = mupdf.Rect.transform(template
        ? [template[0] + x, template[1] + y, template[2] + x, template[3] + y]
        : originalTrim, toPdf)
      if (!trim.every(Number.isFinite) || trim[0] >= trim[2] || trim[1] >= trim[3] ||
        !Number.isFinite(unitsPerPoint) || unitsPerPoint <= 0) {
        throw new Error(`Page ${index + 1} has invalid trim dimensions.`)
      }
      const bleed = outset(trim, BLEED_POINTS * unitsPerPoint)

      if (edits.fixBleed) {
        const original = [originalCrop, originalTrim, page.getBounds("MediaBox")]
          .map((box) => mupdf.Rect.transform(box, toPdf))
        recoverPageBleed(document, object, original, bleed, unitsPerPoint)
      }
      writeBox(document, object, "MediaBox", bleed)
      writeBox(document, object, "TrimBox", trim)
      for (const name of ["CropBox", "BleedBox", "ArtBox"]) object.delete(name)
      pageTrims.push({ trim, unitsPerPoint })
    } finally {
      object.destroy()
      page.destroy()
    }
  }
  removeInheritedCropBoxes(trailer)
  if (!edits.cropMarks) return
  const inks = collectRegistrationInks(document)
  if (!inks.process.length && !inks.spots.length) return

  for (const [index, { trim, unitsPerPoint }] of pageTrims.entries()) {
    const object = document.findPage(index)
    try {
      const sheet = outset(trim, (MARK_OFFSET_MM + MARK_LENGTH_MM) * POINTS_PER_MM * unitsPerPoint)
      writeBox(document, object, "MediaBox", sheet)
      appendMarks(document, object, trailer, trim, unitsPerPoint, inks)
    } finally {
      object.destroy()
    }
  }
}
