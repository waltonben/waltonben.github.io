import type * as mupdf from "mupdf"

export type Token = { value: string; start: number; end: number }
export type Edit = { start: number; end: number; replacement: string }

const LATIN1 = new TextDecoder("latin1")
const UTF8 = new TextDecoder()
const ASCII = new TextEncoder()

export function pdfName(value: string) {
  if (!value.startsWith("/")) throw new Error("A colour operator has an invalid name.")
  const bytes = Uint8Array.from(value.slice(1).replace(/#([0-9a-f]{2})/gi, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  ), (character) => character.charCodeAt(0))
  return UTF8.decode(bytes)
}

export function* contentTokens(bytes: Uint8Array): Generator<Token> {
  const source = LATIN1.decode(bytes)
  const lex = /[\0\t\n\f\r ]+|%[^\r\n]*|\/[^\0\t\n\f\r ()<>[\]{}/%]*|<<|>>|<[^>]*>|[()[\]{}<>]|[^\0\t\n\f\r ()<>[\]{}/%]+/gy
  let depth = 0
  let position = 0
  while (position < source.length) {
    lex.lastIndex = position
    const match = lex.exec(source)
    if (!match) throw new Error("A PDF content stream could not be parsed.")
    const value = match[0].startsWith("/") && /[^ -~]/.test(match[0])
      ? Array.from(bytes.subarray(position, lex.lastIndex), (byte) => String.fromCharCode(byte)).join("")
      : match[0]
    const start = position
    position = lex.lastIndex

    if (value === "(") {
      let nesting = 1
      while (position < source.length && nesting > 0) {
        const char = source[position++]
        if (char === "\\") position += 1
        else if (char === "(") nesting += 1
        else if (char === ")") nesting -= 1
      }
      if (nesting > 0) throw new Error("A PDF string is unterminated.")
    }
    if (depth === 0 && !/^[\0\t\n\f\r %]/.test(value)) yield { value, start, end: position }
    if (value === "[" || value === "<<") depth += 1
    if (value === "]" || value === ">>") depth -= 1
    if (depth < 0) throw new Error("A PDF content stream contains an invalid array or dictionary.")
  }
  if (depth !== 0) throw new Error("A PDF content stream contains an incomplete array or dictionary.")
}

export function applyContentEdits(bytes: Uint8Array, edits: Edit[]) {
  if (edits.length === 0) return null
  const size = edits.reduce((length, edit) => length + edit.replacement.length - edit.end + edit.start, bytes.length)
  const result = new Uint8Array(size)
  let sourceOffset = 0
  let outputOffset = 0
  for (const { start, end, replacement } of edits) {
    const original = bytes.subarray(sourceOffset, start)
    result.set(original, outputOffset)
    outputOffset += original.length
    const encoded = ASCII.encode(replacement)
    result.set(encoded, outputOffset)
    outputOffset += encoded.length
    sourceOffset = end
  }
  result.set(bytes.subarray(sourceOffset), outputOffset)
  return result
}

export function readContent(object: mupdf.PDFObject) {
  if (object.isStream()) {
    const buffer = object.readStream()
    try {
      return new Uint8Array(buffer.asUint8Array())
    } finally {
      buffer.destroy()
    }
  }
  if (!object.isArray()) return new Uint8Array()
  const contents: Uint8Array[] = []
  object.forEach((stream) => {
    try {
      if (!stream.isStream()) throw new Error("A page has an invalid content stream.")
      contents.push(readContent(stream))
    } finally {
      stream.destroy()
    }
  })
  const combined = new Uint8Array(contents.reduce((total, item) => total + item.length + 1, 0))
  let offset = 0
  for (const content of contents) {
    combined.set(content, offset)
    offset += content.length
    combined[offset++] = 10
  }
  return combined
}

export function editPages(
  document: mupdf.PDFDocument,
  edit: (bytes: Uint8Array, resources: mupdf.PDFObject, page: mupdf.PDFObject) => Uint8Array | null,
) {
  for (let index = 0; index < document.countPages(); index += 1) {
    const page = document.findPage(index)
    const resources = page.getInheritable("Resources")
    const contents = page.get("Contents")
    try {
      if (!contents.isArray() && !contents.isStream()) continue
      const updated = edit(readContent(contents), resources, page)
      if (updated) {
        const stream = document.addStream(updated, {})
        try {
          page.put("Contents", stream)
        } finally {
          stream.destroy()
        }
      }
    } finally {
      contents.destroy()
      resources.destroy()
      page.destroy()
    }
  }
}
