import type { ReactNode } from "react"
import type {
  ColorSample,
  DocumentPreflight,
  InkCoverageReport,
  SeparationExportSelection,
} from "../worker/messages"

type PreflightPanelProps = {
  status: "idle" | "running" | "ready" | "error"
  progress: { completedPages: number; totalPages: number } | null
  preflight: DocumentPreflight | null
  error: string | null
  coverageStatus: "idle" | "loading" | "ready" | "error"
  coverage: InkCoverageReport | null
  coverageError: string | null
  processPlates: string[]
  removalPlates: SeparationExportSelection[]
  soloPlate: string | null
  exporting: boolean
  colorConversion: ReactNode
  trimControls: ReactNode
  addCropMarks: boolean
  marksHaveInk: boolean | null
  onAddCropMarks: (enabled: boolean) => void
  proofPreviewActive: boolean
  onToggleSeparation: (plate: SeparationExportSelection) => void
  onIsolateSeparation: (name: string) => void
  onExitSolo: () => void
  onShowAllSeparations: () => void
  sampleStatus: "idle" | "loading" | "ready" | "error"
  sample: ColorSample | null
  sampleError: string | null
}

const valueFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

function processClass(name: string) {
  return `ink-swatch ink-swatch--${name.toLowerCase()}`
}

function spotSwatchStyle(previewColor?: string) {
  if (!previewColor) return undefined
  const channels = previewColor.match(/[0-9a-f]{2}/gi)?.map((channel) => Number.parseInt(channel, 16))
  const luminance = channels
    ? channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
    : 0
  return { backgroundColor: previewColor, color: luminance > 155 ? "#263229" : "#fff" }
}

