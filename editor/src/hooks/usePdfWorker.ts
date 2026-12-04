import { useCallback, useEffect, useRef, useState } from "react"
import {
  MAX_FILE_BYTES,
  MAX_FILE_MEGABYTES,
  editedProofKey,
  type ColorSample,
  type DocumentPreflight,
  type DocumentSummary,
  type InkCoverageReport,
  type PageRotation,
  type PageEdits,
  type PageRenderedResponse,
  type SeparationExportSelection,
  type SeparationExportStatus,
  type VectorGeometryReport,
  type WorkerRequest,
  type WorkerResponse,
} from "../worker/messages"

type ViewerStatus = "starting" | "idle" | "loading" | "rendering" | "ready" | "error"

type RenderedPage = {
  documentId: string
  pageIndex: number
  width: number
  height: number
  cssWidth: number
  cssHeight: number
  zoom: number
  rotation: PageRotation
  separationPreview: boolean
  removalKey: string | null
  exportError: PageRenderedResponse["exportError"]
  pdfToView: PageRenderedResponse["pdfToView"]
  artwork: PageRenderedResponse["artwork"]
  proofBoxes: PageRenderedResponse["proofBoxes"]
  pageSize: PageRenderedResponse["pageSize"]
  pixels: Uint8ClampedArray<ArrayBuffer>
}

type PdfWorkerState = {
  status: ViewerStatus
  document: DocumentSummary | null
  renderedPage: RenderedPage | null
  error: string | null
  preflightStatus: "idle" | "running" | "ready" | "error"
  preflight: DocumentPreflight | null
  preflightProgress: { completedPages: number; totalPages: number } | null
  preflightError: string | null
  coverageStatus: "idle" | "loading" | "ready" | "error"
  coverage: InkCoverageReport | null
  coverageError: string | null
  sampleStatus: "idle" | "loading" | "ready" | "error"
  sample: ColorSample | null
  sampleError: string | null
  vectorStatus: "idle" | "loading" | "ready" | "error"
  vectorGeometry: VectorGeometryReport | null
  vectorError: string | null
  separationExport: SeparationExportStatus
  convertedProfile: string | null
  convertingColors: boolean
  conversionError: string | null
}

const initialState: PdfWorkerState = {
  status: "starting",
  document: null,
  renderedPage: null,
  error: null,
  preflightStatus: "idle",
  preflight: null,
  preflightProgress: null,
  preflightError: null,
  coverageStatus: "idle",
  coverage: null,
  coverageError: null,
  sampleStatus: "idle",
  sample: null,
  sampleError: null,
  vectorStatus: "idle",
  vectorGeometry: null,
  vectorError: null,
  separationExport: { status: "idle" },
  convertedProfile: null,
  convertingColors: false,
  conversionError: null,
}

function fileLooksLikePdf(file: File) {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
}

