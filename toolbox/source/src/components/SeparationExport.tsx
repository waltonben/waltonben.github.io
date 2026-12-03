import { useId } from "react"
import type {
  DocumentPreflight,
  InkCoverageReport,
  SeparationExportSelection,
  SeparationExportStatus,
} from "../worker/messages"

type SeparationExportProps = {
  preflight: DocumentPreflight
  coverage: InkCoverageReport | null
  coveragePending: boolean
  selection: SeparationExportSelection[]
  previewReady: boolean
  result: SeparationExportStatus
  onChangeSelection: (plates: SeparationExportSelection[]) => void
  onExport: (plates: SeparationExportSelection[]) => void
}

function selectionKey({ name, kind }: SeparationExportSelection) {
  return kind + ":" + name
}

export function SeparationExport({
  preflight,
  coverage,
  coveragePending,
  selection,
  previewReady,
  result,
  onChangeSelection,
  onExport,
}: SeparationExportProps) {
  const headingId = useId()
  // Coverage measures the first page. A blank plate on that page may still
  // carry ink later in a multi-page document.
  const processPlates = preflight.processColors
    .filter((name) => {
      if (preflight.totalPages !== 1) return true
      if (coveragePending) return false
      return coverage?.channels.find((channel) => channel.name === name)?.hasArtworkInk !== false
    })
    .map((name) => ({ name, kind: "process" as const }))
  const spotPlates = preflight.spotColors
    .filter((spot) => spot.status === "used")
    .map(({ name }) => ({ name, kind: "spot" as const }))
  const marks: SeparationExportSelection[] = preflight.cropMarks ? [{ name: "Crop marks", kind: "crop-marks" }] : []
  const groups = [
    { label: "Process", plates: processPlates },
    { label: "Spot and technical inks", plates: spotPlates },
    { label: "Printer’s marks", plates: marks },
  ]
  const selectedKeys = new Set(selection.map(selectionKey))
  const working = result.status === "working"
  const currentResult = result.status !== "idle" && result.plates === selection ? result : null

  if (!groups.some(({ plates }) => plates.length > 0)) return null

  return (
    <form
      className="separation-export"
      aria-labelledby={headingId}
      aria-busy={working}
      onSubmit={(event) => {
        event.preventDefault()
        if (selection.length > 0 && previewReady && !working) onExport(selection)
      }}
    >
      <div className="separation-export__heading">
        <span id={headingId} className="section-label">Remove separations</span>
        {selection.length > 0 && (
          <button
            className="separation-export__clear"
            type="button"
            disabled={working}
            onClick={() => onChangeSelection([])}
          >
            Clear selection
          </button>
        )}
      </div>
      <details className="separation-export__picker">
        <summary>{selection.length > 0 ? selection.length + " selected" : "Choose plates"}</summary>
        <div className="separation-export__options">
          {groups.filter(({ plates }) => plates.length > 0).map(({ label, plates }) => (
            <fieldset key={label} disabled={working}>
              <legend>{label}</legend>
              {plates.map((plate) => {
                const key = selectionKey(plate)
                return (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={selectedKeys.has(key)}
                      onChange={(event) => onChangeSelection(event.target.checked
                        ? [...selection, plate]
                        : selection.filter((item) => selectionKey(item) !== key))}
                    />
                    {plate.name}
                  </label>
                )
              })}
            </fieldset>
          ))}
        </div>
      </details>
      <p className="helper-copy">The preview shows the PDF copy, including white areas left by knockout objects.</p>
      <button type="submit" disabled={selection.length === 0 || !previewReady || working}>
        {working ? "Creating PDF…" : "Create PDF copy"}
      </button>
      {currentResult?.status === "error" && (
        <p className="inline-error" role="alert">{currentResult.message}</p>
      )}
      {currentResult?.status === "ready" && (
        <a className="separation-export__download" href={currentResult.url} download={currentResult.fileName}>
          Download PDF
        </a>
      )}
    </form>
  )
}
