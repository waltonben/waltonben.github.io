import * as mupdf from "mupdf"
import type { PdfBox } from "./messages"
import { applyContentEdits, contentTokens, pdfName, readContent, type Edit, type Token } from "./pdf-content"
import { copyDictionaryEntries, nameAt, readNumbers } from "./pdf-objects"

const LEADING_STATE = new Set([
  "BDC", "BMC", "EMC", "q", "Q", "cm", "gs", "ri",
  "w", "J", "j", "M", "d", "i",
  "CS", "cs", "SC", "sc", "SCN", "scn", "G", "g", "RG", "rg", "K", "k",
])
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/
const PATH_OPS = new Set(["re", "m", "l", "h", "c", "v", "y"])
const PATH_END = new Set(["n", "S", "s", "f", "F", "f*", "B", "B*", "b", "b*"])
const MAX_RECTANGLE_SEGMENTS = 6

type Point = [number, number]
type LeadingForm = { name: string; first: Token; matrix: mupdf.Matrix }
type Segment = { op: string; args: Token[]; end: number }

function numeric(tokens: Token[], count: number) {
  if (tokens.length !== count || tokens.some(({ value }) => !NUMBER.test(value))) return null
  const values = tokens.map(({ value }) => Number(value))
  return values.every(Number.isFinite) ? values : null
}

