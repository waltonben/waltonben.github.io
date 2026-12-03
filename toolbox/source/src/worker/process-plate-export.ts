import type * as mupdf from "mupdf"
import { nameAt, walkPdfObjects } from "./pdf-objects"
import { applyContentEdits, contentTokens, editPages, pdfName, readContent, type Edit, type Token } from "./pdf-content"

type ColourSpace = "CMYK" | "Gray" | "Spot"

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)$/
const PROCESS_NAMES = new Set(["Cyan", "Magenta", "Yellow", "Black", "All"])

function unsupported(reason: string): never {
  throw new Error("This process plate cannot be removed safely. " + reason)
}

function readSpace(
  name: string,
  resources: mupdf.PDFObject,
): ColourSpace {
  if (name === "DeviceCMYK") return "CMYK"
  if (name === "DeviceGray") return "Gray"
  if (!resources.isDictionary()) return unsupported("A form has no local colour resources.")
  const mapped = resources.get("ColorSpace", name)
  try {
    if (mapped.isName() && mapped.asName() === "DeviceCMYK") return "CMYK"
    if (mapped.isName() && mapped.asName() === "DeviceGray") return "Gray"
    if (mapped.isArray() && nameAt(mapped, 0) === "Separation") return "Spot"
    return unsupported("The artwork uses a colour space other than device CMYK, gray, or a separate spot ink.")
  } finally {
    mapped.destroy()
  }
}

