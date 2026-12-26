"use client"

import { useEffect, useState, useRef } from "react"
import { Send, MoreVertical, Phone, Video, Zap, ChevronLeft, Bot, PauseCircle, PlayCircle, AlertTriangle, X } from "lucide-react"
import { SectionLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { readCache, writeCache } from "@/lib/client-cache"
import type { Conversation, Message } from "@/types/db"

interface ChatWindowProps {
    conversationId: string | null
    conversation?: Conversation | null
    recipientId?: string
    recipientName: string | null
    platform?: 'instagram' | 'facebook'
    userId: string
    onBack?: () => void
    onConversationPatch?: (patch: Partial<Conversation>) => void
}

export function ChatWindow({ conversationId, conversation, recipientId, recipientName, platform = 'instagram', userId, onBack, onConversationPatch }: ChatWindowProps) {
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
    const messagesContainerRef = useRef<HTMLDivElement>(null)

    const isAiPaused = Boolean(conversation?.ai_paused_until && new Date(conversation.ai_paused_until).getTime() > Date.now())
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
            }
        } catch {}
        setAiUpdating(false)
    }

    useEffect(() => {
        if (!conversationId) return
        const cacheKey = `inbox_msgs_${conversationId}`

        const fetchMessages = async () => {
            const cached = readCache<{ items: Message[]; hasMore: boolean; nextCursor: string | null }>(cacheKey, 20_000)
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

    const handleLoadOlder = async () => {
        if (!conversationId || !oldestCursor || loadingOlder) return
        setLoadingOlder(true)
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

    // Fetch automations for quick reply (reuse cached automations list if available)
    useEffect(() => {
        if (!userId) return
        const cached = readCache<any[]>(`automations_${userId}`, 60_000)
        if (cached.data) {
            setAutomations(cached.data)
            if (!cached.stale) return
        }
        fetch(`/api/automations?userId=${userId}`).then(res => res.json()).then(data => {
            if (Array.isArray(data)) {
                setAutomations(data)
                writeCache(`automations_${userId}`, data)
            }
        })
    }, [userId])

    useEffect(() => {
        if (messagesContainerRef.current) {
            messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight
        }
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
            sender_type: 'user',
            is_from_instagram: false,
            created_at: new Date().toISOString()
        }

        if (text === inputText) setInputText("")
        setMessages(prev => [...prev, optimisticMsg])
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
                })
            })

                if (!res.ok) {
                setMessages(prev => prev.filter(m => m.id !== tempId))
                if (text === inputText) setInputText(trimmed)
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
            setMessages(prev => prev.filter(m => m.id !== tempId))
            if (text === inputText) setInputText(trimmed)
        } finally {
            setSending(false)
        }
    }

    if (!conversationId) {
        return (
            <div className="flex-1 flex items-center justify-center flex-col gap-4 text-center bg-card h-full">
                <div className="w-16 h-16 rounded-full bg-muted border border-border flex items-center justify-center">
                    <Send className="w-6 h-6 text-muted-foreground" />
                </div>
                <div>
                    <h3 className="text-lg font-semibold text-foreground">Your conversations</h3>
                    <p className="text-muted-foreground text-sm max-w-xs mx-auto mt-2">
                        Select a conversation from the left to start chatting live with your audience.
                    </p>
                </div>
            </div>
        )
    }

    return (
        <div className="flex-1 flex flex-col h-full bg-card relative">
            {/* Header */}
            <div className="h-16 border-b border-border flex items-center justify-between px-4 md:px-6 bg-card shrink-0">
                <div className="flex items-center gap-3">
                    {onBack && (
                        <Button variant="ghost" size="icon" onClick={onBack} className="md:hidden -ml-2 text-muted-foreground">
                            <ChevronLeft className="w-6 h-6" />
                        </Button>
                    )}
                    <div className="w-8 h-8 rounded-full bg-muted border border-border shrink-0 flex items-center justify-center text-xs font-bold text-foreground">
                        {(recipientName || "U").slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-bold text-foreground text-sm truncate">{recipientName}</h3>
                        <div className="flex items-center gap-1.5 text-[10px]">
                            <span className={cn(
                                "px-1.5 py-0.2 rounded font-bold uppercase text-[8px] text-white",
                                platform === 'facebook' ? "bg-blue-600" : "bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600"
                            )}>
                                {platform === 'facebook' ? 'Messenger' : 'Instagram Direct'}
                            </span>
                            <span className="hidden md:flex items-center gap-1 text-success">
                                <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                                Active
                            </span>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-1.5">
                    {conversation && (
                        <button
                            type="button"
                            disabled={aiUpdating}
                            onClick={() => void handleAiAction(isAiPaused || isEscalated ? "resume" : "pause_24h")}
                            title={isEscalated ? conversation.ai_escalation_reason || "Escalated to you" : isAiPaused ? "Click to resume AI" : "Click to pause AI for 24h"}
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                                isEscalated
                                    ? "border-amber-500/40 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20"
                                    : isAiPaused
                                        ? "border-border bg-muted text-muted-foreground hover:text-foreground"
                                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
                            )}
                        >
                            {isEscalated ? (
                                <><AlertTriangle className="w-3 h-3" /><span>Needs You · Resume AI</span></>
                            ) : isAiPaused ? (
                                <><PauseCircle className="w-3 h-3" /><span>AI Paused · Resume</span></>
                            ) : (
                                <><PlayCircle className="w-3 h-3" /><span>AI Active · Pause</span></>
                            )}
                        </button>
                    )}
                    <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground hidden md:flex" aria-label="Call"><Phone className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground hidden md:flex" aria-label="Video"><Video className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" aria-label="More"><MoreVertical className="w-4 h-4" /></Button>
                </div>
            </div>

            {/* Messages Area */}
            <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4 md:space-y-6">
                {hasOlder && !loading && (
                    <div className="flex justify-center">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleLoadOlder}
                            disabled={loadingOlder}
                            className="text-xs text-muted-foreground"
                        >
                            {loadingOlder ? <Spinner size="sm" className="mr-1.5" /> : null}
                            Load older messages
                        </Button>
                    </div>
                )}
                {loading ? (
                    <SectionLoader className="py-10" />
                ) : (
                    messages.map((msg) => {
                        const isMe = msg.sender_type
                            ? msg.sender_type !== "contact"
                            : recipientId
                            ? msg.sender_id !== recipientId
                            : !msg.is_from_instagram
                        return (
                            <div key={msg.id} className={cn("flex w-full", isMe ? "justify-end" : "justify-start")}>
                                <div className={cn(
                                    "max-w-[85%] md:max-w-[70%] rounded-2xl px-4 py-3 text-sm break-words",
                                    isMe
                                        ? "bg-primary text-primary-foreground rounded-br-none"
                                        : "bg-muted text-foreground rounded-bl-none border border-border"
                                )}>
                                    {!isMe && msg.sender_username && (
                                        <div className="text-[11px] font-semibold mb-1 text-primary">
                                            {msg.sender_username}
                                        </div>
                                    )}
                                    <div className="whitespace-pre-wrap">{msg.content}</div>
                                    <div className={cn(
                                        "text-[10px] mt-1 opacity-70 flex items-center gap-1.5",
                                        isMe ? "text-primary-foreground/70 justify-end" : "text-muted-foreground"
                                    )}>
                                        {msg.sender_type === "bot" && (
                                            <span className="inline-flex items-center gap-0.5 rounded bg-black/20 px-1 py-0.2 text-[9px] font-semibold">
                                                <Bot className="w-2.5 h-2.5" /> AI/Rule
                                            </span>
                                        )}
                                        <span>{new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                    </div>
                                </div>
                            </div>
                        )
                    })
                )}
            </div>

            {/* Automation Popup */}
            {isAutomationOpen && (
                <div className="absolute bottom-20 left-4 right-4 md:left-auto md:right-4 md:w-80 bg-popover border border-border rounded-xl shadow-lg p-2 z-50">
                    <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Quick Responses</div>
                    <div className="max-h-60 overflow-y-auto space-y-1">
                        {automations.map(auto => (
                            <button
                                key={auto.id}
                                onClick={() => handleSendMessage(auto.response_content?.message || auto.name)}
                                className="w-full text-left px-3 py-2 rounded-lg hover:bg-accent text-sm text-popover-foreground transition-colors flex items-center gap-2"
                            >
                                <Zap className="w-3 h-3 text-accent-yellow-foreground dark:text-accent-yellow" />
                                <span className="truncate">{auto.name}</span>
                            </button>
                        ))}
                        {automations.length === 0 && (
                            <div className="px-3 py-4 text-center text-muted-foreground text-xs">No automations found.</div>
                        )}
                    </div>
                </div>
            )}

            {/* Shadow Mode AI Draft Review Bar */}
            {conversation?.ai_draft_reply && (
                <div className="mx-3 md:mx-4 mb-2 rounded-xl border border-purple-500/30 bg-purple-500/10 p-3 space-y-2 shrink-0">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-purple-400">
                        <span className="flex items-center gap-1.5"><Bot className="w-3.5 h-3.5" /> Shadow AI Draft</span>
                        <button type="button" onClick={() => void handleAiAction("dismiss_draft")} className="text-muted-foreground hover:text-foreground">
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    <p className="text-xs text-foreground whitespace-pre-wrap">{conversation.ai_draft_reply}</p>
                    <div className="flex items-center gap-2">
                        <Button size="sm" className="h-7 text-xs" onClick={() => void handleSendMessage(conversation.ai_draft_reply!)} disabled={sending}>
                            Send now
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setInputText(conversation.ai_draft_reply!); void handleAiAction("dismiss_draft") }}>
                            Edit
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={() => void handleAiAction("dismiss_draft")}>
                            Dismiss
                        </Button>
                    </div>
                </div>
            )}

            {/* Input Area */}
            <div className="p-3 md:p-4 border-t border-border bg-card shrink-0">
                <div className="flex items-center gap-2 bg-muted rounded-xl border border-border p-1.5 focus-within:border-accent-yellow focus-within:ring-2 focus-within:ring-accent-yellow/30 transition-all">
                    <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setIsAutomationOpen(!isAutomationOpen)}
                        aria-label="Toggle quick responses"
                        className={cn(
                            "h-9 w-9 hover:bg-accent text-muted-foreground hover:text-accent-yellow-foreground dark:hover:text-accent-yellow transition-colors shrink-0",
                            isAutomationOpen && "text-foreground bg-accent"
                        )}
                    >
                        <Zap className="w-5 h-5" />
                    </Button>
                    <input
                        className="flex-1 bg-muted px-3 py-2 text-sm text-foreground focus:outline-none placeholder:text-muted-foreground min-w-0"
                        placeholder="Type a message..."
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !sending) {
                                e.preventDefault()
                                handleSendMessage()
                            }
                        }}
                        disabled={sending}
                    />
                    <Button
                        onClick={() => handleSendMessage()}
                        disabled={sending || !inputText.trim()}
                        size="icon"
                        aria-label="Send message"
                        className="h-9 w-9 bg-primary text-primary-foreground hover:opacity-90 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                    >
                        {sending ? <Spinner size="sm" /> : <Send className="w-4 h-4" />}
                    </Button>
                </div>
            </div>
        </div>
    )
}
