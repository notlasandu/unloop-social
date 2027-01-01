"use client"

import { useEffect, useState, useCallback } from "react"
import { BellRing, X } from "lucide-react"
import { Button } from "@/components/ui/button"

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  const rawData = atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

export function PushNotificationManager() {
  const [needsGesture, setNeedsGesture] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  const syncSubscription = useCallback(async () => {
    if (typeof window === "undefined") return
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      return
    }
    if (Notification.permission !== "granted") return

    try {
      const cfgRes = await fetch("/api/push/subscribe")
      if (!cfgRes.ok) return
      const cfg = await cfgRes.json()
      if (!cfg?.configured || !cfg?.publicKey) return

      const registration = await navigator.serviceWorker.register("/sw.js")
      await navigator.serviceWorker.ready

      let subscription = await registration.pushManager.getSubscription()
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(cfg.publicKey) as BufferSource,
        })
      }

      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      })
    } catch (err) {
      console.warn("[Push] Subscription sync skipped:", err)
    }
  }, [])

  const requestAndSubscribe = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return
    try {
      const permission = await Notification.requestPermission()
      if (permission === "granted") {
        setNeedsGesture(false)
        await syncSubscription()
      } else if (permission === "default") {
        setNeedsGesture(true)
      } else {
        setNeedsGesture(false)
      }
    } catch {
      // Browsers like Safari require a direct user click to prompt
      setNeedsGesture(true)
    }
  }, [syncSubscription])

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return
    if (sessionStorage.getItem("unloop-push-banner-dismissed") === "1") {
      setDismissed(true)
    }

    if (Notification.permission === "granted") {
      void syncSubscription()
    } else if (Notification.permission === "default") {
      void requestAndSubscribe()
    }
  }, [requestAndSubscribe, syncSubscription])

  if (!needsGesture || dismissed) return null

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border border-border bg-card p-3.5 shadow-xl flex items-start gap-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-500">
        <BellRing className="size-4" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-foreground">Enable Push Alerts</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          Get instant alerts for escalations, AI failures, and rate limits.
        </p>
        <div className="flex items-center gap-2 mt-2.5">
          <Button size="sm" className="h-7 px-3 text-xs" onClick={() => void requestAndSubscribe()}>
            Allow Notifications
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => {
              sessionStorage.setItem("unloop-push-banner-dismissed", "1")
              setDismissed(true)
            }}
          >
            Not now
          </Button>
        </div>
      </div>
      <button
        type="button"
        aria-label="Dismiss push prompt"
        onClick={() => {
          sessionStorage.setItem("unloop-push-banner-dismissed", "1")
          setDismissed(true)
        }}
        className="text-muted-foreground hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
