<script setup lang="ts">
import type { PlayItem } from '~/types/content'
import { projectTile, wrapPosition } from '~/utils/playProjection'

const props = defineProps<{ items: PlayItem[] }>()
const media = useMediaPath()
const field = ref<HTMLElement>()
const lightbox = ref<HTMLDialogElement>()
const dragging = ref(false)
const selected = ref<number | null>(null)
const activeItem = computed(() => selected.value === null ? null : props.items[selected.value])
const side = 9
const step = 224
const tiles = computed(() => Array.from({ length: props.items.length ? side * side : 0 }, (_, index) => {
  const itemIndex = (index * 5 + Math.floor(index / side) * 3) % props.items.length
  const item = props.items[itemIndex]!
  const width = 174 + (index * 17 % 37)
  const initial = projectTile((index % side - 4) * step, (Math.floor(index / side) - 4) * step, 300)
  return { index, itemIndex, item, width, height: item.format === 'portrait' ? width * 1.27 : item.format === 'landscape' ? width * .74 : width, initialTransform: `translate3d(${initial.x}px,${initial.y}px,0) translate(-50%,-50%) scale(${initial.scale})`, initialOpacity: Math.min(1, initial.scale * 4.5), initiallyHidden: initial.scale < .08 }
}))

let tileNodes: HTMLButtonElement[] = []
let radius = 300
let frame = 0
let panX = 0
let panY = 0
let targetX = 0
let targetY = 0
let floatX = 0
let floatY = 0
let targetFloatX = 0
let targetFloatY = 0
let nearest = 40
let pointer: { id: number; x: number; y: number; startX: number; startY: number; moved: boolean; type: string } | null = null
let suppressClickUntil = 0
let reducedMotion = false
let inView = true
let resizeObserver: ResizeObserver | undefined
let intersectionObserver: IntersectionObserver | undefined
let motionQuery: MediaQueryList | undefined

function schedule() {
  if (!frame && inView) frame = requestAnimationFrame(draw)
}

function draw() {
  frame = 0
  const damping = reducedMotion ? 1 : .13
  panX += (targetX - panX) * damping
  panY += (targetY - panY) * damping
  floatX += (targetFloatX - floatX) * damping
  floatY += (targetFloatY - floatY) * damping
  let closest = Infinity
  for (const [index, tile] of tiles.value.entries()) {
    const x = wrapPosition((index % side - 4) * step + panX, side * step)
    const y = wrapPosition((Math.floor(index / side) - 4) * step + panY, side * step)
    const projected = projectTile(x, y, radius)
    const node = tileNodes[index]
    if (!node) continue
    node.style.transform = `translate3d(${projected.x + floatX}px,${projected.y + floatY}px,0) translate(-50%,-50%) scale(${projected.scale})`
    node.style.opacity = String(Math.min(1, projected.scale * 4.5))
    node.style.zIndex = String(Math.round(projected.scale * 100))
    node.style.visibility = projected.scale < .009 ? 'hidden' : 'visible'
    node.style.pointerEvents = projected.scale < .08 ? 'none' : 'auto'
    node.setAttribute('aria-hidden', String(projected.scale < .08))
    node.toggleAttribute('data-centred', projected.distance < 100)
    if (projected.distance < closest) { closest = projected.distance; nearest = tile.index }
  }
  if (Math.abs(targetX - panX) + Math.abs(targetY - panY) + Math.abs(targetFloatX - floatX) + Math.abs(targetFloatY - floatY) > .08) schedule()
}

function measure() {
  if (!field.value) return
  const bounds = field.value.getBoundingClientRect()
  radius = Math.min(bounds.width * .43, bounds.height * .46, 440)
  schedule()
}

function onMotionChange() {
  reducedMotion = Boolean(motionQuery?.matches)
  if (reducedMotion) { targetFloatX = 0; targetFloatY = 0 }
  schedule()
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || !props.items.length) return
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, type: event.pointerType }
  field.value?.setPointerCapture(event.pointerId)
  field.value?.focus({ preventScroll: true })
}

function onPointerMove(event: PointerEvent) {
  if (pointer && pointer.id === event.pointerId) {
    const distance = Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY)
    if (distance > 6) { pointer.moved = true; dragging.value = true }
    if (pointer.moved) {
      targetX += event.clientX - pointer.x
      if (pointer.type !== 'touch') targetY += event.clientY - pointer.y
      pointer.x = event.clientX
      pointer.y = event.clientY
      schedule()
    }
  } else if (event.pointerType === 'mouse' && !reducedMotion && field.value) {
    const bounds = field.value.getBoundingClientRect()
    targetFloatX = (event.clientX - bounds.left - bounds.width / 2) * .025
    targetFloatY = (event.clientY - bounds.top - bounds.height / 2) * .025
    schedule()
  }
}

function onPointerUp(event: PointerEvent) {
  if (!pointer || pointer.id !== event.pointerId) return
  const { moved, startX, startY } = pointer
  if (moved) suppressClickUntil = performance.now() + 300
  else if (event.type !== 'pointercancel') {
    // Pointer capture targets the field; resolve the original tile from the tap.
    const hit = document.elementFromPoint(startX, startY)?.closest<HTMLButtonElement>('.play-tile')
    if (hit?.dataset.itemIndex) openArtwork(Number(hit.dataset.itemIndex))
    suppressClickUntil = performance.now() + 300
  }
  if (field.value?.hasPointerCapture(event.pointerId)) field.value.releasePointerCapture(event.pointerId)
  pointer = null
  dragging.value = false
}

