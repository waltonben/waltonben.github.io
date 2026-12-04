import * as mupdf from "mupdf"
import { applyContentEdits, contentTokens, editPages, pdfName, readContent, type Edit, type Token } from "./pdf-content"
import { nameAt } from "./pdf-objects"

type Point = [number, number]
type Stroke = {
  axis: "h" | "v"
  fixed: number
  low: number
  high: number
  edit: Edit
}
type GraphicsState = { matrix: mupdf.Matrix; registration: boolean; tint: number; width: number }

const PAINT_OPERATORS = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "sh", "Do", "Tj", "TJ", "'", '"'])
const PATH_END = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"])
const PDF_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const ALIGNMENT = 0.12
const MAX_GAP = 72
const MAX_CANDIDATES = 32
const DEFAULT_STATE: GraphicsState = { matrix: mupdf.Matrix.identity, registration: false, tint: 0, width: 1 }
export const TOOLBOX_MARKS_KEY = "ToolboxCropMarks"
const LEGACY_PAINT = /^(?:[01] [01] [01] [01] K|\/ToolboxMarkInk\d* CS 1 SCN)$/
const LEGACY_LINE = /^-?\d+\.\d{6} -?\d+\.\d{6} m -?\d+\.\d{6} -?\d+\.\d{6} l$/

function wrappedToolboxMarks(contents: mupdf.PDFObject, firstIndex = 0, lastIndex = contents.length - 1) {
  if (!contents.isArray() || lastIndex - firstIndex < 2) return false
  const first = contents.get(firstIndex)
  const last = contents.get(lastIndex)
  const tag = last.isStream() ? last.get(TOOLBOX_MARKS_KEY) : null
  const length = last.isStream() ? last.get("Length") : null
  try {
    if (!first.isStream() || !last.isStream()) return false
    if (!tag?.asBoolean()) {
      if (!length?.isNumber() || length.asNumber() > 1500) return false
      const tail = new TextDecoder().decode(readContent(last)).trim().split("\n")
      if (tail.length !== 16 || tail[0] !== "Q" || tail[1] !== "q" || !LEGACY_PAINT.test(tail[2]) ||
        !/^\d+\.\d{6} w$/.test(tail[3]) || tail[4] !== "0 J" || tail[5] !== "[] 0 d" ||
        !tail.slice(6, 14).every((line) => LEGACY_LINE.test(line)) || tail[14] !== "S" || tail[15] !== "Q") return false
    }
    const openingLength = first.get("Length")
    try {
      return openingLength.asNumber() <= 40 && new TextDecoder().decode(readContent(first)).trim() === "q"
    } finally {
      openingLength.destroy()
    }
  } finally {
    length?.destroy()
    tag?.destroy()
    last.destroy()
    first.destroy()
  }
}

export function hasToolboxCropMarks(document: mupdf.PDFDocument, pageCount: number) {
  for (let index = 0; index < pageCount; index += 1) {
    const page = document.findPage(index)
    const contents = page.get("Contents")
    try {
      if (wrappedToolboxMarks(contents)) return true
    } finally {
      contents.destroy()
      page.destroy()
    }
  }
  return false
}

export function removeToolboxCropMarks(document: mupdf.PDFDocument) {
  let changed = false
  for (let index = 0; index < document.countPages(); index += 1) {
    const page = document.findPage(index)
    const contents = page.get("Contents")
    try {
      let first = 0
      let last = contents.length - 1
      while (wrappedToolboxMarks(contents, first, last)) {
        first += 1
        last -= 1
      }
      if (first === 0) continue
      const retained = document.newArray()
      try {
        for (let index = first; index <= last; index += 1) {
          const stream = contents.get(index)
          try {
            retained.push(stream)
          } finally {
            stream.destroy()
          }
        }
        page.put("Contents", retained)
        changed = true
      } finally {
        retained.destroy()
      }
    } finally {
      contents.destroy()
      page.destroy()
    }
  }
  return changed
}

function readArray(object: mupdf.PDFObject, length: number) {
  if (!object.isArray() || object.length !== length) return null
  const values: number[] = []
  for (let i = 0; i < length; i += 1) {
    const entry = object.get(i)
    try {
      if (!entry.isNumber() || !Number.isFinite(entry.asNumber())) return null
      values.push(entry.asNumber())
    } finally {
      entry.destroy()
    }
  }
  return values
}

function numbers(operands: Token[], count: number) {
  if (operands.length !== count || operands.some(({ value }) => !PDF_NUMBER.test(value))) return null
  const output = operands.map(({ value }) => Number(value))
  return output.every(Number.isFinite) ? output : null
}

