import type * as mupdf from "mupdf"
import { applyContentEdits, contentTokens, editPages, pdfName, readContent, type Edit, type Token } from "./pdf-content"
import { nameAt, walkPdfObjects } from "./pdf-objects"

type SpotMatch = (space: mupdf.PDFObject) => boolean
type PaintState = {
  fill: boolean
  stroke: boolean
  overprintFill: boolean
  overprintStroke: boolean
  textMode: number
}
type PaintAction = "keep" | "omit" | "white"

const PATH_FILLS = new Set(["f", "F", "f*"])
const PATH_STROKES = new Set(["S", "s"])
const PATH_BOTH = new Set(["B", "B*", "b", "b*"])
const TEXT_PAINT = new Set(["Tj", "TJ", "'", '"'])
const TEXT_MODE_FLAGS = [1, 2, 3, 0, 5, 6, 7, 4]
const DEFAULT_PAINT: PaintState = {
  fill: false, stroke: false, overprintFill: false, overprintStroke: false, textMode: 0,
}

function paintAction(selected: boolean, overprint: boolean): PaintAction {
  if (!selected) return "keep"
  return overprint ? "omit" : "white"
}

function whiteCommands(fill: boolean, stroke: boolean) {
  return (fill ? "0 0 0 0 k " : "") + (stroke ? "0 0 0 0 K " : "")
}

function applyOverprint(resources: mupdf.PDFObject, name: string, paint: PaintState) {
  if (!resources.isDictionary()) throw new Error("A PDF form uses inherited graphics-state resources.")
  const state = resources.get("ExtGState", name)
  if (state.isNull()) return
  const stroke = state.get("OP")
  const fill = state.get("op")
  try {
    // An OP entry also sets nonstroking overprint when op is absent.
    if (stroke.isBoolean()) paint.overprintStroke = stroke.asBoolean()
    if (fill.isBoolean()) paint.overprintFill = fill.asBoolean()
    else if (stroke.isBoolean()) paint.overprintFill = stroke.asBoolean()
  } finally {
    fill.destroy()
    stroke.destroy()
    state.destroy()
  }
}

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

