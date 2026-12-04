import type { PdfBox, PdfMatrix, VectorOutline } from "../worker/messages"

type TrimOverlayProps = {
  width: number
  height: number
  transform: PdfMatrix
  outlines: VectorOutline[]
  boxes: { trim: PdfBox; bleed: PdfBox } | null
  onPick: (outline: VectorOutline) => void
}

export function TrimOverlay({ width, height, transform, outlines, boxes, onPick }: TrimOverlayProps) {
  if (!outlines.length && !boxes) return null
  return (
    <svg
      className="trim-overlay"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      aria-label={outlines.length ? "Choose a cut outline" : "Trim and bleed guides"}
    >
      <g transform={`matrix(${transform.join(" ")})`}>
        {boxes && (["bleed", "trim"] as const).map((name) => {
          const [left, bottom, right, top] = boxes[name]
          return (
            <rect
              key={name}
              className={`trim-overlay__${name}`}
              x={left}
              y={bottom}
              width={right - left}
              height={top - bottom}
              vectorEffect="non-scaling-stroke"
            />
          )
        })}
        {outlines.map((outline, index) => (
          <g className="trim-overlay__outline" key={outline.path}>
            <path d={outline.path} className="trim-overlay__trace" vectorEffect="non-scaling-stroke" />
            <path
              d={outline.path}
              className="trim-overlay__target"
              vectorEffect="non-scaling-stroke"
              role="button"
              tabIndex={0}
              aria-label={`Fit trim to outline ${index + 1}`}
              onClick={() => onPick(outline)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return
                event.preventDefault()
                event.stopPropagation()
                onPick(outline)
              }}
            />
          </g>
        ))}
      </g>
    </svg>
  )
}
