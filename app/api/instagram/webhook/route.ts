/* @ts-nocheck */

import crypto from "crypto"
import { after, type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { ensureSchema } from "@/lib/supabase-migrate"
import {
  getCachedWebhookUser,
  setCachedWebhookUser,
  getCachedActiveAutomations,
  setCachedActiveAutomations,
} from "@/lib/webhook-cache"
import {
  sendTextDM,
  sendCardDM,
  sendButtonTemplateDM,
  sendMediaDM,
  sendSenderAction,
  replyToComment,
  fetchProfile,
  verifyIdOwnership,
  sleep,
  buildFollowGateCard,
} from "@/lib/instagram-api"
import { computeHumanDelaySeconds, enqueueDelayedAiDm } from "@/lib/qstash"
import { computeEffectiveTalkativeness, normalizePlaybook } from "@/lib/ai-playbooks"
import { bumpUnlockAttempt, clearUnlockAttempts, unlockKey } from "@/lib/unlock-tracking"
import { injectTrackedLinks, type LinkTrackingContext } from "@/lib/link-tracking"
import { appendCommentReply, buildCommentReplyRecord } from "@/lib/comment-replies"
import { normalizeMessageId } from "@/lib/message-id"
import { claimWebhookEvent } from "@/lib/webhook-dedup"
import { decryptApiKey } from "@/lib/secret-crypto"
import { evaluateIncomingDmDecision } from "@/lib/ai-decision-router"
import { normalizeScoringConfig } from "@/lib/ai-scoring-config"
import type { AiDmIntent } from "@/lib/qstash"
import { generateEscalationDraft } from "@/lib/ai-escalation-drafter"
import { transcribeAudioAttachment } from "@/lib/ai-transcribe"
import { createAgentTrace, updateAgentTrace, type AgentTraceStep } from "@/lib/ai-trace"

const WEBHOOK_VERIFY_TOKEN = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN
// Meta signs every webhook POST with HMAC-SHA256 of the raw body. Depending on app setup the
// signing key is the Instagram app secret or the parent Meta app secret, so accept either.
const APP_SECRETS = [process.env.INSTAGRAM_APP_SECRET, process.env.META_APP_SECRET].filter(
  (s): s is string => Boolean(s),
)

function isValidSignature(rawBody: string, signatureHeader: string | null): boolean {
  if (APP_SECRETS.length === 0 || !signatureHeader?.startsWith("sha256=")) return false
  const received = signatureHeader.slice("sha256=".length)
  return APP_SECRETS.some((secret) => {
    const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")
    return (
      received.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(received, "utf8"), Buffer.from(expected, "utf8"))
    )
  })
}

const DEFAULT_PUBLIC_REPLIES = ["Check your DMs! 📥", "Sent! 🔥", "Check inbox! ✨"]

// Max times we'll send the gate card for an unverifiable follow status on a single unlock event.
// After this, we send a single "couldn't verify your follow" message and stop spamming the user.
const UNLOCK_GATE_MAX_ATTEMPTS = 3

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const mode = searchParams.get("hub.mode")
  const token = searchParams.get("hub.verify_token")
  const challenge = searchParams.get("hub.challenge")

  if (mode === "subscribe" && WEBHOOK_VERIFY_TOKEN && token === WEBHOOK_VERIFY_TOKEN && challenge) {
    return new NextResponse(challenge, { status: 200 })
  }
  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

// ============================================================
// Content parsing — response_content may be object or JSON string
// ============================================================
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

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function keywordMatches(triggerValue: string, text: string): boolean {
  return triggerValue
    .split(",")
    .map((k: string) => k.trim())
    .filter(Boolean)
    .some((k: string) => {
      try {
        return new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)
      } catch {
        return text.includes(k.toLowerCase())
      }
    })
}

function matchesMedia(
  specificMediaId: string | null | undefined,
  targetMediaId: string | null | undefined,
  originalMediaId?: string | null,
): boolean {
  if (!specificMediaId) return false
  const ids = specificMediaId.split(",").map((s: string) => s.trim()).filter(Boolean)
  return Boolean(
    (targetMediaId && ids.includes(targetMediaId)) ||
    (originalMediaId && ids.includes(originalMediaId)),
  )
}

// ============================================================
// Unified response sender — handles text, card, media, quick
// replies, typing indicators, and human-like delays.
// ============================================================
async function sendAutomationResponse(
  token: string,
  recipient: { id?: string; comment_id?: string },
  rawContent: any,
  opts: { skipTyping?: boolean; platform?: 'ig' | 'fb'; tracking?: LinkTrackingContext } = {},
) {
  const platform = opts.platform || 'ig'
  const content = opts.tracking ? await injectTrackedLinks(rawContent, opts.tracking) : rawContent
  const delaySeconds = Number(content.delay_seconds) || 0
  const useTyping = content.typing_indicator === true && recipient.id && !opts.skipTyping

  if (useTyping) await sendSenderAction(token, recipient.id!, "typing_on", platform)
  if (delaySeconds > 0) await sleep(delaySeconds * 1000)

  const quickReplies = Array.isArray(content.quick_replies)
    ? content.quick_replies
        .filter((q: any) => q?.title)
        .map((q: any) => ({ title: q.title, payload: q.payload || `QR_${q.title.toUpperCase().replace(/\s+/g, "_")}` }))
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
          platform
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
        platform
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

function responsePreviewText(content: any): string {
  if (content.message && content.link_url) {
    return `${content.message}\n[Button: ${content.link_title || "Open Link"} -> ${content.link_url}]`
  }
  if (content.message) return content.message
  if (content.card) return `[Card] ${content.card.title}`
  if (content.media?.url) return `[${content.media.type || "media"}]`
  return "[automation]"
}

// ============================================================
// ============================================================
// Follower Gate Verification & Message Resolver
// ============================================================
type FollowStatus = "following" | "not_following" | "unverifiable"

const FOLLOW_RECHECK_DELAY_MS = Math.min(
  Math.max(Number(process.env.FOLLOW_RECHECK_DELAY_MS) || 18000, 0),
  30000,
)

async function verifyFollowStatus(
  igScopedId: string,
  pageAccessToken: string,
  platform: 'ig' | 'fb' = 'ig',
): Promise<{ status: FollowStatus; follows: boolean; error?: 'auth' | 'transient' }> {
  if (platform === 'fb') {
    // Facebook Graph API does not provide an is_user_follow_business endpoint for Pages.
    // The gate confirmation is completed when the user taps "Following" or sends confirmation.
    return { status: 'not_following', follows: false }
  }
  try {
    const rawToken = decryptApiKey(pageAccessToken) || pageAccessToken
    const url = `https://graph.facebook.com/v21.0/${igScopedId}?fields=is_user_follow_business&access_token=${encodeURIComponent(rawToken)}`
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) {
      const errorText = await response.text()
      console.error(`[webhook] Follow check failed for ${igScopedId}: ${response.status} ${errorText}`)
      return { status: 'unverifiable', follows: false, error: 'auth' }
    }
    const data = await response.json()
    if (typeof data.is_user_follow_business !== 'boolean') {
      console.log(`[webhook] Follow check for ${igScopedId}: is_user_follow_business omitted => UNVERIFIABLE`)
      return { status: 'unverifiable', follows: false }
    }
    const follows = data.is_user_follow_business === true
    console.log(`[webhook] Follow check for ${igScopedId}: is_user_follow_business=${data.is_user_follow_business} => ${follows ? "FOLLOWS" : "NOT FOLLOWING"}`)
    return { status: follows ? 'following' : 'not_following', follows }
  } catch (error: any) {
    console.error("[webhook] Error checking follow status:", error)
    return { status: 'unverifiable', follows: false, error: 'transient' }
  }
}

function resolveOptInMessage(
  ruleMessage?: string,
  ruleButton?: string,
  userAiContext?: string,
  workflowName?: string,
): { text: string; buttonTitle: string } {
  let text = ruleMessage?.trim()
  let buttonTitle = ruleButton?.trim()
  if (userAiContext) {
    try {
      const parsed = JSON.parse(userAiContext)
      if (!text && parsed.default_opt_in_message?.trim()) {
        text = parsed.default_opt_in_message.trim()
      }
      if (!buttonTitle && parsed.default_opt_in_button?.trim()) {
        buttonTitle = parsed.default_opt_in_button.trim()
      }
    } catch {}
  }
  if (!text) {
    text = workflowName
      ? `Hey! 👋 Here's ${workflowName}. Tap below and I'll send it 👇`
      : "Hey! 👋 Here's the guide: tap below and I'll send it 👇"
  }
  if (!buttonTitle) {
    buttonTitle = "Send me the guide"
  }
  return { text, buttonTitle: buttonTitle.slice(0, 20) }
}

