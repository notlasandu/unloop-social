"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useSessionContext, type InstagramSessionValue } from "@/components/providers/session-provider"

/**
 * Returns the workspace Instagram/Meta session.
 * Inside `/dashboard`, reads synchronously from the server-seeded `SessionProvider`
 * so tab switches never re-fetch `/api/auth/session` or block behind a loader.
 */
export function useInstagramSession(): InstagramSessionValue {
  const ctx = useSessionContext()
  const router = useRouter()
  const [fallbackState, setFallbackState] = useState<{
    userId: string | null
    username: string | null
    profilePic: string | null
    isLoading: boolean
    isConnected: boolean
  }>({
    userId: null,
    username: null,
    profilePic: null,
    isLoading: !ctx,
    isConnected: true,
  })

  useEffect(() => {
    if (ctx) return
    let cancelled = false
    const savedId = localStorage.getItem("ig_user_id")
    const savedName = localStorage.getItem("ig_username")
    if (savedId && savedName) {
      setFallbackState({
        userId: savedId,
        username: savedName,
        profilePic: localStorage.getItem("ig_profile_pic"),
        isLoading: false,
        isConnected: true,
      })
    }

    fetch("/api/auth/session")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return
        if (data?.connected && data?.user) {
          localStorage.setItem("ig_user_id", data.user.id)
          localStorage.setItem("ig_username", data.user.username)
          setFallbackState({
            userId: data.user.id,
            username: data.user.username,
            profilePic: localStorage.getItem("ig_profile_pic"),
            isLoading: false,
            isConnected: true,
          })
        } else {
          setFallbackState((prev) => ({
            ...prev,
            isLoading: false,
            isConnected: Boolean(savedId),
          }))
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackState((prev) => ({
            ...prev,
            isLoading: false,
            isConnected: Boolean(savedId),
          }))
        }
      })

    return () => {
      cancelled = true
    }
  }, [ctx])

  if (ctx) return ctx

  return {
    ...fallbackState,
    pendingPages: null,
    selectPage: async () => {},
    logout: async () => {
      try {
        await fetch("/api/auth/gate", { method: "DELETE" })
      } catch {}
      localStorage.removeItem("ig_user_id")
      localStorage.removeItem("ig_username")
      localStorage.removeItem("ig_profile_pic")
      router.push("/gate")
    },
  }
}
