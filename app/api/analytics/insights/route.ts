import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"

const ALLOWED_DAYS = new Set([7, 30, 90])

export async function GET(request: NextRequest) {
    try {
        const userId = request.nextUrl.searchParams.get("userId")
        if (!userId) return NextResponse.json({ error: "Missing userId" }, { status: 400 })

        const rawDays = Number(request.nextUrl.searchParams.get("days"))
        const days = ALLOWED_DAYS.has(rawDays) ? rawDays : 30

        const supabase = await getSupabaseServerClient()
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
