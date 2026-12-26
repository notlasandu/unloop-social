/**
 * Normalizes Meta/Instagram DM message IDs to a canonical key.
 *
 * Meta wraps the same underlying `IGMessageID:<igId>:<threadId>:<msgId>` tuple
 * in different prefixes (`ig_dm_item:1:...` in webhooks vs `new_ig_dm_item:1:...`
 * in Graph API `/conversations`) and inserts `ZA` markers that shift base64
 * 4-char alignment. Scanning offsets 0..3 extracts the canonical numeric tuple
 * reliably across both formats.
 *
 * Non-IG IDs (e.g. Facebook `m_...`, synthetic `mid_...`) are returned unchanged.
 */
function decodeBase64(b64: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(b64, "base64").toString("utf8")
  }
  // Browser fallback (atob requires padded standard base64)
  const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=")
  return atob(padded)
}

export function normalizeMessageId(rawId: string): string {
  if (!rawId) return rawId
  if (rawId.startsWith("IGMessageID:")) return rawId
  if (rawId.startsWith("mid_") || rawId.startsWith("m_")) return rawId

  try {
    const standardB64 = rawId.replace(/-/g, "+").replace(/_/g, "/")
    for (let offset = 0; offset < 4; offset++) {
      if (offset >= standardB64.length) break
      const decoded = decodeBase64(standardB64.slice(offset))
      const tupleMatch = decoded.match(/\d{10,}:\d{10,}:\d{10,}/)
      if (tupleMatch) {
        return `IGMessageID:${tupleMatch[0]}`
      }
      const igIdx = decoded.indexOf("IGMessageID:")
      if (igIdx !== -1) {
        return decoded.slice(igIdx)
      }
    }
  } catch {
    // Ignore invalid base64 and fall back to rawId
  }

  return rawId
}
