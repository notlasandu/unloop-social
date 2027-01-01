import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { verifyQstashRequest, type DelayedAutomationSendPayload } from "@/lib/qstash"
import { responsePreviewText, sendAutomationResponse } from "@/lib/automation-sender"
import { normalizeMessageId } from "@/lib/message-id"
import { sendPushToUser } from "@/lib/push-notifications"

export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  if (!(await verifyQstashRequest(request, rawBody))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const payload = JSON.parse(rawBody) as DelayedAutomationSendPayload
    if (!payload?.userId || !payload?.automationId || !payload?.recipient) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const { data: user } = await supabase
      .from("users")
      .select("id, username, page_id, business_account_id, access_token")
      .eq("id", payload.userId)
      .maybeSingle()

    if (!user?.access_token) {
      return NextResponse.json({ status: "skipped", reason: "missing_user" })
    }

    const isFb = payload.platform === "fb"
    const result = await sendAutomationResponse(
      user.access_token,
      payload.recipient,
      payload.rawContent,
      {
        platform: payload.platform,
        skipDelay: true,
        tracking: {
          userId: user.id,
          automationId: payload.automationId,
          recipientId: payload.senderId,
          recipientUsername: payload.recipientUsername || null,
          triggerSource: payload.triggerSource,
          platform: payload.platform,
          accessToken: user.access_token,
        },
      },
    )

    if (!result?.ok) {
      await Promise.all([
        supabase.from("webhook_events").insert({
          event_type: "automation_send_failed",
          user_id: user.id,
          data: { automationId: payload.automationId, error: (result as any)?.error || "Delayed automation send failed" },
        }),
        sendPushToUser(user.id, {
          title: "Delayed Automation Failed",
          body: `Failed to send delayed reply to @${payload.recipientUsername || payload.senderId}`,
          href: "/dashboard/diagnostics",
          kind: "error",
        }),
      ])
    }

    if (result?.ok && payload.conversationId) {
      await supabase.from("messages").upsert(
        {
          id: result.id ? normalizeMessageId(result.id) : `mid_reply_${Date.now()}_${Math.random()}`,
          conversation_id: payload.conversationId,
          user_id: user.id,
          sender_id: String(isFb ? user.page_id : user.business_account_id),
          sender_username: user.username,
          content: responsePreviewText(payload.rawContent),
          platform: payload.dmPlatform,
          sender_type: "bot",
          is_from_instagram: !isFb,
        },
        { onConflict: "id", ignoreDuplicates: true },
      )
    }

    return NextResponse.json({ status: result?.ok ? "sent" : "failed", id: result?.id || null })
  } catch (err: any) {
    console.error("[send-delayed] Error:", err)
    return NextResponse.json({ error: "Failed to send delayed automation" }, { status: 500 })
  }
}
