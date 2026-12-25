/**
 * Short-TTL warm-instance cache for webhook user + active automations lookups.
 * Absorbs burst traffic (e.g. viral comment spikes) within the same serverless
 * instance while keeping rule edits immediately consistent via invalidation.
 */

interface CachedEntry<T> {
  value: T
  expiresAt: number
}

const TTL_MS = 15_000
const userCache = new Map<string, CachedEntry<any>>()
const automationsCache = new Map<string, CachedEntry<any[]>>()

export function getCachedWebhookUser(webhookId: string): any | null {
  const entry = userCache.get(webhookId)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    userCache.delete(webhookId)
    return null
  }
  return entry.value
}

export function setCachedWebhookUser(webhookId: string, user: any): void {
  userCache.set(webhookId, { value: user, expiresAt: Date.now() + TTL_MS })
}

export function getCachedActiveAutomations(userId: string | number): any[] | null {
  const key = String(userId)
  const entry = automationsCache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    automationsCache.delete(key)
    return null
  }
  return entry.value
}

export function setCachedActiveAutomations(userId: string | number, automations: any[]): void {
  automationsCache.set(String(userId), { value: automations, expiresAt: Date.now() + TTL_MS })
}

export function invalidateWebhookCache(userId?: string | number | null): void {
  if (userId != null) {
    automationsCache.delete(String(userId))
  } else {
    automationsCache.clear()
  }
  userCache.clear()
}
