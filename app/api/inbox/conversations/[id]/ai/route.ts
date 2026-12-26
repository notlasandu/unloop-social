import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"
import { generateEscalationDraft } from "@/lib/ai-escalation-drafter"
import { updateRollingLeadSummary } from "@/lib/ai-lead-summary"

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const body = await request.json().catch(() => ({}))
  const action = typeof body?.action === "string" ? body.action : "suggest_reply"
  const hint = typeof body?.hint === "string" ? body.hint.trim() : ""

  const supabase = getSupabaseAdmin()

  if (action === "summarize") {
    const [{ data: conv }, { data: user }, { data: recentMsgs }] = await Promise.all([
      supabase
        .from("conversations")
        .select("id, user_id, ai_lead_summary")
        .eq("id", id)
        .eq("user_id", sessionUserId)
        .maybeSingle(),
      supabase
        .from("users")
        .select("id, groq_api_key, ai_model, ai_fallback_model, ai_summary_model")
        .eq("id", sessionUserId)
        .maybeSingle(),
      supabase
        .from("messages")
        .select("sender_type, content")
        .eq("conversation_id", id)
        .order("created_at", { ascending: false })
        .limit(12),
    ])

    if (!conv || !user) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
    }

    const turns = (recentMsgs || [])
      .slice()
      .reverse()
      .filter((m: any) => typeof m.content === "string" && m.content.trim())
      .map((m: any) => ({
        role: (m.sender_type === "contact" ? "user" : "assistant") as "user" | "assistant",
        content: m.content.trim(),
      }))

    if (turns.length === 0) {
      return NextResponse.json({ error: "No messages to summarize yet" }, { status: 400 })
    }

    const res = await updateRollingLeadSummary({
      supabase,
      conversationId: conv.id,
      userId: Number(sessionUserId),
      apiKey: decryptApiKey(user.groq_api_key),
      summaryModel: user.ai_summary_model || user.ai_fallback_model || user.ai_model,
      fallbackModel: user.ai_fallback_model || user.ai_model,
      previousSummary: conv.ai_lead_summary,
      recentTurns: turns,
    })

    if (!res.summary) {
      return NextResponse.json({ error: res.error || "Could not generate lead summary" }, { status: 500 })
    }

    return NextResponse.json({ ok: true, summary: res.summary })
  }

  const [{ data: conv }, { data: user }, { data: lastContact }] = await Promise.all([
    supabase
      .from("conversations")
      .select("id, user_id, ai_lead_summary, ai_diagnostic_data, last_message_snippet")
      .eq("id", id)
      .eq("user_id", sessionUserId)
      .maybeSingle(),
    supabase
      .from("users")
      .select("id, username, groq_api_key, ai_model, ai_fallback_model, ai_escalation_draft_model, ai_embedding_model")
      .eq("id", sessionUserId)
      .maybeSingle(),
    supabase
      .from("messages")
      .select("content")
      .eq("conversation_id", id)
      .eq("sender_type", "contact")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  if (!conv || !user) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
  }

  const draft = await generateEscalationDraft({
    supabase,
    conversationId: conv.id,
    userId: Number(sessionUserId),
    apiKey: decryptApiKey(user.groq_api_key),
    draftModel: user.ai_escalation_draft_model || user.ai_model,
    fallbackModel: user.ai_fallback_model || user.ai_model,
    embeddingModel: user.ai_embedding_model,
    ownerName: user.username,
    leadSummary: conv.ai_lead_summary,
    diagnosticData: conv.ai_diagnostic_data,
    incomingMessage: lastContact?.content || conv.last_message_snippet || hint || "hello",
    hint,
    persistToConv: false,
  })

  if (!draft) {
    return NextResponse.json({ error: "Could not generate suggested reply" }, { status: 500 })
  }

  return NextResponse.json({ ok: true, draft })
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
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
