import crypto from "crypto"
import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { computeEffectiveTalkativeness } from "@/lib/ai-playbooks"
import { normalizeScoringConfig } from "@/lib/ai-scoring-config"
import { encryptApiKey } from "@/lib/secret-crypto"
import { invalidateWebhookCache } from "@/lib/webhook-cache"

export async function GET(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const userId = request.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = await getSupabaseServerClient()
  const { data, error } = await supabase
    .from("users")
    .select(
      "groq_auto_reply_enabled, groq_api_key, ai_base_url, ai_model, ai_decision_model, ai_fallback_model, ai_shadow_model, ai_summary_model, ai_tone_gate_model, ai_embedding_model, ai_curation_model, ai_escalation_draft_model, ai_transcribe_model, ai_scoring_config, ai_intake_webhook_secret, ai_mode, ai_voice_notes, ai_cold_dm_enabled, ai_delay_min_sec, ai_delay_max_sec, ai_talkativeness, ai_auto_throttle, ai_daily_token_budget, ai_daily_request_budget, ai_tokens_used_today, ai_requests_used_today, ai_quota_exhausted_until, ai_tokens_reset_date, ai_business_whatsapp, ai_business_email, ai_diagnostic_url",
    )
    .eq("id", userId)
    .single()

  if (error || !data) {
    return NextResponse.json({
      enabled: false,
      ai_mode: "off",
      has_api_key: false,
      ai_model: "gemini-3.5-flash-lite",
      ai_decision_model: "",
      ai_fallback_model: "",
      ai_shadow_model: "",
      ai_summary_model: "",
      ai_tone_gate_model: "",
      ai_embedding_model: "",
      ai_curation_model: "",
      ai_escalation_draft_model: "",
      ai_transcribe_model: "",
      ai_scoring_config: normalizeScoringConfig(null),
      ai_intake_webhook_secret: "",
      ai_voice_notes: "",
      ai_cold_dm_enabled: true,
      ai_delay_min_sec: 15,
      ai_delay_max_sec: 25,
      ai_talkativeness: 2,
      ai_auto_throttle: true,
      ai_daily_token_budget: 250000,
      ai_daily_request_budget: 500,
      quota: computeEffectiveTalkativeness({
        manualLevel: 2,
        autoThrottle: true,
        tokensUsedToday: 0,
        requestsUsedToday: 0,
        dailyTokenBudget: 250000,
        dailyRequestBudget: 500,
        resetDate: null,
        quotaExhaustedUntil: null,
      }),
    })
  }

  const aiMode =
    data.ai_mode && data.ai_mode !== "off"
      ? data.ai_mode
      : data.groq_auto_reply_enabled
        ? "live"
        : "off"

  const quota = computeEffectiveTalkativeness({
    manualLevel: data.ai_talkativeness ?? 2,
    autoThrottle: data.ai_auto_throttle ?? true,
    tokensUsedToday: data.ai_tokens_used_today ?? 0,
    requestsUsedToday: data.ai_requests_used_today ?? 0,
    dailyTokenBudget: data.ai_daily_token_budget ?? 250000,
    dailyRequestBudget: data.ai_daily_request_budget ?? 500,
    resetDate: data.ai_tokens_reset_date,
    quotaExhaustedUntil: data.ai_quota_exhausted_until,
  })

  let intakeSecret = data.ai_intake_webhook_secret || ""
  if (!intakeSecret) {
    intakeSecret = crypto.randomBytes(24).toString("hex")
    await supabase.from("users").update({ ai_intake_webhook_secret: intakeSecret }).eq("id", userId)
  }

  return NextResponse.json({
    enabled: aiMode !== "off",
    ai_mode: aiMode,
    has_api_key: Boolean(data.groq_api_key),
    ai_base_url: data.ai_base_url ?? "",
    ai_model: data.ai_model || "gemini-3.5-flash-lite",
    ai_decision_model: data.ai_decision_model ?? "",
    ai_fallback_model: data.ai_fallback_model ?? "",
    ai_shadow_model: data.ai_shadow_model ?? "",
    ai_summary_model: data.ai_summary_model ?? "",
    ai_tone_gate_model: data.ai_tone_gate_model ?? "",
    ai_embedding_model: data.ai_embedding_model ?? "",
    ai_curation_model: data.ai_curation_model ?? "",
    ai_escalation_draft_model: data.ai_escalation_draft_model ?? "",
    ai_transcribe_model: data.ai_transcribe_model ?? "",
    ai_scoring_config: normalizeScoringConfig(data.ai_scoring_config),
    ai_intake_webhook_secret: intakeSecret,
    ai_voice_notes: data.ai_voice_notes ?? "",
    ai_cold_dm_enabled: data.ai_cold_dm_enabled ?? true,
    ai_delay_min_sec: data.ai_delay_min_sec ?? 15,
    ai_delay_max_sec: data.ai_delay_max_sec ?? 25,
    ai_talkativeness: data.ai_talkativeness ?? 2,
    ai_auto_throttle: data.ai_auto_throttle ?? true,
    ai_daily_token_budget: data.ai_daily_token_budget ?? 250000,
    ai_daily_request_budget: data.ai_daily_request_budget ?? 500,
    ai_business_whatsapp: data.ai_business_whatsapp ?? "",
    ai_business_email: data.ai_business_email ?? "",
    ai_diagnostic_url: data.ai_diagnostic_url ?? "",
    quota,
  })
}