function strokeInRegistration(resources: mupdf.PDFObject, name: string) {
  if (!resources.isDictionary()) return false
  const space = resources.get("ColorSpace", name)
  try {
    return nameAt(space, 0) === "Separation" && nameAt(space, 1) === "All"
  } finally {
    space.destroy()
  }
}

function transform([x, y]: Point, [a, b, c, d, e, f]: mupdf.Matrix): Point {
  return [x * a + y * c + e, x * b + y * d + f]
}

function markStroke(start: Point, end: Point, width: number, token: Token): Stroke | null {
  if (width > 1 || width < 0) return null
  const dx = Math.abs(start[0] - end[0])
  const dy = Math.abs(start[1] - end[1])
  const length = Math.max(dx, dy)
  if (length < 3 || length > 72 || Math.min(dx, dy) > ALIGNMENT) return null
  const axis = dx > dy ? "h" : "v"
  const fixedAxis = axis === "h" ? 1 : 0
  const along = 1 - fixedAxis
  return {
    axis,
    fixed: (start[fixedAxis] + end[fixedAxis]) / 2,
    low: Math.min(start[along], end[along]),
    high: Math.max(start[along], end[along]),
    edit: { start: token.start, end: token.end, replacement: "n" },
  }
}

function marksForBox(strokes: Stroke[], [x0, y0, x1, y1]: mupdf.Rect) {
  if (x1 - x0 < 12 || y1 - y0 < 12) return null
  const result: Stroke[] = []
  for (const x of [x0, x1]) {
    for (const y of [y0, y1]) {
      const horizontal = strokes.filter((line) => line.axis === "h"
        && Math.abs(line.fixed - y) <= ALIGNMENT
        && (x === x0 ? x - line.high : line.low - x) >= -ALIGNMENT
        && (x === x0 ? x - line.high : line.low - x) <= MAX_GAP)
      const vertical = strokes.filter((line) => line.axis === "v"
        && Math.abs(line.fixed - x) <= ALIGNMENT
        && (y === y0 ? y - line.high : line.low - y) >= -ALIGNMENT
        && (y === y0 ? y - line.high : line.low - y) <= MAX_GAP)
      if (horizontal.length !== 1 || vertical.length !== 1) return null
      result.push(horizontal[0], vertical[0])
    }
  }
  return new Set(result).size === 8 ? result : null
}

function distinctAxes(strokes: Stroke[], axis: Stroke["axis"]) {
  const positions: number[] = []
  for (const line of strokes) {
    if (line.axis === axis && !positions.some((value) => Math.abs(value - line.fixed) <= ALIGNMENT)) {
      positions.push(line.fixed)
    }
  }
  return positions.sort((a, b) => a - b)
}

function findCornerStrokes(strokes: Stroke[], trim: mupdf.Rect | null) {
  if (strokes.length < 8 || strokes.length > MAX_CANDIDATES) return null
  const aligned = trim && marksForBox(strokes, trim)
  if (aligned) return aligned

  // Some Illustrator PDFs use the entire sheet as the TrimBox.
  // Infer a rectangle only when the registration strokes match one complete set.
  const xs = distinctAxes(strokes, "v")
  const ys = distinctAxes(strokes, "h")
  let result: Stroke[] | null = null
  for (let left = 0; left < xs.length; left += 1) {
    for (let right = left + 1; right < xs.length; right += 1) {
      for (let bottom = 0; bottom < ys.length; bottom += 1) {
        for (let top = bottom + 1; top < ys.length; top += 1) {
          const match = marksForBox(strokes, [xs[left], ys[bottom], xs[right], ys[top]])
          if (!match) continue
          if (result) return null
          result = match
        }
      }
    }
  }
  return result
}

