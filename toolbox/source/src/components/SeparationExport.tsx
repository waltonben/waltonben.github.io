import { useId, useState } from "react"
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
  result: SeparationExportStatus
  onExport: (selection: SeparationExportSelection) => void
}

function selectionKey({ name, kind }: SeparationExportSelection) {
  return kind + ":" + name
}

export function SeparationExport({ preflight, coverage, coveragePending, result, onExport }: SeparationExportProps) {
  const selectId = useId()
  const [selectedKey, setSelectedKey] = useState("")
  // Coverage currently measures the first page. A blank plate on that page
  // may still carry ink later in a multi-page document.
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
  const selection = [...processPlates, ...spotPlates].find((plate) => selectionKey(plate) === selectedKey)
  const working = result.status === "working"
  const currentResult = result.status !== "idle" && selectionKey(result) === selectedKey ? result : null

  if (!processPlates.length && !spotPlates.length) return null

  return (
    <form
      className="separation-export"
      aria-busy={working}
      onSubmit={(event) => {
        event.preventDefault()
        if (selection && !working) onExport(selection)
      }}
    >
      <label className="section-label" htmlFor={selectId}>Remove a separation</label>
      <select
        id={selectId}
        value={selectedKey}
        disabled={working}
        onChange={(event) => setSelectedKey(event.target.value)}
      >
        <option value="">Choose a plate</option>
        {processPlates.length > 0 && (
          <optgroup label="Process">
            {processPlates.map((plate) =>
              <option key={selectionKey(plate)} value={selectionKey(plate)}>{plate.name}</option>,
            )}
          </optgroup>
        )}
        {spotPlates.length > 0 && (
          <optgroup label="Spot and technical inks">
            {spotPlates.map((plate) =>
              <option key={selectionKey(plate)} value={selectionKey(plate)}>{plate.name}</option>,
            )}
          </optgroup>
        )}
      </select>
      <button type="submit" disabled={!selection || working}>
        {working ? "Creating PDF…" : "Create PDF copy"}
      </button>
      <p className="helper-copy">Removes the selected plate from every page of the exported copy.</p>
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
