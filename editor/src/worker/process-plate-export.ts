import type * as mupdf from "mupdf"
import { nameAt, walkPdfObjects } from "./pdf-objects"
import { applyContentEdits, contentTokens, editPages, pdfName, readContent, type Edit, type Token } from "./pdf-content"

type ColourSpace = "CMYK" | "Gray" | "Spot"
type Colour = { space: ColourSpace | null; noInk: boolean }
type PaintState = {
  fill: Colour
  stroke: Colour
  overprintFill: boolean
  overprintStroke: boolean
  overprintMode: number
  textMode: number
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)$/
const PROCESS_NAMES = new Set(["Cyan", "Magenta", "Yellow", "Black", "All"])
const TEXT_MODE_FLAGS = [1, 2, 3, 0, 5, 6, 7, 4]

function readOverprint(resources: mupdf.PDFObject, name: string, state: PaintState) {
  if (!resources.isDictionary()) return
  const graphics = resources.get("ExtGState", name)
  if (graphics.isNull()) return
  const stroke = graphics.get("OP")
  const fill = graphics.get("op")
  const mode = graphics.get("OPM")
  try {
    if (stroke.isBoolean()) state.overprintStroke = stroke.asBoolean()
    if (fill.isBoolean()) state.overprintFill = fill.asBoolean()
    else if (stroke.isBoolean()) state.overprintFill = stroke.asBoolean()
    if (mode.isNumber()) state.overprintMode = mode.asNumber()
  } finally {
    mode.destroy()
    fill.destroy()
    stroke.destroy()
    graphics.destroy()
  }
}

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
  const stack: PaintState[] = []
  const operands: Token[] = []
  const initial: Colour = { space: page ? "Gray" : null, noInk: false }
  let state: PaintState = {
    fill: initial, stroke: initial, overprintFill: false, overprintStroke: false,
    overprintMode: 0, textMode: page ? 0 : -1,
  }

  const replaceChannel = (space: ColourSpace): Colour => {
    const unchanged = { space, noInk: false }
    if (space === "Spot") return unchanged
    const count = space === "CMYK" ? 4 : 1
    if (operands.length !== count || operands.some(({ value }) => !NUMBER.test(value))) {
      return unsupported("A colour operator uses unexpected operands.")
    }
    if (space === "Gray" && channel !== 3) return unchanged
    const token = operands[space === "Gray" ? 0 : channel]
    const replacement = space === "Gray" ? "1" : "0"
    if (Number(token.value) !== Number(replacement)) edits.push({ ...token, replacement })
    return {
      space,
      noInk: space === "CMYK" && operands.every((value, index) => index === channel || Number(value.value) === 0),
    }
  }

  // In mode 1 an overprinting DeviceCMYK object with zero ink paints no plate.
  // Leave knockout paths in the PDF so their white shape still covers the backdrop.
  const omitPaint = (part: "fill" | "stroke") => state.overprintMode === 1
    && (part === "fill" ? state.overprintFill : state.overprintStroke)
    && state[part].noInk

  const replacePaint = (token: Token, replacement: string) => {
    if (token.value !== replacement) edits.push({ ...token, replacement })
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
        stack.push({ ...state })
        break
      case "Q":
        state = stack.pop() ?? state
        break
      case "gs":
        readOverprint(resources, pdfName(operands.at(-1)?.value ?? ""), state)
        break
      case "Tr": {
        const mode = Number(operands.at(-1)?.value)
        if (!Number.isInteger(mode) || mode < 0 || mode > 7) return unsupported("A text rendering mode is invalid.")
        state.textMode = mode
        break
      }
      case "f":
      case "F":
      case "f*":
        if (omitPaint("fill")) replacePaint(token, "n")
        break
      case "S":
      case "s":
        if (omitPaint("stroke")) replacePaint(token, "n")
        break
      case "B":
      case "B*":
      case "b":
      case "b*": {
        const fill = omitPaint("fill")
        const stroke = omitPaint("stroke")
        if (fill && stroke) replacePaint(token, "n")
        else if (fill) replacePaint(token, op.startsWith("b") ? "s" : "S")
        else if (stroke) replacePaint(token, op.endsWith("*") ? "f*" : "f")
        break
      }
      case "Tj":
      case "TJ":
      case "'":
      case '"': {
        if (state.textMode < 0) break
        const flags = TEXT_MODE_FLAGS[state.textMode]
        const omit = (omitPaint("fill") ? 1 : 0) | (omitPaint("stroke") ? 2 : 0)
        const mode = TEXT_MODE_FLAGS.indexOf(flags & ~omit)
        if (mode === state.textMode) break
        const start = operands[0]?.start ?? token.start
        edits.push({ start, end: start, replacement: " " + mode + " Tr " })
        edits.push({ start: token.end, end: token.end, replacement: " " + state.textMode + " Tr " })
        break
      }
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
        const part = op === op.toUpperCase() ? "stroke" : "fill"
        state[part] = replaceChannel(space)
        break
      }
      case "cs":
      case "CS": {
        const name = operands.at(-1)?.value ?? ""
        const space = readSpace(pdfName(name), resources)
        const part = op === "CS" ? "stroke" : "fill"
        state[part] = { space, noInk: space === "CMYK" && channel === 3 }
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
        const part = op === op.toUpperCase() ? "stroke" : "fill"
        const { space } = state[part]
        if (!space) return unsupported("A form uses an inherited colour space.")
        state[part] = replaceChannel(space)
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
