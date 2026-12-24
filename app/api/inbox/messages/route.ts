import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"

const DEFAULT_LIMIT = 40
const MAX_LIMIT = 100

export async function GET(request: NextRequest) {
    try {
        const conversationId = request.nextUrl.searchParams.get("conversationId")
        const before = request.nextUrl.searchParams.get("before")
        const rawLimit = Number(request.nextUrl.searchParams.get("limit"))
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : DEFAULT_LIMIT

        if (!conversationId) return NextResponse.json({ error: "Missing conversationId" }, { status: 400 })

        const supabase = await getSupabaseServerClient()

        let query = supabase
            .from("messages")
            .select("id, conversation_id, user_id, sender_id, sender_username, content, platform, sender_type, attachments, status, is_from_instagram, created_at")
            .eq("conversation_id", conversationId)
            .order("created_at", { ascending: false })
            .limit(limit + 1)

        if (before) {
            query = query.lt("created_at", before)
        }

        const { data: rows, error } = await query

        if (error) throw error

        const list = rows || []
        const hasMore = list.length > limit
        const pageDesc = hasMore ? list.slice(0, limit) : list
        const items = pageDesc.reverse()
        const nextCursor = hasMore ? items[0]?.created_at ?? null : null

        if (request.nextUrl.searchParams.get("paginated") === "true") {
            return NextResponse.json({ items, nextCursor, hasMore })
        }

        return NextResponse.json(items)
    } catch (error) {
        console.error("[Inbox] Messages GET error:", error)
        return NextResponse.json({ error: "Failed to fetch messages" }, { status: 500 })
    }
}
