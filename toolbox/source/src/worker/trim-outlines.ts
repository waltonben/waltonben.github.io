import type * as mupdf from "mupdf"
import type { PdfBox, VectorOutline } from "./messages"

type Point = mupdf.Point
type OutlinePiece = VectorOutline & { points: Point[] }

export function transformPoint(x: number, y: number, [a, b, c, d, e, f]: mupdf.Matrix): Point {
  return [a * x + c * y + e, b * x + d * y + f]
}

function curveExtrema(start: number, control1: number, control2: number, end: number) {
  const a = -start + 3 * control1 - 3 * control2 + end
  const b = 2 * (start - 2 * control1 + control2)
  const c = control1 - start
  let roots: number[] = []
  if (Math.abs(a) < 1e-10) {
    if (Math.abs(b) >= 1e-10) roots = [-c / b]
  } else {
    const discriminant = b * b - 4 * a * c
    if (discriminant >= 0) {
      const root = Math.sqrt(discriminant)
      roots = [(-b + root) / (2 * a), (-b - root) / (2 * a)]
    }
  }
  return roots.filter((t) => t > 0 && t < 1).map((t) => {
    const s = 1 - t
    return s ** 3 * start + 3 * s * s * t * control1 + 3 * s * t * t * control2 + t ** 3 * end
  })
}

const svgPoint = (point: Point) => point.map((value) => Number(value.toFixed(5))).join(" ")

function connectOutlinePieces(pieces: OutlinePiece[], tolerance: number) {
  if (pieces.length < 2 || !Number.isFinite(tolerance) || tolerance <= 0) return []
  const parents = pieces.map((_, index) => index)
  const root = (index: number) => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]]
      index = parents[index]
    }
    return index
  }

  const grid = new Map<string, { point: Point; piece: number }>()
  const size = tolerance / Math.SQRT2
  for (const [piece, { points }] of pieces.entries()) {
    for (const point of points) {
      const x = Math.floor(point[0] / size)
      const y = Math.floor(point[1] / size)
      for (let dx = -2; dx <= 2; dx += 1) {
        for (let dy = -2; dy <= 2; dy += 1) {
          const candidate = grid.get(`${x + dx}:${y + dy}`)
          if (candidate && Math.hypot(point[0] - candidate.point[0], point[1] - candidate.point[1]) <= tolerance) {
            parents[root(piece)] = root(candidate.piece)
          }
        }
      }
      const cell = `${x}:${y}`
      if (!grid.has(cell)) grid.set(cell, { point, piece })
    }
  }

  const connected = new Map<number, VectorOutline[]>()
  for (const [index, piece] of pieces.entries()) {
    const key = root(index)
    const group = connected.get(key) ?? []
    group.push(piece)
    connected.set(key, group)
  }
  const outlines: VectorOutline[] = []
  for (const group of connected.values()) {
    if (group.length < 2) continue
    const bounds: PdfBox = [Infinity, Infinity, -Infinity, -Infinity]
    for (const piece of group) {
      bounds[0] = Math.min(bounds[0], piece.bounds[0])
      bounds[1] = Math.min(bounds[1], piece.bounds[1])
      bounds[2] = Math.max(bounds[2], piece.bounds[2])
      bounds[3] = Math.max(bounds[3], piece.bounds[3])
    }
    if (bounds[0] < bounds[2] && bounds[1] < bounds[3]) {
      outlines.push({ bounds, path: group.map(({ path }) => path).join(" ") })
    }
  }
  return outlines
}

export function collectTrimOutlines(
  path: mupdf.Path,
  matrix: mupdf.Matrix,
  filled: boolean,
  joinTolerance: number,
  consume: () => boolean,
): VectorOutline[] {
  const outlines: VectorOutline[] = []
  const openPieces: OutlinePiece[] = []
  let start: Point | null = null
  let previous: Point | null = null
  let bounds: PdfBox = [0, 0, 0, 0]
  let commands: string[] = []
  let points: Point[] = []
  let closed = false
  let limited = false

  function finish() {
    if (limited || !start || !previous || commands.length < 2 || !bounds.every(Number.isFinite)) return
    const isRing = filled || closed || Math.hypot(start[0] - previous[0], start[1] - previous[1]) < 0.02
    const path = commands.join(" ")
    if (!isRing) openPieces.push({ path, bounds, points })
    else if ((commands.length > 2 || commands[1]?.startsWith("C ")) && bounds[2] > bounds[0] && bounds[3] > bounds[1]) {
      outlines.push({ path: path + " Z", bounds })
    }
  }

  function include(point: Point) {
    const [x, y] = point
    bounds[0] = Math.min(bounds[0], x)
    bounds[1] = Math.min(bounds[1], y)
    bounds[2] = Math.max(bounds[2], x)
    bounds[3] = Math.max(bounds[3], y)
  }

  path.walk({
    moveTo(x, y) {
      finish()
      limited = !consume()
      if (limited) return
      const point = transformPoint(x, y, matrix)
      start = previous = point
      bounds = [point[0], point[1], point[0], point[1]]
      commands = ["M " + svgPoint(point)]
      points = [point]
      closed = false
    },
    lineTo(x, y) {
      if (limited || !previous) return
      limited = !consume()
      if (limited) return
      previous = transformPoint(x, y, matrix)
      include(previous)
      points.push(previous)
      commands.push("L " + svgPoint(previous))
    },
    curveTo(x1, y1, x2, y2, x3, y3) {
      if (limited || !previous) return
      limited = !consume()
      if (limited) return
      const control1 = transformPoint(x1, y1, matrix)
      const control2 = transformPoint(x2, y2, matrix)
      const end = transformPoint(x3, y3, matrix)
      for (const x of curveExtrema(previous[0], control1[0], control2[0], end[0])) {
        include([x, end[1]])
      }
      for (const y of curveExtrema(previous[1], control1[1], control2[1], end[1])) {
        include([end[0], y])
      }
      include(end)
      points.push(end)
      commands.push("C " + [control1, control2, end].map(svgPoint).join(" "))
      previous = end
    },
    closePath() {
      closed = true
    },
  })
  finish()
  return [...outlines, ...connectOutlinePieces(openPieces, joinTolerance)]
}
