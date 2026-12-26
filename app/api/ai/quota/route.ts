import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { computeEffectiveTalkativeness, getPacificDateString } from "@/lib/ai-playbooks"

export async function GET(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const userId = request.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = getSupabaseAdmin()
  const todayPt = getPacificDateString()
  // Midnight PT is 08:00 UTC (PST) or 07:00 UTC (PDT); 07:00 UTC safely covers both
  const todayWindowStart = `${todayPt}T07:00:00Z`

  const [{ data: user }, { data: events }] = await Promise.all([
    supabase
      .from("users")
      .select(
        "ai_model, ai_talkativeness, ai_auto_throttle, ai_daily_token_budget, ai_daily_request_budget, ai_tokens_used_today, ai_requests_used_today, ai_tokens_reset_date, ai_quota_exhausted_until",
      )
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("webhook_events")
      .select("event_type")
      .eq("user_id", userId)
      .gte("processed_at", todayWindowStart)
      .in("event_type", [
        "ai_reply_sent",
        "ai_decision_ignored",
        "ai_decision_escalated",
        "ai_reply_failed",
        "ai_lead_summary_error",
      ])
      .limit(1000),
  ])

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 })
  }

  const quota = computeEffectiveTalkativeness({
    manualLevel: user.ai_talkativeness ?? 2,
    autoThrottle: user.ai_auto_throttle ?? true,
    tokensUsedToday: user.ai_tokens_used_today ?? 0,
    requestsUsedToday: user.ai_requests_used_today ?? 0,
    dailyTokenBudget: user.ai_daily_token_budget ?? 1000000,
    dailyRequestBudget: user.ai_daily_request_budget ?? 500,
    resetDate: user.ai_tokens_reset_date,
    quotaExhaustedUntil: user.ai_quota_exhausted_until,
  })

  const breakdown = {
    repliesSent: 0,
    decisionIgnored: 0,
    decisionEscalated: 0,
    replyFailed: 0,
    summaryErrors: 0,
  }
  for (const ev of events || []) {
    if (ev.event_type === "ai_reply_sent") breakdown.repliesSent++
    else if (ev.event_type === "ai_decision_ignored") breakdown.decisionIgnored++
    else if (ev.event_type === "ai_decision_escalated") breakdown.decisionEscalated++
    else if (ev.event_type === "ai_reply_failed") breakdown.replyFailed++
    else if (ev.event_type === "ai_lead_summary_error") breakdown.summaryErrors++
  }

  return NextResponse.json({
    model: user.ai_model || "gemini-3.5-flash-lite",
    dailyTokenBudget: user.ai_daily_token_budget ?? 1000000,
    dailyRequestBudget: user.ai_daily_request_budget ?? 500,
    resetDate: user.ai_tokens_reset_date || todayPt,
    quotaExhaustedUntil: user.ai_quota_exhausted_until,
    quota,
    breakdown,
  })
}
