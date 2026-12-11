<script setup lang="ts">
import { currencies, localNumber, pounds, type Currency } from '#shared/currency'
import { createScanner, findPrices, type Match } from '../utils/scan-price'

const props = defineProps<{ currency: Currency, rate: number | null }>()
const emit = defineEmits<{ use: [value: number] }>()

const video = ref<HTMLVideoElement>()
const preview = ref<HTMLElement>()
const upload = ref<HTMLInputElement>()
const cameraOpen = ref(false)
const starting = ref(false)
const busy = ref(false)
const photo = ref('')
const message = ref('')
const candidates = ref<Match[]>([])
const selected = ref(0)
const size = ref({ width: 1, height: 1 })
const example = computed(() => currencies[props.currency])
const match = computed(() => candidates.value[selected.value])
const overlay = computed(() => {
  if (!match.value) return {}
  const box = match.value.box
  const x = 100 * (box.x0 + box.x1) / (2 * size.value.width)
  const y = 100 * box.y0 / size.value.height
  return {
    left: `${Math.max(18, Math.min(82, x))}%`,
    top: `${100 * (y < 22 ? box.y1 : box.y0) / size.value.height}%`,
    transform: y < 22 ? 'translate(-50%, 6px)' : 'translate(-50%, calc(-100% - 6px))',
  }
})

let stream: MediaStream | undefined
let worker: Awaited<ReturnType<typeof createScanner>> | undefined
let closed = false
let cameraRequest = 0

function stopCamera() {
  cameraRequest++
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  cameraOpen.value = false
  starting.value = false
}

function clearPhoto() {
  photo.value = ''
  candidates.value = []
  selected.value = 0
}

async function startCamera() {
  if (busy.value || starting.value) return
  message.value = ''
  if (!navigator.mediaDevices?.getUserMedia) {
    message.value = 'Live camera needs HTTPS. You can still choose or take a photo.'
    return
  }

  const request = ++cameraRequest
  starting.value = true
  try {
    const nextStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false,
    })
    if (request !== cameraRequest || closed) {
      nextStream.getTracks().forEach(track => track.stop())
      return
    }

    stream = nextStream
    clearPhoto()
    cameraOpen.value = true
    await nextTick()
    if (!video.value) throw new Error('Camera preview did not open')
    video.value.srcObject = stream
    await video.value.play()
  } catch (error) {
    if (request !== cameraRequest) return
    stopCamera()
    message.value = error instanceof DOMException && error.name === 'NotAllowedError'
      ? 'Camera permission was declined. Allow it in your browser or choose a photo.'
      : 'The camera is unavailable. You can choose a photo instead.'
  } finally {
    if (request === cameraRequest) starting.value = false
  }
}

