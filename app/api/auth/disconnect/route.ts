import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { invalidateWebhookCache } from "@/lib/webhook-cache"

function scrubPiiText(text: string | null | undefined): string {
  if (!text) return ""
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/@[a-zA-Z0-9._]{2,30}/g, "@user")
    .replace(/(\+?\d[\d\s().-]{7,}\d)/g, "[redacted-phone]")
    .trim()
}

export async function DELETE(request: NextRequest) {
  const userId = await resolveAuthenticatedUserId(request)
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = getSupabaseAdmin()
  const numericUserId = Number(userId)

  try {
    // 1. Anonymise mined voice examples: scrub PII & decouple user_id
    const { data: voiceRows } = await supabase
      .from("ai_voice_examples")
      .select("id, customer_message, owner_reply")
      .eq("user_id", numericUserId)

    if (Array.isArray(voiceRows) && voiceRows.length > 0) {
      for (const row of voiceRows) {
        await supabase
          .from("ai_voice_examples")
          .update({
            user_id: null,
            customer_message: scrubPiiText(row.customer_message),
            owner_reply: scrubPiiText(row.owner_reply),
          })
          .eq("id", row.id)
      }
    }

    // 2. Delete identifiable DM/message/tracking records for this account
    await Promise.all([
      supabase.from("dm_queue").delete().eq("user_id", String(userId)),
      supabase.from("dm_link_executions").delete().eq("user_id", numericUserId),
      supabase.from("messages").delete().eq("user_id", numericUserId),
      supabase.from("conversations").delete().eq("user_id", numericUserId),
      supabase.from("automations").delete().eq("user_id", numericUserId),
      supabase.from("ice_breakers").delete().eq("user_id", numericUserId),
    ])

    // 3. Wipe stored Meta & AI tokens and contact info on users row
    await supabase
      .from("users")
      .update({
        access_token: "",
        page_id: null,
        business_account_id: null,
        groq_api_key: null,
        ai_business_whatsapp: null,
        ai_business_email: null,
        ai_mode: "off",
        groq_auto_reply_enabled: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", numericUserId)

    invalidateWebhookCache(numericUserId)

    const res = NextResponse.json({ ok: true, disconnected: true })
    res.cookies.delete("insta_session")
    res.cookies.delete("dashboard_gate_session")
    return res
  } catch (err: any) {
    console.error("[auth/disconnect] Error:", err)
    return NextResponse.json({ error: err?.message || "Failed to disconnect account" }, { status: 500 })
  }
}