function onPointerLeave() { targetFloatX = 0; targetFloatY = 0; schedule() }

function onWheel(event: WheelEvent) {
  if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
    event.preventDefault()
    targetX -= event.shiftKey ? event.deltaY : event.deltaX
    schedule()
  }
}

function onKeydown(event: KeyboardEvent) {
  const keys: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
  if (keys[event.key]) {
    event.preventDefault()
    targetX += keys[event.key]![0]
    targetY += keys[event.key]![1]
    schedule()
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    const tile = tiles.value[nearest]
    if (tile) openArtwork(tile.itemIndex)
  } else if (event.key === 'Home') { event.preventDefault(); reset() }
}

function onTileClick(event: MouseEvent, itemIndex: number) {
  if (performance.now() < suppressClickUntil) { event.preventDefault(); return }
  openArtwork(itemIndex)
}

async function openArtwork(itemIndex: number) {
  if (!props.items[itemIndex]) return
  selected.value = itemIndex
  await nextTick()
  if (!lightbox.value?.open) lightbox.value?.showModal()
}

function closeArtwork() { lightbox.value?.close() }
function onClose() { selected.value = null; field.value?.focus({ preventScroll: true }) }
function moveArtwork(direction: number) {
  if (selected.value !== null) selected.value = (selected.value + direction + props.items.length) % props.items.length
}
function reset() { targetX = 0; targetY = 0; targetFloatX = 0; targetFloatY = 0; schedule() }

onMounted(() => {
  tileNodes = Array.from(field.value?.querySelectorAll<HTMLButtonElement>('.play-tile') || [])
  motionQuery = matchMedia('(prefers-reduced-motion: reduce)')
  onMotionChange()
  motionQuery.addEventListener('change', onMotionChange)
  resizeObserver = new ResizeObserver(measure)
  if (field.value) resizeObserver.observe(field.value)
  intersectionObserver = new IntersectionObserver(([entry]) => { inView = Boolean(entry?.isIntersecting); if (inView) schedule() }, { rootMargin: '100px' })
  if (field.value) intersectionObserver.observe(field.value)
  measure()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  resizeObserver?.disconnect()
  intersectionObserver?.disconnect()
  motionQuery?.removeEventListener('change', onMotionChange)
  if (lightbox.value?.open) lightbox.value.close()
})
</script>

<template>
  <div class="play-experience">
    <div ref="field" class="play-field" :class="{ 'is-dragging': dragging }" role="region" tabindex="0" aria-label="Interactive artwork gallery. Drag to explore, use arrow keys to move, and press Enter to open the centred artwork." @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp" @pointercancel="onPointerUp" @pointerleave="onPointerLeave" @wheel="onWheel" @keydown="onKeydown">
      <button v-for="tile in tiles" :key="tile.index" class="play-tile" type="button" tabindex="-1" :data-item-index="tile.itemIndex" :aria-label="`View ${tile.item.title}`" :aria-hidden="tile.initiallyHidden" :style="{ width: `${tile.width}px`, height: `${tile.height}px`, '--tile-start': tile.initialTransform, '--tile-opacity': tile.initialOpacity }" @click="onTileClick($event, tile.itemIndex)">
        <img :src="media(tile.item.image)" alt="" width="400" height="400" decoding="async" draggable="false">
      </button>
      <p v-if="!items.length" class="play-empty">More ideas on the way.</p>
    </div>
    <div class="play-caption shell"><span>Experiments, ideas & things in between.</span><span class="play-instructions">Drag to explore · Click to view</span><button type="button" class="roll-link play-reset" @click="reset"><RollLabel text="Reset view" /></button></div>
    <dialog ref="lightbox" class="play-lightbox" aria-labelledby="play-artwork-title" @close="onClose" @click="event => { if (event.target === lightbox) closeArtwork() }" @keydown.left.prevent="moveArtwork(-1)" @keydown.right.prevent="moveArtwork(1)">
      <div v-if="activeItem" class="lightbox-content">
        <button autofocus class="lightbox-close roll-link" type="button" aria-label="Close artwork" @click="closeArtwork"><span aria-hidden="true">×</span></button>
        <img class="lightbox-image" :src="media(activeItem.image)" :alt="activeItem.alt">
        <div class="lightbox-details"><div><h2 id="play-artwork-title">{{ activeItem.title }}</h2><p v-if="activeItem.caption">{{ activeItem.caption }}</p><NuxtLink v-if="activeItem.project" class="roll-link lightbox-project" :to="`/${activeItem.project}`" @click="closeArtwork"><RollLabel text="View project" /><RollArrow /></NuxtLink></div><div class="lightbox-controls"><button class="roll-link" type="button" aria-label="Previous artwork" @click="moveArtwork(-1)"><RollArrow direction="left" /></button><button class="roll-link" type="button" aria-label="Next artwork" @click="moveArtwork(1)"><RollArrow direction="right" /></button></div></div>
      </div>
    </dialog>
  </div>
</template>
