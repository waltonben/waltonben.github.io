export const COATED_FOGRA39_NAME = "Coated FOGRA39 (ISO 12647-2:2004)"

// Adobe Consulting Services publishes the identical profile in this revision.
const PROFILE_URL = "https://raw.githubusercontent.com/Adobe-Consulting-Services/acs-aem-commons/491750937d97f6be8896eedf18622caf1bb122e6/bundle/src/main/resources/icc/cmyk/CoatedFOGRA39.icc"
const PROFILE_SHA256 = "da2b9b593e27cba2563cbc8596071c5c8f2395d3dbb4434538bac2bc9d58ce77"

let profilePromise: Promise<Uint8Array<ArrayBuffer>> | undefined

async function downloadProfile() {
  let bytes: ArrayBuffer
  try {
    const response = await fetch(PROFILE_URL, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    bytes = await response.arrayBuffer()
  } catch {
    throw new Error("Coated FOGRA39 couldn’t be downloaded. Check your connection and try again.")
  }

  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  const checksum = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")
  if (checksum !== PROFILE_SHA256) {
    throw new Error("The downloaded Coated FOGRA39 profile couldn’t be verified.")
  }
  return new Uint8Array(bytes)
}

export function loadCoatedFogra39() {
  if (!profilePromise) {
    profilePromise = downloadProfile().catch((error) => {
      profilePromise = undefined
      throw error
    })
  }
  return profilePromise
}
