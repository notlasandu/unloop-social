"use client"

import { useEffect, useState, useCallback } from "react"
import Link from "next/link"
import { Bell, AlertTriangle, Bot, AlertCircle, Gauge, RefreshCw, CheckCircle2, Check, Trash2 } from "lucide-react"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { NotificationItem } from "@/app/api/notifications/route"

function formatRelative(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return "Just now"
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" })
}

export function NotificationsBell({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<"attention" | "system">("attention")
  const [items, setItems] = useState<NotificationItem[]>([])
  const [attentionCount, setAttentionCount] = useState(0)
  const [systemCount, setSystemCount] = useState(0)
  const [loading, setLoading] = useState(false)

  const fetchNotifications = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/notifications")
      if (!res.ok) return
      const data = await res.json()
      setItems(Array.isArray(data.items) ? data.items : [])
      setAttentionCount(Number(data.attentionCount || 0))
      setSystemCount(Number(data.systemCount || 0))
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchNotifications()
    const interval = setInterval(fetchNotifications, 60_000)
    return () => clearInterval(interval)
  }, [fetchNotifications])

  useEffect(() => {
    if (open) {
      fetchNotifications()
    }
  }, [open, fetchNotifications])

  const clearSystemAlerts = async () => {
    setItems((prev) => prev.filter((i) => i.category !== "system"))
    setSystemCount(0)
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear_system" }),
      })
      if (res.ok) await fetchNotifications()
    } catch {}
  }

  const clearAttentionAlerts = async () => {
    setItems((prev) => prev.filter((i) => i.category !== "attention"))
    setAttentionCount(0)
    try {
      const res = await fetch("/api/inbox/conversations/mark-all-read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearAttention: true }),
      })
      if (res.ok) await fetchNotifications()
    } catch {}
  }

  const dismissAttentionItem = async (e: React.MouseEvent, conversationId?: string) => {
    e.preventDefault()
    e.stopPropagation()
    if (!conversationId) return
    setItems((prev) => prev.filter((i) => i.conversationId !== conversationId))
    setAttentionCount((c) => Math.max(0, c - 1))
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearAttention: true }),
      })
      if (res.ok) await fetchNotifications()
    } catch {}
  }

  const totalCount = attentionCount + systemCount
  const visibleItems = items.filter((item) => item.category === tab)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={totalCount > 0 ? `Notifications (${totalCount} items need attention)` : "Notifications"}
          className={cn("relative h-10 w-10 text-foreground", className)}
        >
          <Bell className="h-5 w-5" aria-hidden="true" />
          {totalCount > 0 && (
            <span className="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-black text-[10px] font-bold flex items-center justify-center leading-none">
              {totalCount > 99 ? "99+" : totalCount}
            </span>
          )}
        </Button>
      </SheetTrigger>

      <SheetContent side="right" className="w-[92vw] max-w-md p-0 flex flex-col bg-background border-l border-border">
        <SheetHeader className="px-4 pt-3.5 pb-3 border-b border-border space-y-3 text-left">
          <div className="flex h-9 items-center justify-between pr-10">
            <SheetTitle className="text-base font-semibold">Notifications</SheetTitle>
            <div className="flex items-center gap-1">
              {((tab === "system" && systemCount > 0) || (tab === "attention" && attentionCount > 0)) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void (tab === "system" ? clearSystemAlerts() : clearAttentionAlerts())}
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={fetchNotifications}
                disabled={loading}
                aria-label="Refresh notifications"
                className="h-9 w-9 text-muted-foreground hover:text-foreground"
              >
                <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div role="tablist" aria-label="Notification categories" className="grid grid-cols-2 gap-1 p-1 bg-muted rounded-xl">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "attention"}
              onClick={() => setTab("attention")}
              className={cn(
                "flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors",
                tab === "attention" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span>Needs You</span>
              {attentionCount > 0 && (
                <span className="rounded-full bg-amber-500/20 text-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none">
                  {attentionCount}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "system"}
              onClick={() => setTab("system")}
              className={cn(
                "flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors",
                tab === "system" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span>Alerts</span>
              {systemCount > 0 && (
                <span className="rounded-full bg-destructive/20 text-destructive px-1.5 py-0.5 text-[10px] font-bold leading-none">
                  {systemCount}
                </span>
              )}
            </button>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto divide-y divide-border pb-[env(safe-area-inset-bottom)]">
          {visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-16 px-6">
              <span className="flex size-11 items-center justify-center rounded-full bg-muted mb-3">
                <CheckCircle2 className="size-5 text-muted-foreground" aria-hidden="true" />
              </span>
              <p className="text-sm font-medium text-foreground">
                {tab === "attention" ? "All caught up" : "No system alerts"}
              </p>
              <p className="text-xs text-muted-foreground mt-1 max-w-[240px]">
                {tab === "attention"
                  ? "Escalated DMs and Shadow AI drafts needing review will appear here."
                  : "AI quota warnings and failed webhook/send events will appear here."}
              </p>
            </div>
          ) : (
            visibleItems.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => setOpen(false)}
                className="flex items-start gap-3 px-4 py-3.5 hover:bg-accent/60 active:bg-accent transition-colors"
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                    item.kind === "escalated" && "bg-amber-500/15 text-amber-500",
                    item.kind === "draft" && "bg-purple-500/15 text-purple-400",
                    item.kind === "error" && "bg-destructive/15 text-destructive",
                    item.kind === "quota" && "bg-amber-500/15 text-amber-500",
                  )}
                >
                  {item.kind === "escalated" && <AlertTriangle className="size-4" aria-hidden="true" />}
                  {item.kind === "draft" && <Bot className="size-4" aria-hidden="true" />}
                  {item.kind === "error" && <AlertCircle className="size-4" aria-hidden="true" />}
                  {item.kind === "quota" && <Gauge className="size-4" aria-hidden="true" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground truncate">{item.title}</p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.conversationId && (
                        <button
                          type="button"
                          onClick={(e) => void dismissAttentionItem(e, item.conversationId)}
                          title="Mark as read & clear"
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Check className="size-3" aria-hidden="true" />
                          <span>Read</span>
                        </button>
                      )}
                      <span className="text-[11px] text-muted-foreground">
                        {formatRelative(item.createdAt)}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2 [overflow-wrap:anywhere]">
                    {item.description}
                  </p>
                </div>
              </Link>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
