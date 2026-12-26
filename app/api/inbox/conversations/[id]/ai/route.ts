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

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sessionUserId = getSessionUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const body = await request.json()
  const action = body?.action as string

  const supabase = await getSupabaseServerClient()
  const nowIso = new Date().toISOString()
  let update: Record<string, unknown> = { updated_at: nowIso }

  if (action === "pause_24h") {
    update.ai_paused_until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    update.ai_draft_reply = null
  } else if (action === "pause_forever") {
    update.ai_paused_until = "2099-01-01T00:00:00Z"
    update.ai_draft_reply = null
  } else if (action === "resume") {
    update.ai_paused_until = null
    update.ai_escalation_reason = null
    update.ai_playbook_status = body?.playbookStatus === "active" ? "active" : "idle"
  } else if (action === "dismiss_draft") {
    update.ai_draft_reply = null
  } else if (action === "clear_escalation") {
    update.ai_escalation_reason = null
    update.ai_playbook_status = "idle"
  } else {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 })
  }

  const { data, error } = await supabase
    .from("conversations")
    .update(update)
    .eq("id", id)
    .eq("user_id", sessionUserId)
    .select("id, ai_playbook_status, ai_paused_until, ai_escalation_reason, ai_draft_reply")
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, conversation: data })
}
