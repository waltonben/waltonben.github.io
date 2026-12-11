import { parseAmount, type Currency } from '#shared/currency'

export type Box = { x0: number, y0: number, x1: number, y1: number }
type Word = { text: string, bbox: Box, confidence: number }
type Block = { paragraphs: { lines: { words: Word[] }[] }[] }
type Worker = {
  setParameters: (parameters: Record<string, string>) => Promise<unknown>
  recognize: (image: HTMLCanvasElement, options: object, output: object) => Promise<{ data: { blocks: Block[] | null } }>
  terminate: () => Promise<unknown>
}
type Ocr = { createWorker: (language: string, mode: number, options: object) => Promise<Worker> }
export type Match = { value: number, box: Box, score: number }

const cdn = 'https://cdn.jsdelivr.net/npm'
const scriptUrl = `${cdn}/tesseract.js@6.0.1/dist/tesseract.min.js`
let engine: Promise<Ocr> | undefined

function loadEngine() {
  engine ??= new Promise<Ocr>((resolve, reject) => {
    const script = document.createElement('script')
    const timeout = window.setTimeout(fail, 15_000)
    function fail() {
      window.clearTimeout(timeout)
      script.remove()
      reject(new Error('Scanner download failed'))
    }

    script.src = scriptUrl
    script.onload = () => {
      const api = (window as Window & { Tesseract?: Ocr }).Tesseract
      if (!api) return fail()
      window.clearTimeout(timeout)
      resolve(api)
    }
    script.onerror = fail
    document.head.append(script)
  }).catch(error => {
    engine = undefined
    throw error
  })
  return engine
}

export async function createScanner() {
  const api = await loadEngine()
  return new Promise<Worker>((resolve, reject) => {
    let active = true
    const fail = (error: unknown) => {
      active = false
      window.clearTimeout(startup)
      reject(error)
    }
    const startup = window.setTimeout(() => fail(new Error('Scanner startup timed out')), 30_000)
    api.createWorker('eng', 1, {
      workerPath: `${cdn}/tesseract.js@6.0.1/dist/worker.min.js`,
      corePath: `${cdn}/tesseract.js-core@6.1.2`,
      errorHandler: fail,
    }).then(worker => {
      window.clearTimeout(startup)
      if (active) resolve(worker)
      else void worker.terminate()
    }, fail)
  })
}

export function findPrices(blocks: Block[], currency: Currency, width: number, height: number) {
  const matches: Match[] = []
  const digits = /(?:[฿₫đĐ]\s*)?\d+(?:\s+\d{3}(?!\d))*(?:[.,]\d+)*(?:\s*(?:THB|VND|[฿₫đĐ]|k\b))?/gi
  for (const block of blocks) {
    for (const { words } of block.paragraphs.flatMap(paragraph => paragraph.lines)) {
      if (!words.length) continue
      const line = words.map((word, index) => {
        const previous = words[index - 1]
        if (!previous) return word.text
        const gap = word.bbox.x0 - previous.bbox.x1
        const wordHeight = Math.max(word.bbox.y1 - word.bbox.y0, previous.bbox.y1 - previous.bbox.y0)
        // A large visual gap can separate two adjacent prices on the same line.
        return (gap > wordHeight * 0.8 ? '|' : ' ') + word.text
      }).join('')
      for (const match of line.matchAll(digits)) {
        const raw = match[0].trim()
        const start = match.index
        const end = start + raw.length
        // Skip percentages, weights and numbers embedded in product codes.
        if (/[A-Za-z0-9#]/.test(line[start - 1] ?? '') || /^\s*(?:%|kg\b|mg\b|ml\b|g\b|l\b|\/)/i.test(line.slice(end))) continue
        if (currency === 'THB' ? /[₫đ]|VND/i.test(raw) : /฿|THB/i.test(raw)) continue

        const abbreviated = currency === 'VND' && /k$/i.test(raw)
        const numeric = raw.replace(/[^\d.,\s]/g, '').trim()
        const amount = parseAmount(numeric, abbreviated ? 'THB' : currency)
        if (amount === null || amount <= 0) continue
        const value = amount * (abbreviated ? 1000 : 1)

        let position = 0
        const selected = words.filter(word => {
          const wordStart = position
          position += word.text.length + 1
          return wordStart < end && position - 1 > start
        })
        const confidence = selected.reduce((sum, word) => sum + word.confidence, 0) / selected.length
        if (!selected.length || confidence < 40) continue
        const box = {
          x0: Math.min(...selected.map(word => word.bbox.x0)),
          y0: Math.min(...selected.map(word => word.bbox.y0)),
          x1: Math.max(...selected.map(word => word.bbox.x1)),
          y1: Math.max(...selected.map(word => word.bbox.y1)),
        }
        const distance = Math.hypot((box.x0 + box.x1) / (2 * width) - 0.5, (box.y0 + box.y1) / (2 * height) - 0.5)
        const marked = /[฿₫đ]|THB|VND|k$/i.test(raw)
        const score = confidence / 10 + ((box.y1 - box.y0) / height) * 70 - distance * 10 + (marked ? 8 : 0)
        matches.push({ value, box, score })
      }
    }
  }
  return matches.sort((a, b) => b.score - a.score)
}
