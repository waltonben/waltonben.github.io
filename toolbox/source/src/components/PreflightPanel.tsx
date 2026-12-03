import type {
  ColorSample,
  DocumentPreflight,
  InkCoverageReport,
  SeparationExportSelection,
  SeparationExportStatus,
} from "../worker/messages"
import { SeparationExport } from "./SeparationExport"

type PreflightPanelProps = {
  status: "idle" | "running" | "ready" | "error"
  progress: { completedPages: number; totalPages: number } | null
  preflight: DocumentPreflight | null
  error: string | null
  coverageStatus: "idle" | "loading" | "ready" | "error"
  coverage: InkCoverageReport | null
  coverageError: string | null
  hiddenSeparations: string[]
  separationPreviewActive: boolean
  overprintSimulation: boolean
  onToggleSeparation: (name: string) => void
  onIsolateSeparation: (name: string) => void
  onShowAllSeparations: () => void
  separationExport: SeparationExportStatus
  removalPlates: SeparationExportSelection[]
  removalPreviewReady: boolean
  onChangeRemovalPlates: (plates: SeparationExportSelection[]) => void
  onExportSeparations: (plates: SeparationExportSelection[]) => void
  onToggleOverprint: () => void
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
  hiddenSeparations,
  separationPreviewActive,
  overprintSimulation,
  onToggleSeparation,
  onIsolateSeparation,
  onShowAllSeparations,
  separationExport,
  removalPlates,
  removalPreviewReady,
  onChangeRemovalPlates,
  onExportSeparations,
  onToggleOverprint,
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
  const hiddenSeparationNames = new Set(hiddenSeparations)
  const removalPreview = removalPlates.length > 0
  const coverageByName = new Map(coverage?.channels.map((channel) => [channel.name, channel]))
  const hasVisibleCoverage = (name: string) =>
    coverageStatus !== "ready" ||
    !coverage ||
    coverageByName.get(name)?.coveragePercent !== 0
  const displayedProcessColors = preflight.processColors.filter(hasVisibleCoverage)
  const displayedSpotColors = preflight.spotColors.filter((spot) => hasVisibleCoverage(spot.name))
  const visibleHiddenSeparationCount = hiddenSeparations.filter(hasVisibleCoverage).length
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
      </div>

      <div className="sidebar__section">
        <div className="section-heading">
          <span className="section-label">Separations</span>
          <span className="coverage-heading">
            {coverageStatus === "loading" ? "Calculating…" : "Coverage"}
          </span>
        </div>
        <div className="separation-toolbar">
          <span>
            {separationPreviewActive
              ? `${visibleHiddenSeparationCount} hidden`
              : "All inks visible"}
          </span>
          <button
            type="button"
            disabled={!separationPreviewActive || removalPreview}
            onClick={onShowAllSeparations}
          >
            Show all
          </button>
        </div>
        <button
          className={`overprint-toggle ${overprintSimulation ? "overprint-toggle--active" : ""}`}
          type="button"
          role="switch"
          aria-checked={overprintSimulation}
          disabled={removalPreview}
          onClick={onToggleOverprint}
        >
          <span className="overprint-toggle__track" aria-hidden="true">
            <span />
          </span>
          <span>
            <strong>Overprint simulation</strong>
            <small>{overprintSimulation ? "On" : "Off"} · independent of ink visibility</small>
          </span>
        </button>
        <div className="ink-list">
          {displayedProcessColors.map((name) => {
            const isVisible = !hiddenSeparationNames.has(name)
            return (
              <div className={`ink-row ${isVisible ? "" : "ink-row--hidden"}`} key={name}>
                <button
                  className={processClass(name)}
                  type="button"
                  aria-label={`${isVisible ? "Hide" : "Show"} ${name} separation`}
                  aria-pressed={isVisible}
                  disabled={removalPreview}
                  onClick={() => onToggleSeparation(name)}
                />
                <span>{name}</span>
                <button
                  className="ink-row__solo"
                  type="button"
                  disabled={removalPreview}
                  aria-label={`Isolate ${name} separation`}
                  onClick={() => onIsolateSeparation(name)}
                >
                  Solo
                </button>
                {coverageMeta(name, "Process")}
              </div>
            )
          })}
          {displayedSpotColors.map((spot) => {
            const isVisible = !hiddenSeparationNames.has(spot.name)
            return (
              <div
                className={`ink-row ${isVisible ? "" : "ink-row--hidden"}`}
                key={spot.name}
              >
                <button
                  className="ink-swatch ink-swatch--spot"
                  style={spot.role === "ink" ? spotSwatchStyle(spot.previewColor) : undefined}
                  type="button"
                  aria-label={`${isVisible ? "Hide" : "Show"} ${spot.name} separation`}
                  aria-pressed={isVisible}
                  disabled={removalPreview}
                  onClick={() => onToggleSeparation(spot.name)}
                >
                  {spot.role === "ink" && spot.previewColor
                    ? ""
                    : spot.name.slice(0, 1).toUpperCase()}
                </button>
                <span title={spot.alternateSpace ? `Alternate: ${spot.alternateSpace}` : undefined}>
                  {spot.name}
                </span>
                <button
                  className="ink-row__solo"
                  type="button"
                  disabled={removalPreview}
                  aria-label={`Isolate ${spot.name} separation`}
                  onClick={() => onIsolateSeparation(spot.name)}
                >
                  Solo
                </button>
                {coverageMeta(
                  spot.name,
                  spot.status === "used" ? spot.role : "Declared",
                )}
              </div>
            )
          })}
        </div>
        {coverageStatus === "error" && coverageError && (
          <p className="inline-error coverage-error">{coverageError}</p>
        )}
        {!removalPreview && (separationPreviewActive || overprintSimulation) && (
          <p className="separation-preview-note">
            {overprintSimulation
              ? "Overprint simulation is enabled for this proof preview."
              : "Filtered plate preview. Overprint simulation remains off."}
          </p>
        )}
        <SeparationExport
          preflight={preflight}
          coverage={coverage}
          coveragePending={coverageStatus === "idle" || coverageStatus === "loading"}
          selection={removalPlates}
          previewReady={removalPreviewReady}
          result={separationExport}
          onChangeSelection={onChangeRemovalPlates}
          onExport={onExportSeparations}
        />
      </div>

      <div className="sidebar__section">
        <span className="section-label">Pixel breakdown</span>
        {separationPreviewActive || overprintSimulation ? (
          <p className="helper-copy">
            Show all inks and turn off overprint simulation to sample the native composite.
          </p>
        ) : sampleStatus === "idle" ? (
          <p className="helper-copy">Click the artwork to inspect its rendered channel values.</p>
        ) : null}
        {!separationPreviewActive && !overprintSimulation && sampleStatus === "loading" && (
          <div className="sample-loading">
            <span className="spinner" /> Calculating channels…
          </div>
        )}
        {!separationPreviewActive && !overprintSimulation && sampleStatus === "error" && (
          <p className="inline-error">{sampleError}</p>
        )}
        {!separationPreviewActive && !overprintSimulation && sample && sampleStatus !== "loading" && (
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