export function PreflightPanel({
  status,
  progress,
  preflight,
  error,
  coverageStatus,
  coverage,
  coverageError,
  processPlates,
  removalPlates,
  soloPlate,
  exporting,
  colorConversion,
  trimControls,
  addCropMarks,
  marksHaveInk,
  onAddCropMarks,
  proofPreviewActive,
  onToggleSeparation,
  onIsolateSeparation,
  onExitSolo,
  onShowAllSeparations,
  sampleStatus,
  sample,
  sampleError,
}: PreflightPanelProps) {
  if (status === "idle" || status === "running") {
    return (
      <div className="sidebar__section preflight-loading" aria-live="polite">
        <span className="section-label">Color preflight</span>
        <div className="preflight-loading__row">
          <span className="spinner" />
          <span>
            Inspecting profiles and inks
            {progress && progress.totalPages > 1
              ? ` · ${progress.completedPages}/${progress.totalPages}`
              : "…"}
          </span>
        </div>
      </div>
    )
  }

  if (status === "error" || !preflight) {
    return (
      <div className="sidebar__section">
        <span className="section-label">Color preflight</span>
        <p className="inline-error">{error ?? "Preflight results are unavailable."}</p>
      </div>
    )
  }

  const primaryIntent = preflight.outputIntents[0]
  const removedInks = new Set(removalPlates.filter(({ kind }) => kind !== "crop-marks").map(({ name }) => name))
  const cropMarksRemoved = removalPlates.some(({ kind }) => kind === "crop-marks")
  const coverageByName = new Map(coverage?.channels.map((channel) => [channel.name, channel]))
  const spotPlates = preflight.spotColors.filter(({ status }) => status === "used")
  const plates = [
    ...processPlates.map((name) => ({
      name, kind: "process" as const, role: "Process", className: processClass(name),
      previewColor: undefined, alternateSpace: undefined, symbol: "",
    })),
    ...spotPlates.map(({ name, role, previewColor, alternateSpace }) => ({
      name, kind: "spot" as const, role, className: "ink-swatch ink-swatch--spot",
      previewColor: role === "ink" ? previewColor : undefined,
      alternateSpace,
      symbol: role === "ink" && previewColor ? "" : name.slice(0, 1).toUpperCase(),
    })),
  ]
  const coverageMeta = (name: string, type: string) => {
    const channel = coverageByName.get(name)
    const value = channel ? `${valueFormatter.format(channel.coveragePercent)}%` : "—"
    return (
      <small
        className="ink-row__meta"
        title={
          channel
            ? `${valueFormatter.format(channel.solidAreaSquareMillimetres)} mm² equivalent solid area`
            : undefined
        }
      >
        <strong>{value}</strong>
        <span>{type}</span>
      </small>
    )
  }
  const profileLabel =
    primaryIntent?.profileName ??
    primaryIntent?.info ??
    primaryIntent?.outputConditionIdentifier ??
    "No document OutputIntent"

  return (
    <>
      <div className="sidebar__section">
        <div className="section-heading">
          <span className="section-label">Colour profile</span>
          <span className={`model-badge model-badge--${preflight.classification.toLowerCase()}`}>
            {preflight.classification}
          </span>
        </div>
        <strong className="profile-name">{profileLabel}</strong>
        {primaryIntent && (
          <div className="profile-meta">
            <span>{primaryIntent.profileModel}</span>
            {primaryIntent.iccVersion && <span>ICC {primaryIntent.iccVersion}</span>}
            {primaryIntent.subtype && <span>{primaryIntent.subtype}</span>}
          </div>
        )}
        {!primaryIntent && preflight.embeddedObjectProfiles.length > 0 && (
          <p className="object-profile-note">
            Object profile{preflight.embeddedObjectProfiles.length > 1 ? "s" : ""}: {" "}
            {preflight.embeddedObjectProfiles.join(", ")}
          </p>
        )}
        {preflight.pdfStandard && (
          <div className="pdf-standard-badge">Declared {preflight.pdfStandard}</div>
        )}
        {colorConversion}
      </div>

      <div className="sidebar__section">
        <div className="section-heading">
          <span className="section-label">Separations</span>
          <span className="coverage-heading">
            {coverageStatus === "loading" ? "Calculating…" : "Coverage"}
          </span>
        </div>
        <div className="separation-toolbar">
          {soloPlate ? (
            <>
              <span title={soloPlate}>Solo · {soloPlate}</span>
              <button type="button" onClick={onExitSolo}>Exit Solo</button>
            </>
          ) : (
            <>
              <span>{removedInks.size ? removedInks.size + " off" : "All inks on"}</span>
              <button type="button" disabled={removedInks.size === 0 || exporting} onClick={onShowAllSeparations}>
                Show all
              </button>
            </>
          )}
        </div>
        {plates.length > 0 && (
          <div className="ink-list">
            {plates.map(({ name, kind, role, className, previewColor, alternateSpace, symbol }) => {
              const enabled = !removedInks.has(name)
              const dimmed = soloPlate ? soloPlate !== name : !enabled
              return (
                <div className={dimmed ? "ink-row ink-row--hidden" : "ink-row"} key={kind + ":" + name}>
                  <button
                    className={className}
                    style={spotSwatchStyle(previewColor)}
                    type="button"
                    aria-label={name + " separation"}
                    aria-pressed={enabled}
                    title={enabled ? "Switch off " + name : "Switch on " + name}
                    disabled={Boolean(soloPlate) || exporting}
                    onClick={() => onToggleSeparation({ name, kind })}
                  >
                    {symbol}
                  </button>
                  <span title={alternateSpace ? "Alternate colour space: " + alternateSpace : undefined}>{name}</span>
                  <button
                    className="ink-row__solo"
                    type="button"
                    disabled={exporting}
                    aria-label={soloPlate === name ? "Exit Solo for " + name : "Solo " + name}
                    aria-pressed={soloPlate === name}
                    onClick={() => onIsolateSeparation(name)}
                  >
                    Solo
                  </button>
                  {coverageMeta(name, role)}
                </div>
              )
            })}
          </div>
        )}
        {coverageStatus === "error" && coverageError && (
          <p className="inline-error coverage-error">{coverageError}</p>
        )}
        {trimControls}
      </div>

      <div className="sidebar__section">
        <span className="section-label">Printer’s marks</span>
        {preflight.cropMarks && (
          <label className="printer-mark">
            <input
              type="checkbox"
              checked={!cropMarksRemoved}
              disabled={Boolean(soloPlate) || exporting}
              onChange={() => onToggleSeparation({ name: "Crop marks", kind: "crop-marks" })}
            />
            Original crop marks
          </label>
        )}
        <label className="printer-mark">
          <input
            type="checkbox"
            checked={addCropMarks}
            disabled={Boolean(soloPlate) || exporting}
            onChange={(event) => onAddCropMarks(event.currentTarget.checked)}
          />
          Add crop marks
        </label>
        {addCropMarks && <p className="helper-copy printer-mark__note">
          {marksHaveInk === false ? "Crop marks need at least one retained printing ink." :
            "On every retained printing ink, outside the 3 mm bleed."}
        </p>}
      </div>

      <div className="sidebar__section">
        <span className="section-label">Pixel breakdown</span>
        {proofPreviewActive ? (
          <p className="helper-copy">
            Return to the original artwork to sample its channel values.
          </p>
        ) : sampleStatus === "idle" ? (
          <p className="helper-copy">Click the artwork to inspect its rendered channel values.</p>
        ) : null}
        {!proofPreviewActive && sampleStatus === "loading" && (
          <div className="sample-loading">
            <span className="spinner" /> Calculating channels…
          </div>
        )}
        {!proofPreviewActive && sampleStatus === "error" && (
          <p className="inline-error">{sampleError}</p>
        )}
        {!proofPreviewActive && sample && sampleStatus !== "loading" && (
          <div className="sample-result">
            <div className="sample-coordinates">
              X {valueFormatter.format(sample.xMillimetres)} mm · Y{" "}
              {valueFormatter.format(sample.yMillimetres)} mm
            </div>
            <div className={`channel-grid channel-grid--${sample.model.toLowerCase()}`}>
              {sample.channels.map((channel) => (
                <div key={channel.name}>
                  <span>{channel.name}</span>
                  <strong>
                    {valueFormatter.format(channel.value)}
                    {channel.unit === "%" ? "%" : ""}
                  </strong>
                </div>
              ))}
            </div>
            {sample.note && <p className="sample-note">{sample.note}</p>}
          </div>
        )}
      </div>

      {preflight.warnings.length > 0 && (
        <div className="sidebar__section warnings-panel">
          <span className="section-label">Warnings</span>
          <ul>
            {preflight.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
