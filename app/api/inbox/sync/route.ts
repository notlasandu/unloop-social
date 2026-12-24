import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"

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

export async function POST(_request: NextRequest) {
    try {
        const supabase = await getSupabaseServerClient()

        const { data: user } = await supabase
            .from("users")
            .select("id, username, access_token, page_id, business_account_id")
            .limit(1)
            .single()

        if (!user?.access_token) {
            return NextResponse.json({ error: "No user or access token found" }, { status: 400 })
        }

        const token = user.access_token
        const pageId = user.page_id || "1353894244476166"
        const igId = String(user.business_account_id || "17841423877461958")
        const userId = user.id
        const syncNow = new Date().toISOString()

        // Load existing conversation watermarks in a single query
        const { data: existingConvs } = await supabase
            .from("conversations")
            .select("id, platform, recipient_id, recipient_username, thread_id, last_synced_at")
            .eq("user_id", userId)

        const watermarkMap = new Map<string, ConvWatermark>()
        for (const c of existingConvs || []) {
            watermarkMap.set(`${c.platform}:${c.recipient_id}`, c)
        }

        let igThreadsSynced = 0
        let igMessagesSynced = 0

        // 1. Incremental IG DM Conversations Sync
        try {
            const igDmRes = await fetch(
                `https://graph.facebook.com/v21.0/${igId}/conversations?fields=id,updated_time,participants,messages.limit(25){id,message,from,created_time}&limit=25&access_token=${encodeURIComponent(token)}`
            )
            const igDmData = await igDmRes.json()
            if (igDmData.data) {
                const pendingMessages: any[] = []

                for (const thread of igDmData.data) {
                    const participants = thread.participants?.data || []
                    const contact = participants.find((p: any) => String(p.id) !== igId)
                    if (!contact?.id) continue

                    const contactId = String(contact.id)
                    const contactName = contact.username || contact.name || `cnt_${contactId.slice(0, 5)}...`
                    const existing = watermarkMap.get(`instagram:${contactId}`)

                    const threadUpdatedMs = thread.updated_time ? Date.parse(thread.updated_time) : 0
                    const lastSyncedMs = existing?.last_synced_at ? Date.parse(existing.last_synced_at) : 0

                    // Skip unchanged threads that already have a real username + thread_id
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

                    const { data: conv } = await supabase
                        .from("conversations")
                        .upsert(
                            {
                                user_id: userId,
                                recipient_id: contactId,
                                recipient_username: contactName,
                                platform: "instagram",
                                thread_id: thread.id,
                                last_message_snippet: snippet || undefined,
                                last_message_at: thread.updated_time || latestMsg?.created_time || syncNow,
                                last_synced_at: syncNow,
                                updated_at: syncNow,
                            },
                            { onConflict: "user_id,platform,recipient_id" }
                        )
                        .select("id")
                        .single()

                    if (conv) {
                        igThreadsSynced++
                        for (const msg of messages) {
                            const text = msg.message?.trim() || "[Attachment]"
                            const fromId = String(msg.from?.id || contactId)
                            const isSelf = fromId === igId
                            pendingMessages.push({
                                id: msg.id,
                                conversation_id: conv.id,
                                user_id: userId,
                                sender_id: fromId,
                                sender_username: msg.from?.username || msg.from?.name || (isSelf ? user.username : contactName),
                                content: text,
                                platform: "instagram",
                                sender_type: isSelf ? "user" : "contact",
                                is_from_instagram: true,
                                status: "delivered",
                                created_at: msg.created_time || syncNow,
                            })
                        }
                    }
                }

                if (pendingMessages.length > 0) {
                    await batchUpsertMessages(supabase, pendingMessages)
                    igMessagesSynced = pendingMessages.length
                }
            }
        } catch (e) {
            console.error("[Sync] IG conversations sync error:", e)
        }

        // 2. Incremental FB Conversations Sync
        try {
            const fbRes = await fetch(
                `https://graph.facebook.com/v21.0/${pageId}/conversations?fields=id,updated_time,participants,messages.limit(25){id,message,from,to,created_time}&limit=25&access_token=${encodeURIComponent(token)}`
            )
            const fbData = await fbRes.json()
            if (fbData.data) {
                const pendingFbMessages: any[] = []
                for (const thread of fbData.data) {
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

                    const { data: conv } = await supabase
                        .from("conversations")
                        .upsert(
                            {
                                user_id: userId,
                                recipient_id: contactId,
                                recipient_username: contact.name || "User",
                                platform: "facebook",
                                thread_id: thread.id,
                                last_message_snippet: latestMessage.slice(0, 150),
                                last_message_at: thread.updated_time,
                                last_synced_at: syncNow,
                                updated_at: syncNow,
                            },
                            { onConflict: "user_id,platform,recipient_id" }
                        )
                        .select("id")
                        .single()

                    if (conv) {
                        for (const msg of messages) {
                            if (!msg.message) continue
                            const isUser = msg.from?.id === pageId
                            pendingFbMessages.push({
                                id: msg.id,
                                conversation_id: conv.id,
                                user_id: userId,
                                sender_id: msg.from?.id || contactId,
                                sender_username: msg.from?.name || contact.name,
                                content: msg.message,
                                platform: "facebook",
                                sender_type: isUser ? "user" : "contact",
                                is_from_instagram: false,
                                status: "delivered",
                                created_at: msg.created_time,
                            })
                        }
                    }
                }
                if (pendingFbMessages.length > 0) {
                    await batchUpsertMessages(supabase, pendingFbMessages)
                }
            }
        } catch (e) {
            console.error("[Sync] FB conversations sync error:", e)
        }

        // 3. Sync IG Comments
        try {
            const igRes = await fetch(
                `https://graph.facebook.com/v21.0/${igId}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments{id,text,username,timestamp,like_count,replies{id,text,username,timestamp,like_count}}&limit=15&access_token=${encodeURIComponent(token)}`
            )
            const igData = await igRes.json()
            if (igData.data) {
                for (const media of igData.data) {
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

                        await supabase.from("post_comments").upsert(
                            {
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
                            },
                            { onConflict: "id" }
                        )
                    }
                }
            }
        } catch (e) {
            console.error("[Sync] IG comments sync error:", e)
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
