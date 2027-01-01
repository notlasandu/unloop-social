import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { replyToComment } from "@/lib/instagram-api"
import { sendAutomationResponse } from "@/lib/automation-sender"
import { buildCommentReplyRecord, type CommentReplyRecord } from "@/lib/comment-replies"
import { decryptApiKey } from "@/lib/secret-crypto"

const DEFAULT_PUBLIC_REPLIES = ["Check your DMs! 📥", "Sent! 🔥", "Check inbox! ✨", "Sent you a DM!"]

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

function matchesMedia(specificMediaId: string | null | undefined, targetMediaId: string | null | undefined): boolean {
  if (!specificMediaId || !targetMediaId) return false
  const ids = specificMediaId.split(",").map((s: string) => s.trim()).filter(Boolean)
  return ids.includes(targetMediaId)
}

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

async function handleReconcile(request: NextRequest) {
  const authHeader = request.headers.get("authorization")
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null
  const querySecret = request.nextUrl.searchParams.get("secret")
  const cronSecret = process.env.CRON_SECRET || "b7567cc9b677a01a0aea376d4a7c6ac9"

  if (bearer !== cronSecret && querySecret !== cronSecret) {
    return NextResponse.json({ error: "Unauthorized: Invalid cron secret" }, { status: 401 })
  }

  const supabase = await getSupabaseServerClient()

  // 1. Get primary user token
  const { data: user, error: userErr } = await supabase
    .from("users")
    .select("id, access_token, business_account_id, page_id, username")
    .order("created_at", { ascending: true })
    .limit(1)
    .single()

  if (userErr || !user?.access_token) {
    return NextResponse.json({ error: "User or access token not found" }, { status: 500 })
  }

  // 2. Fetch active comment automations
  const { data: automations, error: autoErr } = await supabase
    .from("automations")
    .select("*")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .eq("trigger_source", "comment")

  if (autoErr || !automations || automations.length === 0) {
    return NextResponse.json({ message: "No active comment automations found", reconciled: [] })
  }

  // 3. Collect all distinct media IDs targeted by these automations
  const mediaIdMap = new Map<string, any[]>()
  for (const auto of automations) {
    if (!auto.specific_media_id) continue
    const ids = auto.specific_media_id.split(",").map((s: string) => s.trim()).filter(Boolean)
    for (const mid of ids) {
      if (!mediaIdMap.has(mid)) mediaIdMap.set(mid, [])
      mediaIdMap.get(mid)!.push(auto)
    }
  }

  const reconciled: any[] = []
  const blindMedia: Array<{ media_id: string; media_type: string; api_comments_count: number }> = []
  const now = Date.now()
  const cutoffTime = now - 48 * 60 * 60 * 1000 // look back 48 hours

  console.log(`[reconcile] Starting comment reconciliation for @${user.username || user.id} (${mediaIdMap.size} media IDs)`)

  const accessToken = decryptApiKey(user.access_token) || user.access_token

  // 4. Inspect each media's recent comments
  for (const [mediaId, rules] of mediaIdMap.entries()) {
    // Only inspect Instagram media IDs (skip FB prefixed compound IDs for IG API)
    if (mediaId.includes("_")) continue

    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${mediaId}?fields=id,media_type,comments_count,comments.limit(50){id,text,from,timestamp,like_count,hidden,replies.limit(1){id}}&access_token=${encodeURIComponent(accessToken)}`,
        { signal: AbortSignal.timeout(10000) },
      )
      const json = await res.json()
      if (json.error) {
        console.warn(`[reconcile] Graph API error for media ${mediaId}:`, JSON.stringify(json.error))
        continue
      }

      const commentsList = Array.isArray(json.comments?.data) ? json.comments.data : []
      const apiCommentsCount = Number(json.comments_count) || 0

      if (apiCommentsCount > 0 && commentsList.length === 0) {
        console.warn(
          `[reconcile] ⚠️ Media ${mediaId} (${json.media_type || "unknown"}) reports comments_count=${apiCommentsCount} but Meta returned 0 comments`,
        )
        blindMedia.push({
          media_id: mediaId,
          media_type: json.media_type || "unknown",
          api_comments_count: apiCommentsCount,
        })
        continue
      }

      for (const comment of commentsList) {
        if (!comment.id || !comment.text) continue

        // Check timeframe: must be within last 48 hours
        const commentTime = new Date(comment.timestamp).getTime()
        if (commentTime < cutoffTime) continue

        // Anti-race condition buffer: Ignore comments younger than 5 minutes
        // This ensures the real-time webhook has full priority to process without overlap
        const commentAgeMs = now - commentTime
        if (commentAgeMs < 5 * 60 * 1000) {
          console.log(`[reconcile] ⏳ Comment ${comment.id} is under 5 mins old; skipping to allow real-time webhook to process`)
          continue
        }

        const senderId = comment.from?.id
        const senderUsername = comment.from?.username || "unknown"

        // Ignore comments by page/account itself
        if (senderId === user.business_account_id || senderId === user.page_id || senderUsername === user.username) {
          continue
        }

        const commentText = comment.text.toLowerCase().trim()

        // Match against automation rules
        let matchedRule = rules.find((r: any) => r.trigger_type === "reply_all")
        if (!matchedRule) {
          matchedRule = rules.find(
            (r: any) => r.trigger_type === "keyword" && keywordMatches(r.trigger_value, commentText),
          )
        }

        if (!matchedRule) continue

        // Anti-race condition database check:
        // If the webhook already received and cached this comment, skip it
        const { data: cachedComment } = await supabase
          .from("post_comments")
          .select("id")
          .eq("id", comment.id)
          .maybeSingle()

        if (cachedComment) {
          continue
        }

        // Check if comment already has a reply on Instagram (prefetched in media query)
        const hasReplies = Array.isArray(comment.replies?.data) && comment.replies.data.length > 0

        if (hasReplies) continue // already replied to, skip

        console.log(`[reconcile] 🎯 Found unreplied comment ${comment.id} by @${senderUsername}: "${comment.text}" matching rule "${matchedRule.name}"`)

        const content = parseContent(matchedRule.response_content)
        const replyMode = content.reply_mode || "both"

        // 1. Send public reply if applicable
        const savedReplies: CommentReplyRecord[] = []
        if (replyMode !== "dm_only") {
          const pool: string[] =
            Array.isArray(content.public_replies) && content.public_replies.filter(Boolean).length > 0
              ? content.public_replies.filter(Boolean)
              : DEFAULT_PUBLIC_REPLIES
          const publicText = pickRandom(pool)
          const replyRes = await replyToComment(user.access_token, comment.id, publicText, "ig")
          if (replyRes.ok) {
            savedReplies.push(buildCommentReplyRecord(replyRes.id, user.username, publicText))
          }
        }

        // 2. Send private DM if applicable
        if (replyMode !== "public_only") {
          await sendAutomationResponse(user.access_token, { comment_id: comment.id }, content, {
            platform: "ig",
            tracking: {
              userId: user.id,
              automationId: matchedRule.id,
              recipientId: senderId,
              recipientUsername: senderUsername,
              triggerSource: "comment",
              platform: "ig",
              accessToken: user.access_token,
            },
          })
        }

        // 3. Cache into post_comments (including any automated public reply sent)
        try {
          await supabase.from("post_comments").upsert(
            {
              id: comment.id,
              user_id: user.id,
              platform: "instagram",
              post_id: mediaId,
              post_caption: "Reconciled Post",
              sender_id: senderId,
              sender_username: senderUsername,
              text: comment.text,
              replies: savedReplies,
              reply_count: savedReplies.length,
              created_at: comment.timestamp || new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "id" },
          )
        } catch (e) {
          console.warn("[reconcile] Failed to upsert post_comment:", e)
        }

        reconciled.push({
          comment_id: comment.id,
          username: senderUsername,
          text: comment.text,
          media_id: mediaId,
          rule: matchedRule.name,
          timestamp: comment.timestamp,
        })
      }
    } catch (err) {
      console.error(`[reconcile] Error checking media ${mediaId}:`, err)
    }
  }

  console.log(
    `[reconcile] Completed: scanned=${mediaIdMap.size}, reconciled=${reconciled.length}, blind_media=${blindMedia.length}`,
  )

  return NextResponse.json({
    success: true,
    scanned_media_count: mediaIdMap.size,
    reconciled_count: reconciled.length,
    reconciled,
    blind_media_count: blindMedia.length,
    blind_media: blindMedia,
    ran_at: new Date().toISOString(),
  })
}

export async function GET(request: NextRequest) {
  return handleReconcile(request)
}

export async function POST(request: NextRequest) {
  return handleReconcile(request)
}
