import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

export interface NotificationItem {
  id: string
  conversationId?: string
  category: "attention" | "system"
  kind: "escalated" | "draft" | "error" | "quota"
  title: string
  description: string
  createdAt: string
  href: string
  platform?: string
}

const ALERT_EVENT_TYPES = [
  "ai_dm_send_failed",
  "ai_dm_aborted",
  "ai_dm_exception",
  "ai_reply_failed",
  "ai_quota_exhausted",
  "ai_decision_ignored",
  "webhook_message_save_error",
  "automation_send_failed",
]

function formatAlertEvent(ev: any): { title: string; description: string; kind: "error" | "quota"; href: string } {
  const data = ev?.data || {}
  const convHref = data.conversationId ? `/dashboard/inbox?conversationId=${data.conversationId}` : "/dashboard/diagnostics"

  switch (ev.event_type) {
    case "ai_quota_exhausted":
      return {
        title: "AI Quota Exhausted",
        description: data.reason || "Daily Gemini quota reached; AI paused until reset.",
        kind: "quota",
        href: "/dashboard/ai-assistant",
      }
    case "ai_dm_send_failed":
      return {
        title: "AI DM Send Failed",
        description: data.detail || "Meta API rejected the outgoing AI reply.",
        kind: "error",
        href: convHref,
      }
    case "ai_dm_aborted":
      return {
        title: "AI DM Aborted",
        description: data.detail || "AI reply aborted before sending.",
        kind: "error",
        href: convHref,
      }
    case "ai_dm_exception":
      return {
        title: "Server Error in AI DM",
        description: data.error || "Unhandled exception while processing AI DM.",
        kind: "error",
        href: "/dashboard/diagnostics",
      }
    case "ai_reply_failed":
      return {
        title: "AI Reply Generation Failed",
        description: data.reason || "Model returned no reply.",
        kind: "error",
        href: convHref,
      }
    case "ai_decision_ignored":
      return {
        title: "AI Decided Not to Reply",
        description: data.preview ? `Ignored: "${data.preview}"` : "Decision router marked DM as ignore.",
        kind: "quota",
        href: convHref,
      }
    case "webhook_message_save_error":
      return {
        title: "Webhook Save Error",
        description: data.message || "Failed to persist incoming DM.",
        kind: "error",
        href: "/dashboard/diagnostics",
      }
    case "automation_send_failed":
      return {
        title: "Automation Reply Failed",
        description: data.error || "Failed to deliver automation DM.",
        kind: "error",
        href: "/dashboard/diagnostics",
      }
    default:
      return {
        title: `Failed ${ev.event_type || "event"}`,
        description: data.error || data.detail || data.message || "Check Diagnostics for details.",
        kind: "error",
        href: "/dashboard/diagnostics",
      }
  }
}

export async function GET(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const supabase = getSupabaseAdmin()
    const sinceIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()

    const [convRes, userRes, clearedRes] = await Promise.all([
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
        .from("users")
        .select("ai_mode, ai_tokens_used_today, ai_daily_token_budget, groq_api_key")
        .eq("id", sessionUserId)
        .maybeSingle(),
      supabase
        .from("webhook_events")
        .select("processed_at")
        .eq("user_id", sessionUserId)
        .eq("event_type", "notifications_cleared")
        .gte("processed_at", sinceIso)
        .order("processed_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    const user = userRes.data
    const clearedAt = clearedRes.data?.processed_at || null
    const eventsAfterIso =
      clearedAt && new Date(clearedAt).getTime() > new Date(sinceIso).getTime()
        ? clearedAt
        : sinceIso

    const { data: errRows } = await supabase
      .from("webhook_events")
      .select("id, event_type, data, processed_at")
      .eq("user_id", sessionUserId)
      .in("event_type", ALERT_EVENT_TYPES)
      .gte("processed_at", eventsAfterIso)
      .order("processed_at", { ascending: false })
      .limit(20)

    const items: NotificationItem[] = []

    for (const c of convRes.data || []) {
      const isEscalated = c.ai_playbook_status === "escalated"
      items.push({
        id: `conv_${c.id}`,
        conversationId: c.id,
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

    const clearedRecently = Boolean(clearedAt && Date.now() - new Date(clearedAt).getTime() < 24 * 60 * 60 * 1000)

    if (user && !clearedRecently) {
      if (user.ai_mode && user.ai_mode !== "off" && !user.groq_api_key) {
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
      const limit = Number(user.ai_daily_token_budget || 0)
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

    for (const ev of errRows || []) {
      const formatted = formatAlertEvent(ev)
      items.push({
        id: `err_${ev.id}`,
        category: "system",
        kind: formatted.kind,
        title: formatted.title,
        description: formatted.description,
        createdAt: ev.processed_at,
        href: formatted.href,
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

export async function POST(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const action = body?.action
    const supabase = getSupabaseAdmin()

    if (action === "clear_system") {
      const nowIso = new Date().toISOString()
      const { error } = await supabase.from("webhook_events").insert({
        event_type: "notifications_cleared",
        user_id: sessionUserId,
        data: { cleared_at: nowIso },
        processed_at: nowIso,
      })
      if (error) {
        console.error("[Notifications] Failed to record clear_system:", error)
        return NextResponse.json({ error: "Failed to clear notifications" }, { status: 500 })
      }
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (error) {
    console.error("[Notifications] POST error:", error)
    return NextResponse.json({ error: "Failed to update notifications" }, { status: 500 })
  }
}
