<script setup>
import { bookOffset, dragProgress, pageScene, pageSlots } from '~/utils/pageTurn'

const config = useRuntimeConfig()
const sample = { name: 'Contour.pdf', url: config.app.baseURL + 'contour.pdf' }
const {
  document: pdf, source, loading, error, passwordRequest, bookmarks, title,
  open, getPageText, cancelPassword,
} = usePdfDocument()

const reader = ref()
const viewport = ref()
const book = ref()
const fileInput = ref()
const searchInput = ref()
const passInput = ref()
const thumbList = ref()

const compact = ref(false)
const panel = ref('pages')
const layout = ref('spread')
const page = ref(1)
const inputPage = ref('1')
const zoom = ref(1)
const password = ref('')
const viewportSize = ref({ width: 0, height: 0 })
const aspect = ref(480 / 648)
const turn = shallowRef()
const progress = ref(0)
const dragDepth = ref(0)
const message = ref('')
const fullscreen = ref(false)
const searchQuery = ref('')
const searchResults = ref([])
const searching = ref(false)
const searched = ref(false)
let observer
let media
let frame
let queued
let queueTimer
let gesture
let touchStart
const readyPages = new Map()

const total = computed(() => pdf.value?.numPages ?? 0)
const spread = computed(() => layout.value === 'spread' && !compact.value)
const spreadStart = computed(() => spread.value && page.value > 1 ? page.value - page.value % 2 : page.value)
const visiblePages = computed(() => pageSlots(page.value, total.value, spread.value).filter(Boolean))
const bookSpread = computed(() => spread.value && total.value > 1 && zoom.value === 1)
const currentSlots = computed(() => bookSpread.value
  ? pageSlots(page.value, total.value, true)
  : visiblePages.value)
const previousPage = computed(() => spreadStart.value - (spread.value && spreadStart.value > 2 ? 2 : 1))
const nextPage = computed(() => visiblePages.value.at(-1) + 1)
const canGoBack = computed(() => total.value > 0 && previousPage.value > 0)
const canGoForward = computed(() => total.value > 0 && nextPage.value <= total.value)
const paperSize = computed(() => {
  const pad = compact.value ? 36 : 132
  const pageCount = spread.value && total.value > 1 ? 2 : 1
  const width = Math.min(565, (viewportSize.value.width - pad) / pageCount, (viewportSize.value.height - 58) * aspect.value)
  const fit = Math.max(0, width) * zoom.value
  return { width: fit, height: fit / aspect.value }
})
const visibleSheets = computed(() => pageScene(currentSlots.value, turn.value, progress.value))
const surroundingPages = computed(() => {
  const numbers = [...visiblePages.value]
  if (zoom.value === 1) {
    if (canGoBack.value) numbers.push(...pageSlots(previousPage.value, total.value, spread.value).filter(Boolean))
    if (canGoForward.value) numbers.push(...pageSlots(nextPage.value, total.value, spread.value).filter(Boolean))
  }
  return [...new Set(numbers)].sort((a, b) => a - b)
})
const renderedSheets = computed(() => {
  const byPage = new Map(visibleSheets.value.map(sheet => [sheet.number, sheet]))
  return surroundingPages.value.map(number => ({ number, placement: byPage.get(number) }))
})
const bookStyle = computed(() => ({
  '--page-width': paperSize.value.width + 'px',
  width: paperSize.value.width * (bookSpread.value ? 2 : visiblePages.value.length) + 'px',
  height: paperSize.value.height + 'px',
  transform: bookSpread.value
    ? `translateX(${bookOffset(currentSlots.value, turn.value?.target, progress.value) * paperSize.value.width}px)`
    : undefined,
}))
function sheetStyle(sheet) {
  if (!sheet) return undefined
  return {
    left: `calc(var(--page-width) * ${sheet.slot})`,
    transform: sheet.angle === undefined ? undefined : `rotateY(${sheet.angle}deg)`,
    transformOrigin: sheet.edge ? `${sheet.edge} center` : undefined,
    '--turn-shade': sheet.angle === undefined ? 0 : Math.abs(sheet.angle) / 310,
  }
}
const thumbHeight = computed(() => Math.min(144, 102 / aspect.value))
const pageStatus = computed(() => !total.value ? '' : visiblePages.value.length > 1
  ? `Pages ${visiblePages.value.join('–')} of ${total.value}`
  : `Page ${page.value} of ${total.value}`)
