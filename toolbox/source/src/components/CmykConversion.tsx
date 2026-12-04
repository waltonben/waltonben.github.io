import type { DocumentPreflight } from "../worker/messages"

type CmykConversionProps = {
  preflight: DocumentPreflight
  profileName: string | null
  working: boolean
  error: string | null
  disabled: boolean
  onConvert: (convert: boolean) => void
}

export function CmykConversion({ preflight, profileName, working, error, disabled, onConvert }: CmykConversionProps) {
  const hasRgb = preflight.classification === "RGB" || preflight.classification === "Mixed" ||
    preflight.colorSpaces.some(({ type }) => type === "RGB" || type === "BGR")
  if (!hasRgb && !profileName) return null

  return (
    <div className="cmyk-conversion">
      {profileName && <p className="helper-copy cmyk-conversion__note">Converted using {profileName}.</p>}
      <div className="trim-controls__actions">
        <button className="text-button" type="button" disabled={disabled || working}
          onClick={() => onConvert(!profileName)}>
          {working ? "Updating colours…" : profileName ? "Undo CMYK conversion" : "Convert RGB to CMYK"}
        </button>
      </div>
      {!profileName && !working && (
        <p className="helper-copy cmyk-conversion__note">Uses Coated FOGRA39.</p>
      )}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>
  )
}
