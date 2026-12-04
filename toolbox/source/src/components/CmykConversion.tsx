import { useRef, useState } from "react"
import type { CmykProfile, DocumentPreflight } from "../worker/messages"

type CmykConversionProps = {
  preflight: DocumentPreflight
  profileName: string | null
  working: boolean
  error: string | null
  disabled: boolean
  onConvert: (profile: CmykProfile | null) => void
}

export function CmykConversion({ preflight, profileName, working, error, disabled, onConvert }: CmykConversionProps) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const embedded = preflight.outputIntents.some((intent) => intent.profileModel === "CMYK" && intent.embeddedProfile)
  const hasRgb = preflight.classification === "RGB" || preflight.classification === "Mixed" ||
    preflight.colorSpaces.some(({ type }) => type === "RGB" || type === "BGR")
  if (!hasRgb && !profileName) return null

  const selectProfile = () => {
    setFileError(null)
    input.current?.click()
  }

  return (
    <div className="cmyk-conversion">
      <input
        ref={input}
        type="file"
        accept=".icc,.icm"
        aria-label="CMYK ICC profile"
        hidden
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          if (!file) return
          if (!file.size || file.size > 16 * 1024 * 1024) {
            setFileError("Choose an ICC profile under 16 MB.")
            return
          }
          setReading(true)
          try {
            onConvert({ kind: "file", name: file.name, bytes: await file.arrayBuffer() })
          } catch {
            setFileError("The browser could not read that ICC profile.")
          } finally {
            setReading(false)
          }
        }}
      />
      {profileName && <p className="helper-copy cmyk-conversion__note">Converted using {profileName}.</p>}
      <div className="trim-controls__actions">
        <button className="text-button" type="button" disabled={disabled || working || reading}
          onClick={() => {
            setFileError(null)
            if (profileName) onConvert(null)
            else if (embedded) onConvert({ kind: "embedded" })
            else selectProfile()
          }}>
          {working || reading ? "Updating colours…" : profileName ? "Undo CMYK conversion" : "Convert RGB to CMYK"}
        </button>
        {!profileName && embedded && (
          <button className="text-button" type="button" disabled={disabled || working || reading}
            onClick={selectProfile}>Choose ICC profile</button>
        )}
      </div>
      {!profileName && !working && !reading && (
        <p className="helper-copy cmyk-conversion__note">
          {embedded ? "Uses the embedded CMYK output profile." : "Choose your press’s CMYK ICC profile to convert."}
        </p>
      )}
      {(fileError || error) && <p className="inline-error" role="alert">{fileError ?? error}</p>}
    </div>
  )
}
