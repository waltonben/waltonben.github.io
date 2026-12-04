import { useRef, useState, type PointerEvent } from "react"
import type { ArtworkPath, PathCommand, PdfBox, PdfMatrix, PdfPoint } from "../worker/messages"

type Props = {
  width: number
  height: number
  transform: PdfMatrix
  paths: ArtworkPath[]
  selected: ArtworkPath | undefined
  nodes: boolean
  disabled: boolean
  onSelect: (id: number | null) => void
  onEdit: (id: number, commands: PathCommand[]) => void
}

type Action = { type: "move" }
  | { type: "resize"; from: PdfPoint; anchor: PdfPoint }
  | { type: "node"; commandIndex: number; coordinateIndex: number; control: boolean }

type Drag = {
  pointerId: number
  shape: ArtworkPath
  start: PdfPoint
  inverse: DOMMatrix
  action: Action
}

const geometry = (commands: PathCommand[], close: boolean) =>
  commands.map((command) => command.join(" ")).join(" ") + (close ? " Z" : "")

function coordinatePairs(command: PathCommand): PdfPoint[] {
  if (command[0] === "Z") return []
  if (command[0] === "C") return [[command[1], command[2]], [command[3], command[4]], [command[5], command[6]]]
  return [[command[1], command[2]]]
}

function bounds(commands: PathCommand[]): PdfBox {
  const result: PdfBox = [Infinity, Infinity, -Infinity, -Infinity]
  for (const command of commands) {
    for (const [x, y] of coordinatePairs(command)) {
      result[0] = Math.min(result[0], x)
      result[1] = Math.min(result[1], y)
      result[2] = Math.max(result[2], x)
      result[3] = Math.max(result[3], y)
    }
  }
  return result
}

function changeCoordinates(
  command: PathCommand,
  change: (point: PdfPoint, index: number) => PdfPoint,
): PathCommand {
  const points = coordinatePairs(command).map(change)
  switch (command[0]) {
    case "Z": return command
    case "C": return ["C", ...points[0], ...points[1], ...points[2]]
    default: return [command[0], ...points[0]]
  }
}

function nodeHandles(commands: PathCommand[]) {
  const anchors: Array<{ point: PdfPoint; commandIndex: number; coordinateIndex: number; control: boolean }> = []
  const guides: Array<{ from: PdfPoint; to: PdfPoint }> = []
  let previous: PdfPoint | undefined
  let first: PdfPoint | undefined
  for (const [commandIndex, command] of commands.entries()) {
    const points = coordinatePairs(command)
    if (command[0] === "Z") {
      previous = first
      continue
    }
    const point = points[points.length - 1]
    if (command[0] === "M") first = point
    if (command[0] === "C") {
      if (previous) guides.push({ from: previous, to: points[0] })
      guides.push({ from: point, to: points[1] })
    }
    for (const [coordinateIndex, coordinate] of points.entries()) {
      anchors.push({ point: coordinate, commandIndex, coordinateIndex, control: coordinateIndex !== points.length - 1 })
    }
    previous = point
  }
  return { anchors, guides }
}

function applyDrag(drag: Drag, x: number, y: number) {
  const { shape, action, inverse, start } = drag
  const point = inverse.transformPoint({ x, y })
  const dx = point.x - start[0]
  const dy = point.y - start[1]
  const shift = ([px, py]: PdfPoint): PdfPoint => [px + dx, py + dy]
  if (action.type === "move") return shape.commands.map((command) => changeCoordinates(command, shift))

  if (action.type === "resize") {
    const [ax, ay] = action.anchor
    const width = action.from[0] - ax
    const height = action.from[1] - ay
    const sx = width ? Math.max(0.01, 1 + dx / width) : 1
    const sy = height ? Math.max(0.01, 1 + dy / height) : 1
    return shape.commands.map((command) =>
      changeCoordinates(command, ([px, py]) => [ax + (px - ax) * sx, ay + (py - ay) * sy]))
  }

  return shape.commands.map((command, index) => changeCoordinates(command, (coordinate, pair) => {
    if (index === action.commandIndex && pair === action.coordinateIndex) return shift(coordinate)
    if (action.control) return coordinate
    const inbound = index === action.commandIndex && command[0] === "C" && pair === 1
    const outbound = index === action.commandIndex + 1 && command[0] === "C" && pair === 0
    return inbound || outbound ? shift(coordinate) : coordinate
  }))
}