function makeFrame(source: CanvasImageSource, width: number, height: number, aspect = width / height) {
  const cropWidth = Math.min(width, height * aspect)
  const cropHeight = Math.min(height, width / aspect)
  const scale = Math.min(1, 1600 / Math.max(cropWidth, cropHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(cropWidth * scale))
  canvas.height = Math.max(1, Math.round(cropHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  context.drawImage(source, (width - cropWidth) / 2, (height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function recognise(frame: HTMLCanvasElement) {
  stopCamera()
  clearPhoto()
  message.value = 'Reading the price…'
  photo.value = frame.toDataURL('image/jpeg', 0.85)
  size.value = { width: frame.width, height: frame.height }
  const currency = props.currency

  try {
    if (!worker) {
      const nextWorker = await createScanner()
      if (closed) {
        await nextWorker.terminate()
        return
      }
      worker = nextWorker
      await worker.setParameters({ tessedit_pageseg_mode: '11' })
    }
    const result = await worker.recognize(frame, {}, { blocks: true })
    if (closed) return
    if (currency !== props.currency) {
      message.value = 'Scan again with the selected currency.'
      return
    }
    candidates.value = findPrices(result.data.blocks ?? [], currency, frame.width, frame.height).slice(0, 5)
    message.value = candidates.value.length ? '' : 'No clear price found. Try a closer photo with one price in view.'
  } catch {
    void worker?.terminate()
    worker = undefined
    if (!closed) message.value = 'The scanner could not read this image. Check your connection and try again.'
  }
}

async function capture() {
  if (busy.value || !video.value?.videoWidth || !preview.value?.clientHeight) return
  busy.value = true
  try {
    const source = video.value
    const aspect = preview.value.clientWidth / preview.value.clientHeight
    await recognise(makeFrame(source, source.videoWidth, source.videoHeight, aspect))
  } catch {
    message.value = 'The frame could not be captured. Try again or choose a photo.'
  } finally {
    busy.value = false
  }
}

async function choosePhoto(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  busy.value = true
  stopCamera()
  message.value = 'Opening photo…'
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (!closed) await recognise(makeFrame(image, image.naturalWidth, image.naturalHeight))
  } catch {
    message.value = 'This photo could not be opened. Try a JPEG or PNG.'
  } finally {
    URL.revokeObjectURL(url)
    busy.value = false
  }
}

function handleVisibility() {
  if (document.hidden) stopCamera()
}

watch(() => props.currency, () => {
  stopCamera()
  clearPhoto()
  if (!busy.value) message.value = ''
})
onMounted(() => document.addEventListener('visibilitychange', handleVisibility))
onBeforeUnmount(() => {
  closed = true
  document.removeEventListener('visibilitychange', handleVisibility)
  stopCamera()
  void worker?.terminate()
})
</script>

<template>
  <section class="scanner" aria-labelledby="scanner-title">
    <div class="scanner-heading">
      <div class="scanner-icon"><Glyph name="camera" /></div>
      <span class="scan-currency">{{ currency }}</span>
    </div>
    <h2 id="scanner-title">Price scanner</h2>
    <p class="scanner-description">Point your camera at a price tag to see what it costs in pounds.</p>

    <div v-if="cameraOpen" ref="preview" class="scan-visual live-view">
      <video ref="video" autoplay muted playsinline />
      <div class="reticle" aria-hidden="true"><i /><i /><i /><i /></div>
      <button class="close-camera" type="button" aria-label="Close camera" @click="stopCamera"><Glyph name="close" /></button>
    </div>
    <div v-else-if="photo" class="scan-visual photo-view">
      <img :src="photo" alt="Captured price tag">
      <span v-if="match" class="price-overlay" :style="overlay">{{ rate ? pounds.format(match.value * rate) : localNumber.format(match.value) + ' ' + currency }}</span>
    </div>
    <div v-else class="scan-visual sample-view" aria-label="Example price tag">
      <div class="reticle" aria-hidden="true"><i /><i /><i /><i /></div>
      <div class="sample-tag" aria-hidden="true">
        <span class="tag-hole" />
        <strong>{{ example.symbol }}{{ localNumber.format(example.example) }}</strong>
        <span class="tag-bars" />
      </div>
      <span v-if="rate" class="price-overlay example-price" aria-hidden="true">≈ {{ pounds.format(example.example * rate) }}</span>
      <span class="example-label">Example</span>
    </div>

    <p v-if="message" class="scan-message" role="status">{{ message }}</p>
    <div v-if="match" class="scan-result">
      <label for="detected-price">Detected price</label>
      <select v-if="candidates.length > 1" id="detected-price" v-model="selected">
        <option v-for="(item, index) in candidates" :key="index" :value="index">{{ localNumber.format(item.value) }} {{ currency }}</option>
      </select>
      <strong v-else id="detected-price">{{ localNumber.format(match.value) }} {{ currency }}</strong>
      <button type="button" class="use-price" @click="emit('use', match.value)">Use price</button>
    </div>
    <button v-if="cameraOpen" type="button" class="camera-action" :disabled="busy || starting" @click="capture">
      <Glyph name="camera" /> Capture price
    </button>
    <button v-else type="button" class="camera-action" :disabled="busy || starting" @click="startCamera">
      <Glyph name="camera" /> {{ starting ? 'Opening camera…' : photo ? 'Scan another tag' : 'Open camera' }}
    </button>
    <button type="button" class="upload-action" :disabled="busy" @click="upload?.click()"><Glyph name="image" /> Choose a photo</button>
    <input ref="upload" type="file" accept="image/*" hidden @change="choosePhoto">
  </section>
</template>
