import crypto from "crypto"

const PREFIX = "enc:v1:"

function getKeyMaterial(): Buffer | null {
  const raw =
    process.env.AI_KEY_ENCRYPTION_SECRET ||
    process.env.CRON_SECRET ||
    process.env.INSTAGRAM_APP_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!raw?.trim()) return null
  return crypto.createHash("sha256").update(raw.trim(), "utf8").digest()
}

export function encryptApiKey(plaintext: string): string {
  const trimmed = plaintext.trim()
  if (!trimmed) return ""
  const key = getKeyMaterial()
  if (!key) return trimmed

  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`
}

export function decryptApiKey(stored?: string | null): string | null {
  if (!stored?.trim()) return null
  const val = stored.trim()
  if (!val.startsWith(PREFIX)) return val

  const key = getKeyMaterial()
  if (!key) return null

  const parts = val.slice(PREFIX.length).split(":")
  if (parts.length !== 3) return null

  try {
    const iv = Buffer.from(parts[0], "base64url")
    const tag = Buffer.from(parts[1], "base64url")
    const data = Buffer.from(parts[2], "base64url")
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")
  } catch {
    return null
  }
}
