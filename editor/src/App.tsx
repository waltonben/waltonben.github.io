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
import { ArtworkOverlay } from "./components/ArtworkOverlay"
import { DropZone } from "./components/DropZone"
import type { MeasurementSelection } from "./components/MeasureOverlay"
import { PdfCanvas } from "./components/PdfCanvas"
import { PreflightPanel } from "./components/PreflightPanel"
import { CmykConversion } from "./components/CmykConversion"
import { TrimOverlay } from "./components/TrimOverlay"
import { usePdfWorker } from "./hooks/usePdfWorker"
import {
  editedProofKey,
  type ArtworkEdit,
  type PageEdits,
  type PageRotation,
  type PageSize,
  type PathCommand,
  type SeparationExportSelection,
  type TrimSelection,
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
const MAX_ARTWORK_UNDOS = 50
type ArtworkHistory = { past: ArtworkEdit[][]; edits: ArtworkEdit[]; future: ArtworkEdit[][] }
const EMPTY_ARTWORK_HISTORY: ArtworkHistory = { past: [], edits: [], future: [] }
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
    convertedProfile,
    convertingColors,
    conversionError,
    convertColors,
    loadFile,
    renderPage,
    inspectDocument,
    inspectCoverage,
    sampleColor,
    clearSample,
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
  const [pageIndex, setPageIndex] = useState(0)
  const [pageNumberInput, setPageNumberInput] = useState("1")
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState<PageRotation>(0)
  const [isSpacePressed, setIsSpacePressed] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [sampleMarker, setSampleMarker] = useState<{ x: number; y: number } | null>(null)
  const [soloPlate, setSoloPlate] = useState<string | null>(null)
  const [removalPlates, setRemovalPlates] = useState<SeparationExportSelection[]>([])
  const [trim, setTrim] = useState<TrimSelection | null>(null)
  const [addCropMarks, setAddCropMarks] = useState(false)
  const [fixBleed, setFixBleed] = useState(false)
  const [pickingTrim, setPickingTrim] = useState(false)
  const [selectedTrimInk, setSelectedTrimInk] = useState("")
  const [measureActive, setMeasureActive] = useState(false)
  const [selectedMeasureInk, setSelectedMeasureInk] = useState("")
  const [measurement, setMeasurement] = useState<MeasurementSelection | null>(null)
  const [measurementResetToken, setMeasurementResetToken] = useState(0)
  const [artworkMode, setArtworkMode] = useState(false)
  const [artworkNodes, setArtworkNodes] = useState(false)
  const [selectedArtwork, setSelectedArtwork] = useState<number | null>(null)
  const [artworkHistory, setArtworkHistory] = useState(EMPTY_ARTWORK_HISTORY)
  const artworkEdits = artworkHistory.edits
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
  const artworkOnly = useMemo<PageEdits | undefined>(() => artworkEdits.length ? {
    trim: null, cropMarks: false, fixBleed: false, artwork: artworkEdits,
  } : undefined, [artworkEdits])
  const pageEdits = useMemo<PageEdits>(() => ({
    trim, cropMarks: addCropMarks, fixBleed, artwork: artworkOnly?.artwork,
  }), [trim, addCropMarks, fixBleed, artworkOnly])
  const proofKey = editedProofKey(removalPlates, pageEdits, convertedProfile)
  const baseProofKey = editedProofKey([], undefined, convertedProfile)
  const activePage = renderedPage?.pageIndex === pageIndex ? renderedPage : null
  const artworkReport = activePage?.artwork
  const artworkPaths = useMemo(() => {
    const changes = new Map(artworkEdits.filter((edit) => edit.pageIndex === pageIndex).map(({ id, commands }) => [id, commands]))
    return (artworkReport?.paths ?? []).flatMap((shape) => {
      const commands = changes.get(shape.id)
      return commands === null ? [] : [commands ? { ...shape, commands } : shape]
    })
  }, [artworkEdits, artworkReport, pageIndex])
  const selectedPath = artworkPaths.find(({ id }) => id === selectedArtwork)
  const proofError = activePage?.removalKey === proofKey ? activePage.exportError : null
  const trimPickerVisible = pickingTrim && !soloPlate
  const canExport = !soloPlate && !trimPickerVisible && !convertingColors && Boolean(proofKey) && status === "ready"
    && activePage?.removalKey === proofKey && !proofError
  const currentExport = separationExport.status !== "idle" && separationExport.key === proofKey
    ? separationExport
    : null
  const exporting = separationExport.status === "working"
  const downloadUrl = currentExport?.status === "ready" ? currentExport.url : null
  const proofPreviewActive = Boolean(proofKey || soloPlate)
  const filteredArtwork = Boolean(editedProofKey(removalPlates, pageEdits) || soloPlate)
  const measureVisible = measureActive && !filteredArtwork && !trimPickerVisible && !artworkMode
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
  const measurementGroups = useMemo(() => vectorGeometry?.pageIndex === pageIndex ? vectorGeometry.groups : [], [vectorGeometry, pageIndex])
  const selectedMeasurementGroup =
    measurementGroups.find((group) => group.name === selectedMeasureInk) ?? null
  const trimGroups = measurementGroups.filter((group) => group.outlines.length > 0)
  const preferredTrimGroup = trimGroups.find(({ name }) => /cut external/i.test(name))
    ?? trimGroups.find(({ name }) => preflight?.spotColors.some((spot) => spot.name === name && spot.role === "technical"))
    ?? trimGroups[0]
  const selectedTrimGroup = trimGroups.find(({ name }) => name === selectedTrimInk) ?? preferredTrimGroup
  const currentPageSize = activePage?.pageSize ?? (pageIndex === 0 ? document?.firstPage : undefined)
  const renderedCssWidth = activePage?.cssWidth
  const renderedCssHeight = activePage?.cssHeight
  const renderedZoom = activePage?.zoom
  const renderedRotation = activePage?.rotation
  const pageOptionsVisible = preflightStatus === "ready" && !soloPlate && !trimPickerVisible
  const artworkModeAvailable = preflightStatus === "ready" && !soloPlate && !trimPickerVisible
    && !trim && !addCropMarks && !fixBleed && !removalPlates.length && !convertingColors && !exporting
  const artworkBusy = status !== "ready" || exporting || isSpacePressed || isPanning
  const marksHaveInk = addCropMarks && activePage?.proofBoxes && activePage.removalKey === proofKey && !proofError
    ? activePage.pageSize.mediaWidthMillimetres > activePage.pageSize.trimWidthMillimetres + 6.1
    : null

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
    if (!document || convertingColors || viewportSize.width === 0 || viewportSize.height === 0) return
    renderPage(
      pageIndex,
      viewportSize.width,
      viewportSize.height,
      zoom,
      rotation,
      window.devicePixelRatio || 1,
      preflightStatus === "ready" ? soloHiddenSeparations : [],
      preflightStatus === "ready" && Boolean(soloPlate),
      pageOptionsVisible ? removalPlates : [],
      pageOptionsVisible ? pageEdits : artworkOnly,
      artworkMode,
    )
  }, [
    document,
    convertingColors,
    artworkMode,
    artworkOnly,
    pageEdits,
    pageIndex,
    pageOptionsVisible,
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
    setPageIndex(0)
    setPageNumberInput("1")
    setSoloPlate(null)
    setRemovalPlates([])
    setTrim(null)
    setAddCropMarks(false)
    setFixBleed(false)
    setPickingTrim(false)
    setSelectedTrimInk("")
    setMeasureActive(false)
    setSelectedMeasureInk("")
    setMeasurement(null)
    setMeasurementResetToken(0)
    setArtworkMode(false)
    setArtworkNodes(false)
    setSelectedArtwork(null)
    setArtworkHistory(EMPTY_ARTWORK_HISTORY)
    setZoom(1)
    setRotation(0)
  }, [document, inspectDocument])

  useEffect(() => {
    if (preflightStatus !== "ready" || !preflight) return
    if (!preflight.processColors.length) {
      setRemovalPlates((current) => current.some(({ kind }) => kind === "process")
        ? current.filter(({ kind }) => kind !== "process")
        : current)
    }
    const outsideScan = pageIndex >= preflight.scannedPages
    if (outsideScan || measurableSeparationNames.length > 0) {
      extractVectorPaths(pageIndex, outsideScan ? [] : measurableSeparationNames)
    }
    inspectCoverage(pageIndex)
  }, [extractVectorPaths, inspectCoverage, measurableSeparationNames, pageIndex, preflight, preflightStatus])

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

  const goToPage = (nextPage: number) => {
    if (!document || !Number.isInteger(nextPage) || nextPage < 0 || nextPage >= document.pageCount) return
    setPageNumberInput(String(nextPage + 1))
    if (nextPage === pageIndex) return
    setPageIndex(nextPage)
    setSelectedArtwork(null)
    setPickingTrim(false)
    setSampleMarker(null)
    clearSample()
    setMeasurement(null)
    setMeasurementResetToken((current) => current + 1)
  }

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

  const setPathGeometry = (id: number, commands: PathCommand[] | null) => {
    setArtworkHistory((history) => ({
      edits: [...history.edits.filter((edit) => edit.id !== id || edit.pageIndex !== pageIndex), { pageIndex, id, commands }],
      past: [...history.past, history.edits].slice(-MAX_ARTWORK_UNDOS),
      future: [],
    }))
    if (commands === null) setSelectedArtwork(null)
  }

  const undoArtwork = () => setArtworkHistory((history) => {
    const edits = history.past.at(-1)
    return edits ? { edits, past: history.past.slice(0, -1), future: [history.edits, ...history.future] } : history
  })

  const redoArtwork = () => setArtworkHistory((history) => {
    const edits = history.future[0]
    return edits ? { edits, past: [...history.past, history.edits], future: history.future.slice(1) } : history
  })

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
        <a className="brand" href={import.meta.env.BASE_URL} aria-label="Harlequin Artwork Editor home">
          <img className="brand__mark" src={harlequinLogo} alt="" />
          <span className="brand__name">HARLEQUIN</span>
          <span className="brand__separator" aria-hidden="true">/</span>
          <span className="brand__tool">Artwork Editor</span>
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
              title={proofError ? "This selection is available for preview only" : soloPlate ? "Exit Solo to export the edited proof" : "Export the edited PDF"}
              onClick={() => exportSeparations(removalPlates, pageEdits)}
            >
              {exporting ? "Exporting…" : "Export PDF"}
            </button>
          )}
        </div>
      </header>

      {!document ? (
        <section className="welcome-panel">
          <h1>Open production artwork</h1>
          <p>
            Open a PDF to inspect its artwork and separations. The file stays on your machine.
          </p>
          <DropZone disabled={isBusy} onFile={loadFile} />
          {isBusy && <div className="status-line spinner-line">{statusText}</div>}
          {error && <div className="error-banner" role="alert">{error}</div>}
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
                    {currentPageSize ? `${numberFormatter.format(currentPageSize.mediaWidthMillimetres)} × ${numberFormatter.format(currentPageSize.mediaHeightMillimetres)} mm` : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Trim</dt>
                  <dd>
                    {currentPageSize ? `${numberFormatter.format(currentPageSize.trimWidthMillimetres)} × ${numberFormatter.format(currentPageSize.trimHeightMillimetres)} mm` : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Bleed</dt>
                  <dd title={activePage?.proofBoxes ? "Bleed area around the trim" : currentPageSize?.bleed?.declared ? "Declared PDF BleedBox" : "Calculated from MediaBox and TrimBox"}>
                    {currentPageSize ? formatBleed(currentPageSize.bleed) : "—"}
                  </dd>
                </div>
              </dl>
              <label className="printer-mark">
                <input
                  type="checkbox"
                  checked={fixBleed}
                disabled={artworkMode || preflightStatus !== "ready" || Boolean(soloPlate) || exporting}
                  onChange={(event) => { setPickingTrim(false); setFixBleed(event.currentTarget.checked) }}
                />
                Fix bleed
              </label>
              {fixBleed && <p className="helper-copy printer-mark__note">Reveal existing artwork up to 3 mm beyond the trim.</p>}
              {trim && (
                <div className="trim-controls__actions">
                  {document.pageCount > 1 && <span className="helper-copy">Trim from page {trim.pageIndex + 1} applied to all pages.</span>}
                  <button className="text-button" type="button" disabled={Boolean(soloPlate) || exporting}
                    onClick={() => { setTrim(null); setPickingTrim(false) }}>
                    Reset trim
                  </button>
                </div>
              )}
            </div>

            {artworkMode ? (
              <section className="sidebar__section artwork-tools" aria-label="Path editing">
                <h3>Path editing</h3>
                {artworkReport && artworkPaths.length > 0 ? (
                  <>
                    <label className="measurement-target">
                      <span>Select path</span>
                      <select value={selectedPath?.id ?? ""} disabled={artworkBusy}
                        onChange={(event) => setSelectedArtwork(event.target.value === "" ? null : Number(event.target.value))}>
                        <option value="">Choose a path</option>
                        {artworkPaths.map(({ id, fill, stroke }, index) => (
                          <option key={id} value={id}>Path {index + 1} · {fill && stroke ? "Fill and stroke" : fill ? "Fill" : "Stroke"}</option>
                        ))}
                      </select>
                    </label>
                    <div className="artwork-tools__actions">
                      <button type="button" aria-pressed={!artworkNodes} onClick={() => setArtworkNodes(false)}>Move / resize</button>
                      <button type="button" aria-pressed={artworkNodes} onClick={() => setArtworkNodes(true)}>Edit nodes</button>
                    </div>
                    <p className="helper-copy">{artworkNodes ? "Select a path, then drag its nodes or curve handles." : "Drag a path to move it. Drag a corner handle to resize it."}</p>
                  </>
                ) : (
                  <p className="helper-copy">{artworkReport ? artworkReport.note ?? "No selectable paths on this page." : "Finding editable paths…"}</p>
                )}
                {artworkPaths.length > 0 && artworkReport?.note && <p className="helper-copy">{artworkReport.note}</p>}
                <div className="artwork-tools__actions">
                  <button type="button" onClick={undoArtwork} disabled={artworkBusy || !artworkHistory.past.length}>Undo</button>
                  <button type="button" onClick={redoArtwork} disabled={artworkBusy || !artworkHistory.future.length}>Redo</button>
                  <button type="button" disabled={artworkBusy || !selectedPath}
                    onClick={() => selectedPath && setPathGeometry(selectedPath.id, null)}>Delete path</button>
                </div>
              </section>
            ) : <>
            {!!artworkEdits.length && <p className="helper-copy artwork-tools__note">Reopen the exported PDF to refresh coverage and measure or fit trim to edited paths.</p>}
            <PreflightPanel
              key={document.documentId}
              status={preflightStatus}
              progress={preflightProgress}
              preflight={preflight}
              error={preflightError}
              coverageStatus={coverageStatus}
              coverage={coverage?.pageIndex === pageIndex ? coverage : null}
              coverageError={coverageError}
              processPlates={processPlates}
              removalPlates={removalPlates}
              soloPlate={soloPlate}
              exporting={exporting || convertingColors}
              colorConversion={preflight && (
                <CmykConversion
                  preflight={preflight}
                  profileName={convertedProfile}
                  working={convertingColors}
                  error={conversionError}
                  disabled={exporting || Boolean(soloPlate) || trimPickerVisible || artworkEdits.length > 0}
                  onConvert={(convert) => { setArtworkHistory(EMPTY_ARTWORK_HISTORY); convertColors(convert) }}
                />
              )}
              addCropMarks={addCropMarks}
              marksHaveInk={marksHaveInk}
              onAddCropMarks={(enabled) => { setPickingTrim(false); setAddCropMarks(enabled) }}
              trimControls={artworkEdits.length ? null : selectedTrimGroup ? (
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
                  </div>
                  {trimPickerVisible && <p className="helper-copy">Click one highlighted outline to fit the trim on all pages.</p>}
                  {trimPickerVisible && vectorGeometry?.truncated && (
                    <p className="helper-copy">Some outlines could not be loaded on this page.</p>
                  )}
                  {(trim || addCropMarks || fixBleed) && !trimPickerVisible && <p className="helper-copy">Solid trim · Dashed 3 mm bleed</p>}
                </div>
              ) : measurableSeparationNames.length > 0 && (vectorStatus === "ready" || vectorStatus === "error") ? (
                <p className="helper-copy">{vectorError ?? "Fit trim requires a closed or connected vector outline on this page."}</p>
              ) : null}
              proofPreviewActive={filteredArtwork || trimPickerVisible}
              onToggleSeparation={toggleSeparation}
              onIsolateSeparation={isolateSeparation}
              onExitSolo={() => setSoloPlate(null)}
              onShowAllSeparations={showAllSeparations}
              sampleStatus={sampleStatus}
              sample={sample}
              sampleError={sampleError}
            />
            </>}

            <div className="sidebar__actions">
              <button className="text-button" type="button" onClick={closeDocument}>
                Close document
              </button>
            </div>
          </aside>

          <div className="workspace">
            <div className="workspace__toolbar">
              <div className="page-controls">
                {document.pageCount === 1 ? <span>Page 1 of 1</span> : (
                  <form className="page-navigation" aria-label="PDF page navigation" onSubmit={(event) => {
                    event.preventDefault()
                    goToPage(Number(pageNumberInput) - 1)
                  }}>
                    <button type="button" aria-label="Previous page" title="Previous page"
                      disabled={pageIndex === 0} onClick={() => goToPage(pageIndex - 1)}>‹</button>
                    <span>Page</span>
                    <input type="number" inputMode="numeric" min={1} max={document.pageCount} required
                      aria-label="Page number" value={pageNumberInput}
                      onChange={(event) => setPageNumberInput(event.currentTarget.value)}
                      onBlur={() => setPageNumberInput(String(pageIndex + 1))} />
                    <span>of {document.pageCount}</span>
                    <button type="button" aria-label="Next page" title="Next page"
                      disabled={pageIndex >= document.pageCount - 1} onClick={() => goToPage(pageIndex + 1)}>›</button>
                  </form>
                )}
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
                    disabled={artworkMode || !selectedMeasurementGroup || filteredArtwork || trimPickerVisible || convertingColors}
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
                  <button
                    type="button"
                    className={`measure-tool ${artworkMode ? "measure-tool--active" : ""}`}
                    disabled={!artworkMode && !artworkModeAvailable}
                    title={!artworkModeAvailable && !artworkMode ? "Clear prepress preview changes before editing artwork" : "Select and edit PDF paths"}
                    aria-pressed={artworkMode}
                    onClick={() => { setArtworkMode(!artworkMode); setSampleMarker(null); setMeasureActive(false); setSelectedArtwork(null) }}
                  >
                    Edit paths
                  </button>
                </div>
              </div>
              <div className="workspace__status-group">
                {(proofPreviewActive || trimPickerVisible) && (
                  <span className="separation-preview-badge">
                    {soloPlate ? "Solo preview" : trimPickerVisible ? "Select trim outline" : proofError ? "Separation preview" : "Export preview"}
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
                {activePage && (
                  <div
                    className={`canvas-stack ${preflightStatus === "ready" && ((!filteredArtwork && !measureActive) || trimPickerVisible) ? "canvas-stack--inspectable" : ""}`}
                    onPointerDown={(event) => {
                      if (
                        preflightStatus !== "ready" ||
                        filteredArtwork ||
                        convertingColors ||
                        measureActive ||
                        trimPickerVisible ||
                        artworkMode ||
                        status !== "ready" ||
                        isSpacePressed ||
                        isPanning
                      ) return
                      const bounds = event.currentTarget.getBoundingClientRect()
                      const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width))
                      const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height))
                      setSampleMarker({ x, y })
                      const pagePoint = mapRotatedPointToPage(x, y, activePage.rotation)
                      sampleColor(
                        pageIndex,
                        pagePoint.x * activePage.pageSize.widthPoints,
                        pagePoint.y * activePage.pageSize.heightPoints,
                      )
                    }}
                  >
                    <PdfCanvas {...activePage} />
                    <div className="interaction-layer" aria-hidden="true">
                      {sampleMarker && (
                        <span
                          className="sample-marker"
                          style={{ left: `${sampleMarker.x * 100}%`, top: `${sampleMarker.y * 100}%` }}
                        />
                      )}
                    </div>
                    {!soloPlate && activePage.pdfToView && (
                      <TrimOverlay
                        width={activePage.cssWidth}
                        height={activePage.cssHeight}
                        transform={activePage.pdfToView}
                        outlines={trimPickerVisible && !exporting && activePage.removalKey === baseProofKey ? selectedTrimGroup?.outlines ?? [] : []}
                        boxes={activePage.proofBoxes}
                        onPick={(outline) => { setTrim({ pageIndex, bounds: outline.bounds }); setPickingTrim(false) }}
                      />
                    )}
                    {artworkMode && artworkReport && activePage.pdfToView && (
                      <ArtworkOverlay
                        key={pageIndex}
                        width={activePage.cssWidth}
                        height={activePage.cssHeight}
                        transform={activePage.pdfToView}
                        paths={artworkPaths}
                        selected={selectedPath}
                        nodes={artworkNodes}
                        disabled={artworkBusy}
                        onSelect={setSelectedArtwork}
                        onEdit={setPathGeometry}
                      />
                    )}
                    {measureVisible && selectedMeasurementGroup && (
                      <Suspense fallback={null}>
                        <MeasureOverlay
                          width={activePage.cssWidth}
                          height={activePage.cssHeight}
                          pageWidthPoints={activePage.pageSize.widthPoints}
                          pageHeightPoints={activePage.pageSize.heightPoints}
                          rotation={activePage.rotation}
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
              {!soloPlate && !trimPickerVisible && proofError && (
                <div className="proof-notice" role="status">Preview only. {proofError}</div>
              )}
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