const displayName = computed(() => title.value || source.value?.name || 'Folio reader')
const zoomPercent = computed(() => Math.round(zoom.value * 100))

function syncCompact() {
  compact.value = media.matches
  if (compact.value && panel.value === 'pages') panel.value = null
}

function onFullscreenChange() {
  fullscreen.value = window.document.fullscreenElement === reader.value
}

onMounted(() => {
  media = window.matchMedia('(max-width: 790px)')
  syncCompact()
  media.addEventListener('change', syncCompact)
  observer = new ResizeObserver(([entry]) => {
    viewportSize.value = { width: entry.contentRect.width, height: entry.contentRect.height }
  })
  observer.observe(viewport.value)
  window.addEventListener('keydown', onKey)
  window.document.addEventListener('fullscreenchange', onFullscreenChange)

  const params = new URLSearchParams(window.location.search)
  const sharedPdf = params.get('pdf')
  if (sharedPdf) {
    try {
      const url = new URL(sharedPdf, new URL(config.app.baseURL, window.location.origin))
      const allowed = url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === window.location.origin)
      if (!allowed || url.username || url.password) throw new Error('unsupported URL')
      const name = url.pathname.split('/').at(-1)
      void loadDocument({ url: url.href, name: name ? decodeURIComponent(name) : 'Document.pdf' }, Number(params.get('page')))
    } catch {
      void loadDocument(sample)
      message.value = 'The PDF link is invalid. The sample is open instead.'
    }
  } else {
    void loadDocument(sample, Number(params.get('page')))
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  media?.removeEventListener('change', syncCompact)
  window.removeEventListener('keydown', onKey)
  window.document.removeEventListener('fullscreenchange', onFullscreenChange)
  stopTurn()
})

watch(page, (value) => {
  inputPage.value = String(value)
  const currentThumb = thumbList.value?.querySelector('[aria-current="page"]')
  if (!compact.value) {
    void nextTick(() => {
      const activeThumb = thumbList.value?.querySelector('[aria-current="page"]')
      if (activeThumb && activeThumb !== currentThumb) activeThumb.scrollIntoView({ block: 'nearest' })
    })
  }
})

watch(passwordRequest, (request) => {
  if (request) void nextTick(() => passInput.value?.focus())
})

watch(surroundingPages, (pages) => {
  for (const number of readyPages.keys()) {
    if (!pages.includes(number)) readyPages.delete(number)
  }
})

watch([bookSpread, zoom, () => paperSize.value.width, () => paperSize.value.height], stopTurn)

watch(pdf, async (document, _, onCleanup) => {
  if (!document) return
  let cancelled = false
  onCleanup(() => { cancelled = true })
  try {
    const firstPage = await document.getPage(1)
    const size = firstPage.getViewport({ scale: 1 })
    if (!cancelled) aspect.value = Math.max(.22, Math.min(4, size.width / size.height))
  } catch {
    // The page canvas provides the visible render error.
  }
})

watch([searchQuery, pdf], ([query, document], _, onCleanup) => {
  searchResults.value = []
  searched.value = false
  searching.value = Boolean(query.trim() && document)
  if (!searching.value) return
  let cancelled = false
  const timeout = window.setTimeout(async () => {
    const term = query.trim().replace(/\s+/g, ' ').toLowerCase()
    const matches = []
    let failures = 0
    for (let number = 1; number <= document.numPages && !cancelled; number++) {
      try {
        const content = await getPageText(document, number)
        const found = content.toLowerCase().indexOf(term)
        if (found !== -1) {
          const start = Math.max(0, found - 30)
          const end = Math.min(content.length, found + term.length + 66)
          const excerpt = (start ? '…' : '') + content.slice(start, end) + (end < content.length ? '…' : '')
          matches.push({ number, excerpt })
        }
      } catch {
        failures++
      }
      if (!cancelled && (matches.length !== searchResults.value.length || number === document.numPages)) {
        searchResults.value = [...matches]
      }
    }
    if (cancelled) return
    if (failures === document.numPages) message.value = 'The text in this PDF could not be read.'
    searching.value = false
    searched.value = true
  }, 180)
  onCleanup(() => {
    cancelled = true
    clearTimeout(timeout)
  })
})

