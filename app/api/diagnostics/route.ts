import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"

export async function GET(request: NextRequest) {
  try {
    const userId = request.nextUrl.searchParams.get("userId")
    if (!userId) {
      return NextResponse.json({ error: "Missing userId" }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()

    const [eventsRes, unlocksRes, linksRes] = await Promise.all([
      supabase
        .from("webhook_events")
        .select("id, event_type, user_id, data, processed_at")
        .order("processed_at", { ascending: false })
        .limit(25),
      supabase
        .from("unlock_attempts")
        .select("key, count, updated_at")
        .order("updated_at", { ascending: false })
        .limit(20),
      supabase
        .from("dm_link_executions")
        .select("id, automation_id, recipient_id, recipient_username, target_url, trigger_source, platform, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(20),
    ])

    if (eventsRes.error) throw eventsRes.error
    if (unlocksRes.error) throw unlocksRes.error
    if (linksRes.error) throw linksRes.error

    return NextResponse.json(
      {
        webhookEvents: eventsRes.data || [],
        unlockAttempts: unlocksRes.data || [],
        linkExecutions: linksRes.data || [],
      },
      { headers: { "Cache-Control": "private, max-age=10, stale-while-revalidate=30" } },
    )
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load diagnostics" },
      { status: 500 },
    )
  }
}
