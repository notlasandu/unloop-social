import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"

function getSessionUserId(request: NextRequest): string | null {
  try {
    const raw = request.cookies.get("insta_session")?.value
    if (!raw) return null
    const session = JSON.parse(raw) as { userId?: string }
    return session.userId || null
  } catch {
    return null
  }
}

export interface NotificationItem {
  id: string
  category: "attention" | "system"
  kind: "escalated" | "draft" | "error" | "quota"
  title: string
  description: string
  createdAt: string
  href: string
  platform?: string
}

export async function GET(request: NextRequest) {
  const sessionUserId = getSessionUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const supabase = await getSupabaseServerClient()
    const sinceIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()

    const [convRes, errRes, userRes] = await Promise.all([
      supabase
        .from("conversations")
        .select(
          "id, recipient_username, platform, last_message_snippet, last_message_at, ai_playbook_status, ai_escalation_reason, ai_draft_reply",
        )
        .eq("user_id", sessionUserId)
        .or("ai_playbook_status.eq.escalated,ai_draft_reply.not.is.null")
        .order("last_message_at", { ascending: false })
        .limit(25),
      supabase
        .from("webhook_events")
        .select("id, event_type, error_message, created_at")
        .eq("user_id", sessionUserId)
        .eq("status", "error")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("users")
        .select("ai_reply_mode, ai_tokens_used_today, ai_daily_token_limit, groq_api_key")
        .eq("id", sessionUserId)
        .maybeSingle(),
    ])

    const items: NotificationItem[] = []

    for (const c of convRes.data || []) {
      const isEscalated = c.ai_playbook_status === "escalated"
      const hasDraft = Boolean(c.ai_draft_reply)
      items.push({
        id: `conv_${c.id}`,
        category: "attention",
        kind: isEscalated ? "escalated" : "draft",
        title: `@${c.recipient_username}`,
        description: isEscalated
          ? c.ai_escalation_reason || c.last_message_snippet || "Needs your reply"
          : `Shadow AI draft ready: ${c.ai_draft_reply}`,
        createdAt: c.last_message_at,
        href: `/dashboard/inbox?conversationId=${c.id}`,
        platform: c.platform,
      })
    }

    const user = userRes.data
    if (user) {
      if (user.ai_reply_mode && user.ai_reply_mode !== "off" && !user.groq_api_key) {
        items.push({
          id: "sys_missing_key",
          category: "system",
          kind: "quota",
          title: "Gemini API key missing",
          description: "AI reply mode is enabled, but no API key is saved.",
          createdAt: new Date().toISOString(),
          href: "/dashboard/ai-assistant",
        })
      }
      const limit = Number(user.ai_daily_token_limit || 0)
      const used = Number(user.ai_tokens_used_today || 0)
      if (limit > 0 && used >= limit * 0.85) {
        const pct = Math.min(100, Math.round((used / limit) * 100))
        items.push({
          id: "sys_quota_warn",
          category: "system",
          kind: "quota",
          title: `Daily AI token usage at ${pct}%`,
          description: `${used.toLocaleString()} / ${limit.toLocaleString()} tokens used today.`,
          createdAt: new Date().toISOString(),
          href: "/dashboard/ai-assistant",
        })
      }
    }

    for (const err of errRes.data || []) {
      items.push({
        id: `err_${err.id}`,
        category: "system",
        kind: "error",
        title: `Failed ${err.event_type || "event"}`,
        description: err.error_message || "Check Diagnostics for error details.",
        createdAt: err.created_at,
        href: "/dashboard/diagnostics",
      })
    }

    const attentionCount = items.filter((i) => i.category === "attention").length
    const systemCount = items.filter((i) => i.category === "system").length

    return NextResponse.json({
      items,
      attentionCount,
      systemCount,
      totalCount: items.length,
    })
  } catch (error) {
    console.error("[Notifications] GET error:", error)
    return NextResponse.json({ error: "Failed to load notifications" }, { status: 500 })
  }
}
