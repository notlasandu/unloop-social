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
} from "lucide-react"
import { toast } from "sonner"
import { SectionLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { invalidateCache, readCache, writeCache } from "@/lib/client-cache"
import { normalizeMessageId } from "@/lib/message-id"
import type { Conversation, Message } from "@/types/db"

interface ChatWindowProps {
  conversationId: string | null
  conversation?: Conversation | null
  recipientId?: string
  recipientName: string | null
  platform?: "instagram" | "facebook"
  userId: string
  liveMessage?: Message | null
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

export function ChatWindow({
  conversationId,
  conversation,
  recipientId,
  recipientName,
  platform = "instagram",
  userId,
  liveMessage,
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
  const [showLeadIntel, setShowLeadIntel] = useState(false)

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
  }, [conversationId])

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

  const isMessageFromMe = (msg: Message) =>
    msg.sender_type
      ? msg.sender_type !== "contact"
      : recipientId
      ? msg.sender_id !== recipientId
      : !msg.is_from_instagram

  return (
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

      {/* Lead Scoring & Diagnostic Intelligence Strip */}
      {(typeof conversation?.ai_potential_score === "number" ||
        Boolean(conversation?.ai_lead_summary) ||
        Boolean(conversation?.ai_diagnostic_data)) && (
        <div className="px-4 py-2 bg-muted/40 border-b border-border text-xs shrink-0 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {typeof conversation?.ai_potential_score === "number" && (
                <span className="rounded-full bg-background border border-border px-2 py-0.5 text-[11px] font-medium text-foreground">
                  Fit {conversation.ai_potential_score}/5
                </span>
              )}
              {typeof conversation?.ai_heat_score === "number" && (
                <span className="rounded-full bg-background border border-border px-2 py-0.5 text-[11px] font-medium text-foreground">
                  🔥 Heat {conversation.ai_heat_score}/5
                </span>
              )}
              {conversation?.ai_diagnostic_data?.source === "booking_confirmed" ? (
                <span className="rounded-full bg-emerald-500/15 text-emerald-500 px-2 py-0.5 text-[11px] font-semibold">
                  📅 Call Booked
                </span>
              ) : conversation?.ai_diagnostic_data ? (
                <span className="rounded-full bg-sky-500/15 text-sky-400 px-2 py-0.5 text-[11px] font-semibold">
                  📋 Diagnostic Synced
                </span>
              ) : null}
            </div>
            {(conversation?.ai_lead_summary || conversation?.ai_diagnostic_data) && (
              <button
                type="button"
                onClick={() => setShowLeadIntel((v) => !v)}
                className="text-[11px] text-muted-foreground hover:text-foreground underline"
              >
                {showLeadIntel ? "Hide details" : "Lead details"}
              </button>
            )}
          </div>
          {showLeadIntel && (
            <div className="text-[11px] text-muted-foreground space-y-1 pt-1">
              {conversation?.ai_lead_summary && (
                <p>
                  <strong className="text-foreground">Summary:</strong> {conversation.ai_lead_summary}
                </p>
              )}
              {conversation?.ai_diagnostic_data && (
                <p>
                  <strong className="text-foreground">Form:</strong>{" "}
                  {[
                    conversation.ai_diagnostic_data.businessName,
                    conversation.ai_diagnostic_data.businessModel,
                    conversation.ai_diagnostic_data.industry,
                    conversation.ai_diagnostic_data.tier
                      ? `Tier: ${conversation.ai_diagnostic_data.tier}`
                      : null,
                    conversation.ai_diagnostic_data.contactValue,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Submitted"}
                </p>
              )}
            </div>
          )}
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
            {messages.map((msg, idx) => {
              const isMe = isMessageFromMe(msg)
              const prevIsMe = idx > 0 ? isMessageFromMe(messages[idx - 1]) : null
              const nextIsMe = idx < messages.length - 1 ? isMessageFromMe(messages[idx + 1]) : null
              const sameAsPrev = prevIsMe === isMe
              const sameAsNext = nextIsMe === isMe
              const attachmentLabel = ATTACHMENT_LABELS[msg.content?.trim() || ""]

              return (
                <div
                  key={msg.id}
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
                    {attachmentLabel ? (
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
              )
            })}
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
  )
}
