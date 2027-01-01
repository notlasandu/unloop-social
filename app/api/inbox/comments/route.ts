import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100

export async function GET(request: NextRequest) {
    try {
        const authUserId = await resolveAuthenticatedUserId(request)
        if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

        const requestedUserId = request.nextUrl.searchParams.get("userId")
        if (requestedUserId && requestedUserId !== authUserId) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const userId = authUserId
        const platform = request.nextUrl.searchParams.get("platform")
        const postId = request.nextUrl.searchParams.get("postId")
        const cursor = request.nextUrl.searchParams.get("cursor")
        const rawLimit = Number(request.nextUrl.searchParams.get("limit"))
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : DEFAULT_LIMIT

        const supabase = await getSupabaseServerClient()

        let query = supabase
            .from("post_comments")
            .select("id, user_id, platform, post_id, post_caption, post_media_url, post_permalink, parent_comment_id, sender_id, sender_username, text, like_count, reply_count, replies, created_at, updated_at")
            .order("created_at", { ascending: false })
            .limit(limit + 1)

        if (userId) {
            query = query.eq("user_id", userId)
        }

        if (platform && platform !== "all") {
            query = query.eq("platform", platform)
        }

        if (postId) {
            query = query.eq("post_id", postId)
        }

        if (cursor) {
            query = query.lt("created_at", cursor)
        }

        const { data: rows, error } = await query

        if (error) throw error

        const list = rows || []
        const hasMore = list.length > limit
        const items = hasMore ? list.slice(0, limit) : list
        const nextCursor = hasMore ? items[items.length - 1]?.created_at ?? null : null

        // Enrich any page rows still showing "Incoming Post" or missing thumbnails from content_posts
        const missingPostIds = Array.from(
            new Set(
                items
                    .filter((c) => !c.post_media_url || !c.post_caption || c.post_caption === "Incoming Post")
                    .map((c) => c.post_id)
                    .filter(Boolean)
            )
        )

        if (missingPostIds.length > 0) {
            const { data: posts } = await supabase
                .from("content_posts")
                .select("id, title, description, thumbnail, metadata")
                .in("id", missingPostIds)

            if (posts && posts.length > 0) {
                const postMap = new Map(posts.map((p: any) => [p.id, p]))
                for (const c of items) {
                    const cp = postMap.get(c.post_id)
                    if (!cp) continue
                    const cap = (cp.description || cp.title || "").trim()
                    if ((!c.post_caption || c.post_caption === "Incoming Post") && cap) {
                        c.post_caption = cap.slice(0, 120)
                    }
                    if (!c.post_media_url && cp.thumbnail) {
                        c.post_media_url = cp.thumbnail
                    }
                    if (!c.post_permalink && cp.metadata?.permalink) {
                        c.post_permalink = cp.metadata.permalink
                    }
                }
            }
        }

        if (request.nextUrl.searchParams.get("paginated") === "true") {
            return NextResponse.json({ items, nextCursor, hasMore })
        }

        return NextResponse.json(items)
    } catch (error) {
        console.error("[Inbox Comments] GET error:", error)
        return NextResponse.json({ error: "Failed to fetch comments" }, { status: 500 })
    }
}

export async function POST(request: NextRequest) {
    try {
        const authUserId = await resolveAuthenticatedUserId(request)
        if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

        const body = await request.json()
        const { userId: requestedUserId, commentId, message, platform } = body
        if (requestedUserId && String(requestedUserId) !== authUserId) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const userId = authUserId

        if (!commentId || !message?.trim()) {
            return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
        }

        const supabase = await getSupabaseServerClient()

        // 1. Fetch user token
        const { data: user } = await supabase
            .from("users")
            .select("access_token, username")
            .eq("id", userId)
            .single()

        if (!user?.access_token) {
            return NextResponse.json({ error: "User or access token not found" }, { status: 404 })
        }

        // 2. Fetch comment to know platform
        const { data: existingComment } = await supabase
            .from("post_comments")
            .select("*")
            .eq("id", commentId)
            .eq("user_id", userId)
            .single()

        const targetPlatform = platform || existingComment?.platform || 'instagram'

        // 3. Post reply to Meta Graph API
        const accessToken = decryptApiKey(user.access_token) || user.access_token
        const endpoint = targetPlatform === 'facebook'
            ? `https://graph.facebook.com/v21.0/${commentId}/comments?access_token=${encodeURIComponent(accessToken)}`
            : `https://graph.facebook.com/v21.0/${commentId}/replies?access_token=${encodeURIComponent(accessToken)}`

        const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: message.trim() })
        })

        const metaData = await res.json()

        if (metaData.error) {
            console.error("[Inbox Comments] Meta Reply Error:", metaData.error)
            return NextResponse.json({ error: metaData.error.message }, { status: 500 })
        }

        // 4. Update Supabase record
        const newReply = {
            id: metaData.id || `rep_${Date.now()}`,
            sender_id: user.username,
            sender_username: user.username,
            text: message.trim(),
            created_at: new Date().toISOString(),
            like_count: 0
        }

        const currentReplies = Array.isArray(existingComment?.replies) ? existingComment.replies : []
        const updatedReplies = [...currentReplies, newReply]

        await supabase
            .from("post_comments")
            .update({
                replies: updatedReplies,
                reply_count: updatedReplies.length,
                updated_at: new Date().toISOString()
            })
            .eq("id", commentId)

        return NextResponse.json({ success: true, reply: newReply })
    } catch (error) {
        console.error("[Inbox Comments] POST error:", error)
        return NextResponse.json({ error: "Failed to post comment reply" }, { status: 500 })
    }
}
