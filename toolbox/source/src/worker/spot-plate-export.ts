import type * as mupdf from "mupdf"
import { applyContentEdits, contentTokens, editPages, pdfName, readContent, type Edit, type Token } from "./pdf-content"
import { nameAt, walkPdfObjects } from "./pdf-objects"

type SpotMatch = (space: mupdf.PDFObject) => boolean
type PaintState = { fill: boolean; stroke: boolean; textMode: number }

const PATH_FILLS = new Set(["f", "F", "f*"])
const PATH_STROKES = new Set(["S", "s"])
const PATH_BOTH = new Set(["B", "B*", "b", "b*"])
const TEXT_PAINT = new Set(["Tj", "TJ", "'", '"'])
const TEXT_MODE_FLAGS = [1, 2, 3, 0, 5, 6, 7, 4]

function matchesColourSpace(
  space: mupdf.PDFObject,
  resources: mupdf.PDFObject | null,
  matches: SpotMatch,
): boolean {
  if (space.isName()) {
    if (!resources?.isDictionary()) return false
    const named = resources.get("ColorSpace", space.asName())
    try {
      return matchesColourSpace(named, null, matches)
    } finally {
      named.destroy()
    }
  }

  const type = space.isArray() ? nameAt(space, 0) : ""
  if (type !== "Indexed" && type !== "Pattern") return matches(space)
  const base = space.get(1)
  try {
    return base.isName() ? false : matches(base)
  } finally {
    base.destroy()
  }
}

function updateSpotContent(bytes: Uint8Array, resources: mupdf.PDFObject, matches: SpotMatch) {
  const edits: Edit[] = []
  const stack: PaintState[] = []
  const operands: Token[] = []
  let paint: PaintState = { fill: false, stroke: false, textMode: 0 }
  const deletePaint = (token: Token, replacement: string) => edits.push({ ...token, replacement })

  for (const token of contentTokens(bytes)) {
    const op = token.value
    if (!/^[a-zA-Z*'"]/.test(op) || /^(true|false|null)$/.test(op)) {
      operands.push(token)
      continue
    }
    if (op === "q") stack.push({ ...paint })
    else if (op === "Q") paint = stack.pop() ?? paint
    else if (op === "cs" || op === "CS") {
      const name = pdfName(operands.at(-1)?.value ?? "")
      if (!resources.isDictionary() && !["DeviceGray", "DeviceRGB", "DeviceCMYK", "Pattern"].includes(name)) {
        throw new Error("A PDF form or pattern uses inherited colour resources.")
      }
      const space = resources.isDictionary() ? resources.get("ColorSpace", name) : null
      try {
        const selected = space !== null && matchesColourSpace(space, resources, matches)
        if (op === "cs") paint.fill = selected
        else paint.stroke = selected
      } finally {
        space?.destroy()
      }
    } else if (op === "g" || op === "rg" || op === "k") paint.fill = false
    else if (op === "G" || op === "RG" || op === "K") paint.stroke = false
    else if (op === "Tr") {
      const mode = Number(operands.at(-1)?.value)
      if (!Number.isInteger(mode) || mode < 0 || mode > 7) throw new Error("A PDF text rendering mode is invalid.")
      paint.textMode = mode
    } else if (PATH_FILLS.has(op) && paint.fill) deletePaint(token, "n")
    else if (PATH_STROKES.has(op) && paint.stroke) deletePaint(token, "n")
    else if (PATH_BOTH.has(op) && (paint.fill || paint.stroke)) {
      if (paint.fill && paint.stroke) deletePaint(token, "n")
      else if (paint.stroke) deletePaint(token, op.endsWith("*") ? "f*" : "f")
      else deletePaint(token, op.startsWith("b") ? "s" : "S")
    } else if (TEXT_PAINT.has(op) && (paint.fill || paint.stroke)) {
      const flags = TEXT_MODE_FLAGS[paint.textMode]
      const mode = TEXT_MODE_FLAGS.indexOf(flags & ~(Number(paint.fill) | (paint.stroke ? 2 : 0)))
      if (mode !== paint.textMode) {
        const start = operands[0]?.start ?? token.start
        edits.push({ start, end: start, replacement: " " + mode + " Tr " })
        edits.push({ start: token.end, end: token.end, replacement: " " + paint.textMode + " Tr " })
      }
    } else if (op === "Do" || op === "sh") {
      const operand = operands.at(-1)
      const name = pdfName(operand?.value ?? "")
      if (!resources.isDictionary()) throw new Error("A PDF form or pattern uses inherited drawing resources.")
      if (operand) {
        const resource = resources.get(op === "Do" ? "XObject" : "Shading", name)
        if (!resource.isNull()) {
          const space = resource.get("ColorSpace")
          const imageMask = resource.get("ImageMask")
          try {
            const type = nameAt(resource, "Subtype")
            if (type === "Form" && (paint.fill || paint.stroke || paint.textMode !== 0)) {
              throw new Error("A PDF form inherits the selected ink or a non-default text mode from its caller.")
            }
            if ((type === "Image" && imageMask.asBoolean() && paint.fill)
              || matchesColourSpace(space, resources, matches)) {
              edits.push({ start: operand.start, end: token.end, replacement: " " })
            }
          } finally {
            imageMask.destroy()
            space.destroy()
            resource.destroy()
          }
        }
      }
    } else if (op === "BI") {
      throw new Error("This PDF contains an inline image. Inline images are outside the current plate editor.")
    }
    operands.length = 0
  }
  return applyContentEdits(bytes, edits)
}

export function stripSpotPainting(
  document: mupdf.PDFDocument,
  trailer: mupdf.PDFObject,
  matches: SpotMatch,
) {
  walkPdfObjects(trailer, (object) => {
    if (!object.isDictionary()) return
    if (nameAt(object, "Subtype") === "Type3" || nameAt(object, "Subtype") === "PS") {
      throw new Error("This PDF uses a Type 3 font or PostScript artwork that can paint with its own inks.")
    }
    const pattern = object.get("PatternType")
    try {
      if (pattern.asNumber() === 2) {
        const space = object.get("Shading", "ColorSpace")
        try {
          if (matches(space)) throw new Error("The selected ink is used in a shading pattern.")
        } finally {
          space.destroy()
        }
      }
      if (!object.isStream() || (nameAt(object, "Subtype") !== "Form" && pattern.asNumber() !== 1)) return
      const resources = object.get("Resources")
      try {
        const updated = updateSpotContent(readContent(object), resources, matches)
        if (updated) object.writeStream(updated)
      } finally {
        resources.destroy()
      }
    } finally {
      pattern.destroy()
    }
  })
  editPages(document, (bytes, resources) => updateSpotContent(bytes, resources, matches))
}