export async function PUT(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const body = await request.json()
  const { userId } = body
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const update: Record<string, unknown> = {}
  if (typeof body.ai_mode === "string" && ["off", "shadow", "live"].includes(body.ai_mode)) {
    update.ai_mode = body.ai_mode
    update.groq_auto_reply_enabled = body.ai_mode !== "off"
  } else if (typeof body.enabled === "boolean") {
    update.groq_auto_reply_enabled = body.enabled
    update.ai_mode = body.enabled ? "live" : "off"
  }

  if (typeof body.groq_api_key === "string") {
    const rawKey = body.groq_api_key.trim()
    update.groq_api_key = rawKey ? encryptApiKey(rawKey) : null
  }
  if (typeof body.ai_base_url === "string") update.ai_base_url = body.ai_base_url.trim() || null
  if (typeof body.ai_model === "string") update.ai_model = body.ai_model.trim() || "gemini-3.5-flash-lite"
  if (typeof body.ai_decision_model === "string") update.ai_decision_model = body.ai_decision_model.trim() || null
  if (typeof body.ai_fallback_model === "string") update.ai_fallback_model = body.ai_fallback_model.trim() || null
  if (typeof body.ai_shadow_model === "string") update.ai_shadow_model = body.ai_shadow_model.trim() || null
  if (typeof body.ai_summary_model === "string") update.ai_summary_model = body.ai_summary_model.trim() || null
  if (typeof body.ai_tone_gate_model === "string") update.ai_tone_gate_model = body.ai_tone_gate_model.trim() || null
  if (typeof body.ai_embedding_model === "string") update.ai_embedding_model = body.ai_embedding_model.trim() || null
  if (typeof body.ai_curation_model === "string") update.ai_curation_model = body.ai_curation_model.trim() || null
  if (typeof body.ai_escalation_draft_model === "string") update.ai_escalation_draft_model = body.ai_escalation_draft_model.trim() || null
  if (typeof body.ai_transcribe_model === "string") update.ai_transcribe_model = body.ai_transcribe_model.trim() || null
  if (body.ai_scoring_config && typeof body.ai_scoring_config === "object") {
    update.ai_scoring_config = normalizeScoringConfig(body.ai_scoring_config)
  }
  let rotatedSecret: string | undefined
  if (body.rotate_intake_secret === true) {
    rotatedSecret = crypto.randomBytes(24).toString("hex")
    update.ai_intake_webhook_secret = rotatedSecret
  }
  if (typeof body.ai_voice_notes === "string") update.ai_voice_notes = body.ai_voice_notes
  if (typeof body.ai_cold_dm_enabled === "boolean") update.ai_cold_dm_enabled = body.ai_cold_dm_enabled
  if (typeof body.ai_delay_min_sec === "number") update.ai_delay_min_sec = Math.max(5, Math.min(60, Math.round(body.ai_delay_min_sec)))
  if (typeof body.ai_delay_max_sec === "number") update.ai_delay_max_sec = Math.max(5, Math.min(90, Math.round(body.ai_delay_max_sec)))
  if (typeof body.ai_talkativeness === "number") update.ai_talkativeness = Math.min(3, Math.max(1, Math.round(body.ai_talkativeness)))
  if (typeof body.ai_auto_throttle === "boolean") update.ai_auto_throttle = body.ai_auto_throttle
  if (typeof body.ai_daily_token_budget === "number") update.ai_daily_token_budget = Math.max(5000, Math.round(body.ai_daily_token_budget))
  if (typeof body.ai_daily_request_budget === "number") update.ai_daily_request_budget = Math.max(10, Math.round(body.ai_daily_request_budget))
  if (typeof body.ai_business_whatsapp === "string") update.ai_business_whatsapp = body.ai_business_whatsapp.trim() || null
  if (typeof body.ai_business_email === "string") update.ai_business_email = body.ai_business_email.trim() || null
  if (typeof body.ai_diagnostic_url === "string") update.ai_diagnostic_url = body.ai_diagnostic_url.trim() || null
  if (body.reset_quota_exhausted === true) update.ai_quota_exhausted_until = null

  const supabase = await getSupabaseServerClient()
  const { error } = await supabase.from("users").update(update).eq("id", userId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  invalidateWebhookCache(userId)
  return NextResponse.json({ ok: true, ...(rotatedSecret ? { ai_intake_webhook_secret: rotatedSecret } : {}) })
}
