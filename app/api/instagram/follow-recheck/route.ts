import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { verifyQstashRequest, type FollowRecheckPayload } from "@/lib/qstash"
import {
  responsePreviewText,
  sendAutomationResponse,
  verifyFollowStatus,
} from "@/lib/automation-sender"
import { buildFollowGateCard, sendButtonTemplateDM, sendCardDM } from "@/lib/instagram-api"
import { normalizeMessageId } from "@/lib/message-id"
import { bumpUnlockAttempt, clearUnlockAttempts, unlockKey } from "@/lib/unlock-tracking"
import { sendPushToUser } from "@/lib/push-notifications"

function parseContent(raw: any) {
  if (!raw) return {}
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw)
    } catch {
      return { message: raw }
    }
  }
  return raw
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  if (!(await verifyQstashRequest(request, rawBody))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const payload = JSON.parse(rawBody) as FollowRecheckPayload
    if (!payload?.userId || !payload?.automationId || !payload?.senderId) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const [{ data: user }, { data: match }] = await Promise.all([
      supabase
        .from("users")
        .select("id, username, page_id, business_account_id, access_token")
        .eq("id", payload.userId)
        .maybeSingle(),
      supabase
        .from("automations")
        .select("id, name, response_content")
        .eq("id", payload.automationId)
        .eq("is_active", true)
        .maybeSingle(),
    ])

    if (!user?.access_token || !match) {
      return NextResponse.json({ status: "skipped", reason: "missing_user_or_rule" })
    }

    const content = parseContent(match.response_content)
    const attemptKey = unlockKey(payload.senderId, match.id)
    const isFb = payload.platform === "fb"
    const followCheck =
      payload.platform === "ig"
        ? await verifyFollowStatus(payload.senderId, user.access_token, "ig")
        : { status: "following" as const, follows: true }

    if (followCheck.status === "following" || followCheck.status === "unverifiable") {
      await clearUnlockAttempts(attemptKey)
      console.log(
        `[follow-recheck] ✅ Verified (${followCheck.status}): delivering unlocked content to @${payload.senderId} for rule "${match.name}"`,
      )
      const result = await sendAutomationResponse(
        user.access_token,
        { id: payload.senderId },
        content,
        {
          platform: payload.platform,
          skipDelay: true,
          tracking: {
            userId: user.id,
            automationId: match.id,
            recipientId: payload.senderId,
            triggerSource: "dm",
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
            data: { automationId: match.id, error: (result as any)?.error || "Follow-gate unlock send failed" },
          }),
          sendPushToUser(user.id, {
            title: "Follow-Gate Delivery Failed",
            body: `Failed to deliver "${match.name}" to @${payload.senderId}`,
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
            content: responsePreviewText(content),
            platform: payload.dmPlatform,
            sender_type: "bot",
            is_from_instagram: !isFb,
          },
          { onConflict: "id", ignoreDuplicates: true },
        )
      }
      return NextResponse.json({ status: "unlocked", followStatus: followCheck.status })
    }

    const attempts = await bumpUnlockAttempt(attemptKey)
    console.log(`[follow-recheck] 🔒 Still not following @${payload.senderId} (attempt ${attempts})`)
    const notFollowedMsg =
      content.non_follower_message?.trim() ||
      `තාම follow කරලා නෑ වගේ 👀 @${user.username || "copiumbuilder"} follow කරලා ආයෙ පහළ button එක tap කරන්න 👇`

    const btnRes = await sendButtonTemplateDM(
      user.access_token,
      { id: payload.senderId },
      notFollowedMsg,
      [{ type: "postback", title: "Following", payload: `UNLOCK_CONTENT_${match.id}` }],
      payload.platform,
    )
    if (!btnRes.ok) {
      await sendCardDM(
        user.access_token,
        { id: payload.senderId },
        buildFollowGateCard({
          username: user.username,
          ruleId: match.id,
          title: "Follow to unlock",
          subtitle: notFollowedMsg.slice(0, 80),
          platform: payload.platform,
          pageId: user.page_id,
        }),
        payload.platform,
      )
    }

    if (payload.conversationId) {
      await supabase.from("messages").upsert(
        {
          id: btnRes?.id ? normalizeMessageId(btnRes.id) : `mid_reply_${Date.now()}_${Math.random()}`,
          conversation_id: payload.conversationId,
          user_id: user.id,
          sender_id: String(isFb ? user.page_id : user.business_account_id),
          sender_username: user.username,
          content: notFollowedMsg,
          platform: payload.dmPlatform,
          sender_type: "bot",
          is_from_instagram: !isFb,
        },
        { onConflict: "id", ignoreDuplicates: true },
      )
    }

    return NextResponse.json({ status: "not_following", attempts })
  } catch (err: any) {
    console.error("[follow-recheck] Error:", err)
    return NextResponse.json({ error: "Failed to recheck follow status" }, { status: 500 })
  }
}
