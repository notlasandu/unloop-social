"use client"

import { useEffect, useState, useMemo } from "react"
import { Search, RefreshCw, X, CheckCheck } from "lucide-react"
import { SectionLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { Button } from "@/components/ui/button"
import { InboxTabSwitcher } from "@/components/inbox/InboxTabSwitcher"
import { cn } from "@/lib/utils"
import { invalidateCache, readCache, writeCache } from "@/lib/client-cache"
import type { Conversation, InboxPlatform } from "@/types/db"

interface ConversationListProps {
  userId: string
  selectedId: string | null
  onSelect: (conv: Conversation) => void
  activeTab: "dm" | "comments"
  onTabChange: (tab: "dm" | "comments") => void
  liveConversation?: Conversation | null
}

function formatSmartTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000)

  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  }
  if (diffDays === 1) {
    return "Yesterday"
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" })
}

function formatSnippet(snippet: string | null | undefined): string {
  if (!snippet) return "Open to view conversation"
  const trimmed = snippet.trim()
  if (trimmed === "[Attachment]") return "Sent an attachment"
  if (trimmed === "[Image]") return "Sent an image"
  if (trimmed === "[Video]") return "Sent a video"
  if (trimmed === "[Audio]") return "Sent a voice message"
  if (trimmed === "[Reel]") return "Shared a reel"
  return trimmed
}

