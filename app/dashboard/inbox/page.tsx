"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { useVisualViewport } from "@/hooks/use-visual-viewport"
import { ConversationList } from "@/components/inbox/ConversationList"
import { ChatWindow } from "@/components/inbox/ChatWindow"
import { PageLoader, SectionLoader } from "@/components/ui/unloop-loader"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { cn } from "@/lib/utils"
import type { AiAgentTrace, Conversation, Message } from "@/types/db"

const CommentsView = dynamic(
  () => import("@/components/inbox/CommentsView").then((mod) => mod.CommentsView),
  { ssr: false, loading: () => <SectionLoader className="flex-1" /> },
)

export default function InboxPage() {
  const { userId, isLoading } = useInstagramSession()
  const [activeTab, setActiveTab] = useState<"dm" | "comments">("dm")
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null)
  const [liveMessage, setLiveMessage] = useState<Message | null>(null)
  const [liveConversation, setLiveConversation] = useState<Conversation | null>(null)
  const [liveTrace, setLiveTrace] = useState<AiAgentTrace | null>(null)
  const mobileViewport = useVisualViewport(activeTab === "dm" && Boolean(selectedConv))

  // Real-time WebSocket subscription scoped strictly to /dashboard/inbox (DM tab)
  useEffect(() => {
    if (!userId || activeTab !== "dm") return

    const supabase = getSupabaseBrowserClient()
    const channel = supabase
      .channel(`inbox-live-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const msg = payload.new as Message
          if (msg?.id) setLiveMessage(msg)
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversations",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const conv = payload.new as Conversation
            if (conv?.id) {
              setLiveConversation(conv)
              setSelectedConv((prev) => (prev && prev.id === conv.id ? { ...prev, ...conv } : prev))
            }
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "ai_agent_traces",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const trace = payload.new as AiAgentTrace
            if (trace?.id) setLiveTrace(trace)
          }
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [userId, activeTab])

  useEffect(() => {
    if (!userId || typeof window === "undefined") return
    const targetId = new URLSearchParams(window.location.search).get("conversationId")
    if (!targetId) return

    setActiveTab("dm")
    fetch(`/api/inbox/conversations?userId=${encodeURIComponent(userId)}&limit=100`)
      .then((res) => res.json())
      .then((data) => {
        const list: Conversation[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : []
        const match = list.find((c) => c.id === targetId)
        if (match) setSelectedConv(match)
      })
      .catch(() => {})
  }, [userId])

  if (isLoading) {
    return <PageLoader />
  }

  if (!userId) {
    return null
  }

  const handleSelectConversation = (conv: Conversation) => {
    setSelectedConv({ ...conv, unread_count: 0 })
    if ((conv.unread_count || 0) > 0) {
      void fetch(`/api/inbox/conversations/${conv.id}/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearAttention: false }),
      }).catch(() => {})
    }
  }

  return (
    <div className="h-[calc(100dvh-4rem)] md:h-dvh w-full m-0 border-0 rounded-none overflow-hidden bg-background flex">
      {activeTab === "dm" ? (
        <>
          {/* Left Sidebar: Conversation List */}
          <div
            className={cn(
              "w-full md:w-[350px] lg:w-[360px] shrink-0 md:border-r md:border-border bg-background h-full flex flex-col min-w-0",
              selectedConv ? "hidden md:flex" : "flex"
            )}
          >
            <ConversationList
              userId={userId}
              selectedId={selectedConv?.id || null}
              onSelect={handleSelectConversation}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              liveConversation={liveConversation}
            />
          </div>

          {/* Right Main: Chat Window (full-screen overlay on mobile when open) */}
          <div
            style={
              selectedConv && mobileViewport
                ? { height: `${mobileViewport.height}px`, top: `${mobileViewport.offsetTop}px` }
                : undefined
            }
            className={cn(
              "bg-background flex flex-col min-w-0",
              selectedConv
                ? "fixed inset-x-0 top-0 bottom-0 z-50 h-dvh w-full md:static md:inset-auto md:z-auto md:h-full md:flex-1 flex"
                : "hidden md:flex md:flex-1 md:h-full"
            )}
          >
            <ChatWindow
              conversationId={selectedConv?.id || null}
              conversation={selectedConv}
              recipientName={selectedConv?.recipient_username || null}
              recipientId={selectedConv?.recipient_id?.toString()}
              platform={selectedConv?.platform}
              userId={userId}
              liveMessage={liveMessage}
              liveTrace={liveTrace}
              onBack={() => setSelectedConv(null)}
              onConversationPatch={(patch) =>
                setSelectedConv((prev) => (prev ? { ...prev, ...patch } : prev))
              }
            />
          </div>
        </>
      ) : (
        <CommentsView userId={userId} activeTab={activeTab} onTabChange={setActiveTab} />
      )}
    </div>
  )
}