export function usePdfWorker() {
  const [state, setState] = useState<PdfWorkerState>(initialState)
  const workerRef = useRef<Worker | null>(null)
  const requestIdRef = useRef(0)
  const newestRenderRequestRef = useRef(0)
  const newestLoadRequestRef = useRef(0)
  const newestPreflightRequestRef = useRef(0)
  const newestCoverageRequestRef = useRef(0)
  const newestSampleRequestRef = useRef(0)
  const newestVectorRequestRef = useRef(0)
  const newestConversionRequestRef = useRef(0)
  const loadTokenRef = useRef(0)
  const exportJobRef = useRef<{
    key: string
    requestId: number
    documentId: string
    fileName: string
  } | null>(null)
  const exportUrlRef = useRef<string | null>(null)

  const clearExport = useCallback(() => {
    exportJobRef.current = null
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current)
    exportUrlRef.current = null
  }, [])

  const nextRequestId = useCallback(() => {
    requestIdRef.current += 1
    return requestIdRef.current
  }, [])

  const post = useCallback((request: WorkerRequest, transfer: Transferable[] = []) => {
    workerRef.current?.postMessage(request, transfer)
  }, [])

  useEffect(() => {
    const worker = new Worker(new URL("../worker/pdf.worker.ts", import.meta.url), {
      type: "module",
      name: "pressproof-pdf-engine",
    })
    workerRef.current = worker

    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      const response = event.data

      switch (response.type) {
        case "WORKER_READY":
          setState((current) =>
            current.status === "starting" ? { ...current, status: "idle" } : current,
          )
          break
        case "DOCUMENT_LOADED":
          if (response.requestId !== newestLoadRequestRef.current) return
          setState({ ...initialState, status: "rendering", document: response.document })
          break
        case "PAGE_RENDERED":
          if (response.requestId < newestRenderRequestRef.current) return
          setState((current) => {
            if (current.document?.documentId !== response.documentId) return current
            return {
              ...current,
              status: "ready",
              error: null,
              renderedPage: {
                documentId: response.documentId,
                pageIndex: response.pageIndex,
                width: response.width,
                height: response.height,
                cssWidth: response.cssWidth,
                cssHeight: response.cssHeight,
                zoom: response.zoom,
                rotation: response.rotation,
                separationPreview: response.separationPreview,
                removalKey: response.removalKey,
                exportError: response.exportError,
                pdfToView: response.pdfToView,
                artwork: response.artwork,
                proofBoxes: response.proofBoxes,
                pageSize: response.pageSize,
                pixels: new Uint8ClampedArray(response.pixels),
              },
            }
          })
          break
        case "PREFLIGHT_PROGRESS":
          if (response.requestId !== newestPreflightRequestRef.current) return
          setState((current) => {
            if (current.document?.documentId !== response.documentId) return current
            return {
              ...current,
              preflightStatus: "running",
              preflightProgress: {
                completedPages: response.completedPages,
                totalPages: response.totalPages,
              },
            }
          })
          break
        case "PREFLIGHT_COMPLETED":
          if (response.requestId !== newestPreflightRequestRef.current) return
          setState((current) => {
            if (current.document?.documentId !== response.preflight.documentId) return current
            return {
              ...current,
              preflightStatus: "ready",
              preflight: response.preflight,
              preflightProgress: null,
              preflightError: null,
            }
          })
          break
        case "INK_COVERAGE_COMPLETED":
          if (response.requestId !== newestCoverageRequestRef.current) return
          setState((current) => {
            if (current.document?.documentId !== response.coverage.documentId) return current
            return {
              ...current,
              coverageStatus: "ready",
              coverage: response.coverage,
              coverageError: null,
            }
          })
          break
        case "COLOR_SAMPLED":
          if (response.requestId !== newestSampleRequestRef.current) return
          setState((current) => {
            if (current.document?.documentId !== response.sample.documentId) return current
            return {
              ...current,
              sampleStatus: "ready",
              sample: response.sample,
              sampleError: null,
            }
          })
          break
        case "VECTOR_PATHS_EXTRACTED":
          if (response.requestId !== newestVectorRequestRef.current) return
          setState((current) => {
            if (current.document?.documentId !== response.geometry.documentId) return current
            return {
              ...current,
              vectorStatus: "ready",
              vectorGeometry: response.geometry,
              vectorError: null,
            }
          })
          break
        case "SEPARATION_EXPORTED": {
          const job = exportJobRef.current
          if (!job || job.requestId !== response.requestId || job.documentId !== response.documentId) return
          const url = URL.createObjectURL(new Blob([response.bytes], { type: "application/pdf" }))
          exportUrlRef.current = url
          exportJobRef.current = null
          setState((current) => ({
            ...current,
            separationExport: { status: "ready", url, fileName: job.fileName, key: job.key },
          }))
          break
        }
        case "COLORS_CONVERTED":
          if (response.requestId !== newestConversionRequestRef.current) return
          setState((current) => {
            if (current.document?.documentId !== response.preflight.documentId) return current
            return {
              ...current,
              convertedProfile: response.profileName,
              convertingColors: false,
              conversionError: null,
              preflight: response.preflight,
              coverage: null,
              sample: null,
              sampleStatus: "idle",
              vectorGeometry: null,
              vectorStatus: "idle",
            }
          })
          break
        case "WORKER_ERROR":
          if (response.scope === "conversion") {
            if (response.requestId !== newestConversionRequestRef.current) return
            setState((current) => ({ ...current, convertingColors: false, conversionError: response.message }))
            return
          }
          if (response.scope === "export") {
            const job = exportJobRef.current
            if (!job || job.requestId !== response.requestId) return
            exportJobRef.current = null
            setState((current) => ({
              ...current,
              separationExport: { status: "error", key: job.key, message: response.message },
            }))
            return
          }
          if (response.scope === "preflight") {
            if (response.requestId !== newestPreflightRequestRef.current) return
            setState((current) => ({
              ...current,
              preflightStatus: "error",
              preflightProgress: null,
              preflightError: response.message,
            }))
            return
          }
          if (response.scope === "sample") {
            if (response.requestId !== newestSampleRequestRef.current) return
            setState((current) => ({
              ...current,
              sampleStatus: "error",
              sampleError: response.message,
            }))
            return
          }
          if (response.scope === "coverage") {
            if (response.requestId !== newestCoverageRequestRef.current) return
            setState((current) => ({
              ...current,
              coverageStatus: "error",
              coverageError: response.message,
            }))
            return
          }
          if (response.scope === "vector") {
            if (response.requestId !== newestVectorRequestRef.current) return
            setState((current) => ({
              ...current,
              vectorStatus: "error",
              vectorError: response.message,
            }))
            return
          }
          if (response.scope === "render" && response.requestId !== newestRenderRequestRef.current) return
          if (response.scope === "document" && response.requestId !== newestLoadRequestRef.current) return
          setState((current) => ({
            ...current,
            status: "error",
            error: response.message,
          }))
          break
        case "DOCUMENT_CLOSED":
          break
      }
    })

    worker.addEventListener("error", (event) => {
      clearExport()
      console.error("PDF worker error", {
        message: event.message,
        filename: event.filename,
        line: event.lineno,
        column: event.colno,
        error: event.error,
      })
      setState((current) => ({
        ...current,
        status: "error",
        error: event.message || "The PDF rendering worker stopped unexpectedly.",
        separationExport: { status: "idle" },
      }))
    })

    return () => {
      loadTokenRef.current += 1
      clearExport()
      worker.terminate()
      workerRef.current = null
    }
  }, [clearExport])

  const loadFile = useCallback(
    async (file: File) => {
      if (!fileLooksLikePdf(file)) {
        setState((current) => ({
          ...current,
          status: "error",
          error: "Choose a PDF file.",
        }))
        return
      }

      if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
        setState((current) => ({
          ...current,
          status: "error",
          error: `The PDF must be between 1 byte and ${MAX_FILE_MEGABYTES} MB.`,
        }))
        return
      }

      const loadToken = loadTokenRef.current + 1
      loadTokenRef.current = loadToken
      clearExport()
      setState({ ...initialState, status: "loading" })

      try {
        const bytes = await file.arrayBuffer()
        if (loadToken !== loadTokenRef.current) return

        const requestId = nextRequestId()
        newestLoadRequestRef.current = requestId
        const documentId = crypto.randomUUID()
        post(
          {
            type: "LOAD_DOCUMENT",
            requestId,
            documentId,
            file,
            bytes,
          },
          [bytes],
        )
      } catch (error) {
        setState({
          ...initialState,
          status: "error",
          error: error instanceof Error ? error.message : "The browser could not read this file.",
        })
      }
    },
    [clearExport, nextRequestId, post],
  )

  const inspectDocument = useCallback(() => {
    const document = state.document
    if (!document) return

    const requestId = nextRequestId()
    newestPreflightRequestRef.current = requestId
    setState((current) => ({
      ...current,
      preflightStatus: "running",
      preflightProgress: { completedPages: 0, totalPages: document.pageCount },
      preflightError: null,
    }))
    post({
      type: "PREFLIGHT_DOCUMENT",
      requestId,
      documentId: document.documentId,
    })
  }, [nextRequestId, post, state.document])

  const inspectCoverage = useCallback((pageIndex: number) => {
    const document = state.document
    if (!document) return
    const requestId = nextRequestId()
    newestCoverageRequestRef.current = requestId
    setState((current) => ({ ...current, coverageStatus: "loading", coverage: null, coverageError: null }))
    post({ type: "CALCULATE_INK_COVERAGE", requestId, documentId: document.documentId, pageIndex })
  }, [nextRequestId, post, state.document])

  const clearSample = useCallback(() => {
    newestSampleRequestRef.current = nextRequestId()
    setState((current) => ({ ...current, sampleStatus: "idle", sample: null, sampleError: null }))
  }, [nextRequestId])

  const sampleColor = useCallback(
    (pageIndex: number, xPoints: number, yPoints: number) => {
      const document = state.document
      if (!document) return

      const requestId = nextRequestId()
      newestSampleRequestRef.current = requestId
      setState((current) => ({
        ...current,
        sampleStatus: "loading",
        sampleError: null,
      }))
      post({
        type: "SAMPLE_COLOR",
        requestId,
        documentId: document.documentId,
        pageIndex,
        xPoints,
        yPoints,
      })
    },
    [nextRequestId, post, state.document],
  )

  const renderPage = useCallback(
    (
      pageIndex: number,
      targetCssWidth: number,
      targetCssHeight: number,
      zoom: number,
      rotation: PageRotation,
      pixelRatio: number,
      hiddenSeparations: string[],
      overprintSimulation: boolean,
      removalPlates: SeparationExportSelection[],
      pageEdits?: PageEdits,
      inspectArtwork = false,
    ) => {
      const document = state.document
      if (!document) return

      const requestId = nextRequestId()
      newestRenderRequestRef.current = requestId
      setState((current) => ({ ...current, status: "rendering", error: null }))
      post({
        type: "RENDER_PAGE",
        requestId,
        documentId: document.documentId,
        pageIndex,
        targetCssWidth,
        targetCssHeight,
        zoom,
        rotation,
        pixelRatio,
        hiddenSeparations,
        overprintSimulation,
        removalPlates,
        pageEdits,
        inspectArtwork,
      })
    },
    [nextRequestId, post, state.document],
  )

  const extractVectorPaths = useCallback(
    (pageIndex: number, separationNames: string[]) => {
      const document = state.document
      if (!document) return

      const requestId = nextRequestId()
      newestVectorRequestRef.current = requestId
      setState((current) => ({
        ...current,
        vectorStatus: "loading",
        vectorGeometry: null,
        vectorError: null,
      }))
      post({
        type: "EXTRACT_VECTOR_PATHS",
        requestId,
        documentId: document.documentId,
        pageIndex,
        separationNames,
      })
    },
    [nextRequestId, post, state.document],
  )

  const exportSeparations = useCallback((plates: SeparationExportSelection[], pageEdits?: PageEdits) => {
    const document = state.document
    const key = editedProofKey(plates, pageEdits, state.convertedProfile)
    if (!document || !key || exportJobRef.current || !workerRef.current) return

    clearExport()
    const requestId = nextRequestId()
    const singleName = plates[0]?.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60)
    const label = plates.length === 1 ? (singleName || "plate") : plates.length + "-plates"
    const suffix = (state.convertedProfile ? "-CMYK" : "")
      + (pageEdits?.artwork?.length ? "-edited" : "")
      + (pageEdits?.trim ? "-trimmed" : "") + (pageEdits?.fixBleed ? "-bleed" : "")
      + (pageEdits?.cropMarks ? "-with-crop-marks" : "")
      + (plates.length ? "-without-" + label : "")
    const fileName = document.fileName.replace(/\.pdf$/i, "") + suffix + ".pdf"
    exportJobRef.current = { key, requestId, documentId: document.documentId, fileName }
    setState((current) => ({ ...current, separationExport: { status: "working", key } }))
    post({ plates, pageEdits, type: "EXPORT_WITHOUT_SEPARATIONS", requestId, documentId: document.documentId })
  }, [clearExport, nextRequestId, post, state.convertedProfile, state.document])

  const convertColors = useCallback((convert: boolean) => {
    const document = state.document
    if (!document || !workerRef.current || state.convertingColors || exportJobRef.current) return
    const requestId = nextRequestId()
    newestConversionRequestRef.current = requestId
    newestRenderRequestRef.current = requestId
    newestCoverageRequestRef.current = requestId
    newestVectorRequestRef.current = requestId
    newestSampleRequestRef.current = requestId
    clearExport()
    setState((current) => ({ ...current, convertingColors: true, conversionError: null, separationExport: { status: "idle" } }))
    post({ type: "CONVERT_RGB_TO_CMYK", documentId: document.documentId, requestId, convert })
  }, [clearExport, nextRequestId, post, state.convertingColors, state.document])

  const closeDocument = useCallback(() => {
    loadTokenRef.current += 1
    clearExport()
    const requestId = nextRequestId()
    const documentId = state.document?.documentId
    newestRenderRequestRef.current = requestId
    post({ type: "CLOSE_DOCUMENT", requestId, documentId })
    setState((current) => ({
      ...initialState,
      status: current.status === "starting" ? "starting" : "idle",
    }))
  }, [clearExport, nextRequestId, post, state.document?.documentId])

  return {
    ...state,
    loadFile,
    renderPage,
    inspectDocument,
    inspectCoverage,
    sampleColor,
    clearSample,
    extractVectorPaths,
    closeDocument,
    exportSeparations,
    convertColors,
  }
}
