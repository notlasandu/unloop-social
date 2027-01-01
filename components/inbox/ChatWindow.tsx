"use client"

import { useEffect, useState, useRef } from "react"
import {
  Send,
  Zap,
  ChevronLeft,
  Bot,
  PauseCircle,
  PlayCircle,
  AlertTriangle,
  X,
  Paperclip,
  Sparkles,
  PanelRight,
  RefreshCw,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
} from "lucide-react"
import { toast } from "sonner"
import { SectionLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { invalidateCache, readCache, writeCache } from "@/lib/client-cache"
import { normalizeMessageId } from "@/lib/message-id"
import type { AiAgentTrace, Conversation, Message } from "@/types/db"

interface ChatWindowProps {
  conversationId: string | null
  conversation?: Conversation | null
  recipientId?: string
  recipientName: string | null
  platform?: "instagram" | "facebook"
  userId: string
  liveMessage?: Message | null
  liveTrace?: AiAgentTrace | null
  onBack?: () => void
  onConversationPatch?: (patch: Partial<Conversation>) => void
}

const ATTACHMENT_LABELS: Record<string, string> = {
  "[Attachment]": "Attachment",
  "[Image]": "Image",
  "[Video]": "Video",
  "[Audio]": "Voice message",
  "[Reel]": "Reel",
}

function AudioMessagePlayer({ url, isMe }: { url: string; isMe: boolean }) {
  const [failed, setFailed] = useState(false)

  if (failed) {
    return (
      <div
        className={cn(
          "text-xs italic opacity-80 py-1",
          isMe ? "text-primary-foreground/80" : "text-muted-foreground"
        )}
      >
        Voice message unavailable (Meta link expired)
      </div>
    )
  }

  return (
    <audio
      controls
      preload="metadata"
      src={url}
      onError={() => setFailed(true)}
      className="h-9 w-60 max-w-full"
    />
  )
}

function InlineAgentTrace({ trace }: { trace: AiAgentTrace }) {
  const isRunning =
    trace.status === "running" &&
    Date.now() - new Date(trace.updated_at || trace.created_at).getTime() < 5 * 60 * 1000
  const [expanded, setExpanded] = useState(isRunning)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    setExpanded(isRunning)
  }, [isRunning])

  useEffect(() => {
    if (!isRunning) return
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [isRunning])

  const startMs = new Date(trace.created_at).getTime()
  const endMs = isRunning ? nowMs : new Date(trace.updated_at || trace.created_at).getTime()
  const elapsedSec = Math.max(1, Math.round((endMs - startMs) / 1000))
  const steps = trace.steps || []
  const activeStep = steps.find((s) => s.status === "running") || steps[steps.length - 1]

  const headerText = isRunning
    ? `${activeStep?.label || "Thinking"} · ${elapsedSec}s`
    : trace.status === "escalated"
      ? `Escalated · ${elapsedSec}s · ${steps.length} steps`
      : trace.status === "ignored"
        ? `Ignored · ${elapsedSec}s · ${steps.length} steps`
        : trace.status === "failed"
          ? `Stopped · ${elapsedSec}s · ${steps.length} steps`
          : `Thought for ${elapsedSec}s · ${steps.length} steps`

  return (
    <div className="my-2 px-1">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors py-1"
      >
        {isRunning ? (
          <Spinner className="w-3 h-3 shrink-0" />
        ) : (
          <Bot className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />
        )}
        <span className={cn(isRunning && "animate-pulse font-medium text-foreground/90")}>
          {headerText}
        </span>
        {trace.tokens_used > 0 && !isRunning && (
          <span className="text-[11px] opacity-70">· {trace.tokens_used} tok</span>
        )}
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="mt-1 ml-1.5 pl-3 border-l border-border/70 space-y-2 py-1 text-xs">
          {steps.map((step) => (
            <div key={step.id} className="space-y-1">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 shrink-0">
                  {step.status === "done" ? (
                    <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                  ) : step.status === "failed" ? (
                    <AlertTriangle className="w-3 h-3 text-destructive" aria-hidden="true" />
                  ) : step.status === "skipped" ? (
                    <span className="text-muted-foreground text-[11px]">–</span>
                  ) : (
                    <Spinner className="w-3 h-3" />
                  )}
                </span>
                <div className="min-w-0 flex-1 leading-snug">
                  <span className="font-medium text-foreground/90">{step.label}</span>
                  {step.meta?.model && (
                    <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground font-mono">
                      {step.meta.model}
                    </span>
                  )}
                  {step.detail && (
                    <span className="ml-1.5 text-muted-foreground">{step.detail}</span>
                  )}
                </div>
              </div>

              {step.meta?.reason && (
                <p className="ml-5 text-[11px] text-muted-foreground/90 leading-relaxed">
                  {step.meta.reason}
                </p>
              )}

              {step.meta?.draft && (
                <div className="ml-5 rounded-lg bg-muted/50 border border-border/60 px-2.5 py-1.5 text-[11px] text-foreground/90 whitespace-pre-wrap">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground block mb-0.5">
                    Generated Output
                  </span>
                  {step.meta.draft}
                </div>
              )}

              {step.meta?.draft1 && step.meta?.draft2 && (
                <div className="ml-5 rounded-lg bg-muted/50 border border-border/60 px-2.5 py-1.5 text-[11px] space-y-1">
                  <p className="text-muted-foreground">
                    <strong className="text-foreground">Draft 1:</strong> {step.meta.draft1}
                  </p>
                  <p className="text-foreground/90">
                    <strong className="text-foreground">Draft 2:</strong> {step.meta.draft2}
                  </p>
                </div>
              )}

              {step.meta?.summary && (
                <div className="ml-5 rounded-lg bg-muted/50 border border-border/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                  <strong className="text-foreground">Summary:</strong> {step.meta.summary}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ChatWindow({
  conversationId,
  conversation,
  recipientId,
  recipientName,
  platform = "instagram",
  userId,
  liveMessage,
  liveTrace,
  onBack,
  onConversationPatch,
}: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(false)
  const [inputText, setInputText] = useState("")
  const [sending, setSending] = useState(false)
  const [isAutomationOpen, setIsAutomationOpen] = useState(false)
  const [automations, setAutomations] = useState<any[]>([])
  const [hasOlder, setHasOlder] = useState(false)
  const [oldestCursor, setOldestCursor] = useState<string | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [aiUpdating, setAiUpdating] = useState(false)
  const [suggestingReply, setSuggestingReply] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [transcribingId, setTranscribingId] = useState<string | null>(null)
  const [showLeadPanel, setShowLeadPanel] = useState(false)
  const [traces, setTraces] = useState<AiAgentTrace[]>([])
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null)

  const messagesContainerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const skipNextAutoScrollRef = useRef(false)
  const pendingScrollRestoreRef = useRef<number | null>(null)

  const isAiPaused = Boolean(
    conversation?.ai_paused_until && new Date(conversation.ai_paused_until).getTime() > Date.now(),
  )
  const isEscalated = conversation?.ai_playbook_status === "escalated"

  const handleAiAction = async (action: "pause_24h" | "resume" | "dismiss_draft") => {
    if (!conversationId || aiUpdating) return
    setAiUpdating(true)
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/ai`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      })
      const data = await res.json()
      if (res.ok && data?.conversation && onConversationPatch) {
        onConversationPatch(data.conversation)
        invalidateCache(`inbox_convs_${userId}_all`)
        invalidateCache(`inbox_convs_${userId}_needs_you`)
        invalidateCache(`inbox_convs_${userId}_${platform}`)
      } else if (!res.ok) {
        toast.error(data?.error || "Failed to update AI status")
      }
    } catch {
      toast.error("Network error updating AI status")
    } finally {
      setAiUpdating(false)
    }
  }

  useEffect(() => {
    if (!conversationId) return
    const cacheKey = `inbox_msgs_${conversationId}`
    setIsAutomationOpen(false)

    const fetchMessages = async () => {
      const cached = readCache<{ items: Message[]; hasMore: boolean; nextCursor: string | null }>(
        cacheKey,
        20_000,
      )
      if (cached.data) {
        setMessages(cached.data.items)
        setHasOlder(cached.data.hasMore)
        setOldestCursor(cached.data.nextCursor)
        setLoading(false)
      } else {
        setLoading(true)
        setHasOlder(false)
        setOldestCursor(null)
      }
      try {
        const res = await fetch(`/api/inbox/messages?conversationId=${conversationId}&paginated=true&limit=40`)
        const data = await res.json()
        if (Array.isArray(data)) {
          setMessages(data)
          writeCache(cacheKey, { items: data, hasMore: false, nextCursor: null })
        } else if (data && Array.isArray(data.items)) {
          setMessages(data.items)
          setHasOlder(Boolean(data.hasMore))
          setOldestCursor(data.nextCursor ?? null)
          writeCache(cacheKey, {
            items: data.items,
            hasMore: Boolean(data.hasMore),
            nextCursor: data.nextCursor ?? null,
          })
        }
      } catch (error) {
        console.error("Failed to load messages", error)
      } finally {
        setLoading(false)
      }
    }

    fetchMessages()

    fetch(`/api/inbox/conversations/${conversationId}/traces`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data?.items)) setTraces(data.items)
      })
      .catch(() => setTraces([]))
  }, [conversationId])

  useEffect(() => {
    if (!liveTrace || !conversationId || liveTrace.conversation_id !== conversationId) return
    setTraces((prev) => {
      const idx = prev.findIndex((t) => t.id === liveTrace.id)
      if (idx !== -1) {
        const next = [...prev]
        next[idx] = liveTrace
        return next
      }
      return [liveTrace, ...prev].slice(0, 15)
    })
  }, [liveTrace, conversationId])

  useEffect(() => {
    if (!liveMessage || !conversationId || liveMessage.conversation_id !== conversationId) return

    const canonicalIncoming = normalizeMessageId(liveMessage.id)
    setMessages((prev) => {
      if (prev.some((m) => m.id === liveMessage.id || normalizeMessageId(m.id) === canonicalIncoming)) {
        return prev
      }

      let next: Message[]
      const tempIdx = prev.findIndex(
        (m) =>
          m.id.startsWith("temp_") &&
          m.sender_type === liveMessage.sender_type &&
          m.content === liveMessage.content,
      )
      if (tempIdx !== -1) {
        next = [...prev]
        next[tempIdx] = liveMessage
      } else {
        next = [...prev, liveMessage]
      }

      writeCache(`inbox_msgs_${conversationId}`, {
        items: next,
        hasMore: hasOlder,
        nextCursor: oldestCursor,
      })
      return next
    })
  }, [liveMessage, conversationId])

  const handleLoadOlder = async () => {
    if (!conversationId || !oldestCursor || loadingOlder) return
    setLoadingOlder(true)
    const container = messagesContainerRef.current
    const prevScrollHeight = container ? container.scrollHeight : 0
    try {
      const params = new URLSearchParams({
        conversationId,
        paginated: "true",
        limit: "40",
        before: oldestCursor,
      })
      const res = await fetch(`/api/inbox/messages?${params.toString()}`)
      const data = await res.json()
      if (data && Array.isArray(data.items)) {
        skipNextAutoScrollRef.current = true
        pendingScrollRestoreRef.current = prevScrollHeight
        setMessages((prev) => [...data.items, ...prev])
        setHasOlder(Boolean(data.hasMore))
        setOldestCursor(data.nextCursor ?? null)
      }
    } catch (error) {
      console.error("Failed to load older messages", error)
    } finally {
      setLoadingOlder(false)
    }
  }

  useEffect(() => {
    if (!userId) return
    const cached = readCache<any[]>(`automations_${userId}`, 60_000)
    if (cached.data) {
      setAutomations(cached.data)
      if (!cached.stale) return
    }
    fetch(`/api/automations?userId=${userId}`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setAutomations(data)
          writeCache(`automations_${userId}`, data)
        }
      })
      .catch(() => {})
  }, [userId])

  useEffect(() => {
    const container = messagesContainerRef.current
    if (!container) return

    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false
      if (pendingScrollRestoreRef.current !== null) {
        const diff = container.scrollHeight - pendingScrollRestoreRef.current
        container.scrollTop = Math.max(0, diff)
        pendingScrollRestoreRef.current = null
      }
      return
    }

    container.scrollTop = container.scrollHeight
  }, [messages])

  const handleSendMessage = async (text: string = inputText) => {
    const trimmed = text.trim()
    if (!trimmed || !recipientId || !userId || sending) return

    const tempId = `temp_${Date.now()}`
    const optimisticMsg: Message = {
      id: tempId,
      conversation_id: conversationId!,
      user_id: userId,
      sender_id: "me",
      sender_username: "Me",
      content: trimmed,
      platform,
      sender_type: "user",
      is_from_instagram: false,
      created_at: new Date().toISOString(),
    }

    if (text === inputText) setInputText("")
    setMessages((prev) => [...prev, optimisticMsg])
    setIsAutomationOpen(false)
    setSending(true)

    try {
      const res = await fetch("/api/inbox/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          recipientId,
          message: trimmed,
          platform,
          conversationId,
        }),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        setMessages((prev) => prev.filter((m) => m.id !== tempId))
        if (text === inputText) setInputText(trimmed)
        toast.error(err?.error || "Failed to send message. Please try again.")
      } else if (onConversationPatch) {
        onConversationPatch({
          ai_paused_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          ai_draft_reply: null,
          ai_escalation_reason: null,
          ...(isEscalated ? { ai_playbook_status: "idle" } : {}),
        })
      }
    } catch (e) {
      console.error("Send failed", e)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      if (text === inputText) setInputText(trimmed)
      toast.error("Network error sending message.")
    } finally {
      setSending(false)
    }
  }

  if (!conversationId) {
    return (
      <div className="flex-1 flex items-center justify-center flex-col gap-4 text-center bg-background h-full px-6">
        <div className="w-14 h-14 rounded-full bg-muted border border-border flex items-center justify-center">
          <Send className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-semibold text-foreground">Your conversations</h3>
          <p className="text-muted-foreground text-sm max-w-xs mx-auto mt-1.5">
            Select a thread on the left to reply live or review AI drafts.
          </p>
        </div>
      </div>
    )
  }

  const handleSuggestReply = async () => {
    if (!conversationId || suggestingReply) return
    setSuggestingReply(true)
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hint: inputText.trim() || undefined }),
      })
      const data = await res.json()
      if (res.ok && data?.draft) {
        setInputText(data.draft)
        setTimeout(() => textareaRef.current?.focus(), 0)
      } else {
        toast.error(data?.error || "Could not generate suggested reply")
      }
    } catch {
      toast.error("Network error generating suggested reply")
    } finally {
      setSuggestingReply(false)
    }
  }

  const handleGenerateSummary = async () => {
    if (!conversationId || summarizing) return
    setSummarizing(true)
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "summarize" }),
      })
      const data = await res.json()
      if (res.ok && data?.summary) {
        onConversationPatch?.({ ai_lead_summary: data.summary })
        invalidateCache(`inbox_convs_${userId}_all`)
        invalidateCache(`inbox_convs_${userId}_hot`)
        invalidateCache(`inbox_convs_${userId}_needs_you`)
        invalidateCache(`inbox_convs_${userId}_${platform}`)
      } else {
        toast.error(data?.error || "Could not generate summary")
      }
    } catch {
      toast.error("Network error generating summary")
    } finally {
      setSummarizing(false)
    }
  }

  const handleTranscribeMessage = async (messageId: string) => {
    if (transcribingId) return
    setTranscribingId(messageId)
    try {
      const res = await fetch(`/api/inbox/messages/${encodeURIComponent(messageId)}/transcribe`, {
        method: "POST",
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.content) {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, content: data.content } : m)),
        )
        if (conversationId) invalidateCache(`inbox_messages_${conversationId}`)
        toast.success("Voice note transcribed")
      } else {
        toast.error(data.error || "Could not transcribe audio")
      }
    } catch {
      toast.error("Transcription failed")
    } finally {
      setTranscribingId(null)
    }
  }

  const isMessageFromMe = (msg: Message) =>
    msg.sender_type
      ? msg.sender_type !== "contact"
      : recipientId
      ? msg.sender_id !== recipientId
      : !msg.is_from_instagram

  return (
    <div className="flex-1 flex h-full bg-background relative min-w-0 overflow-hidden">
      <div className="flex-1 flex flex-col h-full bg-background relative min-w-0">
      {/* Header */}
      <header className="min-h-14 pt-[env(safe-area-inset-top)] border-b border-border flex items-center justify-between gap-2 px-3 md:px-5 py-2 bg-background shrink-0 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {onBack && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onBack}
              aria-label="Back to conversations"
              className="md:hidden h-11 w-11 -ml-1.5 text-muted-foreground hover:text-foreground shrink-0"
            >
              <ChevronLeft className="w-6 h-6" aria-hidden="true" />
            </Button>
          )}
          <div className="w-9 h-9 rounded-full bg-muted border border-border shrink-0 flex items-center justify-center text-xs font-bold text-foreground">
            {(recipientName || "U").slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="font-semibold text-foreground text-[15px] md:text-sm truncate leading-tight">
              {recipientName}
            </h2>
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5">
              <span>{platform === "facebook" ? "Messenger" : "Instagram Direct"}</span>
              <span aria-hidden="true">·</span>
              <span
                className={cn(
                  "font-medium",
                  isEscalated
                    ? "text-amber-500"
                    : isAiPaused
                    ? "text-muted-foreground"
                    : "text-emerald-500"
                )}
              >
                {isEscalated ? "Needs You" : isAiPaused ? "AI Paused" : "AI Active"}
              </span>
            </div>
          </div>
        </div>

        {conversation && (
          <div className="flex items-center gap-1.5 shrink-0">
            {((conversation.unread_count || 0) > 0 || isEscalated || Boolean(conversation.ai_draft_reply)) && (
              <button
                type="button"
                disabled={aiUpdating}
                onClick={async () => {
                  try {
                    const res = await fetch(`/api/inbox/conversations/${conversation.id}/read`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ clearAttention: true }),
                    })
                    if (res.ok) {
                      onConversationPatch?.({
                        unread_count: 0,
                        ai_playbook_status: isEscalated ? "idle" : conversation.ai_playbook_status,
                        ai_escalation_reason: null,
                        ai_draft_reply: null,
                      })
                      toast.success("Marked as read & cleared")
                    }
                  } catch {
                    toast.error("Failed to mark as read")
                  }
                }}
                title="Mark as read & clear from Needs You"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 min-h-[38px] md:min-h-[32px] text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors shrink-0"
              >
                <CheckCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Mark Read</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowLeadPanel((v) => !v)}
              aria-label="Toggle lead info panel"
              title="Lead summary & scores"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 min-h-[38px] md:min-h-[32px] text-xs font-medium transition-colors shrink-0",
                showLeadPanel
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-accent"
              )}
            >
              <PanelRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Lead Info</span>
              {typeof conversation.ai_potential_score === "number" &&
                typeof conversation.ai_heat_score === "number" && (
                  <span className="rounded-full bg-background px-1.5 py-0.2 text-[10px] font-semibold text-foreground">
                    {conversation.ai_potential_score}/{conversation.ai_heat_score}
                  </span>
                )}
            </button>

            <button
              type="button"
              disabled={aiUpdating}
              onClick={() => void handleAiAction(isAiPaused || isEscalated ? "resume" : "pause_24h")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 min-h-[38px] md:min-h-[32px] text-xs font-medium transition-colors shrink-0",
                isEscalated
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20"
                  : isAiPaused
                  ? "border-border bg-muted text-foreground hover:bg-accent"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
              )}
            >
              {isEscalated ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Resume AI</span>
                </>
              ) : isAiPaused ? (
                <>
                  <PlayCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Resume AI</span>
                </>
              ) : (
                <>
                  <PauseCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Pause AI</span>
                </>
              )}
            </button>
          </div>
        )}
      </header>

      {/* Escalation Reason Banner (visible on mobile & desktop) */}
      {isEscalated && conversation?.ai_escalation_reason && (
        <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/25 flex items-start gap-2 text-xs text-amber-500 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">
            <span className="font-semibold">Escalated to you:</span> {conversation.ai_escalation_reason}
          </p>
        </div>
      )}

      {/* Messages Area */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 py-4 md:px-6 md:py-5 scroll-pb-24"
      >
        {hasOlder && !loading && (
          <div className="flex justify-center mb-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleLoadOlder}
              disabled={loadingOlder}
              className="text-xs text-muted-foreground min-h-9"
            >
              {loadingOlder ? <Spinner size="sm" className="mr-1.5" /> : null}
              Load older messages
            </Button>
          </div>
        )}

        {loading ? (
          <SectionLoader className="py-10" />
        ) : (
          <div className="flex flex-col">
            {(() => {
              // Map each trace right before the bot reply it produced (or at the bottom if still running/no reply)
              const chronologicalTraces = [...traces].reverse()
              const traceBeforeMsgIdx = new Map<number, AiAgentTrace[]>()
              const trailingTraces: AiAgentTrace[] = []

              for (const tr of chronologicalTraces) {
                const trMs = new Date(tr.created_at).getTime()
                const isActive =
                  tr.status === "running" &&
                  Date.now() - new Date(tr.updated_at || tr.created_at).getTime() < 5 * 60 * 1000
                if (isActive) {
                  trailingTraces.push(tr)
                  continue
                }
                const targetIdx = messages.findIndex(
                  (m) => isMessageFromMe(m) && new Date(m.created_at).getTime() >= trMs - 2000,
                )
                if (targetIdx !== -1) {
                  const arr = traceBeforeMsgIdx.get(targetIdx) || []
                  arr.push(tr)
                  traceBeforeMsgIdx.set(targetIdx, arr)
                } else {
                  trailingTraces.push(tr)
                }
              }

              return (
                <>
                  {messages.map((msg, idx) => {
              const attachedTraces = traceBeforeMsgIdx.get(idx) || []
              const isMe = isMessageFromMe(msg)
              const prevIsMe = idx > 0 ? isMessageFromMe(messages[idx - 1]) : null
              const nextIsMe = idx < messages.length - 1 ? isMessageFromMe(messages[idx + 1]) : null
              const sameAsPrev = prevIsMe === isMe
              const sameAsNext = nextIsMe === isMe
              const attachmentLabel = ATTACHMENT_LABELS[msg.content?.trim() || ""]
              const audioUrls = Array.isArray(msg.attachments)
                ? msg.attachments
                    .filter((att: any) => att?.type === "audio" && att?.payload?.url)
                    .map((att: any) => String(att.payload.url))
                : []
              const templateCard = Array.isArray(msg.attachments)
                ? msg.attachments.find((att: any) => att?.type === "template" && att?.payload?.title)?.payload
                : null
              const rawContent = msg.content?.trim() || ""
              const isVoiceNoteTranscript = rawContent.startsWith("🎤 [Voice Note]:")
              const transcriptText = isVoiceNoteTranscript
                ? rawContent.replace(/^🎤 \[Voice Note\]:\s*/, "").trim()
                : null

              return (
                <div key={msg.id} className="flex flex-col">
                  {attachedTraces.map((tr) => (
                    <InlineAgentTrace key={tr.id} trace={tr} />
                  ))}
                  <div
                    className={cn(
                      "flex w-full",
                      isMe ? "justify-end" : "justify-start",
                      idx === 0 ? "mt-0" : sameAsPrev ? "mt-1" : "mt-4"
                    )}
                  >
                  <div
                    className={cn(
                      "max-w-[84%] md:max-w-[68%] min-w-0 px-3.5 py-2.5 text-[15px] md:text-sm leading-relaxed [overflow-wrap:anywhere]",
                      isMe
                        ? cn(
                            "bg-primary text-primary-foreground rounded-2xl",
                            sameAsNext && "rounded-br-md",
                            sameAsPrev && "rounded-tr-md"
                          )
                        : cn(
                            "bg-muted text-foreground rounded-2xl",
                            sameAsNext && "rounded-bl-md",
                            sameAsPrev && "rounded-tl-md"
                          )
                    )}
                  >
                    {templateCard ? (
                      <div className="space-y-2 min-w-[210px]">
                        <div className="font-semibold text-xs leading-snug">{templateCard.title}</div>
                        {templateCard.subtitle && (
                          <div className="text-xs opacity-85 leading-snug">{templateCard.subtitle}</div>
                        )}
                        {Array.isArray(templateCard.buttons) &&
                          templateCard.buttons.map((btn: any, bIdx: number) => (
                            <a
                              key={bIdx}
                              href={btn.url || "#"}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={cn(
                                "mt-1 flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium border transition-colors",
                                isMe
                                  ? "border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25"
                                  : "border-border bg-background text-foreground hover:bg-accent"
                              )}
                            >
                              <span>{btn.title || "Open"}</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          ))}
                      </div>
                    ) : audioUrls.length > 0 ? (
                      <div className="space-y-2">
                        {audioUrls.map((url, audioIdx) => (
                          <AudioMessagePlayer key={`${msg.id}_audio_${audioIdx}`} url={url} isMe={isMe} />
                        ))}
                        {transcriptText ? (
                          <div
                            className={cn(
                              "text-xs leading-relaxed border-t pt-1.5 whitespace-pre-wrap",
                              isMe
                                ? "border-primary-foreground/20 text-primary-foreground/90"
                                : "border-border/60 text-muted-foreground"
                            )}
                          >
                            <span className="font-medium">Transcript:</span> {transcriptText}
                          </div>
                        ) : (
                          <>
                            {rawContent && rawContent !== "[Audio]" && (
                              <div className="whitespace-pre-wrap">{msg.content}</div>
                            )}
                            <button
                              type="button"
                              disabled={transcribingId === msg.id}
                              onClick={() => void handleTranscribeMessage(msg.id)}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors border disabled:opacity-60",
                                isMe
                                  ? "border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground hover:bg-primary-foreground/20"
                                  : "border-border bg-background/80 text-foreground hover:bg-background"
                              )}
                            >
                              {transcribingId === msg.id ? (
                                <>
                                  <Spinner className="w-3 h-3" />
                                  <span>Transcribing...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                                  <span>Transcribe</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    ) : transcriptText ? (
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium opacity-75">🎤 Voice Note</div>
                        <div className="whitespace-pre-wrap">{transcriptText}</div>
                      </div>
                    ) : attachmentLabel ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium opacity-90">
                        <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{attachmentLabel}</span>
                      </div>
                    ) : (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    )}

                    {!sameAsNext && (
                      <div
                        className={cn(
                          "text-[10px] mt-1 opacity-70 flex items-center gap-1.5",
                          isMe ? "text-primary-foreground/75 justify-end" : "text-muted-foreground"
                        )}
                      >
                        {msg.sender_type === "bot" && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-semibold",
                              isMe
                                ? "bg-primary-foreground/15 text-primary-foreground"
                                : "bg-background text-foreground"
                            )}
                          >
                            <Bot className="w-2.5 h-2.5" aria-hidden="true" /> AI/Rule
                          </span>
                        )}
                        <span>
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                  </div>
                </div>
              )
            })}
                  {trailingTraces.map((tr) => (
                    <InlineAgentTrace key={tr.id} trace={tr} />
                  ))}
                </>
              )
            })()}
          </div>
        )}
      </div>

      {/* Quick Responses Popup */}
      {isAutomationOpen && (
        <div className="absolute bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-3 right-3 md:left-4 md:right-auto md:w-80 bg-popover border border-border rounded-2xl shadow-xl p-2 z-50">
          <div className="px-2.5 py-1.5 flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            <span>Quick Responses</span>
            <button
              type="button"
              onClick={() => setIsAutomationOpen(false)}
              aria-label="Close quick responses"
              className="p-1 rounded-md hover:bg-accent text-muted-foreground hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="max-h-[40dvh] overflow-y-auto space-y-1 mt-1">
            {automations.map((auto) => (
              <button
                key={auto.id}
                type="button"
                onClick={() => handleSendMessage(auto.response_content?.message || auto.name)}
                className="w-full text-left px-3 py-2.5 min-h-11 rounded-xl hover:bg-accent text-sm text-popover-foreground transition-colors flex items-center gap-2.5"
              >
                <Zap className="w-3.5 h-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{auto.name}</span>
              </button>
            ))}
            {automations.length === 0 && (
              <div className="px-3 py-4 text-center text-muted-foreground text-xs">
                No automations found.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Shadow Mode AI Draft Review Bar */}
      {conversation?.ai_draft_reply && (
        <div className="mx-3 md:mx-4 mb-2 rounded-2xl border border-purple-500/30 bg-card p-3.5 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between text-xs font-semibold text-purple-400">
            <span className="flex items-center gap-1.5">
              <Bot className="w-4 h-4" aria-hidden="true" /> Shadow AI Draft
            </span>
            <button
              type="button"
              onClick={() => void handleAiAction("dismiss_draft")}
              aria-label="Dismiss draft"
              className="h-8 w-8 -mr-1.5 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto [overflow-wrap:anywhere]">
            {conversation.ai_draft_reply}
          </p>
          <div className="grid grid-cols-3 md:flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="h-10 md:h-8 text-xs font-medium"
              onClick={() => void handleSendMessage(conversation.ai_draft_reply!)}
              disabled={sending}
            >
              Send now
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10 md:h-8 text-xs font-medium"
              onClick={() => {
                setInputText(conversation.ai_draft_reply!)
                void handleAiAction("dismiss_draft")
                setTimeout(() => textareaRef.current?.focus(), 0)
              }}
            >
              Edit
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-10 md:h-8 text-xs text-muted-foreground"
              onClick={() => void handleAiAction("dismiss_draft")}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void handleSendMessage()
        }}
        className="px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-4 md:py-3 border-t border-border bg-background shrink-0"
      >
        <label htmlFor="chat-reply-input" className="sr-only">
          Reply message
        </label>
        <div className="flex items-end gap-1.5 bg-muted rounded-2xl border border-border p-1.5 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring transition-all">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => setIsAutomationOpen(!isAutomationOpen)}
            aria-label="Toggle quick responses"
            className={cn(
              "h-11 w-11 md:h-9 md:w-9 rounded-xl hover:bg-accent text-muted-foreground hover:text-foreground transition-colors shrink-0",
              isAutomationOpen && "text-foreground bg-accent"
            )}
          >
            <Zap className="w-5 h-5 md:w-4 md:h-4" aria-hidden="true" />
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => void handleSuggestReply()}
            disabled={suggestingReply || sending}
            aria-label="Suggest AI reply"
            title="Suggest AI reply (or type rough notes first to expand)"
            className="h-11 w-11 md:h-9 md:w-9 rounded-xl hover:bg-accent text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            {suggestingReply ? (
              <Spinner size="sm" />
            ) : (
              <Sparkles className="w-5 h-5 md:w-4 md:h-4" aria-hidden="true" />
            )}
          </Button>

          <textarea
            ref={textareaRef}
            id="chat-reply-input"
            rows={1}
            className="chat-autogrow-textarea flex-1 resize-none bg-transparent px-2 py-2.5 md:py-2 text-base md:text-sm text-foreground focus:outline-none placeholder:text-muted-foreground min-w-0 leading-snug"
            placeholder="Message..."
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                const isFinePointer =
                  typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches
                if (isFinePointer && !sending) {
                  e.preventDefault()
                  void handleSendMessage()
                }
              }
            }}
            disabled={sending}
          />

          <Button
            type="submit"
            disabled={sending || !inputText.trim()}
            size="icon"
            aria-label="Send message"
            className="h-11 w-11 md:h-9 md:w-9 bg-primary text-primary-foreground hover:opacity-90 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            {sending ? <Spinner size="sm" /> : <Send className="w-4 h-4" aria-hidden="true" />}
          </Button>
        </div>
      </form>
      </div>

      {/* Collapsible Lead Intelligence Side Panel */}
      {showLeadPanel && conversation && (
        <aside className="fixed inset-y-0 right-0 z-50 w-80 max-w-[90vw] lg:static lg:z-auto lg:w-72 xl:w-80 border-l border-border bg-card flex flex-col h-full shrink-0 shadow-xl lg:shadow-none">
          <div className="min-h-14 px-4 py-2 border-b border-border flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Lead Intelligence
            </span>
            <button
              type="button"
              onClick={() => setShowLeadPanel(false)}
              aria-label="Close lead info panel"
              className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
            {/* Scores */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border bg-background p-3">
                <span className="text-[11px] text-muted-foreground block">Potential Fit</span>
                <span className="text-base font-semibold text-foreground mt-0.5 block">
                  {typeof conversation.ai_potential_score === "number"
                    ? `${conversation.ai_potential_score} / 5`
                    : "—"}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-background p-3">
                <span className="text-[11px] text-muted-foreground block">Buying Heat</span>
                <span className="text-base font-semibold text-foreground mt-0.5 block">
                  {typeof conversation.ai_heat_score === "number"
                    ? `🔥 ${conversation.ai_heat_score} / 5`
                    : "—"}
                </span>
              </div>
            </div>

            {/* Rolling Summary + Manual Generate/Refresh */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">AI Lead Summary</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleGenerateSummary()}
                  disabled={summarizing}
                  className="h-7 px-2.5 text-[11px] gap-1.5"
                >
                  <RefreshCw className={cn("w-3 h-3", summarizing && "animate-spin")} aria-hidden="true" />
                  <span>{summarizing ? "Summarizing…" : conversation.ai_lead_summary ? "Refresh" : "Generate"}</span>
                </Button>
              </div>
              <div className="rounded-xl border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground">
                {conversation.ai_lead_summary || "No summary yet. Click Generate to summarize this thread."}
              </div>
            </div>

            {/* Diagnostic Form / Booking Sync */}
            <div className="space-y-2">
              <span className="font-semibold text-foreground block">Diagnostic Form &amp; Booking</span>
              {conversation.ai_diagnostic_data ? (
                <div className="rounded-xl border border-border bg-background p-3 space-y-1.5 text-[11px] text-muted-foreground">
                  <div className="font-semibold text-foreground">
                    {conversation.ai_diagnostic_data.source === "booking_confirmed"
                      ? "📅 Call Booked"
                      : conversation.ai_diagnostic_data.source === "guide_lead"
                      ? "📘 Guide Unlocked"
                      : "📋 Diagnostic Submitted"}
                  </div>
                  {conversation.ai_diagnostic_data.businessName && (
                    <p><strong className="text-foreground">Business:</strong> {conversation.ai_diagnostic_data.businessName}</p>
                  )}
                  {conversation.ai_diagnostic_data.businessModel && (
                    <p><strong className="text-foreground">Model:</strong> {conversation.ai_diagnostic_data.businessModel}</p>
                  )}
                  {conversation.ai_diagnostic_data.industry && (
                    <p><strong className="text-foreground">Industry:</strong> {conversation.ai_diagnostic_data.industry}</p>
                  )}
                  {conversation.ai_diagnostic_data.tier && (
                    <p><strong className="text-foreground">Tier:</strong> {conversation.ai_diagnostic_data.tier}</p>
                  )}
                  {conversation.ai_diagnostic_data.contactValue && (
                    <p><strong className="text-foreground">Contact:</strong> {conversation.ai_diagnostic_data.contactValue}</p>
                  )}
                  {conversation.ai_diagnostic_data.bookingStartTime && (
                    <p><strong className="text-foreground">Call Time:</strong> {conversation.ai_diagnostic_data.bookingStartTime}</p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Not submitted yet. Syncs automatically when they use a tracked link.
                </p>
              )}
            </div>

            {/* Saved AI Thinking Traces */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">AI Thinking Traces</span>
                <span className="text-[10px] text-muted-foreground">{traces.length} recent</span>
              </div>
              {traces.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  No traces recorded yet for this conversation.
                </p>
              ) : (
                <div className="space-y-2">
                  {traces.map((trace) => {
                    const isExpanded = expandedTraceId === trace.id
                    return (
                      <div key={trace.id} className="rounded-xl border border-border bg-background overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setExpandedTraceId(isExpanded ? null : trace.id)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-muted/50 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  "inline-block w-1.5 h-1.5 rounded-full shrink-0",
                                  trace.status === "completed"
                                    ? "bg-emerald-500"
                                    : trace.status === "running"
                                      ? "bg-amber-400 animate-pulse"
                                      : trace.status === "escalated"
                                        ? "bg-orange-400"
                                        : "bg-muted-foreground"
                                )}
                              />
                              <span className="font-medium text-foreground capitalize truncate">
                                {trace.status}
                              </span>
                              {trace.tokens_used > 0 && (
                                <span className="text-[10px] text-muted-foreground">
                                  · {trace.tokens_used} tok
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                              {new Date(trace.created_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                              {trace.model ? ` · ${trace.model}` : ""}
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          )}
                        </button>
                        {isExpanded && (
                          <div className="border-t border-border px-3 py-2 space-y-2 bg-muted/20">
                            {(trace.steps || []).map((step) => (
                              <div key={step.id} className="space-y-1 text-[11px]">
                                <div className="flex items-start gap-1.5">
                                  <span className="mt-0.5 shrink-0">
                                    {step.status === "done" ? (
                                      <Check className="w-3 h-3 text-emerald-500" />
                                    ) : step.status === "failed" ? (
                                      <AlertTriangle className="w-3 h-3 text-destructive" />
                                    ) : step.status === "skipped" ? (
                                      <span className="text-muted-foreground">–</span>
                                    ) : (
                                      <Spinner className="w-3 h-3" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <span className="font-medium text-foreground">{step.label}</span>
                                    {step.detail && (
                                      <p className="text-muted-foreground break-words">{step.detail}</p>
                                    )}
                                    {step.meta?.draft1 && step.meta?.draft2 && (
                                      <div className="mt-1 space-y-1 rounded-lg bg-background p-2 border border-border/60 text-[10px]">
                                        <p className="text-muted-foreground">
                                          <strong className="text-foreground">Draft 1:</strong> {step.meta.draft1}
                                        </p>
                                        <p className="text-muted-foreground">
                                          <strong className="text-foreground">Draft 2:</strong> {step.meta.draft2}
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  )
}
