"use client"

import { useCallback, useEffect, useState } from "react"
import { Activity, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Lock, RefreshCw, Webhook } from "lucide-react"
import { PageLoader, SectionLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { useInstagramSession } from "@/hooks/use-instagram-session"

interface WebhookEventSummary {
  id: string
  event_type: string
  user_id: number | null
  processed_at: string
}

interface WebhookEventDetail extends WebhookEventSummary {
  data: any
  replyPreview?: string | null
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

interface PageSlice<T> {
  page: number
  items: T[]
  hasMore: boolean
}

function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString()
  } catch {
    return value
  }
}

function Pager({
  page,
  hasMore,
  loading,
  onChange,
}: {
  page: number
  hasMore: boolean
  loading: boolean
  onChange: (nextPage: number) => void
}) {
  if (page === 1 && !hasMore) return null
  return (
    <div className="flex items-center justify-between border-t border-border px-5 py-2.5 text-xs text-muted-foreground">
      <span>Page {page}</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={loading || page <= 1}
          onClick={() => onChange(page - 1)}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-accent disabled:opacity-40"
        >
          <ChevronLeft className="size-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={loading || !hasMore}
          onClick={() => onChange(page + 1)}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-accent disabled:opacity-40"
        >
          Next
          <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

export default function DiagnosticsPage() {
  const { userId, isLoading: sessionLoading } = useInstagramSession()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const [links, setLinks] = useState<PageSlice<LinkExecutionRow>>({ page: 1, items: [], hasMore: false })
  const [unlocks, setUnlocks] = useState<PageSlice<UnlockAttemptRow>>({ page: 1, items: [], hasMore: false })
  const [events, setEvents] = useState<PageSlice<WebhookEventSummary>>({ page: 1, items: [], hasMore: false })

  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)
  const [eventDetails, setEventDetails] = useState<Record<string, WebhookEventDetail>>({})
  const [loadingEventId, setLoadingEventId] = useState<string | null>(null)

  const [openSections, setOpenSections] = useState({
    links: true,
    unlocks: true,
    events: true,
  })
  const toggleSection = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))

  const fetchDiagnostics = useCallback(
    async (opts?: { section?: "events" | "links" | "unlocks"; page?: number }) => {
      if (!userId) return
      setLoading(true)
      try {
        const params = new URLSearchParams({ userId, limit: "15" })
        if (opts?.section && opts?.page) {
          params.set("section", opts.section)
          params.set(`${opts.section}Page`, String(opts.page))
        }
        const res = await fetch(`/api/diagnostics?${params.toString()}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data?.error || "Failed to load diagnostics")
        if (data.links) setLinks(data.links)
        if (data.unlocks) setUnlocks(data.unlocks)
        if (data.events) setEvents(data.events)
        setError("")
      } catch (err: any) {
        setError(err?.message || "Failed to load diagnostics")
      } finally {
        setLoading(false)
      }
    },
    [userId],
  )

  useEffect(() => {
    void fetchDiagnostics()
  }, [fetchDiagnostics])

  const handleInspectEvent = async (eventId: string) => {
    if (expandedEventId === eventId) {
      setExpandedEventId(null)
      return
    }
    setExpandedEventId(eventId)
    if (eventDetails[eventId] || !userId) return

    setLoadingEventId(eventId)
    try {
      const res = await fetch(`/api/diagnostics?userId=${userId}&eventId=${eventId}`)
      const data = await res.json()
      if (res.ok && data?.event) {
        setEventDetails((prev) => ({ ...prev, [eventId]: data.event }))
      }
    } catch {}
    setLoadingEventId(null)
  }

  if (sessionLoading) return <PageLoader />
  if (!userId) return <p className="p-8 text-sm text-muted-foreground">Connect your Instagram account to view diagnostics.</p>

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12 space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Diagnostics</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Recent webhook &amp; AI events, follow-gate checks, and sent automation links. Click any event row to inspect details.
          </p>
        </div>
        <button
          onClick={() => void fetchDiagnostics()}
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
            <span>Webhook &amp; AI events (page {events.page})</span>
          </div>
          <p className="mt-2 text-2xl font-semibold">{events.items.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lock className="size-3.5" />
            <span>Follow-gate keys (page {unlocks.page})</span>
          </div>
          <p className="mt-2 text-2xl font-semibold">{unlocks.items.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ExternalLink className="size-3.5" />
            <span>Link deliveries (page {links.page})</span>
          </div>
          <p className="mt-2 text-2xl font-semibold">{links.items.length}</p>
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
          </span>
          {openSections.links ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
        </button>
        {openSections.links && (
          <div className="border-t border-border">
            {loading && links.items.length === 0 ? (
              <SectionLoader className="py-8" />
            ) : links.items.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No link executions recorded yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {links.items.map((row) => (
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
            <Pager
              page={links.page}
              hasMore={links.hasMore}
              loading={loading}
              onChange={(p) => void fetchDiagnostics({ section: "links", page: p })}
            />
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
          </span>
          {openSections.unlocks ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
        </button>
        {openSections.unlocks && (
          <div className="border-t border-border">
            {loading && unlocks.items.length === 0 ? (
              <SectionLoader className="py-8" />
            ) : unlocks.items.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No follow-gate attempts recorded yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {unlocks.items.map((row) => (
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
            <Pager
              page={unlocks.page}
              hasMore={unlocks.hasMore}
              loading={loading}
              onChange={(p) => void fetchDiagnostics({ section: "unlocks", page: p })}
            />
          </div>
        )}
      </section>

      {/* Recent Webhook & AI Events (Lazy-loaded details on click) */}
      <section className="rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => toggleSection("events")}
          className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-accent/40 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Webhook className="size-4 text-muted-foreground" />
            <span className="text-sm font-semibold">Recent Webhook &amp; AI Events</span>
          </span>
          {openSections.events ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
        </button>
        {openSections.events && (
          <div className="border-t border-border">
            {loading && events.items.length === 0 ? (
              <SectionLoader className="py-8" />
            ) : events.items.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No events recorded yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {events.items.map((ev) => {
                  const isExpanded = expandedEventId === ev.id
                  const detail = eventDetails[ev.id]
                  const isLoadingDetail = loadingEventId === ev.id
                  return (
                    <div key={ev.id} className="text-xs">
                      <button
                        type="button"
                        onClick={() => void handleInspectEvent(ev.id)}
                        className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-accent/40 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {isExpanded ? <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
                          <span className="font-mono font-medium text-foreground truncate">{ev.event_type}</span>
                        </div>
                        <span className="text-[11px] text-muted-foreground shrink-0">{formatTime(ev.processed_at)}</span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-border/60 bg-muted/30 px-5 py-3 space-y-2">
                          {isLoadingDetail ? (
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <Spinner size="xs" />
                              <span>Loading event details…</span>
                            </div>
                          ) : detail ? (
                            <>
                              {detail.replyPreview && (
                                <div className="rounded-lg border border-border bg-card px-3 py-2 text-foreground whitespace-pre-wrap">
                                  {detail.replyPreview}
                                </div>
                              )}
                              <pre className="overflow-x-auto rounded-lg border border-border bg-background p-2.5 text-[11px] font-mono text-muted-foreground">
                                {JSON.stringify(detail.data, null, 2)}
                              </pre>
                            </>
                          ) : (
                            <span className="text-muted-foreground">No extra details available.</span>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            <Pager
              page={events.page}
              hasMore={events.hasMore}
              loading={loading}
              onChange={(p) => void fetchDiagnostics({ section: "events", page: p })}
            />
          </div>
        )}
      </section>
    </div>
  )
}
