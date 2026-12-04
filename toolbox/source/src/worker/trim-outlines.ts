import type * as mupdf from "mupdf"
import type { PdfBox, VectorOutline } from "./messages"

type Point = mupdf.Point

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

export function collectTrimOutlines(
  path: mupdf.Path,
  matrix: mupdf.Matrix,
  filled: boolean,
  consume: () => boolean,
): VectorOutline[] {
  const outlines: VectorOutline[] = []
  let start: Point | null = null
  let previous: Point | null = null
  let bounds: PdfBox = [0, 0, 0, 0]
  let commands: string[] = []
  let closed = false
  let limited = false

  function finish() {
    if (!limited && start && previous && (commands.length > 2 || commands[1]?.startsWith("C ")) &&
      (filled || closed || Math.hypot(start[0] - previous[0], start[1] - previous[1]) < 0.02) &&
      bounds.every(Number.isFinite) && bounds[2] > bounds[0] && bounds[3] > bounds[1]) {
      outlines.push({ path: commands.join(" ") + " Z", bounds })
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
      closed = false
    },
    lineTo(x, y) {
      if (limited || !previous) return
      limited = !consume()
      if (limited) return
      previous = transformPoint(x, y, matrix)
      include(previous)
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
      commands.push("C " + [control1, control2, end].map(svgPoint).join(" "))
      previous = end
    },
    closePath() {
      closed = true
    },
  })
  finish()
  return outlines
}
