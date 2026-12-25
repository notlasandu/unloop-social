"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/**
 * Two-tier stale-while-revalidate cache (in-memory Map + sessionStorage)
 * with in-flight request deduplication and targeted prefix invalidation.
 */

interface Entry<T> {
  data: T
  ts: number
}

const memoryCache = new Map<string, Entry<unknown>>()
const inflightRequests = new Map<string, Promise<unknown>>()

export function readCache<T>(
  key: string,
  maxAgeMs: number,
): { data: T | null; stale: boolean } {
  const mem = memoryCache.get(key) as Entry<T> | undefined
  if (mem) {
    return { data: mem.data, stale: Date.now() - mem.ts > maxAgeMs }
  }

  if (typeof window === "undefined") return { data: null, stale: true }
  try {
    const raw = window.sessionStorage.getItem(key)
    if (!raw) return { data: null, stale: true }
    const entry = JSON.parse(raw) as Entry<T>
    memoryCache.set(key, entry)
    return { data: entry.data, stale: Date.now() - entry.ts > maxAgeMs }
  } catch {
    return { data: null, stale: true }
  }
}

export function writeCache<T>(key: string, data: T): void {
  const entry: Entry<T> = { data, ts: Date.now() }
  memoryCache.set(key, entry)
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(key, JSON.stringify(entry))
  } catch {
    // Storage full or unavailable — memory cache still works.
  }
}

export function invalidateCache(prefixOrKey: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      memoryCache.delete(key)
    }
  }
  if (typeof window === "undefined") return
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i)
      if (k && (k === prefixOrKey || k.startsWith(prefixOrKey))) {
        window.sessionStorage.removeItem(k)
      }
    }
  } catch {}
}

export function clearAllCache(): void {
  memoryCache.clear()
  inflightRequests.clear()
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.clear()
  } catch {}
}

export async function fetchWithSWR<T>(
  key: string,
  url: string,
  options?: { validate?: (json: unknown) => boolean },
): Promise<T> {
  const existing = inflightRequests.get(key) as Promise<T> | undefined
  if (existing) return existing

  const promise = fetch(url)
    .then(async (res) => {
      const json = await res.json()
      if (!res.ok || (json && typeof json === "object" && "error" in json && json.error)) {
        throw new Error((json && json.error) || `Request failed (${res.status})`)
      }
      if (options?.validate && !options.validate(json)) {
        throw new Error("Invalid response payload")
      }
      writeCache(key, json as T)
      return json as T
    })
    .finally(() => {
      inflightRequests.delete(key)
    })

  inflightRequests.set(key, promise)
  return promise
}

export function useCachedQuery<T>({
  key,
  url,
  maxAgeMs = 30_000,
  enabled = true,
  validate,
}: {
  key: string | null
  url: string | null
  maxAgeMs?: number
  enabled?: boolean
  validate?: (json: unknown) => boolean
}) {
  const initial = key && enabled ? readCache<T>(key, maxAgeMs) : { data: null, stale: true }
  const [data, setData] = useState<T | null>(initial.data)
  const [loading, setLoading] = useState<boolean>(enabled && !initial.data)
  const [error, setError] = useState<string | null>(null)
  const validateRef = useRef(validate)
  validateRef.current = validate

  const refresh = useCallback(
    async (force = false) => {
      if (!key || !url || !enabled) return
      const cached = readCache<T>(key, maxAgeMs)
      if (cached.data && !force && !cached.stale) {
        setData(cached.data)
        setLoading(false)
        return
      }
      if (cached.data) {
        setData(cached.data)
        setLoading(false)
      } else {
        setLoading(true)
      }

      try {
        const fresh = await fetchWithSWR<T>(key, url, { validate: validateRef.current })
        setData(fresh)
        setError(null)
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load data")
      } finally {
        setLoading(false)
      }
    },
    [key, url, maxAgeMs, enabled],
  )

  useEffect(() => {
    if (!key || !url || !enabled) {
      setLoading(false)
      return
    }
    const cached = readCache<T>(key, maxAgeMs)
    if (cached.data) {
      setData(cached.data)
      setLoading(false)
      if (!cached.stale) return
    } else {
      setData(null)
      setLoading(true)
    }

    let cancelled = false
    fetchWithSWR<T>(key, url, { validate: validateRef.current })
      .then((fresh) => {
        if (!cancelled) {
          setData(fresh)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load data")
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [key, url, maxAgeMs, enabled])

  return { data, setData, loading, error, refresh }
}