function resolveFollowGreeting(
  ruleMessage?: string,
  userAiContext?: string,
  username?: string,
  platform: 'ig' | 'fb' = 'ig',
  keyword?: string,
): { title: string; subtitle: string; fullText: string } {
  let raw = ruleMessage?.trim()
  if (!raw && userAiContext) {
    try {
      const parsed = JSON.parse(userAiContext)
      if (parsed.default_follow_gate_message?.trim()) {
        raw = parsed.default_follow_gate_message.trim()
      }
    } catch {}
  }
  if (!raw) {
    const thanksPrefix = keyword ? `Thanks for commenting "${keyword}" 🙌` : "Thanks 🙌"
    raw = platform === 'fb'
      ? `${thanksPrefix} මේක මගෙ followersලට විතරයි — page එක follow කරලා පහළ button එක tap කරන්න 👇`
      : `${thanksPrefix} මේක මගෙ followersලට විතරයි — @${username || "copiumbuilder"} follow කරලා පහළ button එක tap කරන්න 👇`
  }
  raw = raw.replace(/{username}/g, username || "copiumbuilder")
  if (keyword) {
    raw = raw.replace(/{keyword}|\(keyword\)/gi, keyword)
  } else {
    raw = raw
      .replace(/\s*for commenting\s*["']?(?:{keyword}|\(keyword\))["']?/gi, "")
      .replace(/{keyword}|\(keyword\)/gi, "")
  }

  const defaultCardTitle = platform === 'fb' ? "Follow our page to unlock" : "Follow to unlock 🔓"
  let title = defaultCardTitle
  let subtitle = raw

  if (raw.length <= 80) {
    subtitle = raw
  } else {
    title = raw.slice(0, 80)
    subtitle = raw.slice(80, 160).trim() || (platform === 'fb' ? "Page එක follow කරලා Following tap කරන්න!" : `@${username || "copiumbuilder"} follow කරලා Following tap කරන්න!`)
  }

  return { title: title.slice(0, 80), subtitle: subtitle.slice(0, 80), fullText: raw }
}

// Unlock-attempt counter is in lib/unlock-tracking.ts -- uses Supabase
// unlock_attempts table so the 3-attempt cap works across Vercel instances.

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text()
    console.log(`\n\n[webhook] --- INCOMING WEBHOOK POST ---`)
    console.log(`[webhook] Raw Body: ${rawBody}`)
    
    const signature = request.headers.get("x-hub-signature-256")
    console.log(`[webhook] Signature Header: ${signature}`)

    const supabase = getSupabaseAdmin()

    if (!isValidSignature(rawBody, signature)) {
      // Hash prefixes are safe to log and let us tell a wrong secret from a mutated body.
      const computed = APP_SECRETS.map(
        (s, i) =>
          `${i === 0 ? "IG" : "META"}:${crypto.createHmac("sha256", s).update(rawBody, "utf8").digest("hex").slice(0, 12)}`,
      ).join(" ")
      console.error(
        `[webhook] 401: ${!signature ? "no x-hub-signature-256 header" : "signature mismatch"}; ` +
          `secrets configured: ${APP_SECRETS.length}; received=${signature?.slice(7, 19) ?? "-"} computed=[${computed}] bodyLen=${rawBody.length}`,
      )
      try {
        await supabase.from("webhook_events").insert({
          event_type: "signature_error",
          data: {
            signature,
            rawBody: rawBody.slice(0, 10000),
            time: new Date().toISOString(),
          },
        })
      } catch {}
      if (process.env.DISABLE_WEBHOOK_SIGNATURE_CHECK === "true") {
        console.warn("[webhook] SIGNATURE CHECK BYPASSED — remove DISABLE_WEBHOOK_SIGNATURE_CHECK after debugging")
      } else {
        return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
      }
    }
    const body = JSON.parse(rawBody)

    if (!body.entry) return NextResponse.json({ ok: true })

    // Log diagnostic metadata + run idempotent schema check off the critical reply path
    after(async () => {
      try {
        const debugFull = process.env.DEBUG_WEBHOOK_LOGGING === "true"
        await supabase.from("webhook_events").insert({
          event_type: "raw_incoming",
          data: debugFull
            ? { signature, rawBody: rawBody.slice(0, 50000), time: new Date().toISOString() }
            : {
                object: body.object || null,
                entry_ids: Array.isArray(body.entry) ? body.entry.map((e: any) => e.id) : [],
                has_messaging: Array.isArray(body.entry) ? body.entry.some((e: any) => Array.isArray(e.messaging)) : false,
                has_changes: Array.isArray(body.entry) ? body.entry.some((e: any) => Array.isArray(e.changes)) : false,
                time: new Date().toISOString(),
              },
        })
      } catch (err) {
        console.warn("[webhook] Failed to log event to webhook_events:", err)
      }
      ensureSchema().catch((e) => console.warn("[webhook] ensureSchema failed:", e?.message))
    })

    for (const entry of body.entry) {
      // Skip pure read/delivery receipts; allow is_echo through so outgoing replies are saved
      if (entry.messaging) {
        const isSystemEvent = entry.messaging.every(
          (event: any) => event.read || event.delivery,
        )
        if (isSystemEvent) continue
      }

      const webhookId = entry.id

      // ---------- User resolution: warm cache -> direct -> payload fallback -> token verify ----------
      let user = getCachedWebhookUser(String(webhookId))
      if (!user) {
        const { data: directUser } = await supabase
          .from("users")
          .select("*")
          .or(`business_account_id.eq.${webhookId},page_id.eq.${webhookId}`)
          .single()
        user = directUser
        if (user) setCachedWebhookUser(String(webhookId), user)
      }

      if (!user) {
        const candidateIds = new Set<string>()
        if (entry.changes) {
          for (const change of entry.changes) {
            if (change.value?.media?.owner?.id) candidateIds.add(String(change.value.media.owner.id))
          }
        }
        if (entry.messaging) {
          for (const event of entry.messaging) {
            if (event.recipient?.id) candidateIds.add(String(event.recipient.id))
          }
        }
        for (const candidateId of candidateIds) {
          if (candidateId === webhookId) continue
          const { data: fallbackUser } = await supabase
            .from("users")
            .select("*")
            .or(`business_account_id.eq.${candidateId},page_id.eq.${candidateId}`)
            .single()
          if (fallbackUser) {
            await supabase.from("users").update({ page_id: webhookId }).eq("id", fallbackUser.id)
            user = fallbackUser
            break
          }
        }
      }

      if (!user) {
        const { data: allUsers } = await supabase.from("users").select("*")
        if (allUsers) {
          for (const candidate of allUsers) {
            if (!candidate.access_token) continue
            if (await verifyIdOwnership(candidate.access_token, webhookId)) {
              await supabase.from("users").update({ page_id: webhookId }).eq("id", candidate.id)
              user = candidate
              break
            }
          }
        }
      }

      if (!user) {
        console.log(`[webhook] ❌ Could not resolve user for ID ${webhookId}`)
        continue
      }

      setCachedWebhookUser(String(webhookId), user)

      let automations = getCachedActiveAutomations(user.id)
      if (!automations) {
        const { data: rawAutomations } = await supabase
          .from("automations")
          .select("*")
          .eq("user_id", user.id)
          .eq("is_active", true)
        automations = rawAutomations || []
        setCachedActiveAutomations(user.id, automations)
      }

      // ============================================================
      //  PART A: COMMENTS
      // ============================================================
      if (entry.changes) {
        for (const change of entry.changes) {
          const isIgComment = change.field === "comments" && change.value?.text
          const isFbComment = change.field === "feed" && change.value?.item === "comment" && change.value?.verb === "add" && change.value?.message
          
          if (!isIgComment && !isFbComment) continue

          const platform = isFbComment ? "fb" : "ig"
          const commentId = isIgComment ? change.value.id : change.value.comment_id
          const commentText = (isIgComment ? change.value.text : change.value.message).toLowerCase().trim()
          const senderId = change.value.from?.id
          const mediaId = isIgComment ? change.value.media?.id : change.value.post_id
          const originalMediaId =
            isIgComment && change.value.media?.original_media_id !== mediaId
              ? change.value.media?.original_media_id
              : undefined
          const parentId = change.value.parent_id || null

          if (!senderId || senderId === webhookId || senderId === user.business_account_id || senderId === user.page_id) continue

          if (commentId) {
            const claimed = await claimWebhookEvent(supabase, `comment:${commentId}`)
            if (!claimed) {
              console.log(`[webhook] ⏭️ Skipping duplicate comment webhook comment:${commentId}`)
              continue
            }
          }

          // Cache incoming comment in post_comments
          try {
            const rawCommentText = isIgComment ? change.value.text : change.value.message
            const senderName = change.value.from?.name || change.value.from?.username || "User"
            const dbPlatform = isFbComment ? "facebook" : "instagram"

            // Enrich post metadata from content_posts if already synced
            let postCaption = "Incoming Post"
            let postMediaUrl: string | null = null
            let postPermalink: string | null = null
            if (mediaId) {
              const { data: contentPost } = await supabase
                .from("content_posts")
                .select("title, description, thumbnail, metadata")
                .eq("id", mediaId)
                .maybeSingle()
              if (contentPost) {
                const cap = (contentPost.description || contentPost.title || "").trim()
                if (cap) postCaption = cap.slice(0, 120)
                if (contentPost.thumbnail) postMediaUrl = contentPost.thumbnail
                if (contentPost.metadata?.permalink) postPermalink = contentPost.metadata.permalink
              }
            }

            await supabase.from("post_comments").upsert({
              id: commentId,
              user_id: user.id,
              platform: dbPlatform,
              post_id: mediaId || "unknown",
              post_caption: postCaption,
              post_media_url: postMediaUrl,
              post_permalink: postPermalink,
              parent_comment_id: parentId,
              sender_id: senderId,
              sender_username: senderName,
              text: rawCommentText,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }, { onConflict: "id" })
          } catch (e) {
            console.warn("[webhook] Failed to cache post_comment:", e)
          }

          const commentAutomations = automations.filter((a: any) => a.trigger_source === "comment")

          // Priority:
          // 1. Specific post(s) reply-all
          // 2. Specific post(s) keyword match
          // 3. Global reply-all (all posts)
          // 4. Global keyword match (all posts)
          let match = commentAutomations.find(
            (a: any) => matchesMedia(a.specific_media_id, mediaId, originalMediaId) && a.trigger_type === "reply_all",
          )
          if (!match) {
            match = commentAutomations.find(
              (a: any) =>
                matchesMedia(a.specific_media_id, mediaId, originalMediaId) &&
                a.trigger_type === "keyword" &&
                keywordMatches(a.trigger_value, commentText),
            )
          }
          if (!match) {
            match = commentAutomations.find(
              (a: any) =>
                !a.specific_media_id &&
                a.trigger_type === "reply_all",
            )
          }
          if (!match) {
            match = commentAutomations.find(
              (a: any) =>
                !a.specific_media_id &&
                a.trigger_type === "keyword" &&
                keywordMatches(a.trigger_value, commentText),
            )
          }
          if (!match) continue

                    const content = parseContent(match.response_content)

                    // Skip nested replies unless user opted in
                    // Note: Facebook top-level comments have parent_id === post_id
                    const isNestedReply = isFbComment 
                      ? (parentId && parentId !== mediaId) 
                      : Boolean(parentId)

                    if (isNestedReply && content.include_replies !== true) {
                      console.log(`[webhook] ⏭️ Skipping nested reply because include_replies is false`)
                      continue
                    }

                    console.log(`[webhook] ✅ Comment match: "${match.name}"`)

                    // reply_mode: 'both' (default) | 'dm_only' | 'public_only'
                    const replyMode = content.reply_mode || "both"

                    // Helper: pick a public reply from user's rotation list (with defaults fallback)
                    const getPublicReply = (): string => {
                      const pool: string[] =
                        Array.isArray(content.public_replies) && content.public_replies.filter(Boolean).length > 0
                          ? content.public_replies.filter(Boolean)
                          : DEFAULT_PUBLIC_REPLIES
                      return pickRandom(pool)
                    }

                    // ===== COMMENT AUTOMATION (MANYCHAT PATTERN) =====
                    // Step 1: Public reply (if enabled)
                    if (replyMode !== "dm_only") {
                      const publicText = getPublicReply()
                      const replyRes = await replyToComment(user.access_token, commentId, publicText, platform)
                      if (replyRes.ok) {
                        await appendCommentReply(
                          supabase,
                          commentId,
                          buildCommentReplyRecord(replyRes.id, user.username, publicText),
                        )
                      }
                    }

                    // Step 2: Private reply to comment
                    if (replyMode !== "public_only") {
                      if (content.check_follow === true) {
                        const followCheck = isIgComment
                          ? await verifyFollowStatus(senderId, user.access_token, 'ig')
                          : { follows: false }

                        if (followCheck.follows) {
                          console.log(`[webhook] ✅ Comment by follower @${senderId}: delivering content directly for rule "${match.name}"`)
                          await sendAutomationResponse(user.access_token, { comment_id: commentId }, content, {
                            platform,
                            tracking: {
                              userId: user.id,
                              automationId: match.id,
                              recipientId: senderId,
                              recipientUsername: change.value.from?.username || change.value.from?.name || null,
                              triggerSource: "comment",
                              platform,
                              accessToken: user.access_token,
                            },
                          })
                        } else {
                          console.log(`[webhook] 🔒 Comment follower gate: @${senderId} is not following — sending 1-step follow-gate postback for rule "${match.name}"`)
                          const greeting = resolveFollowGreeting(
                            content.follow_gate_message,
                            user.ai_context,
                            user.username,
                            platform,
                            (isIgComment ? change.value.text : change.value.message)?.trim(),
                          )
                          const btnRes = await sendButtonTemplateDM(
                            user.access_token,
                            { comment_id: commentId },
                            greeting.fullText,
                            [{ type: "postback", title: "Following", payload: `UNLOCK_CONTENT_${match.id}` }],
                            platform,
                          )
                          if (!btnRes.ok && !btnRes.isConversationRejected) {
                            await sendCardDM(
                              user.access_token,
                              { comment_id: commentId },
                              buildFollowGateCard({
                                username: user.username,
                                ruleId: match.id,
                                title: greeting.title,
                                subtitle: greeting.subtitle,
                                platform,
                                pageId: user.page_id,
                              }),
                              platform,
                            )
                          }
                          await bumpUnlockAttempt(unlockKey(senderId, match.id))
                        }
                      } else {
                        console.log(`[webhook] ✅ Follower gate not required: delivering content directly for comment by @${senderId} on rule "${match.name}"`)
                        await sendAutomationResponse(user.access_token, { comment_id: commentId }, content, {
                          platform,
                          tracking: {
                            userId: user.id,
                            automationId: match.id,
                            recipientId: senderId,
                            recipientUsername: change.value.from?.username || change.value.from?.name || null,
                            triggerSource: "comment",
                            platform,
                            accessToken: user.access_token,
                          },
                        })
                      }
                    }
        }
      }

      // ============================================================
      //  PART A.5: STORY AUTOMATIONS (mention / reaction / reply)
      // ============================================================
      const storyHandledEvents = new Set<any>()
      if (entry.messaging) {
        for (const event of entry.messaging) {
          const senderId = event.sender.id
          const recipientId = event.recipient.id
          if (event.read || event.delivery || event.message?.is_echo || senderId === recipientId) continue

          const storyAutomations = automations.filter((a: any) => a.trigger_source === "story")
          if (storyAutomations.length === 0) continue

          let match = null
          let storyMediaId: string | null = null
          let storyDedupKey: string | null = null

          if (event.message?.attachments?.[0]?.type === "story_mention") {
            storyMediaId = event.message.attachments[0].payload?.url || null
            storyDedupKey = `story_mention:${
              event.message?.mid
                ? normalizeMessageId(event.message.mid)
                : `${senderId}:${event.timestamp || ""}:${storyMediaId || ""}`
            }`
            match = storyAutomations.find(
              (a: any) => a.trigger_type === "mention" && (!a.specific_media_id || matchesMedia(a.specific_media_id, storyMediaId)),
            )
          } else if (event.reaction && event.reaction.action !== "unreact") {
            const reactionEmoji = event.reaction.emoji
            storyMediaId = event.reaction.mid || null
            storyDedupKey = `story_reaction:${senderId}:${event.reaction.mid || ""}:${reactionEmoji || ""}:${event.timestamp || ""}`
            match = storyAutomations.find((a: any) => {
              if (a.trigger_type !== "reaction") return false
              if (a.specific_media_id && !matchesMedia(a.specific_media_id, storyMediaId)) return false
              const triggers = a.trigger_value?.split(",").map((t: string) => t.trim()) || []
              if (triggers.length > 0 && triggers[0] !== "ALL" && triggers[0] !== "ALL_REACTIONS" && triggers[0] !== "") {
                return triggers.includes(reactionEmoji)
              }
              return true
            })
          } else if (event.message?.reply_to?.story) {
            const messageText = event.message.text || ""
            storyMediaId = event.message.reply_to.story.id || null
            storyDedupKey = `story_reply:${
              event.message?.mid
                ? normalizeMessageId(event.message.mid)
                : `${senderId}:${event.timestamp || ""}:${storyMediaId || ""}`
            }`
            match = storyAutomations.find((a: any) => {
              if (a.trigger_type !== "reply") return false
              if (a.specific_media_id && !matchesMedia(a.specific_media_id, storyMediaId)) return false
              const triggers = a.trigger_value?.split(",").map((t: string) => t.trim()) || []
              if (
                triggers.length > 0 &&
                triggers[0] !== "ALL" &&
                triggers[0] !== "ALL_MENTIONS" &&
                triggers[0] !== ""
              ) {
                return keywordMatches(a.trigger_value, messageText)
              }
              return true
            })
          }

          if (match) {
            storyHandledEvents.add(event)
            if (storyDedupKey) {
              const claimed = await claimWebhookEvent(supabase, storyDedupKey)
              if (!claimed) {
                console.log(`[webhook] ⏭️ Skipping duplicate story webhook ${storyDedupKey}`)
                continue
              }
            }
            console.log(`[webhook] ✨ Story match: "${match.name}"`)
            const content = parseContent(match.response_content)

            if (content.check_follow === true) {
              const followCheck = await verifyFollowStatus(senderId, user.access_token, 'ig')
              if (followCheck.follows) {
                console.log(`[webhook] ✅ Story follower gate: @${senderId} is already following! Delivering content directly.`)
                await clearUnlockAttempts(unlockKey(senderId, match.id))
                await sendAutomationResponse(user.access_token, { id: senderId }, content, {
                  tracking: {
                    userId: user.id,
                    automationId: match.id,
                    recipientId: senderId,
                    triggerSource: "story",
                    platform: "ig",
                    accessToken: user.access_token,
                  },
                })
              } else {
                console.log(`[webhook] 🔒 Story follower gate: @${senderId} is not following — sending gate prompt`)
                const greeting = resolveFollowGreeting(content.follow_gate_message, user.ai_context, user.username, 'ig')
                const btnRes = await sendButtonTemplateDM(
                  user.access_token,
                  { id: senderId },
                  greeting.fullText,
                  [{ type: "postback", title: "Following", payload: `UNLOCK_CONTENT_${match.id}` }],
                  'ig',
                )
                if (!btnRes.ok) {
                  await sendCardDM(
                    user.access_token,
                    { id: senderId },
                    buildFollowGateCard({
                      username: user.username,
                      ruleId: match.id,
                      title: greeting.title,
                      subtitle: greeting.subtitle,
                      platform: 'ig',
                    }),
                    'ig',
                  )
                }
                await bumpUnlockAttempt(unlockKey(senderId, match.id))
              }
            } else {
              // No follower check required — send normally
              await sendAutomationResponse(user.access_token, { id: senderId }, content, {
                tracking: {
                  userId: user.id,
                  automationId: match.id,
                  recipientId: senderId,
                  triggerSource: "story",
                  platform: "ig",
                  accessToken: user.access_token,
                },
              })
            }
          }
        }
      }

      // ============================================================
      //  PART B: DIRECT MESSAGES
      // ============================================================
      if (entry.messaging) {
        for (const event of entry.messaging) {
          if (event.read || event.delivery || event.reaction) continue

          // Persist outgoing manual/app replies (is_echo) without triggering automations
          if (event.message?.is_echo) {
            const contactId = event.recipient?.id ? String(event.recipient.id) : null
            const echoText =
              event.message?.text?.trim() ||
              (Array.isArray(event.message?.attachments) && event.message.attachments.length > 0 ? "[Attachment]" : "")
            if (!contactId || !echoText) continue

            const isFb = body.object === "page" || String(event.sender?.id) === String(user.page_id)
            const dmPlatform = isFb ? "facebook" : "instagram"
            const msgCreatedAt =
              typeof event.timestamp === "number"
                ? new Date(event.timestamp > 1e12 ? event.timestamp : event.timestamp * 1000).toISOString()
                : new Date().toISOString()

            try {
              const { data: existing } = await supabase
                .from("conversations")
                .select("id")
                .eq("user_id", user.id)
                .eq("platform", dmPlatform)
                .eq("recipient_id", contactId)
                .maybeSingle()

              let convId = existing?.id
              if (!convId) {
                let realUsername = `cnt_${contactId.slice(0, 5)}...`
                if (!isFb) {
                  const profile = await fetchProfile(user.access_token, contactId)
                  if (profile?.username) realUsername = profile.username
                }
                const { data: newConv } = await supabase
                  .from("conversations")
                  .insert({
                    user_id: user.id,
                    recipient_id: contactId,
                    recipient_username: realUsername,
                    platform: dmPlatform,
                    last_message_snippet: echoText.slice(0, 150),
                    last_message_at: msgCreatedAt,
                    updated_at: new Date().toISOString(),
                  })
                  .select("id")
                  .single()
                convId = newConv?.id
              } else {
                await supabase
                  .from("conversations")
                  .update({
                    last_message_at: msgCreatedAt,
                    last_message_snippet: echoText.slice(0, 150),
                    updated_at: new Date().toISOString(),
                  })
                  .eq("id", convId)
              }

              if (convId) {
                const echoMid = event.message?.mid
                  ? normalizeMessageId(event.message.mid)
                  : `mid_echo_${Date.now()}_${Math.random()}`
                const { data: existingBotMsg } = event.message?.mid
                  ? await supabase
                      .from("messages")
                      .select("id, sender_type")
                      .eq("id", echoMid)
                      .maybeSingle()
                  : { data: null }

                if (existingBotMsg?.sender_type === "bot") {
                  continue
                }

                const looksLikeTemplateEcho =
                  echoText === "[Attachment]" ||
                  automations.some((a: any) => {
                    const c = parseContent(a.response_content)
                    return [c.message, c.opt_in_message, c.follow_gate_message].some(
                      (t) => typeof t === "string" && t.trim() && echoText.includes(t.trim().slice(0, 40)),
                    )
                  })

                await supabase.from("messages").upsert(
                  {
                    id: echoMid,
                    conversation_id: convId,
                    user_id: user.id,
                    sender_id: String(event.sender?.id || user.business_account_id || user.page_id),
                    sender_username: user.username || "Me",
                    content: echoText,
                    platform: dmPlatform,
                    sender_type: looksLikeTemplateEcho ? "bot" : "user",
                    is_from_instagram: !isFb,
                    attachments: event.message?.attachments || [],
                    status: "delivered",
                    created_at: msgCreatedAt,
                  },
                  { onConflict: "id", ignoreDuplicates: true },
                )

                if (!looksLikeTemplateEcho) {
                  await supabase
                    .from("conversations")
                    .update({
                      ai_paused_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
                      ai_draft_reply: null,
                      updated_at: new Date().toISOString(),
                    })
                    .eq("id", convId)
                }
              }
            } catch (err) {
              console.error("[webhook] Failed to save echo message:", err)
            }
            continue
          }

          const senderId = event.sender.id
          if (senderId === webhookId || senderId === user.business_account_id || senderId === user.page_id) continue

          let triggerType = ""
          let triggerValue = ""
          let savedContentOverride: string | null = null
          const audioAtt = Array.isArray(event.message?.attachments)
            ? event.message.attachments.find((a: any) => a?.type === "audio" && a?.payload?.url)
            : null

          if (event.message?.quick_reply?.payload) {
            triggerType = "postback"
            triggerValue = event.message.quick_reply.payload
          } else if (event.message?.text) {
            triggerType = "keyword"
            triggerValue = event.message.text.toLowerCase().trim()
          } else if (event.postback?.payload) {
            triggerType = "postback"
            triggerValue = event.postback.payload
            const postbackKey = `postback:${
              event.postback.mid
                ? normalizeMessageId(event.postback.mid)
                : `${senderId}:${event.timestamp || ""}:${triggerValue}`
            }`
            const claimed = await claimWebhookEvent(supabase, postbackKey)
            if (!claimed) {
              console.log(`[webhook] ⏭️ Skipping duplicate postback webhook ${postbackKey}`)
              continue
            }
          } else if (audioAtt) {
            const geminiKey = decryptApiKey(user.groq_api_key) || process.env.GEMINI_API_KEY
            const transcript = user.ai_transcribe_model?.trim()
              ? await transcribeAudioAttachment({
                  apiKey: geminiKey,
                  transcribeModel: user.ai_transcribe_model,
                  audioUrl: audioAtt.payload.url,
                  supabase,
                  userId: user.id,
                  senderId,
                })
              : null
            if (transcript) {
              triggerType = "keyword"
              triggerValue = transcript.toLowerCase().trim()
              savedContentOverride = `🎤 [Voice Note]: ${transcript}`
            } else {
              triggerType = "attachment"
              triggerValue = "[audio]"
              savedContentOverride = "[Audio]"
            }
          } else {
            continue
          }

          const isFb = body.object === "page" || event.recipient?.id === user.page_id
          const dmPlatform = isFb ? "facebook" : "instagram"
          console.log(`[webhook] 📩 [${dmPlatform}] DM from ${senderId}: "${triggerValue}"`)

          // Inbox bookkeeping runs alongside delivery, not ahead of it. Always
          // joined below so serverless shutdown cannot discard pending writes.
          const incomingSaved = (async () => {
          let conv: any = null
          try {
            const { data: existing } = await supabase
              .from("conversations")
              .select("id")
              .eq("user_id", user.id)
              .eq("platform", dmPlatform)
              .eq("recipient_id", senderId)
              .single()

            if (!existing) {
              let realUsername = `cnt_${senderId.slice(0, 5)}...`
              if (!isFb) {
                const profile = await fetchProfile(user.access_token, senderId)
                if (profile?.username) realUsername = profile.username
              }

              const { data: newConv } = await supabase
                .from("conversations")
                .insert({
                  user_id: user.id,
                  recipient_id: senderId,
                  recipient_username: realUsername,
                  platform: dmPlatform,
                  last_message_snippet: triggerValue.slice(0, 150),
                  last_message_at: new Date().toISOString(),
                })
                .select("id")
                .single()
              conv = newConv
            } else {
              conv = existing
              await supabase
                .from("conversations")
                .update({
                  last_message_at: new Date().toISOString(),
                  last_message_snippet: triggerValue.slice(0, 150),
                  updated_at: new Date().toISOString(),
                })
                .eq("id", existing.id)
            }

            if (conv) {
              const incomingMid = event.message?.mid
                ? normalizeMessageId(event.message.mid)
                : `mid_${Date.now()}_${Math.random()}`
              conv._incomingMid = incomingMid

              const { data: existingMsg } = event.message?.mid
                ? await supabase.from("messages").select("id").eq("id", incomingMid).maybeSingle()
                : { data: null }

              if (existingMsg) {
                conv._isDuplicate = true
              } else {
                const { error: insertErr } = await supabase.from("messages").insert({
                  id: incomingMid,
                  conversation_id: conv.id,
                  user_id: user.id,
                  sender_id: senderId,
                  sender_username: "User",
                  content: savedContentOverride || triggerValue,
                  platform: dmPlatform,
                  sender_type: "contact",
                  attachments: event.message?.attachments || [],
                  is_from_instagram: !isFb,
                })
                if (insertErr) {
                  if (insertErr.code === "23505" && event.message?.mid) {
                    conv._isDuplicate = true
                  } else {
                    console.error("[webhook] messages insert error:", insertErr)
                    await supabase.from("webhook_events").insert({
                      event_type: "webhook_message_save_error",
                      user_id: user.id,
                      data: {
                        conversationId: conv.id,
                        incomingMid,
                        message: insertErr.message,
                        code: insertErr.code || null,
                        details: insertErr.details || null,
                        hint: insertErr.hint || null,
                      },
                    })
                  }
                }
              }
            }
          } catch (err: any) {
            console.error("[webhook] Failed to save incoming message", err)
            try {
              await supabase.from("webhook_events").insert({
                event_type: "webhook_message_save_error",
                user_id: user.id,
                data: {
                  message: String(err?.message || err || "").slice(0, 300),
                  stack: String(err?.stack || "").slice(0, 300),
                },
              })
            } catch {}
          }
          return conv
          })()

          // Always ensure incoming message is persisted immediately so no events are lost
          const conv: any = await incomingSaved
          if (conv?._isDuplicate) {
            console.log(`[webhook] ⏭️ Skipping duplicate DM webhook ${conv._incomingMid}`)
            continue
          }
          if (storyHandledEvents.has(event)) {
            continue
          }

          try {
          // ---------- Match automation ----------
                    const dmAutomations = automations.filter((a: any) => a.trigger_source === "dm" || !a.trigger_source)
                    let match = null

                    let isClaimEvent = triggerType === "postback" && triggerValue.startsWith("CLAIM_CONTENT_")
                    let isUnlockEvent = triggerType === "postback" && triggerValue.startsWith("UNLOCK_CONTENT_")

                    if (!isClaimEvent && !isUnlockEvent && triggerType === "keyword") {
                      const normVal = triggerValue.toLowerCase().trim()
                      if (["send me the guide", "send the guide", "send guide", "send it", "claim", "get the guide", "get guide"].some(k => normVal.includes(k))) {
                        const { data: attempts } = await supabase
                          .from("unlock_attempts")
                          .select("key")
                          .like("key", `${senderId}::%`)
                          .order("updated_at", { ascending: false })
                          .limit(1)

                        let pendingRuleId = attempts?.[0]?.key?.split("::")?.[1]
                        if (pendingRuleId) {
                          match = automations.find((a: any) => a.id === pendingRuleId)
                        }
                        if (!match) {
                          const { data: latestComment } = await supabase
                            .from("post_comments")
                            .select("post_id, text")
                            .eq("sender_id", senderId)
                            .order("created_at", { ascending: false })
                            .limit(1)

                          if (latestComment?.[0]) {
                            match = automations.find((a: any) =>
                              a.trigger_source === "comment" &&
                              matchesMedia(a.specific_media_id, latestComment[0].post_id) &&
                              (a.trigger_type === "reply_all" || keywordMatches(a.trigger_value, latestComment[0].text))
                            )
                          }
                        }
                        if (!match) {
                          match = automations.find((a: any) => a.trigger_source === "comment") || automations[0]
                        }
                        if (match) {
                          isClaimEvent = true
                          triggerType = "postback"
                          triggerValue = `CLAIM_CONTENT_${match.id}`
                        }
                      } else if (["following", "i followed", "followed", "i am following", "already followed"].some(k => normVal.includes(k))) {
                        const { data: attempts } = await supabase
                          .from("unlock_attempts")
                          .select("key")
                          .like("key", `${senderId}::%`)
                          .order("updated_at", { ascending: false })
                          .limit(1)

                        let pendingRuleId = attempts?.[0]?.key?.split("::")?.[1]
                        if (pendingRuleId) {
                          match = automations.find((a: any) => a.id === pendingRuleId)
                        }
                        if (!match) {
                          const { data: latestComment } = await supabase
                            .from("post_comments")
                            .select("post_id, text")
                            .eq("sender_id", senderId)
                            .order("created_at", { ascending: false })
                            .limit(1)

                          if (latestComment?.[0]) {
                            match = automations.find((a: any) =>
                              a.trigger_source === "comment" &&
                              matchesMedia(a.specific_media_id, latestComment[0].post_id) &&
                              (a.trigger_type === "reply_all" || keywordMatches(a.trigger_value, latestComment[0].text))
                            )
                          }
                        }
                        if (!match) {
                          match = automations.find((a: any) => {
                            const c = parseContent(a.response_content)
                            return c.check_follow === true
                          })
                        }
                        if (match) {
                          isUnlockEvent = true
                          triggerType = "postback"
                          triggerValue = `UNLOCK_CONTENT_${match.id}`
                        }
                      }
                    }

                    if (triggerType === "postback") {
                      if (isClaimEvent) {
                        const ruleId = triggerValue.replace("CLAIM_CONTENT_", "")
                        match = automations.find((a) => a.id === ruleId)
                      } else if (isUnlockEvent) {
                        const ruleId = triggerValue.replace("UNLOCK_CONTENT_", "")
                        match = automations.find((a) => a.id === ruleId)
                      } else if (triggerValue.startsWith("ICE_BREAKER_")) {
                        const iceBreakerId = triggerValue.replace("ICE_BREAKER_", "")
                        const { data: ib } = await supabase
                          .from("ice_breakers")
                          .select("*")
                          .eq("id", iceBreakerId)
                          .eq("user_id", user.id)
                          .single()
                        if (ib) {
                          match = { name: "Ice Breaker: " + ib.question, response_content: { message: ib.response } }
                        }
                      } else {
                        match = automations.find((a) => a.trigger_type === "postback" && a.trigger_value === triggerValue)
                        // Quick reply payloads can also match keyword rules
                        if (!match) {
                          match = dmAutomations.find(
                            (a) => a.trigger_type === "keyword" && (a.trigger_value === "ALL" || keywordMatches(a.trigger_value, triggerValue.toLowerCase())),
                          )
                        }
                      }
                    } else {
                      match = dmAutomations.find(
                        (a) => a.trigger_type === "keyword" && (a.trigger_value === "ALL" || keywordMatches(a.trigger_value, triggerValue)),
                      )
                    }

                    if (!match) {
                      const aiMode =
                        user.ai_mode && user.ai_mode !== "off"
                          ? user.ai_mode
                          : user.groq_auto_reply_enabled
                            ? "live"
                            : "off"
                      const quota = computeEffectiveTalkativeness({
                        manualLevel: user.ai_talkativeness ?? 2,
                        autoThrottle: user.ai_auto_throttle ?? true,
                        tokensUsedToday: user.ai_tokens_used_today ?? 0,
                        requestsUsedToday: user.ai_requests_used_today ?? 0,
                        dailyTokenBudget: user.ai_daily_token_budget ?? 250000,
                        dailyRequestBudget: user.ai_daily_request_budget ?? 500,
                        resetDate: user.ai_tokens_reset_date,
                        quotaExhaustedUntil: user.ai_quota_exhausted_until,
                      })

                      const canRunAi =
                        aiMode !== "off" &&
                        quota.effectiveLevel > 0 &&
                        triggerType !== "postback" &&
                        triggerType !== "attachment" &&
                        triggerValue &&
                        triggerValue !== "[attachment]" &&
                        Boolean(conv?.id) &&
                        Boolean(conv?._incomingMid)

                      if (canRunAi) {
                        const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
                        const [{ data: convState }, { data: recentMsgs }, { data: recentDiagLinks }, { count: contactMsgCount }] = await Promise.all([
                          supabase
                            .from("conversations")
                            .select("ai_paused_until, ai_playbook_status, ai_lead_summary, ai_potential_score, ai_heat_score, ai_non_lead_replies, ai_diagnostic_data")
                            .eq("id", conv.id)
                            .maybeSingle(),
                          supabase
                            .from("messages")
                            .select("sender_type, content")
                            .eq("conversation_id", conv.id)
                            .order("created_at", { ascending: false })
                            .limit(3),
                          supabase
                            .from("dm_link_executions")
                            .select("id")
                            .eq("user_id", user.id)
                            .eq("recipient_id", senderId)
                            .ilike("target_url", "%diagnostic%")
                            .gte("created_at", since24h)
                            .limit(1),
                          supabase
                            .from("messages")
                            .select("id", { count: "exact", head: true })
                            .eq("conversation_id", conv.id)
                            .eq("sender_type", "contact"),
                        ])

                        const isPaused =
                          convState?.ai_playbook_status === "escalated" ||
                          (convState?.ai_paused_until && new Date(convState.ai_paused_until).getTime() > Date.now())

                        if (!isPaused) {
                          const dmPlat: "ig" | "fb" = isFb ? "fb" : "ig"
                          const triggerMid = conv._incomingMid
                          const scoringConfig = normalizeScoringConfig(user.ai_scoring_config)
                          const diagnosticAlreadySent = Boolean(recentDiagLinks?.length || convState?.ai_diagnostic_data)
                          let route:
                            | "business_reply"
                            | "casual_chat"
                            | "out_of_scope_service"
                            | "form_or_booking_confirmed"
                            | "escalate"
                            | "ignore" = "business_reply"
                          let intent: AiDmIntent = "business_reply"
                          let needsRuleLookup = true
                          let needsContactOrLink = true
                          let isAiIdentityQuestion = false
                          let shouldUpdateSummaryAndScore = true
                          let potentialScore: number | null = convState?.ai_potential_score ?? null
                          let heatScore: number | null = convState?.ai_heat_score ?? null
                          let nonLeadReplies = convState?.ai_non_lead_replies ?? 0
                          const traceSteps: AgentTraceStep[] = []

                          const decisionModel = user.ai_decision_model?.trim()
                          const geminiKey = decryptApiKey(user.groq_api_key) || process.env.GEMINI_API_KEY
                          if (decisionModel && geminiKey) {
                            const diagSummary = convState?.ai_diagnostic_data
                              ? `Form submitted (${convState.ai_diagnostic_data.tier || "completed"}, score=${convState.ai_diagnostic_data.score ?? "-"})`
                              : null
                            const recentHistory = (recentMsgs || [])
                              .slice()
                              .reverse()
                              .map((m: any) => `${m.sender_type === "contact" ? "Customer" : "Owner"}: ${String(m.content || "").slice(0, 80)}`)
                              .join("\n")
                              .slice(0, 280)

                            const decision = await evaluateIncomingDmDecision({
                              apiKey: geminiKey,
                              decisionModel,
                              incomingMessage: triggerValue,
                              leadSummary: convState?.ai_lead_summary,
                              recentHistory,
                              diagnosticSummary: diagSummary,
                              scoringConfig,
                              supabase,
                              userId: user.id,
                            })
                            route = decision.route
                            needsRuleLookup = decision.needsRuleLookup
                            needsContactOrLink = decision.needsContactOrLink
                            isAiIdentityQuestion = decision.isAiIdentityQuestion
                            shouldUpdateSummaryAndScore = decision.shouldUpdateSummaryAndScore

                            // Freeze existing Fit/Heat scores on casual/non-substantive messages
                            const hasExistingScores =
                              convState?.ai_potential_score != null && convState?.ai_heat_score != null
                            const allowScoreUpdate = shouldUpdateSummaryAndScore || !hasExistingScores
                            if (allowScoreUpdate && decision.potentialScore != null) {
                              potentialScore = convState?.ai_diagnostic_data
                                ? Math.max(potentialScore ?? 0, decision.potentialScore)
                                : decision.potentialScore
                            }
                            if (allowScoreUpdate && decision.heatScore != null) {
                              heatScore = convState?.ai_diagnostic_data
                                ? Math.max(heatScore ?? 0, decision.heatScore)
                                : decision.heatScore
                            }

                            traceSteps.push({
                              id: "decision_2",
                              label: "Decision 2 Pre-Router",
                              status: "done",
                              detail: `route=${route}${potentialScore != null ? ` · Fit ${potentialScore}/5 · Heat ${heatScore}/5` : ""}${isAiIdentityQuestion ? " · AI identity" : ""}${!shouldUpdateSummaryAndScore ? " · summary/score frozen" : ""}`,
                              meta: {
                                model: decisionModel,
                                route,
                                potentialScore,
                                heatScore,
                                needsRuleLookup,
                                needsContactOrLink,
                                isAiIdentityQuestion,
                                shouldUpdateSummaryAndScore,
                                diagnosticAlreadySent,
                                tokensUsed: decision.tokensUsed,
                              },
                              ts: new Date().toISOString(),
                            })

                            // Gate comment-keyword DM triggers behind Decision 2 so conversational DMs never fire Reel templates
                            if (needsRuleLookup && route === "business_reply" && triggerValue.split(/\s+/).length <= 4) {
                              match = automations.find(
                                (a: any) =>
                                  a.trigger_source === "comment" &&
                                  a.allow_dm_trigger !== false &&
                                  a.trigger_type === "keyword" &&
                                  keywordMatches(a.trigger_value, triggerValue),
                              )
                            }
                          } else if (triggerValue.split(/\s+/).length <= 3) {
                            match = automations.find(
                              (a: any) =>
                                a.trigger_source === "comment" &&
                                a.allow_dm_trigger !== false &&
                                a.trigger_type === "keyword" &&
                                keywordMatches(a.trigger_value, triggerValue),
                            )
                          }

                          if (!match) {
                            // Apply dynamic tiered routing rules from Dashboard -> Assistant Settings
                            const hasWarmupTurns = (contactMsgCount ?? 0) >= 2 || needsContactOrLink
                            let escalationReason = "Pre-router: requires owner attention"
                            if (route === "out_of_scope_service") {
                              intent = "out_of_scope_decline"
                            } else if (route === "form_or_booking_confirmed") {
                              intent = "post_diagnostic_ack"
                            } else if (
                              scoringConfig.enabled &&
                              route !== "ignore" &&
                              route !== "escalate" &&
                              potentialScore != null &&
                              heatScore != null
                            ) {
                              if (potentialScore <= scoringConfig.nonLeadMaxPotential) {
                                if (nonLeadReplies >= scoringConfig.maxNonLeadReplies) {
                                  route = "ignore"
                                } else {
                                  intent = "peer_close"
                                  nonLeadReplies += 1
                                }
                              } else if (
                                hasWarmupTurns &&
                                potentialScore >= scoringConfig.vipMinPotential &&
                                heatScore >= scoringConfig.vipMinHeat
                              ) {
                                if (scoringConfig.vipAction === "escalate_with_draft") {
                                  route = "escalate"
                                  escalationReason = `VIP lead (Fit ${potentialScore}/5 · Heat ${heatScore}/5)`
                                } else {
                                  intent = "vip_book_call"
                                }
                              } else if (
                                hasWarmupTurns &&
                                !diagnosticAlreadySent &&
                                potentialScore >= scoringConfig.selfServeMinPotential &&
                                potentialScore <= scoringConfig.selfServeMaxPotential &&
                                heatScore >= scoringConfig.selfServeMinHeat
                              ) {
                                intent = "self_serve_diagnostic"
                              } else if (route === "casual_chat") {
                                intent = "casual_chat"
                              }
                            } else if (route === "casual_chat") {
                              intent = "casual_chat"
                            }

                            if (route === "ignore") {
                              await Promise.all([
                                supabase
                                  .from("conversations")
                                  .update({
                                    ai_last_intent: "ignore",
                                    ai_potential_score: potentialScore,
                                    ai_heat_score: heatScore,
                                  })
                                  .eq("id", conv.id),
                                supabase.from("webhook_events").insert({
                                  event_type: "ai_decision_ignored",
                                  user_id: user.id,
                                  data: {
                                    conversationId: conv.id,
                                    recipientId: senderId,
                                    potentialScore,
                                    heatScore,
                                    preview: triggerValue.slice(0, 80),
                                  },
                                }),
                              ])
                              console.log(`[webhook] 🙈 Decision pre-router ignored DM from ${senderId} (not marked seen)`)
                              continue
                            }

                            if (route === "escalate") {
                              await Promise.all([
                                supabase
                                  .from("conversations")
                                  .update({
                                    ai_playbook_status: "escalated",
                                    ai_escalation_reason: escalationReason,
                                    ai_last_intent: "escalate",
                                    ai_potential_score: potentialScore,
                                    ai_heat_score: heatScore,
                                  })
                                  .eq("id", conv.id),
                                supabase.from("webhook_events").insert({
                                  event_type: "ai_decision_escalated",
                                  user_id: user.id,
                                  data: {
                                    conversationId: conv.id,
                                    recipientId: senderId,
                                    potentialScore,
                                    heatScore,
                                    reason: escalationReason,
                                    preview: triggerValue.slice(0, 80),
                                  },
                                }),
                              ])
                              if (user.ai_escalation_draft_model?.trim()) {
                                after(async () => {
                                  await generateEscalationDraft({
                                    supabase,
                                    conversationId: conv.id,
                                    userId: user.id,
                                    apiKey: geminiKey,
                                    draftModel: user.ai_escalation_draft_model,
                                    embeddingModel: user.ai_embedding_model,
                                    ownerName: user.username,
                                    leadSummary: convState?.ai_lead_summary,
                                    incomingMessage: savedContentOverride || triggerValue,
                                  })
                                })
                              }
                              console.log(`[webhook] 🚨 Decision pre-router escalated DM from ${senderId} (not marked seen)`)
                              continue
                            }

                            await supabase
                              .from("conversations")
                              .update({
                                ai_last_trigger_mid: triggerMid,
                                ai_last_intent: intent,
                                ai_potential_score: potentialScore,
                                ai_heat_score: heatScore,
                                ai_non_lead_replies: nonLeadReplies,
                              })
                              .eq("id", conv.id)

                            const delaySeconds = computeHumanDelaySeconds(user.ai_delay_min_sec, user.ai_delay_max_sec)
                            if (aiMode === "live") {
                              void sendSenderAction(user.access_token, senderId, "mark_seen", dmPlat)
                              traceSteps.push({
                                id: "mark_seen",
                                label: "Message Seen",
                                status: "done",
                                detail: "Sent mark_seen",
                                ts: new Date().toISOString(),
                              })
                              traceSteps.push({
                                id: "typing_on",
                                label: "Typing Indicator",
                                status: "running",
                                detail: "Waiting 3-7s reading pause…",
                                ts: new Date().toISOString(),
                              })
                            }
                            traceSteps.push({
                              id: "delay_queue",
                              label: "Human Delay Queue",
                              status: "running",
                              detail: `Waiting ${delaySeconds}s (${aiMode} · ${intent})`,
                              ts: new Date().toISOString(),
                            })
                            const traceId = await createAgentTrace({
                              supabase,
                              userId: user.id,
                              conversationId: conv.id,
                              triggerMid,
                              initialSteps: traceSteps,
                            })

                            // Start typing indicator after a natural 3-7s reading pause
                            if (aiMode === "live") {
                              const typingLeadMs = 3000 + Math.floor(Math.random() * 4000)
                              after(async () => {
                                await sleep(typingLeadMs)
                                const { data: latestConv } = await supabase
                                  .from("conversations")
                                  .select("ai_last_trigger_mid, ai_paused_until, ai_playbook_status")
                                  .eq("id", conv.id)
                                  .maybeSingle()
                                const stillCurrent = latestConv?.ai_last_trigger_mid === triggerMid
                                const pausedNow =
                                  latestConv?.ai_playbook_status === "escalated" ||
                                  (latestConv?.ai_paused_until &&
                                    new Date(latestConv.ai_paused_until).getTime() > Date.now())
                                if (stillCurrent && !pausedNow) {
                                  await sendSenderAction(user.access_token, senderId, "typing_on", dmPlat)
                                  await updateAgentTrace({
                                    supabase,
                                    traceId,
                                    replaceStep: {
                                      id: "typing_on",
                                      label: "Typing Indicator",
                                      status: "done",
                                      detail: `Triggered typing_on after ${Math.round(typingLeadMs / 1000)}s`,
                                      ts: new Date().toISOString(),
                                    },
                                  })
                                } else {
                                  await updateAgentTrace({
                                    supabase,
                                    traceId,
                                    replaceStep: {
                                      id: "typing_on",
                                      label: "Typing Indicator",
                                      status: "skipped",
                                      detail: pausedNow ? "Paused/escalated" : "Superseded by newer DM",
                                      ts: new Date().toISOString(),
                                    },
                                  })
                                }
                              })
                            }
                            await enqueueDelayedAiDm(
                              {
                                conversationId: conv.id,
                                userId: user.id,
                                triggerMid,
                                platform: dmPlat,
                                recipientId: senderId,
                                intent,
                                needsRuleLookup,
                                needsContactOrLink,
                                diagnosticAlreadySent,
                                skipVoicePool: isAiIdentityQuestion,
                                shouldUpdateSummary: shouldUpdateSummaryAndScore,
                                traceId,
                              },
                              { delaySeconds, requestOrigin: request.nextUrl.origin },
                            )
                            console.log(`[webhook] ⏳ Queued AI DM (${aiMode}, ${intent}, fit=${potentialScore}, heat=${heatScore}, ${delaySeconds}s) for ${senderId}`)
                            continue
                          }
                        } else {
                          continue
                        }
                      } else if (triggerType === "keyword" && triggerValue.split(/\s+/).length <= 3) {
                        match = automations.find(
                          (a: any) =>
                            a.trigger_source === "comment" &&
                            a.allow_dm_trigger !== false &&
                            a.trigger_type === "keyword" &&
                            keywordMatches(a.trigger_value, triggerValue),
                        )
                      }
                    }

                    if (!match) continue

                    if (conv?.id && match.id) {
                      const pb = normalizePlaybook(match.follow_up_steps)
                      if (pb?.enabled) {
                        await supabase
                          .from("conversations")
                          .update({ active_automation_id: match.id, ai_playbook_status: "active" })
                          .eq("id", conv.id)
                      }
                    }

                    console.log(`[webhook] ✅ DM match: "${match.name}"`)
                    const content = parseContent(match.response_content)

                    // Mark message as seen for human-like flow
                    if (content.mark_seen !== false) {
                      await sendSenderAction(user.access_token, senderId, "mark_seen")
                    }

                    // ---------- Follow gate for DMs ----------
                    const attemptKey = unlockKey(senderId, match.id)
                    const currentPlatform: 'ig' | 'fb' = isFb ? 'fb' : 'ig'

                    if (isClaimEvent) {
                      console.log(`[webhook] 📩 Claim event from @${senderId} for rule "${match.name}"`)
                      if (content.check_follow === true) {
                        const followCheck = currentPlatform === 'ig'
                          ? await verifyFollowStatus(senderId, user.access_token, currentPlatform)
                          : { follows: false }

                        if (followCheck.follows) {
                          await clearUnlockAttempts(attemptKey)
                          console.log(`[webhook] ✅ Content claimed by follower @${senderId} on rule "${match.name}" — delivering content`)
                          const result = await sendAutomationResponse(user.access_token, { id: senderId }, content, {
                            platform: currentPlatform,
                            tracking: {
                              userId: user.id,
                              automationId: match.id,
                              recipientId: senderId,
                              triggerSource: "dm",
                              platform: currentPlatform,
                              accessToken: user.access_token,
                            },
                          })
                          const conv: any = await incomingSaved
                          if (result?.ok && conv) {
                            try {
                              await supabase.from("messages").upsert({
                                id: result.id ? normalizeMessageId(result.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                                conversation_id: conv.id,
                                user_id: user.id,
                                sender_id: String(isFb ? user.page_id : user.business_account_id),
                                sender_username: user.username,
                                content: responsePreviewText(content),
                                platform: dmPlatform,
                                sender_type: "bot",
                                is_from_instagram: !isFb,
                              }, { onConflict: "id", ignoreDuplicates: true })
                            } catch (e) {}
                          }
                          continue
                        }

                        const greeting = resolveFollowGreeting(content.follow_gate_message, user.ai_context, user.username, currentPlatform)
                        const btnRes = await sendButtonTemplateDM(
                          user.access_token,
                          { id: senderId },
                          greeting.fullText,
                          [{ type: "postback", title: "Following", payload: `UNLOCK_CONTENT_${match.id}` }],
                          currentPlatform,
                        )
                        if (!btnRes.ok) {
                          await sendCardDM(
                            user.access_token,
                            { id: senderId },
                            buildFollowGateCard({
                              username: user.username,
                              ruleId: match.id,
                              title: greeting.title,
                              subtitle: greeting.subtitle,
                              platform: currentPlatform,
                              pageId: user.page_id,
                            }),
                            currentPlatform,
                          )
                        }
                        await bumpUnlockAttempt(attemptKey)
                        const conv: any = await incomingSaved
                        if (conv) {
                          try {
                            await supabase.from("messages").upsert({
                              id: btnRes?.id ? normalizeMessageId(btnRes.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                              conversation_id: conv.id,
                              user_id: user.id,
                              sender_id: String(isFb ? user.page_id : user.business_account_id),
                              sender_username: user.username,
                              content: greeting.fullText,
                              platform: dmPlatform,
                              sender_type: "bot",
                              is_from_instagram: !isFb,
                            }, { onConflict: "id", ignoreDuplicates: true })
                          } catch (e) {}
                        }
                        continue
                      } else {
                        await clearUnlockAttempts(attemptKey)
                        console.log(`[webhook] ✅ Content claimed by @${senderId} on rule "${match.name}" — delivering content`)
                        const result = await sendAutomationResponse(user.access_token, { id: senderId }, content, {
                          platform: currentPlatform,
                          tracking: {
                            userId: user.id,
                            automationId: match.id,
                            recipientId: senderId,
                            triggerSource: "dm",
                            platform: currentPlatform,
                            accessToken: user.access_token,
                          },
                        })
                        const conv: any = await incomingSaved
                        if (result?.ok && conv) {
                          try {
                            await supabase.from("messages").upsert({
                              id: result.id ? normalizeMessageId(result.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                              conversation_id: conv.id,
                              user_id: user.id,
                              sender_id: String(isFb ? user.page_id : user.business_account_id),
                              sender_username: user.username,
                              content: responsePreviewText(content),
                              platform: dmPlatform,
                              sender_type: "bot",
                              is_from_instagram: !isFb,
                            }, { onConflict: "id", ignoreDuplicates: true })
                          } catch (e) {}
                        }
                        continue
                      }
                    }

                    if (isUnlockEvent) {
                      let followCheck = currentPlatform === 'ig'
                        ? await verifyFollowStatus(senderId, user.access_token, currentPlatform)
                        : { status: 'following' as FollowStatus, follows: true }

                      // Meta's is_user_follow_business lags 15-60s behind a brand-new follow.
                      // Wait briefly and re-check once before rejecting someone who just tapped "Following".
                      if (currentPlatform === 'ig' && followCheck.status === 'not_following' && FOLLOW_RECHECK_DELAY_MS > 0) {
                        console.log(`[webhook] ⏳ Follow check returned false for @${senderId}; waiting ${FOLLOW_RECHECK_DELAY_MS}ms for Meta propagation...`)
                        await sleep(FOLLOW_RECHECK_DELAY_MS)
                        followCheck = await verifyFollowStatus(senderId, user.access_token, currentPlatform)
                      }

                      // Fail-open on 'unverifiable' after an explicit button tap so real followers aren't trapped by API quirks.
                      if (followCheck.status === 'following' || followCheck.status === 'unverifiable') {
                        await clearUnlockAttempts(attemptKey)
                        console.log(`[webhook] ✅ Follow verified (${followCheck.status}): delivering unlocked content to @${senderId} for rule "${match.name}"`)
                        const result = await sendAutomationResponse(user.access_token, { id: senderId }, content, {
                          platform: currentPlatform,
                          tracking: {
                            userId: user.id,
                            automationId: match.id,
                            recipientId: senderId,
                            triggerSource: "dm",
                            platform: currentPlatform,
                            accessToken: user.access_token,
                          },
                        })
                        const conv: any = await incomingSaved
                        if (result?.ok && conv) {
                          try {
                            await supabase.from("messages").upsert({
                              id: result.id ? normalizeMessageId(result.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                              conversation_id: conv.id,
                              user_id: user.id,
                              sender_id: String(isFb ? user.page_id : user.business_account_id),
                              sender_username: user.username,
                              content: responsePreviewText(content),
                              platform: dmPlatform,
                              sender_type: "bot",
                              is_from_instagram: !isFb,
                            }, { onConflict: "id", ignoreDuplicates: true })
                          } catch (e) {}
                        }
                        continue
                      } else {
                        const attempts = await bumpUnlockAttempt(attemptKey)
                        console.log(`[webhook] 🔒 Follow check failed for @${senderId} (attempt ${attempts}): user is not following yet`)
                        const notFollowedMsg = content.non_follower_message?.trim() ||
                          `තාම follow කරලා නෑ වගේ 👀 @${user.username || "copiumbuilder"} follow කරලා ආයෙ පහළ button එක tap කරන්න 👇`

                        const btnRes = await sendButtonTemplateDM(
                          user.access_token,
                          { id: senderId },
                          notFollowedMsg,
                          [{ type: "postback", title: "Following", payload: `UNLOCK_CONTENT_${match.id}` }],
                          currentPlatform,
                        )
                        if (!btnRes.ok) {
                          await sendCardDM(
                            user.access_token,
                            { id: senderId },
                            buildFollowGateCard({
                              username: user.username,
                              ruleId: match.id,
                              title: "Follow to unlock",
                              subtitle: notFollowedMsg.slice(0, 80),
                              platform: currentPlatform,
                              pageId: user.page_id,
                            }),
                            currentPlatform,
                          )
                        }
                        const conv: any = await incomingSaved
                        if (conv) {
                          try {
                            await supabase.from("messages").upsert({
                              id: btnRes?.id ? normalizeMessageId(btnRes.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                              conversation_id: conv.id,
                              user_id: user.id,
                              sender_id: String(isFb ? user.page_id : user.business_account_id),
                              sender_username: user.username,
                              content: notFollowedMsg,
                              platform: dmPlatform,
                              sender_type: "bot",
                              is_from_instagram: !isFb,
                            }, { onConflict: "id", ignoreDuplicates: true })
                          } catch (e) {}
                        }
                        continue
                      }
                    }

                    if (content.check_follow === true) {
                      const followCheck = currentPlatform === 'ig'
                        ? await verifyFollowStatus(senderId, user.access_token, currentPlatform)
                        : { follows: false }

                      if (followCheck.follows) {
                        console.log(`[webhook] ✅ DM follower gate: @${senderId} is already following! Delivering content directly.`)
                        await clearUnlockAttempts(attemptKey)
                        const result = await sendAutomationResponse(user.access_token, { id: senderId }, content, {
                          platform: currentPlatform,
                          tracking: {
                            userId: user.id,
                            automationId: match.id,
                            recipientId: senderId,
                            triggerSource: "dm",
                            platform: currentPlatform,
                            accessToken: user.access_token,
                          },
                        })
                        const conv: any = await incomingSaved
                        if (result?.ok && conv) {
                          try {
                            await supabase.from("messages").upsert({
                              id: result.id ? normalizeMessageId(result.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                              conversation_id: conv.id,
                              user_id: user.id,
                              sender_id: String(isFb ? user.page_id : user.business_account_id),
                              sender_username: user.username,
                              content: responsePreviewText(content),
                              platform: dmPlatform,
                              sender_type: "bot",
                              is_from_instagram: !isFb,
                            }, { onConflict: "id", ignoreDuplicates: true })
                          } catch (e) {}
                        }
                      } else {
                        console.log(`[webhook] 🔒 DM follower gate: @${senderId} is not following — sending gate prompt`)
                        const greeting = resolveFollowGreeting(content.follow_gate_message, user.ai_context, user.username, currentPlatform)
                        const btnRes = await sendButtonTemplateDM(
                          user.access_token,
                          { id: senderId },
                          greeting.fullText,
                          [{ type: "postback", title: "Following", payload: `UNLOCK_CONTENT_${match.id}` }],
                          currentPlatform,
                        )
                        if (!btnRes.ok) {
                          await sendCardDM(
                            user.access_token,
                            { id: senderId },
                            buildFollowGateCard({
                              username: user.username,
                              ruleId: match.id,
                              title: greeting.title,
                              subtitle: greeting.subtitle,
                              platform: currentPlatform,
                              pageId: user.page_id,
                            }),
                            currentPlatform,
                          )
                        }
                        await bumpUnlockAttempt(attemptKey)
                        const conv: any = await incomingSaved
                        if (btnRes?.ok && conv) {
                          try {
                            await supabase.from("messages").upsert({
                              id: btnRes.id ? normalizeMessageId(btnRes.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                              conversation_id: conv.id,
                              user_id: user.id,
                              sender_id: String(isFb ? user.page_id : user.business_account_id),
                              sender_username: user.username,
                              content: greeting.fullText,
                              platform: dmPlatform,
                              sender_type: "bot",
                              is_from_instagram: !isFb,
                            }, { onConflict: "id", ignoreDuplicates: true })
                          } catch (e) {}
                        }
                      }
                    } else {
                      // No follower check required
                      const result = await sendAutomationResponse(user.access_token, { id: senderId }, content, {
                        platform: currentPlatform,
                        tracking: {
                          userId: user.id,
                          automationId: match.id,
                          recipientId: senderId,
                          triggerSource: "dm",
                          platform: currentPlatform,
                          accessToken: user.access_token,
                        },
                      })
                      const conv: any = await incomingSaved
                      if (result?.ok && conv) {
                        try {
                          await supabase.from("messages").upsert({
                            id: result.id ? normalizeMessageId(result.id) : `mid_reply_${Date.now()}_${Math.random()}`,
                            conversation_id: conv.id,
                            user_id: user.id,
                            sender_id: String(isFb ? user.page_id : user.business_account_id),
                            sender_username: user.username,
                            content: responsePreviewText(content),
                            platform: dmPlatform,
                            sender_type: "bot",
                            is_from_instagram: !isFb,
                          }, { onConflict: "id", ignoreDuplicates: true })
                        } catch (e) {
                          console.error("[webhook] Failed to save outgoing message", e)
                        }
                      }
                    }
          } finally {
            await incomingSaved
          }
        }
      }
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[webhook] Error", error)
    return NextResponse.json({ ok: true })
  }
}