async function loadDocument(input, initialPage = 1) {
  stopTurn()
  readyPages.clear()
  message.value = ''
  searchQuery.value = ''
  page.value = 1
  inputPage.value = '1'
  zoom.value = 1
  password.value = ''
  if (await open(input)) jump(initialPage, false)
}

function submitPassword() {
  if (!password.value || !passwordRequest.value) return
  const resume = passwordRequest.value.resume
  passwordRequest.value = undefined
  resume(password.value)
  password.value = ''
}

function useFile(file) {
  if (!file) return
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    message.value = 'Choose a PDF file.'
    return
  }
  if (compact.value) panel.value = null
  void loadDocument({ name: file.name, file })
}

function onChoose(event) {
  useFile(event.target.files?.[0])
  event.target.value = ''
}

function dragEnter(event) {
  if (event.dataTransfer.types.includes('Files')) dragDepth.value++
}

function drop(event) {
  dragDepth.value = 0
  useFile(event.dataTransfer.files?.[0])
}

function setPanel(value, toggle = true) {
  panel.value = toggle && panel.value === value ? null : value
  if (panel.value === 'search') void nextTick(() => searchInput.value?.focus())
}

function jump(number, animate = true) {
  const target = Math.min(total.value, Math.max(1, Math.trunc(number)))
  if (!Number.isFinite(target) || !total.value || target === page.value) {
    inputPage.value = String(page.value)
    return
  }
  stopTurn()
  const adjacent = target === nextPage.value || target === previousPage.value
  if (!animate || !adjacent || zoom.value > 1 || reduceMotion()) {
    page.value = target
    return
  }
  queued = target
  if (startQueuedTurn()) return
  // Keep the current spread in place while the destination renders.
  queueTimer = setTimeout(() => {
    queued = undefined
    page.value = target
  }, 900)
}

function navigate(direction) {
  if (turn.value || queued) return
  if (direction > 0 && canGoForward.value) jump(nextPage.value)
  if (direction < 0 && canGoBack.value) jump(previousPage.value)
}

function pickPage(number) {
  jump(number, !compact.value)
  if (compact.value) setPanel(null, false)
}

function reduceMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function markReady(number, width, height) {
  readyPages.set(number, { width, height })
  if (queued) startQueuedTurn()
}

function beginTurn(target) {
  const destination = pageSlots(target, total.value, bookSpread.value)
  const { width, height } = paperSize.value
  const numbers = [...currentSlots.value, ...destination].filter(Boolean)
  if (!width || !numbers.every(number => {
    const size = readyPages.get(number)
    return size?.width === width && size?.height === height
  })) return false
  progress.value = 0
  turn.value = { page: target, direction: target > page.value ? 1 : -1, target: destination }
  return true
}

function startQueuedTurn() {
  if (!beginTurn(queued)) return false
  queued = undefined
  clearTimeout(queueTimer)
  settleTurn(true)
  return true
}

function stopTurn() {
  clearTimeout(queueTimer)
  queued = undefined
  cancelAnimationFrame(frame)
  const pointer = gesture
  gesture = undefined
  if (pointer && book.value?.hasPointerCapture(pointer.id)) book.value.releasePointerCapture(pointer.id)
  turn.value = undefined
  progress.value = 0
}

