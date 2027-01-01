import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

const CACHE_HEADERS = { "Cache-Control": "private, max-age=15, stale-while-revalidate=45" }

export async function GET(request: NextRequest) {
    try {
        const authUserId = await resolveAuthenticatedUserId(request)
        if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

        const requestedUserId = request.nextUrl.searchParams.get("userId")
        if (requestedUserId && requestedUserId !== authUserId) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const userId = authUserId

        const supabase = getSupabaseAdmin()

        // Fast path: consolidated single-RPC query
        const { data: rpcData, error: rpcError } = await supabase.rpc("get_dashboard_stats", {
            p_user_id: Number(userId),
        })

        if (!rpcError && rpcData) {
            return NextResponse.json(rpcData, { headers: CACHE_HEADERS })
        }

        // Fallback if get_dashboard_stats RPC hasn't been applied to the database yet
        const automationsQuery = supabase
            .from("automations")
            .select("*", { count: "exact", head: true })
            .eq("user_id", userId)

        const activeQuery = supabase
            .from("automations")
            .select("*", { count: "exact", head: true })
            .eq("user_id", userId)
            .eq("is_active", true)

        const audienceQuery = supabase
            .from("conversations")
            .select("*", { count: "exact", head: true })
            .eq("user_id", userId)

        const sentQuery = supabase
            .from("messages")
            .select("*", { count: "exact", head: true })
            .eq("user_id", userId)
            .in("sender_type", ["user", "bot"])

        const recentQuery = supabase
            .from("messages")
            .select("id, content, created_at, sender_username, conversation_id, recipient:conversations(recipient_username)")
            .eq("user_id", userId)
            .in("sender_type", ["user", "bot"])
            .order("created_at", { ascending: false })
            .limit(5)

        const pulseQuery = supabase.rpc("get_workspace_insights", {
            p_user_id: Number(userId),
            p_days: 7,
        })

        const results = await Promise.all([
            automationsQuery,
            activeQuery,
            audienceQuery,
            sentQuery,
            recentQuery,
            pulseQuery,
        ])
        const failed = results.find(result => result.error)
        if (failed?.error) throw failed.error
        const [
            { count: automationsCount },
            { count: activeTriggersCount },
            { count: audienceCount },
            { count: messagesSentCount },
            { data: recentMessages },
            { data: pulse7d },
        ] = results

        return NextResponse.json({
            metrics: {
                totalAutomations: automationsCount || 0,
                activeTriggers: activeTriggersCount || 0,
                audienceReached: audienceCount || 0,
                messagesSent: messagesSentCount || 0,
            },
            pulse7d: pulse7d?.summary || null,
            recentActivity: recentMessages || []
        }, { headers: CACHE_HEADERS })
    } catch (error) {
        console.error("[v0] Stats error:", error)
        return NextResponse.json({ error: "Failed to fetch stats" }, { status: 500 })
    }
}
