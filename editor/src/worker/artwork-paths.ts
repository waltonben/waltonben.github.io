import type { PDFDocument } from "mupdf"
import type { ArtworkEdit, ArtworkPath, ArtworkPathReport, PathCommand, PdfMatrix, PdfPoint } from "./messages"
import { applyContentEdits, contentTokens, readContent, type Edit, type Token } from "./pdf-content"

type SourcePath = ArtworkPath & { geometryEnd: number; paintEnd: number }
const IDENTITY: PdfMatrix = [1, 0, 0, 1, 0, 0]
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)$/
const PAINT = /^(?:[sSFn]|[fBb]\*?)$/
const PATH_OPERANDS = new Map([["m", 2], ["l", 2], ["c", 6], ["v", 4], ["y", 4], ["re", 4], ["h", 0]])
const MAX_PAGE_BYTES = 24 * 1024 * 1024
const MAX_PATHS = 1200
const MAX_COMMANDS = 18000

function concatenate([a, b, c, d, e, f]: PdfMatrix, [g, h, i, j, k, l]: PdfMatrix): PdfMatrix {
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f]
}

function scanPaths(bytes: Uint8Array): { paths: SourcePath[]; note?: string } {
  if (bytes.length > MAX_PAGE_BYTES) return { paths: [], note: "The page content stream is too large for path editing." }
  const paths: SourcePath[] = []
  const stack: PdfMatrix[] = []
  let matrix = IDENTITY
  let operands: Token[] = []
  let commands: PathCommand[] = []
  let start = -1
  let geometryEnd = -1
  let drawingCount = 0
  let clipping = false
  let current: PdfPoint | null = null
  let subpath: PdfPoint | null = null
  let commandCount = 0
  let inText = false
  let canEdit = true

  function resetPath() {
    commands = []
    current = subpath = null
    start = -1
    drawingCount = 0
    clipping = false
    canEdit = true
  }

  for (const token of contentTokens(bytes)) {
    const op = token.value
    if (/^[/<[(]/.test(op) || NUMBER.test(op) || op === "true" || op === "false" || op === "null") {
      operands.push(token)
      continue
    }
    if (/^[\]>)]/.test(op)) continue
    if (op === "BI") {
      return { paths: [], note: "This page contains an inline image. Its paths cannot be edited here yet." }
    }
    if (op === "BT" || op === "ET") inText = op === "BT"
    const count = PATH_OPERANDS.get(op)
    if (!inText && count !== undefined) {
      const values = operands.map(({ value }) => NUMBER.test(value) ? Number(value) : NaN)
      if (start < 0) start = operands[0]?.start ?? token.start
      if (values.length !== count || values.some((value) => !Number.isFinite(value) || Math.abs(value) > 1e12)) canEdit = false
      if (op !== "m" && op !== "re" && !current) canEdit = false
      const [x, y, x2, y2, x3, y3] = values
      if (canEdit) {
        switch (op) {
          case "m":
            current = subpath = [x, y]
            commands.push(["M", x, y])
            break
          case "l":
            current = [x, y]
            commands.push(["L", x, y])
            break
          case "c":
            current = [x3, y3]
            commands.push(["C", x, y, x2, y2, x3, y3])
            break
          case "v":
            commands.push(["C", ...current!, x, y, x2, y2])
            current = [x2, y2]
            break
          case "y":
            commands.push(["C", x, y, x2, y2, x2, y2])
            current = [x2, y2]
            break
          case "re":
            current = subpath = [x, y]
            commands.push(["M", x, y], ["L", x + x2, y], ["L", x + x2, y + y2], ["L", x, y + y2], ["Z"])
            break
          case "h":
            commands.push(["Z"])
            current = subpath
            break
        }
      }
      if (op !== "m" && op !== "h") drawingCount += 1
      geometryEnd = token.end
      if (commandCount + commands.length > MAX_COMMANDS) {
        return { paths, note: "This page has more paths than the editor can display at once." }
      }
    } else if (!inText && PAINT.test(op)) {
      const determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2]
      if (start >= 0 && drawingCount && canEdit && !clipping && op !== "n" && !operands.length
        && matrix.every(Number.isFinite) && Math.abs(determinant) > 1e-12) {
        if (paths.length >= MAX_PATHS) return { paths, note: "This page has more paths than the editor can display at once." }
        paths.push({
          id: start, geometryEnd, paintEnd: token.end, commands, matrix,
          fill: /^[fFbB]/.test(op),
          stroke: /^[sSbB]/.test(op),
          evenOdd: op.endsWith("*"),
          close: /^[sb]/.test(op),
        })
        commandCount += commands.length
      }
      resetPath()
    } else {
      if (op === "W" || op === "W*") clipping = true
      if (start >= 0 && op !== "W" && op !== "W*") canEdit = false
      if (op === "q") stack.push(matrix)
      if (op === "Q") matrix = stack.pop() ?? IDENTITY
      if (op === "cm") {
        const transform = operands.map(({ value }) => NUMBER.test(value) ? Number(value) : NaN)
        if (transform.length === 6 && transform.every(Number.isFinite)) matrix = concatenate(matrix, transform as PdfMatrix)
      }
    }
    operands = []
  }
  return { paths }
}

