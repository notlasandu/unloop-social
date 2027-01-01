import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { normalizeMessageId } from "@/lib/message-id"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"

type ConvWatermark = {
  id: string
  recipient_id: string
  recipient_username: string
  thread_id: string | null
  last_synced_at: string | null
}

function isPlaceholderUsername(name: string | null | undefined): boolean {
  if (!name) return true
  return name === "User" || name.startsWith("cnt_")
}

async function batchUpsert(supabase: any, table: string, rows: any[], onConflict: string) {
  const CHUNK = 100
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK)
    const { error } = await supabase.from(table).upsert(chunk, { onConflict })
    if (error) console.error(`[Sync] Batch ${table} upsert error:`, error.message)
  }
}

async function batchUpsertMessages(supabase: any, rows: any[]) {
  const CHUNK = 100
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK)
    const { error } = await supabase
      .from("messages")
      .upsert(chunk, { onConflict: "id", ignoreDuplicates: true })
    if (error) console.error("[Sync] Batch messages upsert error:", error.message)
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const supabase = getSupabaseAdmin()

    const { data: user } = await supabase
      .from("users")
      .select("id, username, access_token, page_id, business_account_id")
      .eq("id", authUserId)
      .single()

    if (!user?.access_token) {
      return NextResponse.json({ error: "No user or access token found" }, { status: 400 })
    }

    const token = decryptApiKey(user.access_token) || user.access_token
    const pageId = user.page_id || null
    const igId = user.business_account_id ? String(user.business_account_id) : null
    if (!pageId && !igId) {
      return NextResponse.json({ error: "No Facebook Page or Instagram Business Account linked" }, { status: 400 })
    }
    const userId = user.id
    const syncNow = new Date().toISOString()

    // Load existing conversation watermarks + fetch all 3 Meta endpoints in parallel
    const [watermarksRes, igDmRes, fbDmRes, igCommentsRes] = await Promise.allSettled([
      supabase
        .from("conversations")
        .select("id, platform, recipient_id, recipient_username, thread_id, last_synced_at")
        .eq("user_id", userId),
      igId
        ? fetch(
            `https://graph.facebook.com/v21.0/${igId}/conversations?fields=id,updated_time,participants,messages.limit(25){id,message,from,created_time}&limit=25&access_token=${encodeURIComponent(token)}`,
          ).then((r) => r.json())
        : Promise.resolve({ data: [] }),
      pageId
        ? fetch(
            `https://graph.facebook.com/v21.0/${pageId}/conversations?fields=id,updated_time,participants,messages.limit(25){id,message,from,to,created_time}&limit=25&access_token=${encodeURIComponent(token)}`,
          ).then((r) => r.json())
        : Promise.resolve({ data: [] }),
      igId
        ? fetch(
            `https://graph.facebook.com/v21.0/${igId}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments{id,text,username,timestamp,like_count,replies{id,text,username,timestamp,like_count}}&limit=15&access_token=${encodeURIComponent(token)}`,
          ).then((r) => r.json())
        : Promise.resolve({ data: [] }),
    ])

    const watermarkMap = new Map<string, ConvWatermark>()
    if (watermarksRes.status === "fulfilled" && watermarksRes.value.data) {
      for (const c of watermarksRes.value.data) {
        watermarkMap.set(`${c.platform}:${c.recipient_id}`, c)
      }
    }

    let igThreadsSynced = 0
    let igMessagesSynced = 0

    // Prepare batched conversation & message payloads across IG + FB
    const convUpserts: any[] = []
    const pendingThreadMessages: Array<{
      platform: "instagram" | "facebook"
      recipientId: string
      messages: any[]
    }> = []

    // 1. Collect IG DM Conversations
    if (igDmRes.status === "fulfilled" && igDmRes.value?.data) {
      for (const thread of igDmRes.value.data) {
        const participants = thread.participants?.data || []
        const contact = participants.find((p: any) => String(p.id) !== igId)
        if (!contact?.id) continue

        const contactId = String(contact.id)
        const contactName = contact.username || contact.name || `cnt_${contactId.slice(0, 5)}...`
        const existing = watermarkMap.get(`instagram:${contactId}`)

        const threadUpdatedMs = thread.updated_time ? Date.parse(thread.updated_time) : 0
        const lastSyncedMs = existing?.last_synced_at ? Date.parse(existing.last_synced_at) : 0

        if (
          existing &&
          lastSyncedMs > 0 &&
          threadUpdatedMs > 0 &&
          threadUpdatedMs <= lastSyncedMs &&
          existing.thread_id &&
          !isPlaceholderUsername(existing.recipient_username)
        ) {
          continue
        }

        const messages = thread.messages?.data || []
        const latestMsg = messages[0]
        const snippet = (latestMsg?.message || (latestMsg ? "[Attachment]" : "")).slice(0, 150)

        convUpserts.push({
          user_id: userId,
          recipient_id: contactId,
          recipient_username: contactName,
          platform: "instagram",
          thread_id: thread.id,
          last_message_snippet: snippet || undefined,
          last_message_at: thread.updated_time || latestMsg?.created_time || syncNow,
          last_synced_at: syncNow,
          updated_at: syncNow,
        })

        pendingThreadMessages.push({
          platform: "instagram",
          recipientId: contactId,
          messages: messages.map((msg: any) => {
            const text = msg.message?.trim() || "[Attachment]"
            const fromId = String(msg.from?.id || contactId)
            const isSelf = fromId === igId
            return {
              id: normalizeMessageId(msg.id),
              user_id: userId,
              sender_id: fromId,
              sender_username: msg.from?.username || msg.from?.name || (isSelf ? user.username : contactName),
              content: text,
              platform: "instagram",
              sender_type: isSelf ? "user" : "contact",
              is_from_instagram: true,
              status: "delivered",
              created_at: msg.created_time || syncNow,
            }
          }),
        })
        igThreadsSynced++
      }
    } else if (igDmRes.status === "rejected") {
      console.error("[Sync] IG conversations sync error:", igDmRes.reason)
    }

    // 2. Collect FB Conversations
    if (fbDmRes.status === "fulfilled" && fbDmRes.value?.data) {
      for (const thread of fbDmRes.value.data) {
        const participants = thread.participants?.data || []
        const contact = participants.find((p: any) => p.id !== pageId) || participants[0] || { id: "unknown", name: "User" }
        const contactId = String(contact.id)
        const existing = watermarkMap.get(`facebook:${contactId}`)
        const threadUpdatedMs = thread.updated_time ? Date.parse(thread.updated_time) : 0
        const lastSyncedMs = existing?.last_synced_at ? Date.parse(existing.last_synced_at) : 0

        if (existing && lastSyncedMs > 0 && threadUpdatedMs > 0 && threadUpdatedMs <= lastSyncedMs) {
          continue
        }

        const messages = thread.messages?.data || []
        const latestMessage = messages[0]?.message || ""

        convUpserts.push({
          user_id: userId,
          recipient_id: contactId,
          recipient_username: contact.name || "User",
          platform: "facebook",
          thread_id: thread.id,
          last_message_snippet: latestMessage.slice(0, 150),
          last_message_at: thread.updated_time,
          last_synced_at: syncNow,
          updated_at: syncNow,
        })

        pendingThreadMessages.push({
          platform: "facebook",
          recipientId: contactId,
          messages: messages
            .filter((msg: any) => Boolean(msg.message))
            .map((msg: any) => {
              const isUser = msg.from?.id === pageId
              return {
                id: normalizeMessageId(msg.id),
                user_id: userId,
                sender_id: msg.from?.id || contactId,
                sender_username: msg.from?.name || contact.name,
                content: msg.message,
                platform: "facebook",
                sender_type: isUser ? "user" : "contact",
                is_from_instagram: false,
                status: "delivered",
                created_at: msg.created_time,
              }
            }),
        })
      }
    } else if (fbDmRes.status === "rejected") {
      console.error("[Sync] FB conversations sync error:", fbDmRes.reason)
    }

    // Batch upsert changed conversations and map their IDs to messages
    if (convUpserts.length > 0) {
      const { data: upsertedConvs, error: convErr } = await supabase
        .from("conversations")
        .upsert(convUpserts, { onConflict: "user_id,platform,recipient_id" })
        .select("id, platform, recipient_id")

      if (convErr) {
        console.error("[Sync] Batch conversations upsert error:", convErr.message)
      } else if (upsertedConvs) {
        const convIdMap = new Map<string, string>(
          upsertedConvs.map((c: any) => [`${c.platform}:${c.recipient_id}`, c.id]),
        )
        const allMessages: any[] = []
        for (const item of pendingThreadMessages) {
          const convId = convIdMap.get(`${item.platform}:${item.recipientId}`)
          if (!convId) continue
          for (const msg of item.messages) {
            allMessages.push({ ...msg, conversation_id: convId })
            if (item.platform === "instagram") igMessagesSynced++
          }
        }
        if (allMessages.length > 0) {
          await batchUpsertMessages(supabase, allMessages)
        }
      }
    }

    // 3. Collect & Batch Upsert IG Comments
    if (igCommentsRes.status === "fulfilled" && igCommentsRes.value?.data) {
      const commentUpserts: any[] = []
      for (const media of igCommentsRes.value.data) {
        for (const comment of media.comments?.data || []) {
          if (!comment.text) continue
          const replies = (comment.replies?.data || []).map((r: any) => ({
            id: r.id,
            sender_id: r.username || "unknown",
            sender_username: r.username || "User",
            text: r.text,
            created_at: r.timestamp,
            like_count: r.like_count || 0,
          }))

          commentUpserts.push({
            id: comment.id,
            user_id: userId,
            platform: "instagram",
            post_id: media.id,
            post_caption: media.caption ? media.caption.slice(0, 120) : "Instagram Media",
            post_media_url: media.thumbnail_url || media.media_url || null,
            post_permalink: media.permalink || null,
            parent_comment_id: null,
            sender_id: comment.username || "unknown",
            sender_username: comment.username || "User",
            text: comment.text,
            like_count: comment.like_count || 0,
            reply_count: replies.length,
            replies,
            created_at: comment.timestamp,
            updated_at: syncNow,
          })
        }
      }
      if (commentUpserts.length > 0) {
        await batchUpsert(supabase, "post_comments", commentUpserts, "id")
      }
    } else if (igCommentsRes.status === "rejected") {
      console.error("[Sync] IG comments sync error:", igCommentsRes.reason)
    }

    // 4. Prune webhook_events older than 14 days
    try {
      await supabase.rpc("prune_old_webhook_events", { p_days: 14 })
    } catch (e) {
      console.warn("[Sync] webhook_events prune skipped:", e)
    }

    return NextResponse.json({
      success: true,
      message: "Sync completed",
      igThreadsSynced,
      igMessagesSynced,
    })
  } catch (err: any) {
    console.error("[Sync] Failed:", err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
