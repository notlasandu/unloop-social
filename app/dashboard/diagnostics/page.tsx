"use client"

import { useCallback, useEffect, useState } from "react"
import { Activity, ChevronDown, ChevronRight, ExternalLink, Loader2, Lock, RefreshCw, Webhook } from "lucide-react"
import { useInstagramSession } from "@/hooks/use-instagram-session"

interface WebhookEventRow {
  id: string
  event_type: string
  user_id: number | null
  data: any
  processed_at: string
}

interface UnlockAttemptRow {
  key: string
  count: number
  updated_at: string
}

interface LinkExecutionRow {
  id: string
  automation_id: string
  recipient_id: string
  recipient_username: string | null
  target_url: string
  trigger_source: string | null
  platform: string | null
  created_at: string
}

function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString()
  } catch {
    return value
  }
}

export default function DiagnosticsPage() {
  const { userId, isLoading: sessionLoading } = useInstagramSession()
  const [events, setEvents] = useState<WebhookEventRow[]>([])
  const [unlocks, setUnlocks] = useState<UnlockAttemptRow[]>([])
  const [links, setLinks] = useState<LinkExecutionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [openSections, setOpenSections] = useState({
    links: true,
    unlocks: true,
    events: true,
  })
  const toggleSection = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))

  const refresh = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    try {
      const res = await fetch(`/api/diagnostics?userId=${userId}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to load diagnostics")
      setEvents(data.webhookEvents || [])
      setUnlocks(data.unlockAttempts || [])
      setLinks(data.linkExecutions || [])
      setError("")
    } catch (err: any) {
      setError(err?.message || "Could not load diagnostics.")
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (sessionLoading) return <div className="p-8"><Loader2 className="size-5 animate-spin" /></div>
  if (!userId) return <p className="p-8 text-sm text-muted-foreground">Connect your Instagram account to view diagnostics.</p>

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12 space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Diagnostics</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Recent webhook deliveries, follow-gate checks, and sent automation links.
          </p>
        </div>
        <button
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Webhook className="size-3.5" />
            <span>Recent webhook events</span>
          </div>
          <p className="mt-2 text-2xl font-semibold">{events.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lock className="size-3.5" />
            <span>Follow-gate attempt keys</span>
          </div>
          <p className="mt-2 text-2xl font-semibold">{unlocks.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ExternalLink className="size-3.5" />
            <span>Recent link deliveries</span>
          </div>
          <p className="mt-2 text-2xl font-semibold">{links.length}</p>
        </div>
      </div>

      {/* Recent DM Link Executions */}
      <section className="rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => toggleSection("links")}
          className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-accent/40 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Activity className="size-4 text-muted-foreground" />
            <span className="text-sm font-semibold">Recent Link Deliveries</span>
            <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">{links.length}</span>
          </span>
          {openSections.links ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
        </button>
        {openSections.links && (
          <div className="border-t border-border">
            {loading && links.length === 0 ? (
              <div className="p-6"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
            ) : links.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No link executions recorded yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {links.map((row) => (
                  <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground truncate">
                        @{row.recipient_username || row.recipient_id}
                        <span className="ml-2 rounded bg-secondary px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                          {row.platform || "ig"} · {row.trigger_source || "dm"}
                        </span>
                      </p>
                      <p className="mt-0.5 truncate text-muted-foreground">{row.target_url}</p>
                    </div>
                    <span className="text-[11px] text-muted-foreground">{formatTime(row.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Follow-Gate Unlock Attempts */}
      <section className="rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => toggleSection("unlocks")}
          className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-accent/40 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Lock className="size-4 text-muted-foreground" />
            <span className="text-sm font-semibold">Follow-Gate Unlock Attempts</span>
            <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">{unlocks.length}</span>
          </span>
          {openSections.unlocks ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
        </button>
        {openSections.unlocks && (
          <div className="border-t border-border">
            {loading && unlocks.length === 0 ? (
              <div className="p-6"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
            ) : unlocks.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No follow-gate attempts recorded yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {unlocks.map((row) => (
                  <div key={row.key} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <span className="font-mono text-foreground truncate">{row.key}</span>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className="rounded-md bg-secondary px-2 py-0.5 font-medium">
                        {row.count} {row.count === 1 ? "attempt" : "attempts"}
                      </span>
                      <span className="text-[11px] text-muted-foreground">{formatTime(row.updated_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Recent Webhook Events */}
      <section className="rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => toggleSection("events")}
          className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-accent/40 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Webhook className="size-4 text-muted-foreground" />
            <span className="text-sm font-semibold">Recent Webhook Events</span>
            <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">{events.length}</span>
          </span>
          {openSections.events ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
        </button>
        {openSections.events && (
          <div className="border-t border-border">
            {loading && events.length === 0 ? (
              <div className="p-6"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
            ) : events.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No webhook events recorded yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {events.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-medium text-foreground">{ev.event_type}</span>
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0">{formatTime(ev.processed_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
