const PDFJS_VERSION = '6.5.438'
const CDN = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/`

export function usePdfDocument() {
  const config = useRuntimeConfig()
  const document = shallowRef(null)
  const source = shallowRef()
  const loading = ref(false)
  const error = ref('')
  const passwordRequest = shallowRef()
  const bookmarks = ref([])
  const title = ref('')
  let activeTask
  let library
  let sequence = 0
  const pageTexts = new Map()

  function libraryBase() {
    const configured = config.public.pdfjsBase
    const appBase = new URL(config.app.baseURL, window.location.origin)
    return configured ? new URL(configured.replace(/\/?$/, '/'), appBase).href : CDN
  }

  function loadLibrary() {
    if (!library) {
      const base = libraryBase()
      const url = new URL('legacy/build/pdf.mjs', base).href
      library = import(/* @vite-ignore */ url).then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('legacy/build/pdf.worker.mjs', base).href
        return pdfjs
      }).catch((cause) => {
        library = undefined
        throw new Error('The PDF engine could not load. Check your connection and try again.', { cause })
      })
    }
    return library
  }

  // Clear the proxy first so mounted canvases can cancel their active render tasks.
  function reset() {
    sequence++
    const oldTask = activeTask
    activeTask = undefined
    document.value = null
    source.value = undefined
    passwordRequest.value = undefined
    bookmarks.value = []
    title.value = ''
    pageTexts.clear()
    if (oldTask) void nextTick().then(() => oldTask.destroy()).catch(() => {})
  }

  async function open(input) {
    reset()
    const request = sequence
    loading.value = true
    error.value = ''
    try {
      const pdfjs = await loadLibrary()
      const data = input.file ? new Uint8Array(await input.file.arrayBuffer()) : undefined
      if (sequence !== request) return false
      const base = libraryBase()
      activeTask = pdfjs.getDocument({
        ...(data ? { data } : { url: input.url }),
        cMapUrl: new URL('cmaps/', base).href,
        cMapPacked: true,
        standardFontDataUrl: new URL('standard_fonts/', base).href,
        wasmUrl: new URL('wasm/', base).href,
        iccUrl: new URL('iccs/', base).href,
        isEvalSupported: false,
      })
      activeTask.onPassword = (resume, reason) => {
        if (sequence === request) passwordRequest.value = { resume, incorrect: reason === 2 }
      }
      const pdf = await activeTask.promise
      if (sequence !== request) return false
      document.value = pdf
      source.value = input
      title.value = input.name.replace(/\.pdf$/i, '')
      passwordRequest.value = undefined
      loading.value = false
      void readDetails(pdf, request)
      return true
    } catch (cause) {
      if (sequence !== request) return false
      passwordRequest.value = undefined
      error.value = cause.name === 'InvalidPDFException'
        ? 'This file could not be read as a PDF.'
        : cause.message || 'This PDF could not be opened.'
      return false
    } finally {
      if (sequence === request) loading.value = false
    }
  }

  async function readDetails(pdf, request) {
    const [metadata, outline] = await Promise.allSettled([pdf.getMetadata(), pdf.getOutline()])
    if (request !== sequence) return
    const name = metadata.status === 'fulfilled' && metadata.value.info?.Title
    if (typeof name === 'string' && name.trim()) title.value = name.trim()
    if (outline.status !== 'fulfilled' || !outline.value) return
    const entries = []
    const queue = outline.value.map(item => ({ item, depth: 0 }))
    while (queue.length && request === sequence) {
      const { item, depth } = queue.shift()
      if (item.items?.length) queue.unshift(...item.items.map(child => ({ item: child, depth: depth + 1 })))
      if (!item.dest) continue
      try {
        const destination = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest
        const target = destination?.[0]
        if (target == null) continue
        const index = typeof target === 'number' ? target : await pdf.getPageIndex(target)
        if (index >= 0 && index < pdf.numPages) entries.push({ title: item.title, page: index + 1, depth })
      } catch {
        // Some documents contain outline links with missing destinations.
      }
    }
    if (request === sequence) bookmarks.value = entries
  }

  async function getPageText(pdf, number) {
    if (!pageTexts.has(number)) {
      const text = pdf.getPage(number).then(page => page.getTextContent()).then(({ items }) =>
        items.map(item => item.str ?? '').join(' ').replace(/\s+/g, ' ').trim(),
      )
      pageTexts.set(number, text)
    }
    return pageTexts.get(number)
  }

  function cancelPassword() {
    reset()
    loading.value = false
    error.value = 'Opening the protected PDF was cancelled.'
  }

  onBeforeUnmount(reset)
  return { document, source, loading, error, passwordRequest, bookmarks, title, open, getPageText, cancelPassword }
}