export function ArtworkOverlay({
  width, height, transform, paths, selected, nodes, disabled, onSelect, onEdit,
}: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
  const [draft, setDraft] = useState<{ id: number; commands: PathCommand[] } | null>(null)

  const begin = (event: PointerEvent<SVGElement>, shape: ArtworkPath, action: Action) => {
    if (disabled || event.button !== 0 || drag.current) return
    const root = svg.current
    const screen = root?.getScreenCTM()
    if (!root || !screen) return
    const viewport = new DOMMatrix([screen.a, screen.b, screen.c, screen.d, screen.e, screen.f])
    const inverse = viewport.multiply(new DOMMatrix(transform)).multiply(new DOMMatrix(shape.matrix)).inverse()
    const point = inverse.transformPoint({ x: event.clientX, y: event.clientY })
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return
    event.preventDefault()
    event.stopPropagation()
    onSelect(shape.id)
    drag.current = { pointerId: event.pointerId, shape, start: [point.x, point.y], inverse, action }
    root.setPointerCapture(event.pointerId)
  }

  const finish = (event: PointerEvent<SVGSVGElement>, commit: boolean) => {
    const task = drag.current
    if (!task || task.pointerId !== event.pointerId) return
    drag.current = null
    setDraft(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    const { x, y } = task.inverse.transformPoint({ x: event.clientX, y: event.clientY })
    if (commit && (Math.abs(x - task.start[0]) > 0.001 || Math.abs(y - task.start[1]) > 0.001)) {
      const commands = applyDrag(task, event.clientX, event.clientY)
      if (commands.every((command) => coordinatePairs(command).flat().every((coordinate) =>
        Number.isFinite(coordinate) && Math.abs(coordinate) <= 1e12))) onEdit(task.shape.id, commands)
    }
  }

  const selection = selected && {
    ...selected,
    commands: draft?.id === selected.id ? draft.commands : selected.commands,
  }
  const matrix = selection && new DOMMatrix(transform).multiply(new DOMMatrix(selection.matrix))
  const project = ([x, y]: PdfPoint) => matrix!.transformPoint({ x, y })
  const selectionBounds = selection && bounds(selection.commands)
  const corners: PdfPoint[] = selectionBounds ? [
    [selectionBounds[0], selectionBounds[1]], [selectionBounds[2], selectionBounds[1]],
    [selectionBounds[2], selectionBounds[3]], [selectionBounds[0], selectionBounds[3]],
  ] : []
  const handles = selection && nodes && nodeHandles(selection.commands)

  return (
    <svg
      ref={svg}
      className="artwork-overlay"
      aria-label="Artwork selection canvas"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      onPointerDown={(event) => {
        if (!disabled && event.target === event.currentTarget) onSelect(null)
      }}
      onPointerMove={(event) => {
        const task = drag.current
        if (!task || task.pointerId !== event.pointerId) return
        setDraft({ id: task.shape.id, commands: applyDrag(task, event.clientX, event.clientY) })
      }}
      onPointerUp={(event) => finish(event, !disabled)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}
    >
      <g transform={`matrix(${transform.join(" ")})`}>
        {paths.map((shape) => (
          <path
            key={shape.id}
            d={geometry(shape.commands, shape.close)}
            transform={`matrix(${shape.matrix.join(" ")})`}
            fill={shape.fill ? "transparent" : "none"}
            fillRule={shape.evenOdd ? "evenodd" : "nonzero"}
            vectorEffect="non-scaling-stroke"
            className="artwork-overlay__target"
            data-path-id={shape.id}
            onPointerDown={(event) => {
              if (disabled) return
              if (nodes) onSelect(shape.id)
              else begin(event, shape, { type: "move" })
            }}
          />
        ))}
        {selection && (
          <path
            d={geometry(selection.commands, selection.close)}
            transform={`matrix(${selection.matrix.join(" ")})`}
            vectorEffect="non-scaling-stroke"
            className="artwork-overlay__outline"
          />
        )}
      </g>
      {selection && handles && <>
        {handles.guides.map(({ from, to }, index) => {
          const a = project(from)
          const b = project(to)
          return <line key={index} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="artwork-overlay__guide" />
        })}
        {handles.anchors.sort((a, b) => Number(b.control) - Number(a.control))
          .map(({ point, commandIndex, coordinateIndex, control }) => {
            const { x, y } = project(point)
            return (
              <circle
                key={`${commandIndex}:${coordinateIndex}`}
                cx={x} cy={y} r={control ? 3.5 : 5}
                className={`artwork-overlay__handle ${control ? "artwork-overlay__handle--control" : ""}`}
                data-handle={control ? "control" : "node"}
                onPointerDown={(event) => begin(event, selected!, { type: "node", commandIndex, coordinateIndex, control })}
              />
            )
          })}
      </>}
      {selection && !nodes && selectionBounds && <>
        <polygon className="artwork-overlay__guide artwork-overlay__box"
          points={corners.map((corner) => { const point = project(corner); return `${point.x},${point.y}` }).join(" ")} />
        {corners.map((corner, index) => {
          const point = project(corner)
          return <rect key={index} x={point.x - 4} y={point.y - 4} width={8} height={8}
            className="artwork-overlay__handle artwork-overlay__handle--resize"
            data-handle="resize"
            onPointerDown={(event) => begin(event, selected!, { type: "resize", from: corner, anchor: corners[(index + 2) % 4] })}
          />
        })}
      </>}
    </svg>
  )
}
