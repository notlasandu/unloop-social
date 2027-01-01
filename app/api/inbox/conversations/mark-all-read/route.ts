import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

export async function POST(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const clearAttention = body?.clearAttention === true
    const nowIso = new Date().toISOString()

    const supabase = getSupabaseAdmin()

    await supabase
      .from("conversations")
      .update({ unread_count: 0, updated_at: nowIso })
      .eq("user_id", sessionUserId)
      .gt("unread_count", 0)

    if (clearAttention) {
      await Promise.all([
        supabase
          .from("conversations")
          .update({
            ai_playbook_status: "idle",
            ai_escalation_reason: null,
            ai_draft_reply: null,
            updated_at: nowIso,
          })
          .eq("user_id", sessionUserId)
          .eq("ai_playbook_status", "escalated"),
        supabase
          .from("conversations")
          .update({
            ai_draft_reply: null,
            updated_at: nowIso,
          })
          .eq("user_id", sessionUserId)
          .not("ai_draft_reply", "is", null),
      ])
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[Inbox] Mark all read error:", err)
    return NextResponse.json({ error: "Failed to mark all as read" }, { status: 500 })
  }
}
