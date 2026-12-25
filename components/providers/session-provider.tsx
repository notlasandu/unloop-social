"use client"

import React, { createContext, Suspense, useCallback, useContext, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import type { WorkspaceSession } from "@/lib/session-server"
import { clearAllCache } from "@/lib/client-cache"

const consumedCodes = new Set<string>()

export interface InstagramSessionValue {
  userId: string | null
  username: string | null
  profilePic: string | null
  isLoading: boolean
  isConnected: boolean
  pendingPages: any[] | null
  selectPage: (pageId: string, pageAccessToken: string) => Promise<void>
  logout: () => Promise<void>
}

export const SessionContext = createContext<InstagramSessionValue | null>(null)

function OAuthCodeHandler({
  onAuthSuccess,
  onAuthFail,
  onPendingPages,
  onDone,
}: {
  onAuthSuccess: (userId: string, username: string, profilePic: string | null) => void
  onAuthFail: () => void
  onPendingPages: (pages: any[]) => void
  onDone: () => void
}) {
  const searchParams = useSearchParams()
  const router = useRouter()

  useEffect(() => {
    const code = searchParams.get("code")
    if (!code) return

    if (consumedCodes.has(code)) {
      const savedPages = sessionStorage.getItem("pending_pages")
      if (savedPages) {
        try {
          onPendingPages(JSON.parse(savedPages))
        } catch {}
      }
      onDone()
      return
    }

    consumedCodes.add(code)

    ;(async () => {
      try {
        const res = await fetch("/api/instagram/callback", {
          method: "POST",
          body: JSON.stringify({ code }),
        })
        const data = await res.json()

        if (data.success) {
          localStorage.setItem("ig_user_id", data.userId)
          localStorage.setItem("ig_username", data.username)
          if (data.profilePic) localStorage.setItem("ig_profile_pic", data.profilePic)

          onAuthSuccess(data.userId, data.username, data.profilePic || null)
          router.replace("/dashboard")

          if (data.pages && data.pages.length > 0) {
            onPendingPages(data.pages)
            sessionStorage.setItem("pending_pages", JSON.stringify(data.pages))
          }
        } else {
          onAuthFail()
        }
      } catch (err) {
        console.error("Login failed:", err)
        onAuthFail()
      } finally {
        onDone()
      }
    })()
  }, [searchParams, router, onAuthSuccess, onAuthFail, onPendingPages, onDone])

  return null
}

export function SessionProvider({
  initialSession,
  children,
}: {
  initialSession: WorkspaceSession | null
  children: React.ReactNode
}) {
  const router = useRouter()
  const [userId, setUserId] = useState<string | null>(initialSession?.user?.id ?? null)
  const [username, setUsername] = useState<string | null>(initialSession?.user?.username ?? null)
  const [profilePic, setProfilePic] = useState<string | null>(null)
  const [isConnected, setIsConnected] = useState<boolean>(initialSession?.connected ?? true)
  const [isLoading, setIsLoading] = useState<boolean>(initialSession === null)
  const [pendingPages, setPendingPages] = useState<any[] | null>(null)

  useEffect(() => {
    if (initialSession?.user) {
      localStorage.setItem("ig_user_id", initialSession.user.id)
      localStorage.setItem("ig_username", initialSession.user.username)
      const savedPic = localStorage.getItem("ig_profile_pic")
      if (savedPic) setProfilePic(savedPic)
      const savedPages = sessionStorage.getItem("pending_pages")
      if (savedPages) {
        try {
          setPendingPages(JSON.parse(savedPages))
        } catch {}
      }
      return
    }

    // Fallback only if server did not seed a session
    let cancelled = false
    const savedId = localStorage.getItem("ig_user_id")
    const savedName = localStorage.getItem("ig_username")
    if (savedId && savedName) {
      setUserId(savedId)
      setUsername(savedName)
      setProfilePic(localStorage.getItem("ig_profile_pic"))
      setIsConnected(true)
    }

    fetch("/api/auth/session")
      .then((res) => res.json())
      .then((sessionData) => {
        if (cancelled) return
        if (sessionData?.connected && sessionData?.user) {
          setUserId(sessionData.user.id)
          setUsername(sessionData.user.username)
          localStorage.setItem("ig_user_id", sessionData.user.id)
          localStorage.setItem("ig_username", sessionData.user.username)
          setIsConnected(true)
        } else if (!savedId) {
          setIsConnected(false)
        }
      })
      .catch(() => {
        if (!cancelled && !savedId) setIsConnected(false)
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [initialSession])

  const handleAuthSuccess = useCallback((id: string, name: string, pic: string | null) => {
    setUserId(id)
    setUsername(name)
    setProfilePic(pic)
    setIsConnected(true)
  }, [])

  const handleAuthFail = useCallback(() => {
    setIsConnected(false)
  }, [])

  const handleDone = useCallback(() => {
    setIsLoading(false)
  }, [])

  const selectPage = useCallback(
    async (pageId: string, pageAccessToken: string) => {
      setIsLoading(true)
      try {
        const res = await fetch("/api/instagram/save-page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageId, pageAccessToken }),
        })
        const data = await res.json()
        if (data.success) {
          setPendingPages(null)
          setIsConnected(true)
          sessionStorage.removeItem("pending_pages")
          router.replace("/dashboard")
        } else {
          console.error("Failed to save page:", data.error)
        }
      } catch (err) {
        console.error("Error saving page:", err)
      } finally {
        setIsLoading(false)
      }
    },
    [router],
  )

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/gate", { method: "DELETE" })
    } catch {}
    localStorage.removeItem("ig_user_id")
    localStorage.removeItem("ig_username")
    localStorage.removeItem("ig_profile_pic")
    clearAllCache()
    document.cookie = "insta_session=; Max-Age=0; path=/;"
    document.cookie = "dashboard_gate_session=; Max-Age=0; path=/;"
    setUsername(null)
    setUserId(null)
    setProfilePic(null)
    setIsConnected(false)
    router.push("/gate")
  }, [router])

  return (
    <SessionContext.Provider
      value={{
        userId,
        username,
        profilePic,
        isLoading,
        isConnected,
        pendingPages,
        selectPage,
        logout,
      }}
    >
      <Suspense fallback={null}>
        <OAuthCodeHandler
          onAuthSuccess={handleAuthSuccess}
          onAuthFail={handleAuthFail}
          onPendingPages={setPendingPages}
          onDone={handleDone}
        />
      </Suspense>
      {children}
    </SessionContext.Provider>
  )
}

export function useSessionContext() {
  return useContext(SessionContext)
}
