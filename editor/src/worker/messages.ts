export const MAX_FILE_MEGABYTES = 500
export const MAX_FILE_BYTES = MAX_FILE_MEGABYTES * 1024 * 1024
export type PageRotation = 0 | 90 | 180 | 270
export type PdfBox = [number, number, number, number]
export type PdfMatrix = [number, number, number, number, number, number]
export type PdfPoint = [number, number]
export type PathCommand = ["M" | "L", number, number] | ["C", number, number, number, number, number, number] | ["Z"]
export type ArtworkPath = {
  id: number
  commands: PathCommand[]
  matrix: PdfMatrix
  fill: boolean
  stroke: boolean
  evenOdd: boolean
  close: boolean
}
export type ArtworkPathReport = { paths: ArtworkPath[]; note?: string }
export type ArtworkEdit = { pageIndex: number; id: number; commands: PathCommand[] | null }
export const POINTS_PER_MM = 72 / 25.4
export const BLEED_POINTS = 3 * POINTS_PER_MM

export type TrimSelection = { pageIndex: number; bounds: PdfBox }
export type PageEdits = { trim: TrimSelection | null; cropMarks: boolean; fixBleed: boolean; artwork?: ArtworkEdit[] }

export function changesPageBoxes(edits?: PageEdits) {
  return Boolean(edits?.trim || edits?.cropMarks || edits?.fixBleed)
}

export function hasPageEdits(edits?: PageEdits) {
  return changesPageBoxes(edits) || Boolean(edits?.artwork?.length)
}

export function editedProofKey(plates: SeparationExportSelection[], pageEdits?: PageEdits, cmykProfile?: string | null) {
  if (cmykProfile) return JSON.stringify([plates, pageEdits ?? null, cmykProfile])
  if (hasPageEdits(pageEdits)) return JSON.stringify([plates, pageEdits])
  return plates.length ? JSON.stringify(plates) : null
}

export type DocumentSummary = {
  documentId: string
  fileName: string
  fileSize: number
  pageCount: number
  firstPage: PageSize
}

export type PageSize = {
  widthPoints: number
  heightPoints: number
  widthMillimetres: number
  heightMillimetres: number
  mediaWidthMillimetres: number
  mediaHeightMillimetres: number
  trimWidthMillimetres: number
  trimHeightMillimetres: number
  bleed: {
    topMillimetres: number
    rightMillimetres: number
    bottomMillimetres: number
    leftMillimetres: number
    source: "BleedBox" | "MediaBox"
    declared: boolean
  } | null
}

export type ColorModel = "CMYK" | "RGB" | "Gray" | "Mixed" | "NChannel" | "Unknown"

export type OutputIntentInfo = {
  subtype?: string
  outputCondition?: string
  outputConditionIdentifier?: string
  registryName?: string
  info?: string
  profileName?: string
  profileModel: Exclude<ColorModel, "Mixed">
  components?: number
  iccVersion?: string
  profileClass?: string
  embeddedProfile: boolean
}

export type ColorSpaceInfo = {
  name: string
  type: string
  components: number
  occurrences: number
  pages: number[]
  usages: string[]
}

export type SpotColorInfo = {
  name: string
  alternateSpace?: string
  previewColor?: string
  occurrences: number
  pages: number[]
  usages: string[]
  status: "used" | "declared"
  role: "ink" | "technical"
}

export type InkCoverageChannel = {
  name: string
  kind: "process" | "spot" | "technical"
  coveragePercent: number
  hasArtworkInk: boolean
  solidAreaSquareMillimetres: number
}

export type InkCoverageReport = {
  documentId: string
  pageIndex: number
  dpi: number
  channels: InkCoverageChannel[]
  notes: string[]
}

export type DocumentPreflight = {
  documentId: string
  classification: ColorModel
  pdfStandard?: string
  outputIntents: OutputIntentInfo[]
  embeddedObjectProfiles: string[]
  colorSpaces: ColorSpaceInfo[]
  spotColors: SpotColorInfo[]
  processColors: string[]
  cropMarks: boolean
  scannedPages: number
  totalPages: number
  warnings: string[]
}

export type ColorSample = {
  documentId: string
  pageIndex: number
  xPoints: number
  yPoints: number
  xMillimetres: number
  yMillimetres: number
  model: "CMYK" | "RGB"
  channels: Array<{ name: string; value: number; unit: "%" | "8-bit" }>
  note?: string
}

export type VectorNode = {
  id: number
  xPoints: number
  yPoints: number
}

export type VectorPathGroup = {
  name: string
  pathCount: number
  nodes: VectorNode[]
  outlines: VectorOutline[]
}

export type VectorOutline = { path: string; bounds: PdfBox }

export type VectorGeometryReport = {
  documentId: string
  pageIndex: number
  groups: VectorPathGroup[]
  truncated: boolean
  notes: string[]
}

export type LoadDocumentRequest = {
  type: "LOAD_DOCUMENT"
  requestId: number
  documentId: string
  file: File
  bytes: ArrayBuffer
}

export type RenderPageRequest = {
  type: "RENDER_PAGE"
  requestId: number
  documentId: string
  pageIndex: number
  targetCssWidth: number
  targetCssHeight: number
  zoom: number
  rotation: PageRotation
  pixelRatio: number
  hiddenSeparations: string[]
  overprintSimulation: boolean
  removalPlates: SeparationExportSelection[]
  pageEdits?: PageEdits
  inspectArtwork?: boolean
}

