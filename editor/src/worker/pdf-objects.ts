import type * as mupdf from "mupdf"

export function nameAt(object: mupdf.PDFObject, ...path: (string | number)[]) {
  if (object.isNull()) return ""
  const value = object.get(...path)
  try {
    return value.isName() ? value.asName() : ""
  } finally {
    value.destroy()
  }
}

export function copyDictionaryEntries(
  source: mupdf.PDFObject,
  target: mupdf.PDFObject,
  skip: string[] = [],
) {
  source.forEach((value, key) => {
    try {
      if (typeof key === "string" && !skip.includes(key)) target.put(key, value)
    } finally {
      value.destroy()
    }
  })
}

export function readNumbers(object: mupdf.PDFObject, length: number) {
  if (!object.isArray() || object.length !== length) return null
  const numbers = []
  for (let index = 0; index < length; index += 1) {
    const value = object.get(index)
    try {
      if (!value.isNumber() || !Number.isFinite(value.asNumber())) return null
      numbers.push(value.asNumber())
    } finally {
      value.destroy()
    }
  }
  return numbers
}

export function walkPdfObjects(
  root: mupdf.PDFObject,
  visit: (object: mupdf.PDFObject) => void,
  skipKeys: ReadonlySet<string> = new Set(),
) {
  const seen = new Set<number>()
  const walk = (object: mupdf.PDFObject, depth: number) => {
    if (object.isIndirect()) {
      const id = object.asIndirect()
      if (seen.has(id)) return
      seen.add(id)
    }
    if (depth > 256) throw new Error("This PDF has a resource tree too complex to edit.")
    if (!object.isArray() && !object.isDictionary()) return
    visit(object)
    object.forEach((child, key) => {
      try {
        if (typeof key !== "string" || !skipKeys.has(key)) walk(child, depth + 1)
      } finally {
        child.destroy()
      }
    })
  }
  walk(root, 0)
}
