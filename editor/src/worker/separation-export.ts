import * as mupdf from "mupdf"
import { removeCropMarks, removeToolboxCropMarks } from "./crop-marks"
import { changesPageBoxes, hasPageEdits, type PageEdits, type SeparationExportSelection } from "./messages"
import { applyArtworkEdits } from "./artwork-paths"
import { applyPageEdits } from "./page-edits"
import { nameAt, walkPdfObjects } from "./pdf-objects"
import { removeProcessPlate } from "./process-plate-export"
import { stripSpotPainting } from "./spot-plate-export"

const PROCESS_PLATES = ["Cyan", "Magenta", "Yellow", "Black"]
const RESERVED_NAMES = new Set([...PROCESS_PLATES, "All", "None"].map((name) => name.toLowerCase()))

function removeSpotPlate(document: mupdf.PDFDocument, trailer: mupdf.PDFObject, ink: string) {
  if (RESERVED_NAMES.has(ink.toLowerCase())) {
    throw new Error("Select a named spot or a CMYK process plate.")
  }

  // A soft mask can affect the opacity of other inks.
  let usedDefinition = false
  const matches = (object: mupdf.PDFObject) => usesSpotPlate(object, ink)
  walkPdfObjects(trailer, (object) => {
    if (matches(object)) {
      usedDefinition = true
      if (nameAt(object, 0) === "DeviceN") {
        const components = object.get(1)
        try {
          if (components.length !== 1) {
            throw new Error("“" + ink + "” shares a DeviceN colour space with other inks. This PDF needs a multichannel colour editor.")
          }
        } finally {
          components.destroy()
        }
      }
    }
    if (!object.isDictionary() || !["Alpha", "Luminosity"].includes(nameAt(object, "S"))) return
    const group = object.get("G")
    try {
      if (group.isStream()) {
        walkPdfObjects(group, (resource) => {
          if (usesSpotPlate(resource, ink)) {
            throw new Error("“" + ink + "” is used in a soft mask that affects other inks.")
          }
        })
      }
    } finally {
      group.destroy()
    }
  })

  if (usedDefinition) stripSpotPainting(document, trailer, matches)

  let changes = 0
  walkPdfObjects(trailer, (object) => {
    if (!usesSpotPlate(object, ink)) return
    const kind = nameAt(object, 0)
    if (kind === "DeviceN") {
      object.put(0, "Separation").destroy()
      if (object.length > 4) object.delete(4)
    }

    // Remove the plate name from shared resources once its painting is gone.
    // The /None colour space retains the structure of the resource.
    object.put(1, "None").destroy()
    changes += 1
  })

  const intents = trailer.get("Root", "OutputIntents")
  try {
    intents.forEach((intent) => {
      if (intent.isNull()) return
      const hints = intent.get("MixingHints")
      if (!hints.isDictionary()) {
        hints.destroy()
        intent.destroy()
        return
      }
      const order = hints.get("PrintingOrder")
      try {
        if (order.isArray()) {
          for (let i = order.length - 1; i >= 0; i -= 1) {
            if (nameAt(order, i) === ink) {
              order.delete(i)
              changes += 1
            }
          }
        }
        for (const key of ["Solidities", "DotGain"]) {
          const entries = hints.get(key)
          if (!entries.isDictionary()) {
            entries.destroy()
            continue
          }
          const entry = entries.get(ink)
          try {
            if (!entry.isNull()) {
              entries.delete(ink)
              changes += 1
            }
          } finally {
            entry.destroy()
            entries.destroy()
          }
        }
      } finally {
        order.destroy()
        hints.destroy()
        intent.destroy()
      }
    })
  } finally {
    intents.destroy()
  }
  if (changes === 0) throw new Error(`No editable definitions for “${ink}” were found in this PDF.`)

  // Catch a named plate in a definition we could inspect but did not edit.
  walkPdfObjects(trailer, (object) => {
    if (usesSpotPlate(object, ink)) throw new Error(`“${ink}” is still defined in the PDF.`)
  })
}

function usesSpotPlate(object: mupdf.PDFObject, ink: string) {
  if (!object.isArray() || object.length < 4) return false
  const kind = nameAt(object, 0)
  if (kind === "Separation") return nameAt(object, 1) === ink
  if (kind !== "DeviceN") return false

  const components = object.get(1)
  try {
    for (let i = 0; i < components.length; i += 1) {
      if (nameAt(components, i) === ink) return true
    }
    return false
  } finally {
    components.destroy()
  }
}

export function exportWithoutSeparations(
  bytes: ArrayBuffer,
  plates: SeparationExportSelection[],
  pageEdits?: PageEdits,
) {
  const uniquePlates = [...new Map(plates.map((plate) => [plate.kind + ":" + plate.name, plate])).values()]
  if (uniquePlates.length === 0 && !hasPageEdits(pageEdits)) {
    throw new Error("Make an edit before exporting.")
  }
  const orderedPlates = [
    ...uniquePlates.filter((plate) => plate.kind === "crop-marks"),
    ...uniquePlates.filter((plate) => plate.kind === "spot"),
    ...uniquePlates.filter((plate) => plate.kind === "process"),
  ]
  const document = new mupdf.PDFDocument(bytes)
  const trailer = document.getTrailer()
  try {
    if (!document.hasPermission("edit")) throw new Error("This PDF restricts editing.")
    if (document.wasRepaired()) {
      throw new Error("The PDF had to be repaired on opening. Save a repaired copy before editing.")
    }

    if (pageEdits?.artwork?.length) applyArtworkEdits(document, pageEdits.artwork)

    if (pageEdits?.cropMarks && !uniquePlates.some(({ kind }) => kind === "crop-marks")) {
      removeToolboxCropMarks(document)
    }

    for (const { name, kind } of orderedPlates) {
      try {
        if (kind === "crop-marks") {
          removeCropMarks(document)
        } else if (kind === "spot") {
          removeSpotPlate(document, trailer, name)
        } else {
          const channel = PROCESS_PLATES.indexOf(name)
          if (channel < 0) throw new Error("Select a CMYK process plate.")
          removeProcessPlate(document, trailer, channel)
        }
      } catch (error) {
        const detail = error instanceof Error ? " " + error.message : ""
        throw new Error("Could not remove “" + name + "”." + detail)
      }
    }

    if (pageEdits && changesPageBoxes(pageEdits)) {
      applyPageEdits(document, trailer, pageEdits)
    }

    const saved = document.saveToBuffer("garbage=1,compress")
    try {
      return new Uint8Array(saved.asUint8Array()).buffer
    } finally {
      saved.destroy()
    }
  } finally {
    trailer.destroy()
    document.destroy()
  }
}
