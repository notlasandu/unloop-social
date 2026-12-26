import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"

const DEFAULT_LIMIT = 30
const MAX_LIMIT = 100

export async function GET(request: NextRequest) {
    try {
        const userId = request.nextUrl.searchParams.get("userId")
        const platform = request.nextUrl.searchParams.get("platform")
        const search = request.nextUrl.searchParams.get("search")
        const cursor = request.nextUrl.searchParams.get("cursor")
        const rawLimit = Number(request.nextUrl.searchParams.get("limit"))
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : DEFAULT_LIMIT

        if (!userId) return NextResponse.json({ error: "Missing userId" }, { status: 400 })

        const supabase = await getSupabaseServerClient()

        let query = supabase
            .from("conversations")
            .select("id, user_id, recipient_id, recipient_username, platform, thread_id, last_message_snippet, unread_count, last_message_at, active_automation_id, ai_playbook_status, ai_paused_until, ai_escalation_reason, ai_draft_reply, ai_potential_score, ai_heat_score, ai_lead_summary, ai_last_intent, ai_diagnostic_data, created_at, updated_at")
            .eq("user_id", userId)
            .order("last_message_at", { ascending: false })
            .limit(limit + 1)

        if (platform && platform !== "all") {
            query = query.eq("platform", platform)
        }

        if (search && search.trim()) {
            const q = search.trim()
            query = query.or(`recipient_username.ilike.%${q}%,last_message_snippet.ilike.%${q}%`)
        }

        if (cursor) {
            query = query.lt("last_message_at", cursor)
        }

        const { data: rows, error } = await query

        if (error) throw error

        const list = rows || []
        const hasMore = list.length > limit
        const items = hasMore ? list.slice(0, limit) : list
        const nextCursor = hasMore ? items[items.length - 1]?.last_message_at ?? null : null

        // Return array directly when no pagination params are requested for backwards compatibility,
        // or return paginated envelope when paginated=true is passed.
        if (request.nextUrl.searchParams.get("paginated") === "true") {
            return NextResponse.json({ items, nextCursor, hasMore })
        }

        return NextResponse.json(items)
    } catch (error) {
        console.error("[Inbox] Conversations GET error:", error)
        return NextResponse.json({ error: "Failed to fetch conversations" }, { status: 500 })
    }
}
