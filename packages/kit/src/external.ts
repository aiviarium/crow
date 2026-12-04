// Opening an address that came from data. A page may name one, such as a status's details or a mirrored change's home,
// and whoever wrote the data wrote the address: only the web is followed, never a script or a document of its own.

/** The address as the browser reads it when it is on the web (http or https), else undefined. */
export function webUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  try {
    const u = new URL(url.trim())
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined
  } catch {
    return undefined
  }
}

/** Opens a web address in a new tab, without the opener. False, and nothing opened, for any other address. */
export function openWeb(url: string | null | undefined): boolean {
  const safe = webUrl(url)
  if (!safe) return false
  window.open(safe, '_blank', 'noopener,noreferrer')
  return true
}
