import {
  sendTextDM,
  sendCardDM,
  sendButtonTemplateDM,
  sendMediaDM,
  sendSenderAction,
  sleep,
} from "@/lib/instagram-api"
import { injectTrackedLinks, type LinkTrackingContext } from "@/lib/link-tracking"
import { decryptApiKey } from "@/lib/secret-crypto"

export type FollowStatus = "following" | "not_following" | "unverifiable"

export const FOLLOW_RECHECK_DELAY_SECONDS = Math.min(
  Math.max(Math.round((Number(process.env.FOLLOW_RECHECK_DELAY_MS) || 18000) / 1000), 0),
  60,
)

export async function verifyFollowStatus(
  igScopedId: string,
  pageAccessToken: string,
  platform: "ig" | "fb" = "ig",
): Promise<{ status: FollowStatus; follows: boolean; error?: "auth" | "transient" }> {
  if (platform === "fb") {
    return { status: "not_following", follows: false }
  }
  try {
    const rawToken = decryptApiKey(pageAccessToken) || pageAccessToken
    const url = `https://graph.facebook.com/v21.0/${igScopedId}?fields=is_user_follow_business&access_token=${encodeURIComponent(rawToken)}`
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) {
      const errorText = await response.text()
      console.error(`[follow-check] Failed for ${igScopedId}: ${response.status} ${errorText}`)
      return { status: "unverifiable", follows: false, error: "auth" }
    }
    const data = await response.json()
    if (typeof data.is_user_follow_business !== "boolean") {
      console.log(`[follow-check] ${igScopedId}: is_user_follow_business omitted => UNVERIFIABLE`)
      return { status: "unverifiable", follows: false }
    }
    const follows = data.is_user_follow_business === true
    console.log(`[follow-check] ${igScopedId}: is_user_follow_business=${data.is_user_follow_business} => ${follows ? "FOLLOWS" : "NOT FOLLOWING"}`)
    return { status: follows ? "following" : "not_following", follows }
  } catch (error: any) {
    console.error("[follow-check] Error checking follow status:", error)
    return { status: "unverifiable", follows: false, error: "transient" }
  }
}

export function responsePreviewText(content: any): string {
  if (content.message && content.link_url) {
    return `${content.message}\n[Button: ${content.link_title || "Open Link"} -> ${content.link_url}]`
  }
  if (content.message) return content.message
  if (content.card) return `[Card] ${content.card.title}`
  if (content.media?.url) return `[${content.media.type || "media"}]`
  return "[automation]"
}

export async function sendAutomationResponse(
  token: string,
  recipient: { id?: string; comment_id?: string },
  rawContent: any,
  opts: {
    skipTyping?: boolean
    skipDelay?: boolean
    platform?: "ig" | "fb"
    tracking?: LinkTrackingContext
  } = {},
) {
  const platform = opts.platform || "ig"
  const content = opts.tracking ? await injectTrackedLinks(rawContent, opts.tracking) : rawContent
  const delaySeconds = opts.skipDelay ? 0 : Number(content.delay_seconds) || 0
  const useTyping = content.typing_indicator === true && recipient.id && !opts.skipTyping

  if (useTyping) await sendSenderAction(token, recipient.id!, "typing_on", platform)
  if (delaySeconds > 0) await sleep(delaySeconds * 1000)

  const quickReplies = Array.isArray(content.quick_replies)
    ? content.quick_replies
        .filter((q: any) => q?.title)
        .map((q: any) => ({
          title: q.title,
          payload: q.payload || `QR_${q.title.toUpperCase().replace(/\s+/g, "_")}`,
        }))
    : undefined

  let result
  if (content.media?.url) {
    result = await sendMediaDM(token, recipient, content.media.type || "image", content.media.url, platform)
    if (result.ok && content.message) {
      if (content.link_url) {
        const btnTitle = (content.link_title || "Open Link").slice(0, 20)
        result = await sendButtonTemplateDM(
          token,
          recipient,
          content.message.slice(0, 640),
          [{ type: "web_url", url: content.link_url, title: btnTitle }],
          platform,
        )
        if (!result?.ok && !result?.isConversationRejected && recipient.comment_id) {
          result = await sendTextDM(token, recipient, `${content.message}\n\n👉 ${content.link_url}`, quickReplies, platform)
        }
      } else {
        result = await sendTextDM(token, recipient, content.message, quickReplies, platform)
      }
    }
  } else if (content.card) {
    result = await sendCardDM(token, recipient, content.card, platform)
  } else if (content.message) {
    if (content.link_url) {
      const btnTitle = (content.link_title || "Open Link").slice(0, 20)
      result = await sendButtonTemplateDM(
        token,
        recipient,
        content.message.slice(0, 640),
        [{ type: "web_url", url: content.link_url, title: btnTitle }],
        platform,
      )
      if (!result?.ok && !result?.isConversationRejected && recipient.comment_id) {
        result = await sendTextDM(token, recipient, `${content.message}\n\n👉 ${content.link_url}`, quickReplies, platform)
      }
    } else {
      result = await sendTextDM(token, recipient, content.message, quickReplies, platform)
    }
  } else {
    result = { ok: false, error: "empty content" }
  }

  if (useTyping) await sendSenderAction(token, recipient.id!, "typing_off", platform)
  return result
}
