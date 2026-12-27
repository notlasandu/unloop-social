import { decryptApiKey } from "./secret-crypto"

const IG_GRAPH = "https://graph.facebook.com/v21.0"
const FB_GRAPH = "https://graph.facebook.com/v21.0"

export interface IGButton {
  type: "web_url" | "postback"
  title: string
  url?: string
  payload?: string
}

export interface IGCard {
  title: string
  subtitle?: string
  image_url?: string
  buttons: IGButton[]
}

export interface QuickReply {
  title: string
  payload: string
}

export interface SendResult {
  ok: boolean
  id?: string
  error?: any
  code?: number
  subcode?: number
  isUnconfirmed?: boolean
  isConversationRejected?: boolean
}

const CONVERSATION_REJECTION_RE =
  /outside of allowed window|invalid for a private reply|requested user cannot be found/i

async function post(path: string, token: string, body: any, platform: 'ig' | 'fb' = 'ig'): Promise<SendResult> {
  const graphUrl = platform === 'fb' ? FB_GRAPH : IG_GRAPH;
  const rawToken = decryptApiKey(token) || token;
  try {
    const res = await fetch(`${graphUrl}/${path}?access_token=${encodeURIComponent(rawToken)}`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    if (!res.ok || json.error) {
      const errObj = json.error || {}
      const code: number | undefined = typeof errObj.code === "number" ? errObj.code : undefined
      const subcode: number | undefined = typeof errObj.error_subcode === "number" ? errObj.error_subcode : undefined
      const msg = String(errObj.message || `HTTP ${res.status}`)
      const isConversationRejected =
        CONVERSATION_REJECTION_RE.test(msg) || (code === 100 && subcode === 2534001)
      const isUnconfirmed = code === 1 || res.status >= 500
      console.error(`[api] ${path} failed:`, JSON.stringify(json.error))
      return { ok: false, error: json.error || msg, code, subcode, isUnconfirmed, isConversationRejected }
    }
    return { ok: true, id: json.id || json.message_id }
  } catch (e) {
    console.error(`[api] ${path} network error:`, e)
    return { ok: false, error: e, isUnconfirmed: true }
  }
}

export function buildCardAttachment(card: IGCard) {
  const buttons = (card.buttons || [])
    .filter((b) => b.title)
    .map((b) => ({
      type: b.type,
      title: b.title,
      url: b.type === "web_url" ? b.url : undefined,
      payload: b.type === "postback" ? b.payload : undefined,
    }))
  const element: any = { title: card.title, buttons }
  if (card.subtitle) element.subtitle = card.subtitle
  if (card.image_url?.startsWith("http")) element.image_url = card.image_url
  return {
    attachment: {
      type: "template",
      payload: { template_type: "generic", elements: [element] },
    },
  }
}

export function buildButtonTemplateAttachment(text: string, buttons: IGButton[]) {
  const formattedButtons = (buttons || [])
    .filter((b) => b.title)
    .slice(0, 3)
    .map((b) => ({
      type: b.type,
      title: b.title.slice(0, 20),
      url: b.type === "web_url" ? b.url : undefined,
      payload: b.type === "postback" ? b.payload : undefined,
    }))
  return {
    attachment: {
      type: "template",
      payload: {
        template_type: "button",
        text: text.slice(0, 640),
        buttons: formattedButtons,
      },
    },
  }
}

/**
 * Build the follower-gate card shown to non-followers. Centralized so the
 * comment, story, and DM branches all share the same copy and the same
 * `as const` button types — preserving the `"web_url"` / `"postback"`
 * literal types that `IGButton` requires.
 */
export function buildFollowGateCard(params: {
  username: string
  ruleId: string
  title?: string
  subtitle?: string
  platform?: 'ig' | 'fb'
  pageId?: string
}): IGCard {
  const isFb = params.platform === 'fb'

  const defaultTitle = isFb ? "Page එක follow කරන්න" : "Follow කරලා unlock කරගන්න"
  const defaultSubtitle = isFb
    ? "Follow කරලා පහළ Following tap කරන්න!"
    : `@${params.username} follow කරලා පහළ Following tap කරන්න!`

  const title = (params.title ?? defaultTitle).slice(0, 80)
  const subtitle = (params.subtitle ?? defaultSubtitle).slice(0, 80)

  return {
    title,
    subtitle,
    buttons: [
      { type: "postback", title: "Following", payload: `UNLOCK_CONTENT_${params.ruleId}` },
    ],
  }
}

export async function sendTextDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  quickReplies?: QuickReply[],
  platform: 'ig' | 'fb' = 'ig'
): Promise<SendResult> {
  const message: any = { text }
  if (quickReplies?.length) {
    message.quick_replies = quickReplies.slice(0, 13).map((q) => ({
      content_type: "text",
      title: q.title.slice(0, 20),
      payload: q.payload,
    }))
  }
  return post("me/messages", token, { recipient, message }, platform)
}

