<script setup>
const props = defineProps({
  pdf: { type: Object, required: true },
  page: { type: Number, required: true },
  width: { type: Number, required: true },
  height: { type: Number, required: true },
  thumbnail: Boolean,
})

const emit = defineEmits(['ready'])
const canvas = ref()
const frame = ref()
const failed = ref(false)
const visible = ref(!props.thumbnail)
let observer

onMounted(() => {
  if (!props.thumbnail) return
  if (!('IntersectionObserver' in window)) {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(([entry]) => {
    visible.value = entry.isIntersecting
  }, { rootMargin: '125px' })
  observer.observe(frame.value)
})

watch([canvas, () => props.pdf, () => props.page, () => props.width, () => props.height, visible],
  async ([element, pdf, number, width, height, show], _old, onCleanup) => {
    if (!element || !show || width < 1 || height < 1) return
    let cancelled = false
    let render
    onCleanup(() => {
      cancelled = true
      render?.cancel()
    })
    failed.value = false
    try {
      const page = await pdf.getPage(number)
      if (cancelled) return
      const original = page.getViewport({ scale: 1 })
      const fit = Math.min(width / original.width, height / original.height)
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2, 3000 / Math.max(width, height))
      const viewport = page.getViewport({ scale: fit * pixelRatio })
      const buffer = window.document.createElement('canvas')
      buffer.width = Math.max(1, Math.ceil(viewport.width))
      buffer.height = Math.max(1, Math.ceil(viewport.height))
      render = page.render({ canvas: buffer, canvasContext: buffer.getContext('2d'), viewport })
      await render.promise
      if (cancelled) return
      element.width = buffer.width
      element.height = buffer.height
      element.style.width = `${original.width * fit}px`
      element.style.height = `${original.height * fit}px`
      element.getContext('2d').drawImage(buffer, 0, 0)
      emit('ready', number, width, height)
    } catch {
      if (!cancelled) failed.value = true
    }
  }, { flush: 'post' },
)

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="frame" class="pdf-canvas" :style="{ width: width + 'px', height: height + 'px' }">
    <canvas v-show="!failed" ref="canvas" :role="thumbnail ? undefined : 'img'"
      :aria-label="thumbnail ? undefined : 'PDF page ' + page" :aria-hidden="thumbnail || undefined" />
    <span v-if="failed && !thumbnail" class="page-error">Page {{ page }} could not be rendered.</span>
  </div>
</template>