function settleTurn(commit) {
  if (!turn.value) return
  const end = commit ? 1 : 0
  const start = progress.value
  const finish = () => {
    if (commit) page.value = turn.value.page
    stopTurn()
  }
  if (reduceMotion() || Math.abs(end - start) < .002) {
    finish()
    return
  }
  const duration = Math.max(130, 460 * Math.abs(end - start))
  let started
  function tick(now) {
    started ??= now
    const elapsed = Math.min(1, (now - started) / duration)
    if (elapsed === 1) {
      finish()
      return
    }
    const eased = elapsed * elapsed * (3 - 2 * elapsed)
    progress.value = start + (end - start) * eased
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
}

function startDrag(event, direction) {
  if (event.pointerType === 'touch' || event.button !== 0 || turn.value || queued) return
  const target = direction > 0 ? nextPage.value : previousPage.value
  if (!beginTurn(target)) return
  event.preventDefault()
  gesture = { id: event.pointerId, x: event.clientX }
  book.value.setPointerCapture(event.pointerId)
}

function moveDrag(event) {
  if (gesture?.id !== event.pointerId || !turn.value) return
  const distance = (gesture.x - event.clientX) * turn.value.direction
  progress.value = dragProgress(distance, paperSize.value.width, currentSlots.value, turn.value)
}

function endDrag(event, cancelled = false) {
  if (gesture?.id !== event.pointerId) return
  if (!cancelled) moveDrag(event)
  gesture = undefined
  if (book.value.hasPointerCapture(event.pointerId)) book.value.releasePointerCapture(event.pointerId)
  settleTurn(!cancelled && progress.value >= .33)
}

function setZoom(value) {
  zoom.value = Math.min(3, Math.max(1, Math.round(value * 4) / 4))
}

function touchEnd(event) {
  const start = touchStart
  touchStart = undefined
  if (!start || zoom.value > 1 || event.changedTouches.length !== 1) return
  const { clientX, clientY } = event.changedTouches[0]
  const dx = clientX - start.clientX
  if (Math.abs(dx) > 55 && Math.abs(clientY - start.clientY) < Math.abs(dx) * .65) navigate(dx < 0 ? 1 : -1)
}

function onKey(event) {
  if (event.key === 'Escape' && (turn.value || queued)) {
    stopTurn()
    return
  }
  if (event.key === 'Escape' && panel.value && !fullscreen.value) {
    setPanel(null, false)
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && pdf.value) {
    event.preventDefault()
    setPanel('search', false)
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.target?.closest?.('input, textarea, select, [contenteditable]')) return
  const controls = {
    ArrowLeft: () => navigate(-1),
    ArrowRight: () => navigate(1),
    Home: () => jump(1),
    End: () => jump(total.value),
    '+': () => setZoom(zoom.value + .25),
    '-': () => setZoom(zoom.value - .25),
    '0': () => setZoom(1),
  }
  if (pdf.value && controls[event.key]) {
    event.preventDefault()
    controls[event.key]()
  }
}

async function toggleFullscreen() {
  try {
    if (fullscreen.value) await window.document.exitFullscreen()
    else if (reader.value?.requestFullscreen) await reader.value.requestFullscreen()
    else message.value = 'Fullscreen is unavailable in this browser.'
  } catch {
    message.value = 'Fullscreen is unavailable in this browser.'
  }
}

async function download() {
  const document = pdf.value
  const selected = source.value
  if (!document || !selected) return
  try {
    const blob = selected.file ?? new Blob([await document.getData()], { type: 'application/pdf' })
    const url = URL.createObjectURL(blob)
    const link = window.document.createElement('a')
    link.href = url
    link.download = selected.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  } catch {
    message.value = 'The PDF could not be downloaded. Try opening it again.'
  }
}
</script>

<template>
  <main ref="reader" class="reader-shell"
    @dragenter.prevent="dragEnter" @dragover.prevent
    @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)" @drop.prevent="drop">
    <header class="app-header">
      <div class="wordmark">
        <span class="brand-icon"><ReaderIcon name="book" :size="21" /></span>
        <span>Folio</span>
      </div>
      <div class="header-actions">
        <button v-if="source?.url !== sample.url" class="sample-button"
          type="button" @click="loadDocument(sample)">Sample PDF</button>
        <button class="open-button" type="button" @click="fileInput.click()">
          <ReaderIcon name="upload" :size="17" /> Open PDF
        </button>
        <input ref="fileInput" type="file" accept=".pdf,application/pdf" hidden @change="onChoose">
      </div>
    </header>

    <div class="workspace">
      <aside v-if="panel" class="sidebar" aria-label="Document sidebar">
        <div class="sidebar-heading">
          <div class="sidebar-tabs" aria-label="Sidebar panels">
            <button v-for="tab in [{ id: 'pages', name: 'Pages' }, { id: 'search', name: 'Search' }, { id: 'bookmark', name: 'Bookmarks' }]"
              :key="tab.id" type="button" class="icon-button" :title="tab.name" :aria-label="tab.name"
              :aria-pressed="panel === tab.id" @click="setPanel(tab.id, false)">
              <ReaderIcon :name="tab.id" :size="18" />
            </button>
          </div>
          <button class="icon-button close-sidebar" type="button" title="Close sidebar" aria-label="Close sidebar"
            @click="setPanel(null, false)"><ReaderIcon name="close" :size="17" /></button>
        </div>
        <h2 class="sidebar-title">{{ { pages: 'Pages', search: 'Search', bookmark: 'Bookmarks' }[panel] }}</h2>

        <div v-if="panel === 'pages'" ref="thumbList" class="thumb-list">
          <button v-for="number in total" :key="number" type="button" class="thumb-button"
            :aria-current="number === page ? 'page' : undefined" :aria-label="'Go to page ' + number"
            @click="pickPage(number)">
            <span class="thumb-paper">
              <PdfCanvas :pdf="pdf" :page="number" :width="102" :height="thumbHeight" thumbnail />
            </span>
            <span class="thumb-number">{{ number }}</span>
          </button>
        </div>

        <div v-else-if="panel === 'search'" class="sidebar-body">
          <label class="search-field">
            <ReaderIcon name="search" :size="16" />
            <input ref="searchInput" v-model="searchQuery" aria-label="Search PDF text" placeholder="Find in document">
          </label>
          <p class="tool-note" role="status">
            {{ searching ? 'Searching…' : searched ? (searchResults.length ? searchResults.length + ' matching pages' : 'No matching text found.') : '' }}
          </p>
          <button v-for="result in searchResults" :key="result.number" class="result" type="button" @click="pickPage(result.number)">
            <strong>Page {{ result.number }}</strong>
            <span>{{ result.excerpt }}</span>
          </button>
        </div>

        <div v-else class="sidebar-body">
          <p v-if="!bookmarks.length" class="tool-note">This PDF has no bookmarks.</p>
          <button v-for="(entry, index) in bookmarks" :key="index" type="button" class="result"
            :style="{ paddingInlineStart: (10 + Math.min(entry.depth, 3) * 12) + 'px' }"
            @click="pickPage(entry.page)">
            <strong>{{ entry.title }}</strong>
            <span>Page {{ entry.page }}</span>
          </button>
        </div>
      </aside>

      <section class="viewer" aria-label="PDF reader">
        <div class="viewer-heading">
          <ReaderIcon name="file" :size="17" />
          <h1>{{ displayName }}</h1>
          <span v-if="total" class="document-count">{{ total }} {{ total === 1 ? 'page' : 'pages' }}</span>
        </div>

        <div ref="viewport" class="viewport" :class="{ 'is-zoomed': zoom > 1 }"
          @touchstart.passive="touchStart = $event.touches.length === 1 ? $event.touches[0] : undefined"
          @touchend.passive="touchEnd" @touchcancel="touchStart = undefined">
          <div class="stage">
            <div v-if="pdf && paperSize.width" ref="book" class="book"
              :class="{ 'two-pages': visiblePages.length === 2 || (bookSpread && turn), 'is-turning': turn }"
              :style="bookStyle" :aria-label="pageStatus"
              @pointermove="moveDrag" @pointerup="endDrag($event)"
              @pointercancel="endDrag($event, true)" @lostpointercapture="endDrag($event, true)">
              <div v-for="{ number, placement } in renderedSheets" :key="number" class="paper-sheet"
                :class="{ 'is-hidden': !placement, 'is-folding': placement?.angle !== undefined, 'right-sheet': placement?.slot === 1 }"
                :style="sheetStyle(placement)" :aria-hidden="!visiblePages.includes(number) || undefined">
                <PdfCanvas :pdf="pdf" :page="number" :width="paperSize.width" :height="paperSize.height" @ready="markReady" />
              </div>

              <div v-if="zoom === 1 && canGoBack" class="turn-handle left-handle" aria-hidden="true"
                @pointerdown="startDrag($event, -1)"></div>
              <div v-if="zoom === 1 && canGoForward" class="turn-handle right-handle" aria-hidden="true"
                @pointerdown="startDrag($event, 1)"></div>
            </div>

            <div v-if="!pdf" class="stage-state">
              <form v-if="passwordRequest" class="password-form" @submit.prevent="submitPassword">
                <strong>{{ passwordRequest.incorrect ? 'Incorrect password' : 'Protected PDF' }}</strong>
                <input ref="passInput" v-model="password" type="password" required aria-label="PDF password"
                  placeholder="Enter password">
                <div>
                  <button type="button" class="sample-button" @click="cancelPassword">Cancel</button>
                  <button type="submit" class="open-button">Unlock</button>
                </div>
              </form>
              <p v-else-if="loading" class="loading-state" role="status"><span class="spinner"></span> Opening PDF…</p>
              <template v-else>
                <ReaderIcon name="book" :size="30" />
                <p :role="error ? 'alert' : undefined">{{ error || 'Open a PDF to start reading.' }}</p>
                <button v-if="error" type="button" class="sample-button" @click="loadDocument(sample)">Open sample PDF</button>
              </template>
            </div>
          </div>
        </div>

        <template v-if="total">
          <button class="stage-arrow back" type="button" aria-label="Previous spread" title="Previous spread"
            :disabled="!canGoBack" @click="navigate(-1)"><ReaderIcon name="prev" /></button>
          <button class="stage-arrow forward" type="button" aria-label="Next spread" title="Next spread"
            :disabled="!canGoForward" @click="navigate(1)"><ReaderIcon name="next" /></button>
        </template>

        <div class="reader-bottom">
          <span class="key-hint"><ReaderIcon name="keyboard" :size="17" /> Drag the page edge or use ← →</span>
          <div class="toolbar" role="group" aria-label="Reader controls">
            <div class="control-group navigation">
              <button type="button" class="icon-button toolbar-pages" aria-label="Page thumbnails" title="Page thumbnails"
                :aria-pressed="panel === 'pages'" @click="setPanel('pages')"><ReaderIcon name="pages" :size="17" /></button>
              <button type="button" class="icon-button" aria-label="Previous page" title="Previous page"
                :disabled="!canGoBack" @click="navigate(-1)"><ReaderIcon name="prev" :size="17" /></button>
              <form class="page-form" @submit.prevent="jump(Number(inputPage))">
                <input v-model="inputPage" aria-label="Go to page" inputmode="numeric" :disabled="!total"
                  @blur="jump(Number(inputPage))" @focus="$event.target.select()">
                <span>/ {{ total || '–' }}</span>
              </form>
              <button type="button" class="icon-button" aria-label="Next page" title="Next page"
                :disabled="!canGoForward" @click="navigate(1)"><ReaderIcon name="next" :size="17" /></button>
            </div>
            <div class="control-group">
              <button type="button" class="icon-button" aria-label="Zoom out" title="Zoom out" :disabled="!total || zoom <= 1"
                @click="setZoom(zoom - .25)"><ReaderIcon name="minus" :size="17" /></button>
              <button type="button" class="fit-button" aria-label="Fit page" title="Fit page"
                :disabled="!total" @click="setZoom(1)">{{ zoomPercent }}%</button>
              <button type="button" class="icon-button" aria-label="Zoom in" title="Zoom in" :disabled="!total || zoom >= 3"
                @click="setZoom(zoom + .25)"><ReaderIcon name="plus" :size="17" /></button>
            </div>
            <div class="control-group reader-tools">
              <button type="button" class="icon-button layout-button"
                :aria-label="layout === 'spread' ? 'Switch to single page' : 'Switch to spreads'"
                :title="layout === 'spread' ? 'Switch to single page' : 'Switch to spreads'"
                :disabled="!total" @click="layout = layout === 'spread' ? 'single' : 'spread'">
                <ReaderIcon :name="layout" :size="17" />
              </button>
              <button type="button" class="icon-button" aria-label="Search document" title="Search document"
                :aria-pressed="panel === 'search'" :disabled="!total" @click="setPanel('search')"><ReaderIcon name="search" :size="17" /></button>
              <button type="button" class="icon-button" aria-label="Download PDF" title="Download PDF"
                :disabled="!total" @click="download"><ReaderIcon name="download" :size="17" /></button>
              <button type="button" class="icon-button fullscreen-button"
                :aria-label="fullscreen ? 'Exit fullscreen' : 'Fullscreen'" :title="fullscreen ? 'Exit fullscreen' : 'Fullscreen'"
                @click="toggleFullscreen"><ReaderIcon :name="fullscreen ? 'exit' : 'fullscreen'" :size="17" /></button>
            </div>
          </div>
          <span class="layout-label" v-if="total">{{ spread ? 'Spread view' : 'Single page' }}</span>
        </div>
        <p class="visually-hidden" aria-live="polite">{{ pageStatus }}</p>
      </section>
    </div>

    <div v-if="message" class="notice" role="status">
      <span>{{ message }}</span>
      <button class="icon-button" type="button" aria-label="Dismiss message" @click="message = ''">
        <ReaderIcon name="close" :size="16" />
      </button>
    </div>
    <div v-if="dragDepth > 0" class="drop-overlay" aria-hidden="true">
      <ReaderIcon name="upload" :size="30" />
      <strong>Drop a PDF to open it</strong>
    </div>
  </main>
</template>