function spotEdits(
  bytes: Uint8Array,
  resources: mupdf.PDFObject,
  matches: SpotMatch,
  checkForm: (form: mupdf.PDFObject, inherited: PaintState) => void,
  initialPaint = DEFAULT_PAINT,
) {
  const edits: Edit[] = []
  const stack: PaintState[] = []
  const operands: Token[] = []
  let paint = { ...initialPaint }
  const replace = (token: Token, replacement: string) => {
    if (token.value !== replacement) edits.push({ ...token, replacement })
  }
  const paintPath = (token: Token, fill: PaintAction, stroke: PaintAction) => {
    const op = token.value
    let command = op
    if (fill === "omit" && stroke === "omit") command = "n"
    else if (PATH_BOTH.has(op) && fill === "omit") command = op.startsWith("b") ? "s" : "S"
    else if (PATH_BOTH.has(op) && stroke === "omit") command = op.endsWith("*") ? "f*" : "f"
    const white = whiteCommands(fill === "white", stroke === "white")
    if (white) command = "q " + white + command + " Q"
    replace(token, command)
  }

  for (const token of contentTokens(bytes)) {
    const op = token.value
    if (!/^[a-zA-Z*'"]/.test(op) || /^(true|false|null)$/.test(op)) {
      operands.push(token)
      continue
    }
    if (op === "q") stack.push({ ...paint })
    else if (op === "Q") paint = stack.pop() ?? paint
    else if (op === "gs") applyOverprint(resources, pdfName(operands.at(-1)?.value ?? ""), paint)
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
    } else if (PATH_FILLS.has(op) && paint.fill) {
      paintPath(token, paintAction(true, paint.overprintFill), "omit")
    } else if (PATH_STROKES.has(op) && paint.stroke) {
      paintPath(token, "omit", paintAction(true, paint.overprintStroke))
    } else if (PATH_BOTH.has(op) && (paint.fill || paint.stroke)) {
      paintPath(token, paintAction(paint.fill, paint.overprintFill), paintAction(paint.stroke, paint.overprintStroke))
    } else if (TEXT_PAINT.has(op) && (paint.fill || paint.stroke)) {
      const flags = TEXT_MODE_FLAGS[paint.textMode]
      const fill = paintAction(paint.fill && Boolean(flags & 1), paint.overprintFill)
      const stroke = paintAction(paint.stroke && Boolean(flags & 2), paint.overprintStroke)
      const mode = TEXT_MODE_FLAGS.indexOf(flags & ~((fill === "omit" ? 1 : 0) | (stroke === "omit" ? 2 : 0)))
      const white = whiteCommands(fill === "white", stroke === "white")
      if (mode !== paint.textMode || white) {
        const first = operands[0]?.start ?? token.start
        const setMode = mode === paint.textMode ? "" : mode + " Tr "
        const restoreMode = mode === paint.textMode ? "" : paint.textMode + " Tr "
        const prefix = (white ? "q " + white : "") + setMode
        const suffix = white ? "Q " : restoreMode
        edits.push({ start: first, end: first, replacement: " " + prefix })
        edits.push({ start: token.end, end: token.end, replacement: " " + suffix })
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
            if (type === "Form" && (paint.fill || paint.stroke || paint.textMode !== 0
              || paint.overprintFill || paint.overprintStroke)) {
              checkForm(resource, paint)
            }
            const usesSpotMask = type === "Image" && imageMask.asBoolean() && paint.fill
            const usesSpotSpace = matchesColourSpace(space, resources, matches)
            if (usesSpotMask || usesSpotSpace) {
              if (paint.overprintFill) {
                edits.push({ start: operand.start, end: token.end, replacement: " " })
              } else if (usesSpotMask) {
                edits.push({ start: operand.start, end: operand.start, replacement: " q 0 0 0 0 k " })
                edits.push({ start: token.end, end: token.end, replacement: " Q " })
              } else {
                throw new Error("The selected ink paints an image or shading that needs a knockout.")
              }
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
  return edits
}

export function stripSpotPainting(
  document: mupdf.PDFDocument,
  trailer: mupdf.PDFObject,
  matches: SpotMatch,
) {
  const updatedForms = new Map<number, Uint8Array>()
  const validatedCalls = new Map<number, Set<string>>()
  const activeForms = new Set<number>()

  // Forms can inherit a colour from the caller but never paint with it. Compare
  // the edits on the original stream in both states before modifying shared forms.
  const checkForm = (form: mupdf.PDFObject, inherited: PaintState) => {
    const id = form.asIndirect()
    const stateKey = [inherited.fill, inherited.stroke, inherited.overprintFill, inherited.overprintStroke, inherited.textMode].join("/")
    if (validatedCalls.get(id)?.has(stateKey)) return
    if (activeForms.has(id) || activeForms.size >= 64) {
      throw new Error("A PDF form references itself or has too many nested forms.")
    }

    const resources = form.get("Resources")
    activeForms.add(id)
    try {
      const bytes = readContent(form)
      const normal = spotEdits(bytes, resources, matches, checkForm)
      const inheritedEdits = spotEdits(bytes, resources, matches, checkForm, inherited)
      if (normal.length !== inheritedEdits.length || normal.some((edit, index) => {
        const other = inheritedEdits[index]
        return edit.start !== other.start || edit.end !== other.end || edit.replacement !== other.replacement
      })) {
        throw new Error("A PDF form paints differently when it inherits colour, text, or overprint settings.")
      }
      const states = validatedCalls.get(id) ?? new Set<string>()
      states.add(stateKey)
      validatedCalls.set(id, states)
    } finally {
      activeForms.delete(id)
      resources.destroy()
    }
  }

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
        const bytes = readContent(object)
        const updated = applyContentEdits(bytes, spotEdits(bytes, resources, matches, checkForm))
        if (updated) updatedForms.set(object.asIndirect(), updated)
      } finally {
        resources.destroy()
      }
    } finally {
      pattern.destroy()
    }
  })
  editPages(document, (bytes, resources) =>
    applyContentEdits(bytes, spotEdits(bytes, resources, matches, checkForm)),
  )

  if (updatedForms.size > 0) {
    walkPdfObjects(trailer, (object) => {
      if (!object.isStream()) return
      const updated = updatedForms.get(object.asIndirect())
      if (updated) object.writeStream(updated)
    })
  }
}