export function readArtworkPaths(document: PDFDocument, pageIndex: number): ArtworkPathReport {
  if (!document.hasPermission("edit") || document.wasRepaired()) {
    return { paths: [], note: "This PDF restricts editing or needs to be saved as a repaired copy first." }
  }
  const page = document.findPage(pageIndex)
  const contents = page.get("Contents")
  try {
    const { paths, note } = scanPaths(readContent(contents))
    return {
      paths: paths.map(({ id, commands, matrix, fill, stroke, evenOdd, close }) =>
        ({ id, commands, matrix, fill, stroke, evenOdd, close })),
      note,
    }
  } finally {
    contents.destroy()
    page.destroy()
  }
}

function formatGeometry(commands: PathCommand[]) {
  return commands.map(([name, ...coords]) => {
    if (name === "Z") return "h"
    return coords.map((value) => value.toFixed(7).replace(/\.?0+$/, "")).join(" ") + " " + name.toLowerCase()
  }).join("\n")
}

function validateGeometry(original: PathCommand[], edited: PathCommand[]) {
  return original.length === edited.length && original.every(([name, ...coords], index) => {
    const command = edited[index]
    return Array.isArray(command) && command[0] === name && command.length === coords.length + 1
      && command.slice(1).every((coordinate) => typeof coordinate === "number"
        && Number.isFinite(coordinate) && Math.abs(coordinate) <= 1e12)
  })
}

export function applyArtworkEdits(document: PDFDocument, edits: ArtworkEdit[]) {
  const pages = new Map<number, ArtworkEdit[]>()
  for (const edit of edits) {
    if (!Number.isInteger(edit.pageIndex) || edit.pageIndex < 0 || edit.pageIndex >= document.countPages()) {
      throw new Error("An artwork edit refers to an invalid page.")
    }
    const items = pages.get(edit.pageIndex) ?? []
    items.push(edit)
    pages.set(edit.pageIndex, items)
  }

  for (const [pageIndex, items] of pages) {
    const page = document.findPage(pageIndex)
    const contents = page.get("Contents")
    try {
      const bytes = readContent(contents)
      const { paths } = scanPaths(bytes)
      const source = new Map(paths.map((path) => [path.id, path]))
      const seen = new Set<number>()
      const replacements: Edit[] = []
      for (const { id, commands } of items) {
        const path = source.get(id)
        if (!path || seen.has(id)) throw new Error("An edited path no longer matches the original PDF.")
        seen.add(id)
        if (commands && !validateGeometry(path.commands, commands)) throw new Error("The edited path contains invalid coordinates.")
        replacements.push({
          start: id,
          end: commands ? path.geometryEnd : path.paintEnd,
          replacement: commands ? "\n" + formatGeometry(commands) + "\n" : "\n",
        })
      }
      const result = applyContentEdits(bytes, replacements.sort((a, b) => a.start - b.start))
      if (result) {
        const stream = document.addStream(result, {})
        try {
          page.put("Contents", stream)
        } finally {
          stream.destroy()
        }
      }
    } finally {
      contents.destroy()
      page.destroy()
    }
  }
}
