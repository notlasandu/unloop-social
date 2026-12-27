import crypto from "crypto"
import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { logServerError } from "@/lib/error-logger"

interface LeadIntakePayload {
  source: "funnel_lead" | "guide_lead" | "booking_confirmed"
  ref?: string | null
  igUsername?: string | null
  name?: string | null
  businessName?: string | null
  businessModel?: string | null
  industry?: string | null
  contactValue?: string | null
  email?: string | null
  whatsapp?: string | null
  score?: number | null
  tier?: string | null
  guideSlug?: string | null
  bookingStartTime?: string | null
  meetUrl?: string | null
  sessionId?: string | null
  answers?: Record<string, unknown> | null
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false
  const ba = Buffer.from(a, "utf8")
  const bb = Buffer.from(b, "utf8")
  if (ba.length !== bb.length) return false
  return crypto.timingSafeEqual(ba, bb)
}

function derivePotentialFromFunnel(payload: LeadIntakePayload): number | null {
  const tier = String(payload.tier || "").toLowerCase()
  const score = typeof payload.score === "number" ? payload.score : null
  if (tier.includes("high") || tier.includes("hot") || tier.includes("priority") || (score != null && score >= 75)) {
    return 4
  }
  if (tier.includes("warm") || tier.includes("qualified") || (score != null && score >= 45)) {
    return 3
  }
  if (score != null && score > 0) return 2
  return null
}

function deriveHeatFromSource(source: LeadIntakePayload["source"]): number {
  if (source === "booking_confirmed") return 5
  if (source === "funnel_lead") return 4
  return 3
}

function buildDiagnosticSummaryLine(payload: LeadIntakePayload): string {
  const parts: string[] = []
  if (payload.source === "booking_confirmed") {
    parts.push(`Booked 15m call (${payload.bookingStartTime || "confirmed"})`)
  } else if (payload.source === "funnel_lead") {
    parts.push(`Completed diagnostic form (${payload.tier || "submitted"}${payload.score != null ? `, score=${payload.score}` : ""})`)
  } else {
    parts.push(`Unlocked guide (${payload.guideSlug || "guide"})`)
  }
  if (payload.businessName) parts.push(`Business: ${payload.businessName}`)
  if (payload.businessModel) parts.push(`Model: ${payload.businessModel}`)
  if (payload.industry) parts.push(`Industry: ${payload.industry}`)
  if (payload.contactValue || payload.whatsapp || payload.email) {
    parts.push(`Contact: ${payload.whatsapp || payload.email || payload.contactValue}`)
  }
  return parts.join(" · ")
}