export async function sendCardDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  card: IGCard,
  platform: 'ig' | 'fb' = 'ig'
): Promise<SendResult> {
  return post("me/messages", token, { recipient, message: buildCardAttachment(card) }, platform)
}

export async function sendButtonTemplateDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  buttons: IGButton[],
  platform: 'ig' | 'fb' = 'ig'
): Promise<SendResult> {
  return post("me/messages", token, { recipient, message: buildButtonTemplateAttachment(text, buttons) }, platform)
}

export async function sendMediaDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  mediaType: "image" | "video" | "audio",
  url: string,
  platform: 'ig' | 'fb' = 'ig'
): Promise<SendResult> {
  return post("me/messages", token, {
    recipient,
    message: { attachment: { type: mediaType, payload: { url } } },
  }, platform)
}

export async function sendSenderAction(
  token: string,
  recipientId: string,
  action: "typing_on" | "typing_off" | "mark_seen",
  platform: 'ig' | 'fb' = 'ig'
): Promise<SendResult> {
  return post("me/messages", token, { recipient: { id: recipientId }, sender_action: action }, platform)
}

export async function sendMessageReaction(
  token: string,
  recipientId: string,
  messageId: string,
  reaction = "love",
  platform: 'ig' | 'fb' = 'ig'
): Promise<SendResult> {
  return post("me/messages", token, {
    recipient: { id: recipientId },
    sender_action: "react",
    payload: { message_id: messageId, reaction },
  }, platform)
}

export async function replyToComment(token: string, commentId: string, message: string, platform: 'ig' | 'fb' = 'ig'): Promise<SendResult> {
  const endpoint = platform === 'fb' ? `${commentId}/comments` : `${commentId}/replies`;
  return post(endpoint, token, { message }, platform)
}

export async function fetchProfile(token: string, userId: string, platform: 'ig' | 'fb' = 'ig'): Promise<{ username?: string; name?: string } | null> {
  const graphUrl = platform === 'fb' ? FB_GRAPH : IG_GRAPH;
  const rawToken = decryptApiKey(token) || token;
  try {
    const res = await fetch(`${graphUrl}/${userId}?fields=username,name,first_name,last_name&access_token=${encodeURIComponent(rawToken)}`, { signal: AbortSignal.timeout(5000) })
    const json = await res.json()
    if (!res.ok || json.error) return null
    if (platform === 'fb' && !json.username && json.first_name) {
      json.username = `${json.first_name} ${json.last_name || ''}`.trim()
    }
    return json
  } catch {
    return null
  }
}

export async function verifyIdOwnership(token: string, id: string, platform: 'ig' | 'fb' = 'ig'): Promise<boolean> {
  const graphUrl = platform === 'fb' ? FB_GRAPH : IG_GRAPH;
  const rawToken = decryptApiKey(token) || token;
  try {
    const res = await fetch(`${graphUrl}/${id}?fields=id&access_token=${encodeURIComponent(rawToken)}`, { signal: AbortSignal.timeout(5000) })
    return res.ok
  } catch {
    return false
  }
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.min(ms, 8000)))
}
