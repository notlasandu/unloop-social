import { type NextRequest, NextResponse } from "next/server"
import { processDelayedAiDm } from "@/lib/ai-dm-processor"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { verifyQstashRequest, type DelayedAiDmPayload } from "@/lib/qstash"

export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  const valid = await verifyQstashRequest(request, rawBody)
  if (!valid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const payload = JSON.parse(rawBody) as DelayedAiDmPayload
    if (!payload?.conversationId || !payload?.userId || !payload?.triggerMid) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
    }

    const result = await processDelayedAiDm(payload)
    if (result.status !== "sent" && result.status !== "shadow_draft") {
      console.warn(`[process-dm] ${result.status}: ${result.detail} (conv=${payload.conversationId})`)
      const supabase = getSupabaseAdmin()
      await supabase.from("webhook_events").insert({
        event_type: result.status === "send_failed" ? "ai_dm_send_failed" : "ai_dm_aborted",
        user_id: payload.userId,
        data: {
          conversationId: payload.conversationId,
          triggerMid: payload.triggerMid,
          status: result.status,
          detail: result.detail || null,
        },
      })
    }
    if (result.status === "rate_limited") {
      return NextResponse.json(result, { status: 429 })
    }
    return NextResponse.json(result)
  } catch (err: any) {
    console.error("[process-dm] Error:", err)
    try {
      const supabase = getSupabaseAdmin()
      await supabase.from("webhook_events").insert({
        event_type: "ai_dm_exception",
        data: { error: String(err?.message || err || "").slice(0, 300) },
      })
    } catch {}
    return NextResponse.json({ error: "Failed to process AI DM" }, { status: 500 })
  }
}