export async function POST(request: NextRequest) {
  try {
    const secret = request.headers.get("x-unloop-webhook-secret")?.trim() || ""
    const payload = (await request.json()) as LeadIntakePayload
    if (!payload?.source) {
      return NextResponse.json({ error: "source required" }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const envSecret = process.env.UNLOOP_LEAD_WEBHOOK_SECRET?.trim() || ""

    // 1. Resolve conversation via tracked link ref -> dm_link_executions, or fallback igUsername
    let userId: number | null = null
    let conv: any = null

    if (payload.ref?.trim()) {
      const { data: linkExec } = await supabase
        .from("dm_link_executions")
        .select("id, user_id, recipient_id, platform")
        .eq("id", payload.ref.trim())
        .maybeSingle()

      if (linkExec?.user_id && linkExec?.recipient_id) {
        userId = Number(linkExec.user_id)
        const { data: foundConv } = await supabase
          .from("conversations")
          .select("id, user_id, ai_potential_score, ai_heat_score, ai_lead_summary, ai_diagnostic_data")
          .eq("user_id", userId)
          .eq("recipient_id", linkExec.recipient_id)
          .eq("platform", linkExec.platform || "instagram")
          .maybeSingle()
        conv = foundConv
      }
    }

    if (!conv && payload.igUsername?.trim()) {
      const cleanHandle = payload.igUsername.trim().replace(/^@/, "")
      const { data: foundConv } = await supabase
        .from("conversations")
        .select("id, user_id, ai_potential_score, ai_heat_score, ai_lead_summary, ai_diagnostic_data")
        .ilike("recipient_username", cleanHandle)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (foundConv) {
        conv = foundConv
        userId = Number(foundConv.user_id)
      }
    }

    // 2. Authenticate against matched user's ai_intake_webhook_secret or env fallback
    if (userId) {
      const { data: userRow } = await supabase
        .from("users")
        .select("ai_intake_webhook_secret")
        .eq("id", userId)
        .maybeSingle()
      const expected = userRow?.ai_intake_webhook_secret?.trim() || envSecret
      if (!expected || (!safeEqual(secret, expected) && !(envSecret && safeEqual(secret, envSecret)))) {
        await supabase.from("webhook_events").insert({
          event_type: "diagnostic_lead_auth_error",
          user_id: userId,
          data: { source: payload.source, ref: payload.ref || null, igUsername: payload.igUsername || null, reason: "secret_mismatch_for_user" },
        })
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      }
    } else {
      if (!envSecret || !safeEqual(secret, envSecret)) {
        const { data: secretOwner } = await supabase
          .from("users")
          .select("id, ai_intake_webhook_secret")
          .not("ai_intake_webhook_secret", "is", null)
          .limit(20)
        const matchedOwner = (secretOwner || []).find((u: any) => safeEqual(secret, String(u.ai_intake_webhook_secret || "").trim()))
        if (!matchedOwner) {
          await supabase.from("webhook_events").insert({
            event_type: "diagnostic_lead_auth_error",
            user_id: null,
            data: { source: payload.source, ref: payload.ref || null, igUsername: payload.igUsername || null, reason: "secret_mismatch_no_owner" },
          })
          return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        userId = Number(matchedOwner.id)
      }
    }

    if (!conv) {
      await supabase.from("webhook_events").insert({
        event_type: "diagnostic_lead_unmatched",
        user_id: userId,
        data: { source: payload.source, ref: payload.ref || null, igUsername: payload.igUsername || null },
      })
      return NextResponse.json({ ok: true, matched: false })
    }

    const prevDiag = (conv.ai_diagnostic_data && typeof conv.ai_diagnostic_data === "object")
      ? conv.ai_diagnostic_data
      : {}

    const nextDiag = {
      ...prevDiag,
      source: payload.source,
      name: payload.name || prevDiag.name || null,
      businessName: payload.businessName || prevDiag.businessName || null,
      businessModel: payload.businessModel || prevDiag.businessModel || null,
      industry: payload.industry || prevDiag.industry || null,
      contactValue: payload.contactValue || payload.whatsapp || payload.email || prevDiag.contactValue || null,
      score: payload.score ?? prevDiag.score ?? null,
      tier: payload.tier || prevDiag.tier || null,
      guideSlug: payload.guideSlug || prevDiag.guideSlug || null,
      bookingStartTime: payload.bookingStartTime || prevDiag.bookingStartTime || null,
      meetUrl: payload.meetUrl || prevDiag.meetUrl || null,
      sessionId: payload.sessionId || prevDiag.sessionId || null,
      answers: payload.answers || prevDiag.answers || null,
      syncedAt: new Date().toISOString(),
    }

    const summaryLine = buildDiagnosticSummaryLine(payload)
    const nextSummary = conv.ai_lead_summary?.trim()
      ? `${conv.ai_lead_summary.trim()} | ${summaryLine}`.slice(0, 480)
      : summaryLine.slice(0, 480)

    const derivedHeat = deriveHeatFromSource(payload.source)
    const derivedPotential = derivePotentialFromFunnel(payload)
    const nextHeat = Math.max(conv.ai_heat_score ?? 0, derivedHeat)
    const nextPotential = derivedPotential != null
      ? Math.max(conv.ai_potential_score ?? 0, derivedPotential)
      : conv.ai_potential_score

    await Promise.all([
      supabase
        .from("conversations")
        .update({
          ai_diagnostic_data: nextDiag,
          ai_lead_summary: nextSummary,
          ai_heat_score: nextHeat,
          ai_potential_score: nextPotential,
          updated_at: new Date().toISOString(),
        })
        .eq("id", conv.id),
      supabase.from("webhook_events").insert({
        event_type: "diagnostic_lead_synced",
        user_id: userId,
        data: {
          conversationId: conv.id,
          source: payload.source,
          ref: payload.ref || null,
          potentialScore: nextPotential,
          heatScore: nextHeat,
        },
      }),
    ])

    return NextResponse.json({ ok: true, matched: true, conversationId: conv.id })
  } catch (err: any) {
    await logServerError({
      eventType: "diagnostic_lead_error",
      scope: "webhooks/lead-intake",
      error: err,
    })
    return NextResponse.json({ error: err?.message || "Lead intake failed" }, { status: 500 })
  }
}