export type CloseDocumentRequest = {
  type: "CLOSE_DOCUMENT"
  requestId: number
  documentId?: string
}

export type PreflightDocumentRequest = {
  type: "PREFLIGHT_DOCUMENT"
  requestId: number
  documentId: string
}

export type InkCoverageRequest = {
  type: "CALCULATE_INK_COVERAGE"
  requestId: number
  documentId: string
  pageIndex: number
}

export type SampleColorRequest = {
  type: "SAMPLE_COLOR"
  requestId: number
  documentId: string
  pageIndex: number
  xPoints: number
  yPoints: number
}

export type ExtractVectorPathsRequest = {
  type: "EXTRACT_VECTOR_PATHS"
  requestId: number
  documentId: string
  pageIndex: number
  separationNames: string[]
}

export type SeparationExportSelection = { name: string; kind: "spot" | "process" | "crop-marks" }

export type ExportSeparationRequest = {
  type: "EXPORT_WITHOUT_SEPARATIONS"
  requestId: number
  documentId: string
  plates: SeparationExportSelection[]
  pageEdits?: PageEdits
}

export type ConvertColorsRequest = {
  type: "CONVERT_RGB_TO_CMYK"
  requestId: number
  documentId: string
  convert: boolean
}

export type SeparationExportStatus =
  | { status: "idle" }
  | { status: "working"; key: string }
  | { status: "ready"; key: string; url: string; fileName: string }
  | { status: "error"; key: string; message: string }

export type WorkerRequest =
  | LoadDocumentRequest
  | RenderPageRequest
  | PreflightDocumentRequest
  | InkCoverageRequest
  | SampleColorRequest
  | ExtractVectorPathsRequest
  | CloseDocumentRequest
  | ExportSeparationRequest
  | ConvertColorsRequest

export type WorkerReadyResponse = {
  type: "WORKER_READY"
}

export type DocumentLoadedResponse = {
  type: "DOCUMENT_LOADED"
  requestId: number
  document: DocumentSummary
}

export type PageRenderedResponse = {
  type: "PAGE_RENDERED"
  requestId: number
  documentId: string
  pageIndex: number
  width: number
  height: number
  cssWidth: number
  cssHeight: number
  zoom: number
  rotation: PageRotation
  renderScale: number
  separationPreview: boolean
  removalKey: string | null
  exportError: string | null
  pdfToView: PdfMatrix | null
  artwork: ArtworkPathReport | null
  pageSize: PageSize
  proofBoxes: { trim: PdfBox; bleed: PdfBox } | null
  pixels: ArrayBuffer
}

export type DocumentClosedResponse = {
  type: "DOCUMENT_CLOSED"
  requestId: number
}

export type PreflightProgressResponse = {
  type: "PREFLIGHT_PROGRESS"
  requestId: number
  documentId: string
  completedPages: number
  totalPages: number
}

export type PreflightCompletedResponse = {
  type: "PREFLIGHT_COMPLETED"
  requestId: number
  preflight: DocumentPreflight
}

export type ColorSampledResponse = {
  type: "COLOR_SAMPLED"
  requestId: number
  sample: ColorSample
}

export type InkCoverageCompletedResponse = {
  type: "INK_COVERAGE_COMPLETED"
  requestId: number
  coverage: InkCoverageReport
}

export type VectorPathsExtractedResponse = {
  type: "VECTOR_PATHS_EXTRACTED"
  requestId: number
  geometry: VectorGeometryReport
}

export type SeparationExportedResponse = {
  type: "SEPARATION_EXPORTED"
  requestId: number
  documentId: string
  bytes: ArrayBuffer
}

export type ColorsConvertedResponse = {
  type: "COLORS_CONVERTED"
  requestId: number
  profileName: string | null
  preflight: DocumentPreflight
}

export type WorkerErrorResponse = {
  type: "WORKER_ERROR"
  requestId?: number
  scope: "worker" | "document" | "render" | "preflight" | "sample" | "coverage" | "vector" | "export" | "conversion"
  code:
    | "INVALID_FILE"
    | "PASSWORD_REQUIRED"
    | "DOCUMENT_TOO_LARGE"
    | "NO_DOCUMENT"
    | "STALE_DOCUMENT"
    | "RENDER_FAILED"
    | "REMOVAL_PREVIEW_FAILED"
    | "PREFLIGHT_FAILED"
    | "SAMPLE_FAILED"
    | "COVERAGE_FAILED"
    | "VECTOR_EXTRACTION_FAILED"
    | "SEPARATION_EXPORT_FAILED"
    | "UNKNOWN"
  message: string
}

export type WorkerResponse =
  | WorkerReadyResponse
  | DocumentLoadedResponse
  | PageRenderedResponse
  | PreflightProgressResponse
  | PreflightCompletedResponse
  | ColorSampledResponse
  | InkCoverageCompletedResponse
  | VectorPathsExtractedResponse
  | DocumentClosedResponse
  | SeparationExportedResponse
  | ColorsConvertedResponse
  | WorkerErrorResponse
