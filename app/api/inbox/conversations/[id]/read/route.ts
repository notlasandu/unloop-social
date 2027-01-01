import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { id } = await context.params
    const body = await request.json().catch(() => ({}))
    const clearAttention = body?.clearAttention === true

    const supabase = getSupabaseAdmin()
    const { data: existing } = await supabase
      .from("conversations")
      .select("id, ai_playbook_status")
      .eq("id", id)
      .eq("user_id", sessionUserId)
      .maybeSingle()

    if (!existing) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
    }

    const updates: Record<string, any> = {
      unread_count: 0,
      updated_at: new Date().toISOString(),
    }

    if (clearAttention) {
      if (existing.ai_playbook_status === "escalated") {
        updates.ai_playbook_status = "idle"
      }
      updates.ai_escalation_reason = null
      updates.ai_draft_reply = null
    }

    const { data: updated, error } = await supabase
      .from("conversations")
      .update(updates)
      .eq("id", id)
      .eq("user_id", sessionUserId)
      .select("id, unread_count, ai_playbook_status, ai_escalation_reason, ai_draft_reply")
      .single()

    if (error) throw error
    return NextResponse.json({ ok: true, conversation: updated })
  } catch (err) {
    console.error("[Inbox] Mark read error:", err)
    return NextResponse.json({ error: "Failed to mark conversation as read" }, { status: 500 })
  }
}