function rectangularPath(segments: Segment[]): PdfBox | null {
  if (segments.length === 1 && segments[0].op === "re") {
    const values = numeric(segments[0].args, 4)
    if (!values) return null
    const [x, y, width, height] = values
    return [Math.min(x, x + width), Math.min(y, y + height), Math.max(x, x + width), Math.max(y, y + height)]
  }
  const points: Point[] = []
  for (const [index, { op, args }] of segments.entries()) {
    if (op === "h" && index === segments.length - 1 && args.length === 0) break
    const point = numeric(args, 2)
    if (!point || op !== (index === 0 ? "m" : "l")) return null
    points.push(point as Point)
  }
  if (points.length === 5 && points[4][0] === points[0][0] && points[4][1] === points[0][1]) points.pop()
  if (points.length !== 4 || new Set(points.map((point) => point.join(","))).size !== 4) return null
  if (points.some(([x, y], index) => {
    const next = points[(index + 1) % points.length]
    return x !== next[0] && y !== next[1]
  })) return null
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  if (new Set(xs).size !== 2 || new Set(ys).size !== 2) return null
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

function expandedBounds(
  old: PdfBox,
  matrix: mupdf.Matrix,
  original: PdfBox[],
  target: PdfBox,
  tolerance: number,
): PdfBox | null {
  const [a, b, c, d] = matrix
  const epsilon = 1e-8
  const axisAligned = (Math.abs(b) < epsilon && Math.abs(c) < epsilon) ||
    (Math.abs(a) < epsilon && Math.abs(d) < epsilon)
  if (!axisAligned || Math.abs(a * d - b * c) < epsilon || old[2] <= old[0] || old[3] <= old[1]) return null

  const bounds = mupdf.Rect.transform(old, matrix)
  if (!original.some((box) => box.every((value, index) => Math.abs(value - bounds[index]) <= tolerance))) return null
  const expanded: PdfBox = [
    Math.min(bounds[0], target[0]), Math.min(bounds[1], target[1]),
    Math.max(bounds[2], target[2]), Math.max(bounds[3], target[3]),
  ]
  if (expanded.every((value, index) => Math.abs(value - bounds[index]) < 0.0001)) return null
  return mupdf.Rect.transform(expanded, mupdf.Matrix.invert(matrix))
}

function scanPageClips(
  bytes: Uint8Array,
  initialMatrix: mupdf.Matrix,
  original: PdfBox[],
  target: PdfBox,
  tolerance: number,
) {
  const edits: Edit[] = []
  let matrix = initialMatrix
  const stack: mupdf.Matrix[] = []
  const segments: Segment[] = []
  let operands: Token[] = []
  let clip = false
  let complexPath = false
  let beforeArtwork = true
  let form: LeadingForm | null = null

  for (const token of contentTokens(bytes)) {
    const op = token.value
    if (!/^[a-zA-Z*'"]/.test(op) || /^(true|false|null)$/.test(op)) {
      operands.push(token)
      continue
    }

    // Inline-image bytes do not follow the PDF operator grammar.
    if (op === "BI") break

    if (op === "Do" && beforeArtwork && segments.length === 0) {
      const first = operands[0]
      if (operands.length === 1 && first.value.startsWith("/")) {
        form = { name: pdfName(first.value), first, matrix }
      }
    }

    if (PATH_OPS.has(op)) {
      if (clip || segments.length === MAX_RECTANGLE_SEGMENTS) complexPath = true
      if (!complexPath) segments.push({ op, args: operands, end: token.end })
    } else if (op === "W" || op === "W*") {
      if (clip || segments.length === 0) complexPath = true
      clip = true
    } else if (PATH_END.has(op)) {
      const box = op === "n" && clip && !complexPath ? rectangularPath(segments) : null
      const expanded = box && expandedBounds(box, matrix, original, target, tolerance)
      if (expanded) {
        const [x0, y0, x1, y1] = expanded
        edits.push({
          start: segments[0].args[0].start,
          end: segments.at(-1)!.end,
          replacement: [x0, y0, x1 - x0, y1 - y0].map((value) => value.toFixed(6)).join(" ") + " re",
        })
      } else if (op !== "n" || clip) {
        beforeArtwork = false
      }
      segments.length = 0
      clip = false
      complexPath = false
    } else {
      if (segments.length || clip) complexPath = true
      if (!LEADING_STATE.has(op)) beforeArtwork = false
      if (op === "q") {
        stack.push(matrix)
      } else if (op === "Q") {
        const parent = stack.pop()
        if (!parent) break
        matrix = parent
      } else if (op === "cm") {
        const values = numeric(operands, 6)
        if (!values) break
        matrix = mupdf.Matrix.concat(values as mupdf.Matrix, matrix)
      }
    }
    operands = []
  }
  return { edits, form }
}

function expandLeadingForm(
  document: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  formCall: LeadingForm,
  original: PdfBox[],
  target: PdfBox,
  tolerance: number,
) {
  const resources = page.getInheritable("Resources")
  const xobjects = resources.get("XObject")
  const form = xobjects.get(formCall.name)
  const bbox = form.get("BBox")
  const formMatrix = form.get("Matrix")
  const dict = document.newDictionary()
  const updatedResources = document.newDictionary()
  const updatedXobjects = document.newDictionary()
  try {
    if (!form.isStream() || nameAt(form, "Subtype") !== "Form") return null
    const coordinates = readNumbers(bbox, 4)
    const values = formMatrix.isNull() ? mupdf.Matrix.identity : readNumbers(formMatrix, 6)
    if (!coordinates || !values) return null
    const matrix = mupdf.Matrix.concat(values as mupdf.Matrix, formCall.matrix)
    const expanded = expandedBounds(coordinates as PdfBox, matrix, original, target, tolerance)
    if (!expanded) return null

    let name = "ToolboxBleedForm"
    for (let suffix = 1; ; suffix += 1) {
      const existing = xobjects.get(name)
      const available = existing.isNull()
      existing.destroy()
      if (available) break
      name = "ToolboxBleedForm" + suffix
    }

    const bytes = readContent(form)
    const { edits } = scanPageClips(bytes, matrix, original, target, tolerance)
    copyDictionaryEntries(form, dict, ["Length", "Filter", "DecodeParms", "F", "FFilter", "FDecodeParms"])
    dict.put("BBox", expanded)
    const clone = document.addStream(applyContentEdits(bytes, edits) ?? bytes, dict)
    try {
      copyDictionaryEntries(resources, updatedResources, ["XObject"])
      copyDictionaryEntries(xobjects, updatedXobjects)
      updatedXobjects.put(name, clone)
      updatedResources.put("XObject", updatedXobjects)
      page.put("Resources", updatedResources)
    } finally {
      clone.destroy()
    }
    return { ...formCall.first, replacement: "/" + name }
  } finally {
    updatedXobjects.destroy()
    updatedResources.destroy()
    dict.destroy()
    formMatrix.destroy()
    bbox.destroy()
    form.destroy()
    xobjects.destroy()
    resources.destroy()
  }
}

// Illustrator can apply the original artboard rectangle separately to many
// groups. Expand repeated page boundaries and leave smaller clips alone.
export function recoverPageBleed(
  document: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  original: PdfBox[],
  target: PdfBox,
  unitsPerPoint: number,
) {
  const contents = page.get("Contents")
  try {
    const bytes = readContent(contents)
    const tolerance = 0.5 * unitsPerPoint
    const { edits, form } = scanPageClips(bytes, mupdf.Matrix.identity, original, target, tolerance)
    const formEdit = form && expandLeadingForm(document, page, form, original, target, tolerance)
    if (formEdit) {
      edits.push(formEdit)
      edits.sort((first, second) => first.start - second.start)
    }
    const updated = applyContentEdits(bytes, edits)
    if (!updated) return
    const stream = document.addStream(updated, {})
    try {
      page.put("Contents", stream)
    } finally {
      stream.destroy()
    }
  } finally {
    contents.destroy()
  }
}
