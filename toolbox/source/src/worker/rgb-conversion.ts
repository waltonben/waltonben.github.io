import * as mupdf from "mupdf"
import { applyContentEdits, contentTokens, editPages, pdfName, readContent, type Edit, type Token } from "./pdf-content"
import { nameAt, walkPdfObjects } from "./pdf-objects"
import type { CmykProfile } from "./messages"

const SKIP = new Set(["PieceInfo", "Metadata", "Thumb", "OutputIntents"])
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/
const MAX_IMAGE_PIXELS = 25_000_000
const RGB_COLOR_NAMES = new Set(["DeviceRGB", "RGB"])

function unsupported(message: string): never {
  throw new Error(message)
}

function validateProfile(bytes: Uint8Array, space: "CMYK" | "RGB ") {
  const ascii = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4))
  if (bytes.length < 128 || ascii(36) !== "acsp" || ascii(16) !== space) {
    throw new Error(space === "CMYK" ? "Choose a valid CMYK ICC profile." : "An embedded RGB profile is invalid.")
  }
}

function sourceForSpace(
  space: mupdf.PDFObject,
  profileFor: (profile: mupdf.PDFObject) => mupdf.ColorSpace,
  device: () => mupdf.ColorSpace,
): mupdf.ColorSpace | null {
  if (space.isName()) return RGB_COLOR_NAMES.has(space.asName()) ? device() : null
  if (!space.isArray()) return null
  const type = nameAt(space, 0)
  if (type === "CalRGB") return unsupported("This file uses calibrated RGB values that the Toolbox cannot convert yet.")
  if (type === "Indexed" || type === "I") {
    const base = space.get(1)
    try {
      if (sourceForSpace(base, profileFor, device)) return unsupported("This file uses an indexed RGB palette.")
    } finally {
      base.destroy()
    }
  }
  if (type === "Pattern") {
    const base = space.get(1)
    try {
      if (sourceForSpace(base, profileFor, device)) return unsupported("This file uses an RGB pattern base.")
    } finally {
      base.destroy()
    }
  }
  if (type !== "ICCBased") return null
  const profile = space.get(1)
  const channels = profile.get("N")
  try {
    return channels.asNumber() === 3 ? profileFor(profile) : null
  } finally {
    channels.destroy()
    profile.destroy()
  }
}

