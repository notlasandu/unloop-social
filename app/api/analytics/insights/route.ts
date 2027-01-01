import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

const ALLOWED_DAYS = new Set([7, 30, 90])

export async function GET(request: NextRequest) {
    try {
        const authUserId = await resolveAuthenticatedUserId(request)
        if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

        const requestedUserId = request.nextUrl.searchParams.get("userId")
        if (requestedUserId && requestedUserId !== authUserId) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const userId = authUserId

        const rawDays = Number(request.nextUrl.searchParams.get("days"))
        const days = ALLOWED_DAYS.has(rawDays) ? rawDays : 30

        const supabase = getSupabaseAdmin()
        const { data, error } = await supabase.rpc("get_workspace_insights", {
            p_user_id: Number(userId),
            p_days: days,
        })

        if (error) throw error

        return NextResponse.json(data, {
            headers: { "Cache-Control": "private, max-age=30" },
        })
    } catch (error) {
        console.error("[Insights] GET error:", error)
        return NextResponse.json({ error: "Failed to fetch insights" }, { status: 500 })
    }
}