export function ConversationList({
  userId,
  selectedId,
  onSelect,
  activeTab,
  onTabChange,
  liveConversation,
}: ConversationListProps) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loading, setLoading] = useState(true)
  const [platformFilter, setPlatformFilter] = useState<"all" | InboxPlatform | "needs_you" | "hot" | "unread">("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const fetchConversations = async (opts?: { cursor?: string | null; append?: boolean }) => {
    if (!userId) return
    const append = Boolean(opts?.append)
    const cacheKey =
      !append && !searchQuery.trim() && !opts?.cursor
        ? `inbox_convs_${userId}_${platformFilter}`
        : null

    if (cacheKey) {
      const cached = readCache<{ items: Conversation[]; hasMore: boolean; nextCursor: string | null }>(
        cacheKey,
        20_000,
      )
      if (cached.data) {
        setConversations(cached.data.items)
        setHasMore(cached.data.hasMore)
        setNextCursor(cached.data.nextCursor)
        setLoading(false)
      }
    }

    if (append) setLoadingMore(true)
    try {
      const params = new URLSearchParams({
        userId,
        paginated: "true",
        limit: "30",
      })
      if (platformFilter !== "all" && platformFilter !== "needs_you") {
        params.set("platform", platformFilter)
      }
      if (searchQuery.trim()) params.set("search", searchQuery.trim())
      if (opts?.cursor) params.set("cursor", opts.cursor)

      const res = await fetch(`/api/inbox/conversations?${params.toString()}`)
      const data = await res.json()
      if (Array.isArray(data)) {
        setConversations(append ? (prev) => [...prev, ...data] : data)
        setHasMore(false)
        setNextCursor(null)
        if (cacheKey) writeCache(cacheKey, { items: data, hasMore: false, nextCursor: null })
      } else if (data && Array.isArray(data.items)) {
        setConversations(append ? (prev) => [...prev, ...data.items] : data.items)
        setHasMore(Boolean(data.hasMore))
        setNextCursor(data.nextCursor ?? null)
        if (cacheKey) {
          writeCache(cacheKey, {
            items: data.items,
            hasMore: Boolean(data.hasMore),
            nextCursor: data.nextCursor ?? null,
          })
        }
      }
    } catch (error) {
      console.error("Failed to load conversations", error)
    } finally {
      setLoading(false)
      setIsRefreshing(false)
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchConversations()
    }, searchQuery ? 250 : 0)
    return () => clearTimeout(timer)
  }, [userId, platformFilter, searchQuery])

  useEffect(() => {
    if (!liveConversation || !userId) return
    setConversations((prev) => {
      const idx = prev.findIndex((c) => c.id === liveConversation.id)
      const updated =
        idx === -1
          ? [liveConversation, ...prev]
          : prev.map((c, i) => (i === idx ? { ...c, ...liveConversation } : c))
      return updated.sort((a, b) => {
        const ta = a.last_message_at ? Date.parse(a.last_message_at) : 0
        const tb = b.last_message_at ? Date.parse(b.last_message_at) : 0
        return tb - ta
      })
    })
    invalidateCache(`inbox_convs_${userId}_all`)
    invalidateCache(`inbox_convs_${userId}_needs_you`)
    invalidateCache(`inbox_convs_${userId}_${liveConversation.platform}`)
  }, [liveConversation, userId])

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await fetch("/api/inbox/sync", { method: "POST" })
    } catch (e) {
      console.warn("Manual sync error", e)
    }
    await fetchConversations()
  }

  const unreadCount = useMemo(
    () => conversations.filter((c) => (c.unread_count || 0) > 0).length,
    [conversations],
  )

  const handleMarkAllRead = async () => {
    setConversations((prev) =>
      prev.map((c) => ({
        ...c,
        unread_count: 0,
        ai_playbook_status: c.ai_playbook_status === "escalated" ? "idle" : c.ai_playbook_status,
        ai_escalation_reason: null,
        ai_draft_reply: null,
      })),
    )
    invalidateCache(`inbox_convs_${userId}_all`)
    invalidateCache(`inbox_convs_${userId}_needs_you`)
    try {
      await fetch("/api/inbox/conversations/mark-all-read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearAttention: true }),
      })
    } catch {}
  }

  const needsYouCount = useMemo(
    () => conversations.filter((c) => c.ai_playbook_status === "escalated" || Boolean(c.ai_draft_reply)).length,
    [conversations],
  )

  const hotCount = useMemo(
    () =>
      conversations.filter(
        (c) =>
          Boolean(c.ai_diagnostic_data) ||
          ((c.ai_potential_score ?? 0) >= 3 && (c.ai_heat_score ?? 0) >= 3),
      ).length,
    [conversations],
  )

  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (platformFilter === "unread") {
        if ((c.unread_count || 0) <= 0) return false
      } else if (platformFilter === "needs_you") {
        if (c.ai_playbook_status !== "escalated" && !c.ai_draft_reply) return false
      } else if (platformFilter === "hot") {
        const isHot =
          Boolean(c.ai_diagnostic_data) ||
          ((c.ai_potential_score ?? 0) >= 3 && (c.ai_heat_score ?? 0) >= 3)
        if (!isHot) return false
      } else if (platformFilter !== "all" && c.platform !== platformFilter) {
        return false
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchesName = c.recipient_username.toLowerCase().includes(q)
        const matchesSnippet = (c.last_message_snippet || "").toLowerCase().includes(q)
        return matchesName || matchesSnippet
      }
      return true
    })
  }, [conversations, platformFilter, searchQuery])

  if (loading) {
    return <SectionLoader className="h-full py-0" />
  }

  return (
    <div className="flex flex-col h-full bg-background w-full min-w-0 overflow-hidden">
      <div className="px-4 pt-3.5 pb-3 border-b border-border space-y-3 shrink-0 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <InboxTabSwitcher activeTab={activeTab} onTabChange={onTabChange} />
          <div className="flex items-center gap-1 shrink-0">
            {(unreadCount > 0 || needsYouCount > 0) && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleMarkAllRead()}
                aria-label="Mark all as read"
                title="Mark all as read & clear"
                className="h-10 w-10 md:h-8 md:w-8 text-muted-foreground hover:text-foreground shrink-0"
              >
                <CheckCheck className="w-4 h-4" aria-hidden="true" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={handleRefresh}
              disabled={isRefreshing}
              aria-label="Sync conversations"
              className="h-10 w-10 md:h-8 md:w-8 text-muted-foreground hover:text-foreground shrink-0"
            >
              <RefreshCw className={cn("w-4 h-4", isRefreshing && "animate-spin")} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {(["all", "unread", "hot", "needs_you", "instagram", "facebook"] as const).map((p) => {
            const active = platformFilter === p
            return (
              <button
                key={p}
                type="button"
                onClick={() => setPlatformFilter(p)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 min-h-9 md:min-h-8 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0 border",
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-muted text-muted-foreground border-transparent hover:text-foreground"
                )}
              >
                <span>
                  {p === "all"
                    ? "All"
                    : p === "unread"
                    ? "Unread"
                    : p === "hot"
                    ? "🔥 Hot"
                    : p === "needs_you"
                    ? "Needs You"
                    : p === "instagram"
                    ? "IG"
                    : "FB"}
                </span>
                {p === "unread" && unreadCount > 0 && (
                  <span
                    className={cn(
                      "px-1.5 py-0.2 rounded-full text-[10px] font-bold leading-tight",
                      active ? "bg-primary-foreground text-primary" : "bg-sky-500/20 text-sky-500"
                    )}
                  >
                    {unreadCount}
                  </span>
                )}
                {p === "hot" && hotCount > 0 && (
                  <span
                    className={cn(
                      "px-1.5 py-0.2 rounded-full text-[10px] font-bold leading-tight",
                      active ? "bg-primary-foreground text-primary" : "bg-orange-500/20 text-orange-500"
                    )}
                  >
                    {hotCount}
                  </span>
                )}
                {p === "needs_you" && needsYouCount > 0 && (
                  <span
                    className={cn(
                      "px-1.5 py-0.2 rounded-full text-[10px] font-bold leading-tight",
                      active ? "bg-primary-foreground text-primary" : "bg-amber-500/20 text-amber-500"
                    )}
                  >
                    {needsYouCount}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search conversations"
            className="w-full h-10 md:h-9 bg-muted border border-transparent focus:border-border rounded-xl pl-10 pr-9 text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            placeholder="Search conversations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-border pb-[env(safe-area-inset-bottom)]">
        {filteredConversations.length === 0 ? (
          <div className="text-center py-12 px-4 text-muted-foreground text-sm">
            No conversations found.
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isSelected = selectedId === conv.id
            const isFb = conv.platform === "facebook"
            const isUnread = (conv.unread_count || 0) > 0
            const isEscalated = conv.ai_playbook_status === "escalated"
            const hasDraft = Boolean(conv.ai_draft_reply) && !isEscalated
            const initial = (conv.recipient_username || "U").slice(0, 1).toUpperCase()

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => {
                  if (isUnread) {
                    setConversations((prev) =>
                      prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c)),
                    )
                  }
                  onSelect(conv)
                }}
                className={cn(
                  "w-full px-4 py-3.5 min-h-[72px] flex items-center gap-3.5 text-left transition-colors",
                  isEscalated && "border-l-2 border-l-amber-500",
                  isSelected ? "bg-accent" : "hover:bg-accent/60 active:bg-accent"
                )}
              >
                <div className="w-11 h-11 rounded-full bg-muted border border-border flex items-center justify-center shrink-0 relative text-sm font-semibold text-foreground">
                  {initial}
                  <span
                    className={cn(
                      "absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[8px] text-white font-bold ring-2 ring-background",
                      isFb ? "bg-blue-600" : "bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600"
                    )}
                  >
                    {isFb ? "FB" : "IG"}
                  </span>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold text-[15px] md:text-sm truncate text-foreground">
                      {conv.recipient_username}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {conv.ai_diagnostic_data?.source === "booking_confirmed" ? (
                        <span className="rounded-full bg-emerald-500/15 text-emerald-500 px-1.5 py-0.5 text-[10px] font-semibold">
                          📅 Booked
                        </span>
                      ) : conv.ai_diagnostic_data ? (
                        <span className="rounded-full bg-sky-500/15 text-sky-400 px-1.5 py-0.5 text-[10px] font-semibold">
                          📋 Form
                        </span>
                      ) : null}
                      {typeof conv.ai_potential_score === "number" && typeof conv.ai_heat_score === "number" && (
                        <span
                          title={`Fit ${conv.ai_potential_score}/5 · Heat ${conv.ai_heat_score}/5`}
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                            conv.ai_potential_score >= 4 && conv.ai_heat_score >= 3
                              ? "bg-orange-500/15 text-orange-400"
                              : conv.ai_potential_score <= 1
                              ? "bg-muted text-muted-foreground"
                              : "bg-muted/80 text-foreground/80",
                          )}
                        >
                          {conv.ai_potential_score >= 4 && conv.ai_heat_score >= 3 ? "🔥 " : ""}
                          {conv.ai_potential_score}/{conv.ai_heat_score}
                        </span>
                      )}
                      {isEscalated && (
                        <span className="rounded-full bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[10px] font-semibold">
                          Needs You
                        </span>
                      )}
                      {hasDraft && (
                        <span className="rounded-full bg-purple-500/15 text-purple-400 px-2 py-0.5 text-[10px] font-semibold">
                          AI Draft
                        </span>
                      )}
                      {isUnread && (
                        <span className="rounded-full bg-sky-500 text-white px-1.5 py-0.2 text-[10px] font-bold leading-tight">
                          {conv.unread_count}
                        </span>
                      )}
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        {formatSmartTime(conv.last_message_at)}
                      </span>
                    </div>
                  </div>
                  <p className={cn("text-[13px] md:text-xs truncate", isUnread ? "text-foreground font-medium" : "text-muted-foreground")}>
                    {formatSnippet(conv.last_message_snippet)}
                  </p>
                </div>
              </button>
            )
          })
        )}

        {hasMore && (
          <div className="p-3 flex justify-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => fetchConversations({ cursor: nextCursor, append: true })}
              disabled={loadingMore}
              className="text-xs text-muted-foreground w-full min-h-10"
            >
              {loadingMore ? <Spinner size="sm" className="mr-1.5" /> : null}
              Load more conversations
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
