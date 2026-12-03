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

export function walkPdfObjects(
  root: mupdf.PDFObject,
  visit: (object: mupdf.PDFObject) => void,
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
    object.forEach((child) => {
      try {
        walk(child, depth + 1)
      } finally {
        child.destroy()
      }
    })
  }
  walk(root, 0)
}
