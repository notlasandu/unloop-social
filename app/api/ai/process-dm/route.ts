import { type NextRequest, NextResponse } from "next/server"
import { Receiver } from "@upstash/qstash"
import { processDelayedAiDm } from "@/lib/ai-dm-processor"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import type { DelayedAiDmPayload } from "@/lib/qstash"

async function verifyRequest(request: NextRequest, rawBody: string): Promise<boolean> {
  const sig = request.headers.get("upstash-signature")
  const currentKey = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim()
  const nextKey = process.env.QSTASH_NEXT_SIGNING_KEY?.trim()

  if (sig && currentKey) {
    const receiver = new Receiver({
      currentSigningKey: currentKey,
      nextSigningKey: nextKey || currentKey,
    })
    try {
      return await receiver.verify({ signature: sig, body: rawBody })
    } catch {
      return false
    }
  }

  // Allow local-dev fallback when QStash keys are not configured on localhost
  const host = request.headers.get("host") || ""
  if (!currentKey && (host.startsWith("localhost") || host.startsWith("127.0.0.1"))) {
    const secret = process.env.CRON_SECRET
    if (!secret) return true
    return request.headers.get("x-internal-secret") === secret
  }

  return false
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  const valid = await verifyRequest(request, rawBody)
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