function scanMarks(
  bytes: Uint8Array,
  resources: mupdf.PDFObject,
  initialState: GraphicsState,
  scanForms: boolean,
  trim: mupdf.Rect | null,
) {
  const operands: Token[] = []
  const stack: GraphicsState[] = []
  let state = { ...initialState }
  let start: Point | null = null
  let end: Point | null = null
  let simplePath = true
  let paints = 0
  const strokes: Stroke[] = []
  const forms: Edit[] = []
  for (const token of contentTokens(bytes)) {
    const op = token.value
    if (!/^[a-zA-Z*'"]/.test(op) || /^(true|false|null)$/.test(op)) {
      operands.push(token)
      continue
    }
    if (op === "BI") return null
    if (PAINT_OPERATORS.has(op)) paints += 1

    switch (op) {
      case "q":
        stack.push({ ...state })
        break
      case "Q": {
        const previous = stack.pop()
        if (!previous) return null
        state = previous
        break
      }
      case "cm": {
        const matrix = numbers(operands, 6)
        if (!matrix) return null
        state.matrix = mupdf.Matrix.concat(matrix as mupdf.Matrix, state.matrix)
        break
      }
      case "CS":
        state.registration = strokeInRegistration(resources, pdfName(operands.at(-1)?.value ?? ""))
        state.tint = 0
        break
      case "G":
      case "RG":
      case "K":
        state.registration = false
        break
      case "SC":
      case "SCN":
        state.tint = numbers(operands, 1)?.[0] ?? 0
        break
      case "w":
        state.width = numbers(operands, 1)?.[0] ?? Infinity
        break
      case "gs": {
        const name = pdfName(operands.at(-1)?.value ?? "")
        const gs = resources.isDictionary() ? resources.get("ExtGState", name) : null
        if (gs?.isDictionary()) {
          const width = gs.get("LW")
          try {
            if (width.isNumber()) state.width = width.asNumber()
          } finally {
            width.destroy()
          }
        }
        gs?.destroy()
        break
      }
      case "m":
      case "l": {
        const pair = numbers(operands, 2)
        const point = pair ? transform(pair as Point, state.matrix) : null
        if (op === "m" && !start) start = point
        else if (op === "l" && start && !end) end = point
        else simplePath = false
        break
      }
      case "re":
      case "c":
      case "v":
      case "y":
      case "h":
      case "W":
      case "W*":
        simplePath = false
        break
      case "S":
        if (simplePath && start && end && state.registration && state.tint > 0) {
          const [a, b, c, d] = state.matrix
          const width = state.width * Math.max(Math.hypot(a, b), Math.hypot(c, d))
          const candidate = markStroke(start, end, width, token)
          if (candidate) strokes.push(candidate)
        }
        break
      case "Do": {
        const operand = operands.at(-1)
        if (!scanForms || !operand || !resources.isDictionary()) break
        const form = resources.get("XObject", pdfName(operand.value))
        try {
          if (!form.isStream() || nameAt(form, "Subtype") !== "Form") break
          const formMatrix = form.get("Matrix")
          const formResources = form.get("Resources")
          try {
            const matrix = readArray(formMatrix, 6)
            const nextState = matrix ? { ...state, matrix: mupdf.Matrix.concat(matrix as mupdf.Matrix, state.matrix) } : state
            const marks = scanMarks(readContent(form), formResources.isDictionary() ? formResources : resources, nextState, false, trim)
            if (marks?.paints === 8 && marks.strokes.length === 8 && findCornerStrokes(marks.strokes, trim)) {
              forms.push({ start: operand.start, end: token.end, replacement: " " })
            }
          } finally {
            formMatrix.destroy()
            formResources.destroy()
          }
        } finally {
          form.destroy()
        }
        break
      }
    }
    if (PATH_END.has(op)) {
      start = null
      end = null
      simplePath = true
    }
    operands.length = 0
  }
  return { paints, strokes, forms }
}

function planCropMarks(page: mupdf.PDFObject, bytes: Uint8Array, resources: mupdf.PDFObject) {
  const trimObject = page.get("TrimBox")
  try {
    const trim = readArray(trimObject, 4) as mupdf.Rect | null
    const result = scanMarks(bytes, resources, DEFAULT_STATE, true, trim)
    if (!result) return []
    const strokes = findCornerStrokes(result.strokes, trim) ?? []
    return [...result.forms, ...strokes.map(({ edit }) => edit)].sort((a, b) => a.start - b.start)
  } finally {
    trimObject.destroy()
  }
}

export function hasCropMarks(document: mupdf.PDFDocument, pageCount: number) {
  for (let i = 0; i < pageCount; i += 1) {
    const page = document.findPage(i)
    const contents = page.get("Contents")
    const resources = page.getInheritable("Resources")
    try {
      if (planCropMarks(page, readContent(contents), resources).length > 0) return true
    } catch {
      // An unrecognised content stream is ineligible for automatic removal.
    } finally {
      resources.destroy()
      contents.destroy()
      page.destroy()
    }
  }
  return false
}

export function removeCropMarks(document: mupdf.PDFDocument) {
  let changed = removeToolboxCropMarks(document)
  editPages(document, (bytes, resources, page) => {
    let edits
    try {
      edits = planCropMarks(page, bytes, resources)
    } catch {
      return null
    }
    if (edits.length === 0) return null
    changed = true
    return applyContentEdits(bytes, edits)
  })
  if (!changed) throw new Error("No complete set of registration crop marks was found.")
}
