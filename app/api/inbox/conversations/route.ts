import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

const DEFAULT_LIMIT = 30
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
        const search = request.nextUrl.searchParams.get("search")
        const cursor = request.nextUrl.searchParams.get("cursor")
        const rawLimit = Number(request.nextUrl.searchParams.get("limit"))
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : DEFAULT_LIMIT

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

        // Enrich generic "[Attachment]" snippets with the matched automation execution name
        const attachmentConvs = items.filter((c: any) => c.last_message_snippet === "[Attachment]")
        if (attachmentConvs.length > 0) {
            const recipientIds = Array.from(new Set(attachmentConvs.map((c: any) => c.recipient_id).filter(Boolean)))
            if (recipientIds.length > 0) {
                const { data: execs } = await supabase
                    .from("dm_link_executions")
                    .select("recipient_id, trigger_source, created_at, automations(name)")
                    .eq("user_id", userId)
                    .in("recipient_id", recipientIds)
                    .order("created_at", { ascending: false })
                    .limit(200)

                const execMap = new Map<string, any>()
                for (const ex of execs || []) {
                    if (!execMap.has(ex.recipient_id)) execMap.set(ex.recipient_id, ex)
                }

                for (const c of attachmentConvs) {
                    const ex = execMap.get(c.recipient_id)
                    if (ex) {
                        const autoName = ex.automations?.name
                        c.last_message_snippet =
                            ex.trigger_source === "ai_diagnostic_card"
                                ? "📋 Sent Business Diagnostic"
                                : autoName
                                  ? `⚡ Automation: ${autoName}`
                                  : "⚡ Sent Automation"
                    }
                }
            }
        }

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
