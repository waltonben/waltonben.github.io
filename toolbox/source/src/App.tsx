import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react"
import harlequinLogo from "./assets/HQAutomationLogo.svg"
import { DropZone } from "./components/DropZone"
import type { MeasurementSelection } from "./components/MeasureOverlay"
import { PdfCanvas } from "./components/PdfCanvas"
import { PreflightPanel } from "./components/PreflightPanel"
import { TrimOverlay } from "./components/TrimOverlay"
import { usePdfWorker } from "./hooks/usePdfWorker"
import {
  editedProofKey,
  type PageEdits,
  type PageRotation,
  type PageSize,
  type PdfBox,
  type SeparationExportSelection,
} from "./worker/messages"

const numberFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const measurementFormatter = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const VIEWPORT_PADDING = 72
const MIN_ZOOM = 0.5
const MAX_ZOOM = 4
const ZOOM_STEP = 0.25
const PROCESS_SEPARATION_NAMES = new Set(["cyan", "magenta", "yellow", "black"])
const MeasureOverlay = lazy(() =>
  import("./components/MeasureOverlay").then((module) => ({ default: module.MeasureOverlay })),
)

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${numberFormatter.format(bytes / 1024)} KB`
  return `${numberFormatter.format(bytes / (1024 * 1024))} MB`
}

function formatBleed(bleed: PageSize["bleed"]) {
  if (!bleed) return "Not declared"
  const values = [
    bleed.topMillimetres,
    bleed.rightMillimetres,
    bleed.bottomMillimetres,
    bleed.leftMillimetres,
  ]
  if (Math.max(...values) - Math.min(...values) < 0.05) {
    return `${numberFormatter.format(values[0])} mm all sides`
  }
  return `T ${numberFormatter.format(values[0])} · R ${numberFormatter.format(values[1])} · B ${numberFormatter.format(values[2])} · L ${numberFormatter.format(values[3])} mm`
}

function mapRotatedPointToPage(x: number, y: number, rotation: PageRotation) {
  switch (rotation) {
    case 90:
      return { x: y, y: 1 - x }
    case 180:
      return { x: 1 - x, y: 1 - y }
    case 270:
      return { x: 1 - y, y: x }
    default:
      return { x, y }
  }
}

function App() {
  const {
    status,
    document,
    renderedPage,
    error,
    preflightStatus,
    preflightProgress,
    preflight,
    preflightError,
    coverageStatus,
    coverage,
    coverageError,
    sampleStatus,
    sample,
    sampleError,
    vectorStatus,
    vectorGeometry,
    vectorError,
    separationExport,
    loadFile,
    renderPage,
    inspectDocument,
    sampleColor,
    extractVectorPaths,
    closeDocument,
    exportSeparations,
  } = usePdfWorker()
  const canvasViewportRef = useRef<HTMLDivElement>(null)
  const downloadLinkRef = useRef<HTMLAnchorElement>(null)
  const downloadedUrlRef = useRef<string | null>(null)
  const panRef = useRef<{
    pointerId: number
    clientX: number
    clientY: number
    scrollLeft: number
    scrollTop: number
  } | null>(null)
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState<PageRotation>(0)
  const [isSpacePressed, setIsSpacePressed] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [sampleMarker, setSampleMarker] = useState<{ x: number; y: number } | null>(null)
  const [soloPlate, setSoloPlate] = useState<string | null>(null)
  const [removalPlates, setRemovalPlates] = useState<SeparationExportSelection[]>([])
  const [trim, setTrim] = useState<PdfBox | null>(null)
  const [addCropMarks, setAddCropMarks] = useState(false)
  const [pickingTrim, setPickingTrim] = useState(false)
  const [selectedTrimInk, setSelectedTrimInk] = useState("")
  const [measureActive, setMeasureActive] = useState(false)
  const [selectedMeasureInk, setSelectedMeasureInk] = useState("")
  const [measurement, setMeasurement] = useState<MeasurementSelection | null>(null)
  const [measurementResetToken, setMeasurementResetToken] = useState(0)
  const processPlates = useMemo(() => {
    if (!preflight) return []
    if (preflight.totalPages !== 1) return preflight.processColors
    if (coverageStatus === "idle" || coverageStatus === "loading") return []
    return preflight.processColors.filter((name) =>
      coverage?.channels.find((channel) => channel.name === name)?.hasArtworkInk !== false,
    )
  }, [preflight, coverage, coverageStatus])
  const soloHiddenSeparations = useMemo(() => {
    if (!soloPlate || !preflight) return []
    return [
      ...preflight.processColors,
      ...preflight.spotColors.filter(({ status }) => status === "used").map(({ name }) => name),
    ].filter((name) => name !== soloPlate)
  }, [preflight, soloPlate])
  const pageEdits = useMemo<PageEdits>(() => ({ trim, cropMarks: addCropMarks }), [trim, addCropMarks])
  const proofKey = editedProofKey(removalPlates, pageEdits)
  const canExport = !soloPlate && Boolean(proofKey) && status === "ready"
    && renderedPage?.removalKey === proofKey
  const currentExport = separationExport.status !== "idle" && separationExport.key === proofKey
    ? separationExport
    : null
  const exporting = separationExport.status === "working"
  const downloadUrl = currentExport?.status === "ready" ? currentExport.url : null
  const trimPickerVisible = pickingTrim && !soloPlate
  const proofPreviewActive = Boolean(proofKey || soloPlate)
  const measureVisible = measureActive && !proofPreviewActive && !trimPickerVisible
  const measurableSeparationNames = useMemo(
    () =>
      preflight?.spotColors
        .filter(
          (spot) =>
            spot.status === "used" &&
            !PROCESS_SEPARATION_NAMES.has(spot.name.trim().toLowerCase()),
        )
        .map((spot) => spot.name) ?? [],
    [preflight],
  )
  const measurementGroups = useMemo(() => vectorGeometry?.groups ?? [], [vectorGeometry])
  const selectedMeasurementGroup =
    measurementGroups.find((group) => group.name === selectedMeasureInk) ?? null
  const trimGroups = measurementGroups.filter((group) => group.outlines.length > 0)
  const preferredTrimGroup = trimGroups.find(({ name }) => /cut external/i.test(name))
    ?? trimGroups.find(({ name }) => preflight?.spotColors.some((spot) => spot.name === name && spot.role === "technical"))
    ?? trimGroups[0]
  const selectedTrimGroup = trimGroups.find(({ name }) => name === selectedTrimInk) ?? preferredTrimGroup
  const currentPageSize = !soloPlate && renderedPage?.removalKey === proofKey
    ? renderedPage.pageSize
    : document?.firstPage
  const renderedCssWidth = renderedPage?.cssWidth
  const renderedCssHeight = renderedPage?.cssHeight
  const renderedZoom = renderedPage?.zoom
  const renderedRotation = renderedPage?.rotation

  useEffect(() => {
    const element = canvasViewportRef.current
    if (!element) return

    const observer = new ResizeObserver(([entry]) => {
      const nextSize = {
        width: Math.max(40, Math.floor(entry.contentRect.width - VIEWPORT_PADDING)),
        height: Math.max(40, Math.floor(entry.contentRect.height - VIEWPORT_PADDING)),
      }
      setViewportSize((current) =>
        current.width === nextSize.width && current.height === nextSize.height
          ? current
          : nextSize,
      )
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [document])

  useEffect(() => {
    if (!document || viewportSize.width === 0 || viewportSize.height === 0) return
    renderPage(
      0,
      viewportSize.width,
      viewportSize.height,
      zoom,
      rotation,
      window.devicePixelRatio || 1,
      preflightStatus === "ready" ? soloHiddenSeparations : [],
      preflightStatus === "ready" && Boolean(soloPlate),
      preflightStatus === "ready" && !soloPlate ? removalPlates : [],
      preflightStatus === "ready" && !soloPlate ? pageEdits : undefined,
    )
  }, [
    document,
    pageEdits,
    removalPlates,
    soloHiddenSeparations,
    soloPlate,
    preflightStatus,
    renderPage,
    viewportSize,
    zoom,
    rotation,
  ])

  useEffect(() => {
    if (!document) return
    inspectDocument()
    setSampleMarker(null)
    setSoloPlate(null)
    setRemovalPlates([])
    setTrim(null)
    setAddCropMarks(false)
    setPickingTrim(false)
    setSelectedTrimInk("")
    setMeasureActive(false)
    setSelectedMeasureInk("")
    setMeasurement(null)
    setMeasurementResetToken(0)
    setZoom(1)
    setRotation(0)
  }, [document, inspectDocument])

  useEffect(() => {
    if (
      preflightStatus !== "ready" ||
      vectorStatus !== "idle" ||
      measurableSeparationNames.length === 0
    ) {
      return
    }
    extractVectorPaths(0, measurableSeparationNames)
  }, [extractVectorPaths, measurableSeparationNames, preflightStatus, vectorStatus])

  useEffect(() => {
    if (vectorStatus !== "ready") return
    const preferredGroup =
      measurementGroups.find((group) => /(?:cut external|dieline|die[ -]?line|knife)/i.test(group.name)) ??
      measurementGroups.find((group) => /cut/i.test(group.name)) ??
      measurementGroups[0]

    setSelectedMeasureInk((current) =>
      measurementGroups.some((group) => group.name === current)
        ? current
        : (preferredGroup?.name ?? ""),
    )
    if (!preferredGroup) setMeasureActive(false)
  }, [measurementGroups, vectorStatus])

  useEffect(() => {
    setSampleMarker(null)
  }, [proofKey, soloPlate, rotation, pickingTrim])

  useEffect(() => {
    if (!canExport || !downloadUrl || downloadedUrlRef.current === downloadUrl) return
    downloadedUrlRef.current = downloadUrl
    downloadLinkRef.current?.click()
  }, [canExport, downloadUrl])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target
      const isEditable =
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      if (event.code !== "Space" || isEditable || !document || zoom <= 1) return
      event.preventDefault()
      setIsSpacePressed(true)
    }
    const releaseSpace = (event: KeyboardEvent) => {
      if (event.code !== "Space") return
      setIsSpacePressed(false)
      setIsPanning(false)
      panRef.current = null
    }
    const handleBlur = () => {
      setIsSpacePressed(false)
      setIsPanning(false)
      panRef.current = null
    }
    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("keyup", releaseSpace)
    window.addEventListener("blur", handleBlur)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("keyup", releaseSpace)
      window.removeEventListener("blur", handleBlur)
    }
  }, [document, zoom])

  useEffect(() => {
    const viewport = canvasViewportRef.current
    if (
      !viewport ||
      renderedZoom === undefined ||
      renderedRotation !== rotation ||
      Math.abs(renderedZoom - zoom) > 0.001
    ) return
    viewport.scrollTo({
      left: Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2),
      top: Math.max(0, (viewport.scrollHeight - viewport.clientHeight) / 2),
    })
  }, [renderedCssHeight, renderedCssWidth, renderedRotation, renderedZoom, rotation, zoom])

  useEffect(() => {
    if (zoom > 1) return
    setIsSpacePressed(false)
    setIsPanning(false)
    panRef.current = null
  }, [zoom])

  const updateZoom = useCallback((nextZoom: number) => {
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom)))
  }, [])

  const rotatePage = useCallback((degrees: -90 | 90) => {
    setRotation((current) => ((current + degrees + 360) % 360) as PageRotation)
  }, [])

  const startPanning = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const viewport = canvasViewportRef.current
      if (!viewport || !isSpacePressed || zoom <= 1) return
      event.preventDefault()
      event.stopPropagation()
      viewport.setPointerCapture(event.pointerId)
      panRef.current = {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        scrollLeft: viewport.scrollLeft,
        scrollTop: viewport.scrollTop,
      }
      setIsPanning(true)
    },
    [isSpacePressed, zoom],
  )

  const movePanning = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const viewport = canvasViewportRef.current
    const pan = panRef.current
    if (!viewport || !pan || pan.pointerId !== event.pointerId) return
    event.preventDefault()
    viewport.scrollLeft = pan.scrollLeft - (event.clientX - pan.clientX)
    viewport.scrollTop = pan.scrollTop - (event.clientY - pan.clientY)
  }, [])

  const stopPanning = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const viewport = canvasViewportRef.current
    const pan = panRef.current
    if (!viewport || !pan || pan.pointerId !== event.pointerId) return
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId)
    panRef.current = null
    setIsPanning(false)
  }, [])

  const toggleSeparation = useCallback((plate: SeparationExportSelection) => {
    const matches = (other: SeparationExportSelection) => other.name === plate.name && other.kind === plate.kind
    setRemovalPlates((current) =>
      current.some(matches) ? current.filter((item) => !matches(item)) : [...current, plate],
    )
  }, [])

  const isolateSeparation = useCallback((name: string) => {
    setSoloPlate((current) => current === name ? null : name)
  }, [])

  const showAllSeparations = useCallback(() => {
    setRemovalPlates((current) => current.filter(({ kind }) => kind === "crop-marks"))
  }, [])

  const toggleMeasure = useCallback(() => {
    setMeasureActive((current) => !current)
    setSampleMarker(null)
    setMeasurement(null)
    setMeasurementResetToken((current) => current + 1)
  }, [])

  const clearMeasurement = useCallback(() => {
    setMeasurement(null)
    setMeasurementResetToken((current) => current + 1)
  }, [])

  const selectMeasureInk = useCallback((name: string) => {
    setSelectedMeasureInk(name)
    setMeasurement(null)
    setMeasurementResetToken((current) => current + 1)
  }, [])

  const measurementValues = useMemo(() => {
    if (!measurement) return null
    const pointsToMillimetres = 25.4 / 72
    const start = {
      x: measurement.start.xPoints * pointsToMillimetres,
      y: measurement.start.yPoints * pointsToMillimetres,
    }
    if (!measurement.end) return { start, end: null, deltaX: 0, deltaY: 0, length: 0 }
    const end = {
      x: measurement.end.xPoints * pointsToMillimetres,
      y: measurement.end.yPoints * pointsToMillimetres,
    }
    const deltaX = end.x - start.x
    const deltaY = end.y - start.y
    return { start, end, deltaX, deltaY, length: Math.hypot(deltaX, deltaY) }
  }, [measurement])

  const isBusy = status === "starting" || status === "loading"
  const statusText =
    status === "starting"
      ? "Starting local rendering engine…"
      : status === "loading"
        ? "Opening PDF in the local worker…"
        : status === "rendering"
          ? proofPreviewActive
            ? "Updating proof preview…"
            : "Rendering page locally…"
          : "Processed locally in this browser"

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Harlequin PDF Toolbox home">
          <img className="brand__mark" src={harlequinLogo} alt="" />
          <span className="brand__name">HARLEQUIN</span>
          <span className="brand__separator" aria-hidden="true">/</span>
          <span className="brand__tool">PDF Toolbox</span>
        </a>
        <div className="topbar__action">
          <DropZone compact disabled={isBusy} onFile={loadFile} />
          {currentExport?.status === "ready" && canExport ? (
            <a
              className="topbar__export"
              href={currentExport.url}
              download={currentExport.fileName}
              ref={downloadLinkRef}
            >
              Export PDF
            </a>
          ) : (
            <button
              className="topbar__export"
              type="button"
              disabled={!canExport || exporting}
              title={soloPlate ? "Exit Solo to export the edited proof" : "Export the edited PDF"}
              onClick={() => exportSeparations(removalPlates, pageEdits)}
            >
              {exporting ? "Exporting…" : "Export PDF"}
            </button>
          )}
        </div>
      </header>

      {!document ? (
        <section className="welcome-panel">
          <div className="welcome-panel__eyebrow">Browser-native production inspection</div>
          <h1>Your artwork stays on your machine.</h1>
          <p>
            Open a production PDF to render it with MuPDF WebAssembly in a dedicated worker.
            Nothing is uploaded or retained.
          </p>
          <DropZone disabled={isBusy} onFile={loadFile} />
          {isBusy && <div className="status-line spinner-line">{statusText}</div>}
          {error && <div className="error-banner" role="alert">{error}</div>}
          <div className="feature-row" aria-label="Milestone 1 capabilities">
            <span>WASM renderer</span>
            <span>Background worker</span>
            <span>Memory-only files</span>
          </div>
        </section>
      ) : (
        <section className="document-layout">
          <aside className="sidebar">
            <div className="sidebar__section">
              <span className="section-label">Document</span>
              <h2 title={document.fileName}>{document.fileName}</h2>
              <dl className="document-facts">
                <div>
                  <dt>Pages</dt>
                  <dd>{document.pageCount}</dd>
                </div>
                <div>
                  <dt>File size</dt>
                  <dd>{formatBytes(document.fileSize)}</dd>
                </div>
                <div>
                  <dt>Media</dt>
                  <dd>
                    {numberFormatter.format((currentPageSize ?? document.firstPage).mediaWidthMillimetres)} ×{" "}
                    {numberFormatter.format((currentPageSize ?? document.firstPage).mediaHeightMillimetres)} mm
                  </dd>
                </div>
                <div>
                  <dt>Trim</dt>
                  <dd>
                    {numberFormatter.format((currentPageSize ?? document.firstPage).trimWidthMillimetres)} ×{" "}
                    {numberFormatter.format((currentPageSize ?? document.firstPage).trimHeightMillimetres)} mm
                  </dd>
                </div>
                <div>
                  <dt>Bleed</dt>
                  <dd title={currentPageSize?.bleed?.declared ? "Declared PDF BleedBox" : "Calculated from MediaBox and TrimBox"}>
                    {formatBleed((currentPageSize ?? document.firstPage).bleed)}
                  </dd>
                </div>
              </dl>
            </div>

            <PreflightPanel
              key={document.documentId}
              status={preflightStatus}
              progress={preflightProgress}
              preflight={preflight}
              error={preflightError}
              coverageStatus={coverageStatus}
              coverage={coverage}
              coverageError={coverageError}
              processPlates={processPlates}
              removalPlates={removalPlates}
              soloPlate={soloPlate}
              exporting={exporting}
              addCropMarks={addCropMarks}
              onAddCropMarks={setAddCropMarks}
              trimControls={selectedTrimGroup ? (
                <div className="trim-controls">
                  <label className="measurement-target">
                    <span>Trim separation</span>
                    <select
                      value={selectedTrimGroup.name}
                      disabled={Boolean(soloPlate) || exporting}
                      onChange={(event) => setSelectedTrimInk(event.currentTarget.value)}
                    >
                      {trimGroups.map(({ name }) => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                  <div className="trim-controls__actions">
                    <button
                      className="text-button"
                      type="button"
                      disabled={Boolean(soloPlate) || exporting}
                      aria-pressed={trimPickerVisible}
                      onClick={() => setPickingTrim((current) => !current)}
                    >
                      {pickingTrim ? "Cancel outline selection" : trim ? "Pick another outline" : "Fit trim to outline"}
                    </button>
                    {trim && (
                      <button className="text-button" type="button" disabled={Boolean(soloPlate) || exporting}
                        onClick={() => { setTrim(null); setPickingTrim(false) }}>
                        Reset trim
                      </button>
                    )}
                  </div>
                  {trimPickerVisible && <p className="helper-copy">Click one highlighted outline on page 1.</p>}
                  {trimPickerVisible && vectorGeometry?.truncated && (
                    <p className="helper-copy">Some outlines could not be loaded on this page.</p>
                  )}
                  {(trim || addCropMarks) && !trimPickerVisible && <p className="helper-copy">Solid trim · Dashed 3 mm bleed</p>}
                </div>
              ) : measurableSeparationNames.length > 0 && (vectorStatus === "ready" || vectorStatus === "error") ? (
                <p className="helper-copy">{vectorError ?? "Fit trim requires a closed vector outline on page 1."}</p>
              ) : null}
              proofPreviewActive={proofPreviewActive}
              onToggleSeparation={toggleSeparation}
              onIsolateSeparation={isolateSeparation}
              onExitSolo={() => setSoloPlate(null)}
              onShowAllSeparations={showAllSeparations}
              sampleStatus={sampleStatus}
              sample={sample}
              sampleError={sampleError}
            />

            <div className="sidebar__actions">
              <button className="text-button" type="button" onClick={closeDocument}>
                Close document
              </button>
            </div>
          </aside>

          <div className="workspace">
            <div className="workspace__toolbar">
              <div className="page-controls">
                <span>Page 1 of {document.pageCount}</span>
                <div className="zoom-controls" role="group" aria-label="PDF zoom controls">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={zoom <= MIN_ZOOM}
                    onClick={() => updateZoom(zoom - ZOOM_STEP)}
                  >
                    −
                  </button>
                  <span className="zoom-level" aria-live="polite">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={zoom >= MAX_ZOOM}
                    onClick={() => updateZoom(zoom + ZOOM_STEP)}
                  >
                    +
                  </button>
                  <button
                    className="zoom-fit"
                    type="button"
                    aria-label="Zoom to fit"
                    title="Reset zoom to fit"
                    disabled={zoom === 1}
                    onClick={() => updateZoom(1)}
                  >
                    Fit
                  </button>
                  <button
                    className="rotate-left"
                    type="button"
                    aria-label="Rotate 90 degrees left"
                    title="Rotate 90° left"
                    onClick={() => rotatePage(-90)}
                  >
                    ↶
                  </button>
                  <button
                    type="button"
                    aria-label="Rotate 90 degrees right"
                    title="Rotate 90° right"
                    onClick={() => rotatePage(90)}
                  >
                    ↷
                  </button>
                  <button
                    className={`measure-tool ${measureVisible ? "measure-tool--active" : ""}`}
                    type="button"
                    aria-label="Toggle vector measurement tool"
                    aria-pressed={measureVisible}
                    disabled={!selectedMeasurementGroup || proofPreviewActive || trimPickerVisible}
                    title={
                      vectorStatus === "loading"
                        ? "Extracting named-separation vector paths…"
                        : vectorError ??
                          (selectedMeasurementGroup
                            ? "Measure between named-separation vector nodes"
                            : "No measurable non-process separation vector paths were found")
                    }
                    onClick={toggleMeasure}
                  >
                    Measure
                  </button>
                </div>
              </div>
              <div className="workspace__status-group">
                {proofPreviewActive && (
                  <span className="separation-preview-badge">
                    {soloPlate ? "Solo preview" : "Export preview"}
                  </span>
                )}
                <span className={`render-status render-status--${status}`}>{statusText}</span>
              </div>
            </div>
            {measureVisible && selectedMeasurementGroup && (
              <section className="measurement-panel" aria-label="Vector measurement">
                <div className="measurement-panel__heading">
                  <div>
                    <strong>Vector measure</strong>
                    <span>{selectedMeasurementGroup.nodes.length.toLocaleString()} snap nodes</span>
                  </div>
                  <button type="button" onClick={toggleMeasure} aria-label="Close measurement tool">
                    ×
                  </button>
                </div>
                <label className="measurement-target">
                  <span>Snap to</span>
                  <select
                    value={selectedMeasurementGroup.name}
                    onChange={(event) => selectMeasureInk(event.target.value)}
                  >
                    {measurementGroups.map((group) => (
                      <option key={group.name} value={group.name}>
                        {group.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!measurementValues ? (
                  <p>Click a highlighted node, then click the second node.</p>
                ) : (
                  <>
                    <dl className="measurement-values">
                      <div>
                        <dt>Start X / Y</dt>
                        <dd>
                          {measurementFormatter.format(measurementValues.start.x)} /{" "}
                          {measurementFormatter.format(measurementValues.start.y)} mm
                        </dd>
                      </div>
                      <div>
                        <dt>End X / Y</dt>
                        <dd>
                          {measurementValues.end
                            ? `${measurementFormatter.format(measurementValues.end.x)} / ${measurementFormatter.format(measurementValues.end.y)} mm`
                            : "Choose a second node"}
                        </dd>
                      </div>
                      {measurementValues.end && (
                        <>
                          <div>
                            <dt>ΔX / ΔY</dt>
                            <dd>
                              {measurementFormatter.format(measurementValues.deltaX)} /{" "}
                              {measurementFormatter.format(measurementValues.deltaY)} mm
                            </dd>
                          </div>
                          <div className="measurement-values__length">
                            <dt>Length</dt>
                            <dd>{measurementFormatter.format(measurementValues.length)} mm</dd>
                          </div>
                        </>
                      )}
                    </dl>
                    <button className="measurement-clear" type="button" onClick={clearMeasurement}>
                      Clear measurement
                    </button>
                  </>
                )}
              </section>
            )}
            <div
              className={`canvas-viewport ${isSpacePressed && zoom > 1 ? "canvas-viewport--pan-ready" : ""} ${isPanning ? "canvas-viewport--panning" : ""}`}
              ref={canvasViewportRef}
              title={zoom > 1 ? "Hold Space and drag to move around the artwork" : undefined}
              onPointerDownCapture={startPanning}
              onPointerMove={movePanning}
              onPointerUp={stopPanning}
              onPointerCancel={stopPanning}
            >
              <div className="canvas-stage">
                {renderedPage && (
                  <div
                    className={`canvas-stack ${preflightStatus === "ready" && ((!proofPreviewActive && !measureActive) || trimPickerVisible) ? "canvas-stack--inspectable" : ""}`}
                    onPointerDown={(event) => {
                      if (
                        preflightStatus !== "ready" ||
                        proofPreviewActive ||
                        measureActive ||
                        trimPickerVisible ||
                        isSpacePressed ||
                        isPanning
                      ) return
                      const bounds = event.currentTarget.getBoundingClientRect()
                      const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width))
                      const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height))
                      setSampleMarker({ x, y })
                      const pagePoint = mapRotatedPointToPage(x, y, rotation)
                      sampleColor(
                        renderedPage.pageIndex,
                        pagePoint.x * document.firstPage.widthPoints,
                        pagePoint.y * document.firstPage.heightPoints,
                      )
                    }}
                  >
                    <PdfCanvas {...renderedPage} />
                    <div className="interaction-layer" aria-hidden="true">
                      {sampleMarker && (
                        <span
                          className="sample-marker"
                          style={{ left: `${sampleMarker.x * 100}%`, top: `${sampleMarker.y * 100}%` }}
                        />
                      )}
                    </div>
                    {!soloPlate && renderedPage.pdfToView && (
                      <TrimOverlay
                        width={renderedPage.cssWidth}
                        height={renderedPage.cssHeight}
                        transform={renderedPage.pdfToView}
                        outlines={trimPickerVisible && !exporting ? selectedTrimGroup?.outlines ?? [] : []}
                        boxes={renderedPage.proofBoxes}
                        onPick={(outline) => { setTrim(outline.bounds); setPickingTrim(false) }}
                      />
                    )}
                    {measureVisible && selectedMeasurementGroup && (
                      <Suspense fallback={null}>
                        <MeasureOverlay
                          width={renderedPage.cssWidth}
                          height={renderedPage.cssHeight}
                          pageWidthPoints={document.firstPage.widthPoints}
                          pageHeightPoints={document.firstPage.heightPoints}
                          rotation={renderedPage.rotation}
                          group={selectedMeasurementGroup}
                          resetToken={measurementResetToken}
                          onChange={setMeasurement}
                        />
                      </Suspense>
                    )}
                  </div>
                )}
              </div>
              {(status === "loading" || status === "rendering") && (
                <div className="render-loader" role="status">
                  <span className="spinner" />
                  {statusText}
                </div>
              )}
              {error && <div className="error-banner" role="alert">{error}</div>}
              {currentExport?.status === "error" && (
                <div className="error-banner" role="alert">{currentExport.message}</div>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  )
}

export default App