function updateContent(bytes: Uint8Array, resources: mupdf.PDFObject, channel: number, page: boolean) {
  const edits: Edit[] = []
  const stack: [ColourSpace | null, ColourSpace | null][] = []
  const operands: Token[] = []
  let spaces: [ColourSpace | null, ColourSpace | null] = page ? ["Gray", "Gray"] : [null, null]
  const replaceChannel = (space: ColourSpace) => {
    if (space === "Spot") return
    const count = space === "CMYK" ? 4 : 1
    if (operands.length !== count || operands.some(({ value }) => !NUMBER.test(value))) {
      return unsupported("A colour operator uses unexpected operands.")
    }
    if (space === "Gray" && channel !== 3) return
    const token = operands[space === "Gray" ? 0 : channel]
    const replacement = space === "Gray" ? "1" : "0"
    if (Number(token.value) !== Number(replacement)) edits.push({ ...token, replacement })
  }

  // The initial PDF fill and stroke are black in DeviceGray.
  if (page && channel === 3) edits.push({ start: 0, end: 0, replacement: "1 g 1 G\n" })

  for (const token of contentTokens(bytes)) {
    const op = token.value
    if (!/^[a-zA-Z*'"]/.test(op) || /^(true|false|null)$/.test(op)) {
      operands.push(token)
      continue
    }
    switch (op) {
      case "q":
        stack.push([...spaces])
        break
      case "Q":
        spaces = stack.pop() ?? spaces
        break
      case "BI":
        unsupported("Inline images require a separate image editor.")
        break
      case "rg":
      case "RG":
      case "sh":
        unsupported("RGB artwork and shadings can regenerate this process plate during output.")
        break
      case "k":
      case "K":
      case "g":
      case "G": {
        const space = op.toLowerCase() === "k" ? "CMYK" : "Gray"
        spaces[op === op.toUpperCase() ? 1 : 0] = space
        replaceChannel(space)
        break
      }
      case "cs":
      case "CS": {
        const name = operands.at(-1)?.value ?? ""
        const space = readSpace(pdfName(name), resources)
        spaces[op === "CS" ? 1 : 0] = space
        if (channel === 3 && space !== "Spot") {
          const values = space === "CMYK" ? "0 0 0 0" : "1"
          edits.push({
            start: token.end,
            end: token.end,
            replacement: " " + values + " " + (op === "CS" ? "SC" : "sc") + " ",
          })
        }
        break
      }
      case "sc":
      case "scn":
      case "SC":
      case "SCN": {
        const space = spaces[op === op.toUpperCase() ? 1 : 0]
        if (!space) return unsupported("A form uses an inherited colour space.")
        replaceChannel(space)
        break
      }
    }
    operands.length = 0
  }

  return applyContentEdits(bytes, edits)
}

function checkProcessResources(object: mupdf.PDFObject) {
  if (object.isArray() && object.length > 0) {
    const kind = nameAt(object, 0)
    if (["ICCBased", "CalGray", "CalRGB", "Lab", "Indexed", "DeviceN", "Pattern"].includes(kind)
      || (kind === "Separation" && PROCESS_NAMES.has(nameAt(object, 1)))) {
      unsupported("The file uses ICC, multichannel, registration, or other special colour data.")
    }
  }
  if (!object.isDictionary()) return
  if (nameAt(object, "Subtype") === "Type3") unsupported("The artwork uses a Type 3 font.")
  for (const key of ["DefaultCMYK", "DefaultRGB", "DefaultGray", "ShadingType", "PatternType", "Annots", "AP", "SMask", "TR", "TR2", "BM"]) {
    const value = object.get(key)
    try {
      if (value.isNull() || (key === "Annots" && value.isArray() && value.length === 0)) continue
      if (key === "SMask" && nameAt(object, key) === "None") continue
      if ((key === "TR" || key === "TR2") && ["Default", "Identity"].includes(nameAt(object, key))) continue
      if (key === "BM" && ["Normal", "Compatible"].includes(nameAt(object, key))) continue
      unsupported("The file includes unsupported colour overrides, annotations, masks, patterns, or blending.")
    } finally {
      value.destroy()
    }
  }
  if (nameAt(object, "S") === "Transparency") {
    const space = nameAt(object, "CS")
    const groupSpace = object.get("CS")
    try {
      if (!groupSpace.isNull() && space !== "DeviceCMYK") unsupported("The artwork uses a non-CMYK transparency group.")
    } finally {
      groupSpace.destroy()
    }
  }
}

function updateImage(object: mupdf.PDFObject, channel: number) {
  const mask = object.get("ImageMask")
  const filter = object.get("Filter")
  const depth = object.get("BitsPerComponent")
  const decode = object.get("Decode")
  const colourKey = object.get("Mask")
  const width = object.get("Width")
  const height = object.get("Height")
  try {
    if (mask.asBoolean()) return
    if (nameAt(object, "ColorSpace") !== "DeviceCMYK" || depth.asNumber() !== 8
      || (!filter.isNull() && nameAt(object, "Filter") !== "FlateDecode")
      || !decode.isNull() || !colourKey.isNull()) {
      unsupported("Only unmasked 8-bit device-CMYK images with lossless compression can be edited.")
    }
    const pixels = readContent(object)
    if (pixels.length === 0 || pixels.length !== width.asNumber() * height.asNumber() * 4) {
      unsupported("A CMYK image has an unexpected decoded size.")
    }
    let changed = false
    for (let index = channel; index < pixels.length; index += 4) {
      if (pixels[index] === 0) continue
      pixels[index] = 0
      changed = true
    }
    if (changed) object.writeStream(pixels)
  } finally {
    height.destroy()
    width.destroy()
    colourKey.destroy()
    decode.destroy()
    depth.destroy()
    filter.destroy()
    mask.destroy()
  }
}

export function removeProcessPlate(document: mupdf.PDFDocument, trailer: mupdf.PDFObject, channel: number) {
  walkPdfObjects(trailer, (object) => {
    checkProcessResources(object)
    if (!object.isStream()) return
    const subtype = nameAt(object, "Subtype")
    if (subtype === "Image") updateImage(object, channel)
    if (subtype !== "Form") return
    const resources = object.get("Resources")
    try {
      const updated = updateContent(readContent(object), resources, channel, false)
      if (updated) object.writeStream(updated)
    } finally {
      resources.destroy()
    }
  })

  editPages(document, (bytes, resources) => updateContent(bytes, resources, channel, true))
}