function convertCommands(
  bytes: Uint8Array,
  resources: mupdf.PDFObject,
  profileFor: (profile: mupdf.PDFObject) => mupdf.ColorSpace,
  colorValues: (source: mupdf.ColorSpace, rgb: number[]) => string,
) {
  const edits: Edit[] = []
  const stack: Array<[mupdf.ColorSpace | null, mupdf.ColorSpace | null]> = []
  const operands: Token[] = []
  let state: [mupdf.ColorSpace | null, mupdf.ColorSpace | null] = [null, null]
  const device = () => {
    if (!resources.isDictionary()) return mupdf.ColorSpace.DeviceRGB
    const mapped = resources.get("ColorSpace", "DefaultRGB")
    try {
      if (mapped.isNull() || mapped.isName()) return mupdf.ColorSpace.DeviceRGB
      return sourceForSpace(mapped, profileFor, () => mupdf.ColorSpace.DeviceRGB)
        ?? unsupported("This file uses an unsupported default RGB colour space.")
    } finally {
      mapped.destroy()
    }
  }

  const setCMYK = (source: mupdf.ColorSpace, rgb: number[], uppercase: boolean, token: Token) => {
    const start = operands[0]?.start ?? token.start
    edits.push({ start, end: token.end, replacement: colorValues(source, rgb) + (uppercase ? " K" : " k") })
  }

  for (const token of contentTokens(bytes)) {
    const op = token.value
    if (!/^[a-zA-Z*'"]/.test(op) || /^(true|false|null)$/.test(op)) {
      operands.push(token)
      continue
    }
    const upper = op === op.toUpperCase()
    const index = upper ? 1 : 0
    if (op === "q") {
      stack.push([...state])
    } else if (op === "Q") {
      state = stack.pop() ?? state
    } else if (op === "BI") {
      return unsupported("This file uses inline images. RGB conversion currently supports image XObjects.")
    } else if (op === "cs" || op === "CS") {
      const name = pdfName(operands.at(-1)?.value ?? "")
      let source = RGB_COLOR_NAMES.has(name) ? device() : null
      if (!source && resources.isDictionary()) {
        const space = resources.get("ColorSpace", name)
        try {
          source = sourceForSpace(space, profileFor, device)
        } finally {
          space.destroy()
        }
      }
      state[index] = source
      if (source) setCMYK(source, [0, 0, 0], upper, token)
    } else if (op === "k" || op === "K" || op === "g" || op === "G") {
      state[index] = null
    } else if (op === "rg" || op === "RG" || op === "sc" || op === "SC" || op === "scn" || op === "SCN") {
      if (op === "rg" || op === "RG") state[index] = device()
      const source = state[index]
      if (source) {
        if (operands.length !== 3 || operands.some(({ value }) => !NUMBER.test(value))) {
          return unsupported("An RGB paint operation has invalid colour values.")
        }
        setCMYK(source, operands.map(({ value }) => Number(value)), upper, token)
      }
    }
    operands.length = 0
  }
  return applyContentEdits(bytes, edits)
}

function convertImage(
  document: mupdf.PDFDocument,
  object: mupdf.PDFObject,
  target: mupdf.ColorSpace,
  profileFor: (profile: mupdf.PDFObject) => mupdf.ColorSpace,
) {
  const image = document.loadImage(object)
  const space = image.getColorSpace()
  let source: mupdf.Pixmap | null = null
  let result: mupdf.Pixmap | null = null
  try {
    if (space?.isIndexed()) {
      const definition = object.get("ColorSpace")
      try {
        sourceForSpace(definition, profileFor, () => mupdf.ColorSpace.DeviceRGB)
      } finally {
        definition.destroy()
      }
    }
    if (!space?.isRGB()) return false
    if (image.getWidth() * image.getHeight() > MAX_IMAGE_PIXELS) {
      return unsupported("An RGB image is too large for in-browser conversion.")
    }
    const mask = object.get("Mask")
    const softMask = object.get("SMask")
    const matte = softMask.isDictionary() ? softMask.get("Matte") : document.newNull()
    try {
      if (mask.isArray() || !matte.isNull()) return unsupported("An RGB image uses a colour-key mask or a matte.")
    } finally {
      mask.destroy()
      softMask.destroy()
      matte.destroy()
    }
    source = image.toPixmap()
    if (source.getAlpha()) return unsupported("An RGB image has embedded transparency that cannot be preserved.")
    result = source.convertToColorSpace(target, false)
    if (result.getNumberOfComponents() !== 4 || result.getStride() !== result.getWidth() * 4) {
      return unsupported("An RGB image could not be decoded as four process inks.")
    }
    object.writeStream(Uint8Array.from(result.getPixels()))
    object.put("ColorSpace", "DeviceCMYK")
    object.put("BitsPerComponent", 8)
    object.delete("Decode")
    object.delete("DecodeParms")
    object.delete("SMaskInData")
    return true
  } finally {
    result?.destroy()
    source?.destroy()
    space?.destroy()
    image.destroy()
  }
}

function destination(trailer: mupdf.PDFObject, selection: CmykProfile) {
  if (selection.kind === "file") {
    const bytes = new Uint8Array(selection.bytes)
    validateProfile(bytes, "CMYK")
    return { bytes, name: selection.name.replace(/\.(icc|icm)$/i, "").trim() || "CMYK profile" }
  }
  const intents = trailer.get("Root", "OutputIntents")
  try {
    for (let index = 0; index < intents.length; index += 1) {
      const entry = intents.get(index)
      const stream = entry.get("DestOutputProfile")
      try {
        if (!stream.isStream()) continue
        const raw = stream.readStream()
        try {
          const bytes = new Uint8Array(raw.asUint8Array())
          try {
            validateProfile(bytes, "CMYK")
          } catch {
            continue
          }
          const label = entry.get("OutputConditionIdentifier")
          try {
            return { bytes, name: label.isString() ? label.asString() : "Embedded CMYK profile" }
          } finally {
            label.destroy()
          }
        } finally {
          raw.destroy()
        }
      } finally {
        stream.destroy()
        entry.destroy()
      }
    }
  } finally {
    intents.destroy()
  }
  throw new Error("This PDF has no embedded CMYK output profile. Choose your press ICC profile.")
}

function setOutputIntent(document: mupdf.PDFDocument, trailer: mupdf.PDFObject, bytes: Uint8Array, label: string) {
  const profile = document.addStream(bytes, { N: 4, Alternate: "DeviceCMYK" })
  const identifier = document.newString(label)
  const root = trailer.get("Root")
  try {
    root.put("OutputIntents", [{
      Type: "OutputIntent", S: "GTS_PDFX", OutputConditionIdentifier: identifier, Info: identifier,
      DestOutputProfile: profile,
    }])
  } finally {
    root.destroy()
    identifier.destroy()
    profile.destroy()
  }
}

export function convertRgbPdf(document: mupdf.PDFDocument, selection: CmykProfile) {
  if (!document.hasPermission("edit") || document.wasRepaired()) {
    throw new Error("This PDF needs an editable copy before colour conversion.")
  }
  const trailer = document.getTrailer()
  const sources = new Map<number, mupdf.ColorSpace>()
  const sourceProfiles: mupdf.ColorSpace[] = []
  let target: mupdf.ColorSpace | null = null
  try {
    const profile = destination(trailer, selection)
    const cmyk = new mupdf.ColorSpace(profile.bytes, profile.name)
    target = cmyk
    if (!target.isCMYK()) throw new Error("Choose a valid CMYK ICC profile.")

    const profileFor = (object: mupdf.PDFObject) => {
      if (!object.isStream()) return unsupported("An embedded RGB colour profile is missing.")
      const id = object.isIndirect() ? object.asIndirect() : 0
      const cached = id ? sources.get(id) : null
      if (cached) return cached
      const buffer = object.readStream()
      try {
        validateProfile(buffer.asUint8Array(), "RGB ")
        const space = new mupdf.ColorSpace(buffer, "Embedded RGB")
        sourceProfiles.push(space)
        if (id) sources.set(id, space)
        return space
      } finally {
        buffer.destroy()
      }
    }

    const values = new Map<mupdf.ColorSpace, Map<string, string>>()
    const colorValues = (source: mupdf.ColorSpace, rgb: number[]) => {
      const key = rgb.join(",")
      let cache = values.get(source)
      if (!cache) {
        cache = new Map()
        values.set(source, cache)
      }
      const cached = cache.get(key)
      if (cached !== undefined) return cached
      const pixel = new mupdf.Pixmap(source, [0, 0, 1, 1], false)
      let converted: mupdf.Pixmap | null = null
      try {
        pixel.getPixels().set(rgb.map((channel) => Math.round(Math.max(0, Math.min(1, channel)) * 255)))
        converted = pixel.convertToColorSpace(cmyk, false)
        const output = Array.from(converted.getPixels(), (channel) => Number((channel / 255).toFixed(6))).join(" ")
        if (cache.size < 16384) cache.set(key, output)
        return output
      } finally {
        converted?.destroy()
        pixel.destroy()
      }
    }

    walkPdfObjects(trailer, (object) => {
      if (!object.isDictionary() || nameAt(object, "S") !== "Luminosity") return
      const blend = object.get("G", "Group", "CS")
      try {
        if (sourceForSpace(blend, profileFor, () => mupdf.ColorSpace.DeviceRGB)) {
          unsupported("This file uses an RGB luminosity mask whose opacity could change during conversion.")
        }
      } finally {
        blend.destroy()
      }
    }, SKIP)

    let changed = false
    const convertStream = (bytes: Uint8Array, resources: mupdf.PDFObject) => {
      const updated = convertCommands(bytes, resources, profileFor, colorValues)
      if (updated) changed = true
      return updated
    }
    walkPdfObjects(trailer, (object) => {
      if (!object.isDictionary()) return
      const subtype = nameAt(object, "Subtype")
      if (subtype === "Image" && object.isStream()) {
        changed = convertImage(document, object, cmyk, profileFor) || changed
        return
      }
      const shading = object.get("ShadingType")
      const pattern = object.get("PatternType")
      try {
        if (!shading.isNull()) {
          const space = object.get("ColorSpace")
          try {
            if (sourceForSpace(space, profileFor, () => mupdf.ColorSpace.DeviceRGB) ||
              (space.isName() && !["DeviceCMYK", "DeviceGray"].includes(space.asName()))) {
              unsupported("This file uses an RGB gradient or shading that the Toolbox cannot convert yet.")
            }
          } finally {
            space.destroy()
          }
        }
        if (nameAt(object, "S") === "Transparency") {
          const blend = object.get("CS")
          try {
            if (sourceForSpace(blend, profileFor, () => mupdf.ColorSpace.DeviceRGB)) {
              object.put("CS", "DeviceCMYK")
            }
          } finally {
            blend.destroy()
          }
        }
        if (!object.isStream() || (subtype !== "Form" && pattern.asNumber() !== 1)) return
        const resources = object.get("Resources")
        try {
          const updated = convertStream(readContent(object), resources)
          if (updated) object.writeStream(updated)
        } finally {
          resources.destroy()
        }
      } finally {
        shading.destroy()
        pattern.destroy()
      }
    }, SKIP)
    editPages(document, convertStream)
    if (!changed) throw new Error("No convertible RGB artwork was found.")
    if (selection.kind === "file") setOutputIntent(document, trailer, profile.bytes, profile.name)
    return profile.name
  } finally {
    target?.destroy()
    for (const profile of sourceProfiles) profile.destroy()
    trailer.destroy()
  }
}
