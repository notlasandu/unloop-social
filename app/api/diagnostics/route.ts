import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

const DEFAULT_LIMIT = 15
const MAX_LIMIT = 50

export async function GET(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const sp = request.nextUrl.searchParams
    const requestedUserId = sp.get("userId")
    if (requestedUserId && requestedUserId !== authUserId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const userId = authUserId

    const supabase = getSupabaseAdmin()

    // Lazy detail lookup when clicking a single webhook/AI event row
    const eventId = sp.get("eventId")
    if (eventId) {
      const { data: ev, error } = await supabase
        .from("webhook_events")
        .select("id, event_type, user_id, data, processed_at")
        .eq("id", eventId)
        .maybeSingle()

      if (error) throw error
      if (!ev) return NextResponse.json({ error: "Event not found" }, { status: 404 })
      if (ev.user_id && String(ev.user_id) !== authUserId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }

      let replyPreview: string | null = null
      const evData = (ev.data || {}) as Record<string, any>
      if (ev.event_type === "ai_reply_sent" && evData.messageId) {
        const { data: msg } = await supabase
          .from("messages")
          .select("content")
          .eq("id", evData.messageId)
          .maybeSingle()
        replyPreview = msg?.content || null
      } else if (ev.event_type === "ai_shadow_draft" && evData.conversationId) {
        const { data: conv } = await supabase
          .from("conversations")
          .select("ai_draft_reply")
          .eq("id", evData.conversationId)
          .maybeSingle()
        replyPreview = conv?.ai_draft_reply || null
      }

      return NextResponse.json({ event: { ...ev, replyPreview } })
    }

    const rawLimit = Number(sp.get("limit"))
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : DEFAULT_LIMIT
    const eventsPage = Math.max(1, Number(sp.get("eventsPage")) || 1)
    const linksPage = Math.max(1, Number(sp.get("linksPage")) || 1)
    const unlocksPage = Math.max(1, Number(sp.get("unlocksPage")) || 1)
    const section = sp.get("section") // optional: "events" | "links" | "unlocks"

    const fetchEvents = !section || section === "events"
    const fetchLinks = !section || section === "links"
    const fetchUnlocks = !section || section === "unlocks"

    const [eventsRes, unlocksRes, linksRes] = await Promise.all([
      fetchEvents
        ? supabase
            .from("webhook_events")
            .select("id, event_type, user_id, processed_at")
            .order("processed_at", { ascending: false })
            .range((eventsPage - 1) * limit, eventsPage * limit)
        : Promise.resolve({ data: null, error: null }),
      fetchUnlocks
        ? supabase
            .from("unlock_attempts")
            .select("key, count, updated_at")
            .order("updated_at", { ascending: false })
            .range((unlocksPage - 1) * limit, unlocksPage * limit)
        : Promise.resolve({ data: null, error: null }),
      fetchLinks
        ? supabase
            .from("dm_link_executions")
            .select("id, automation_id, recipient_id, recipient_username, target_url, trigger_source, platform, created_at")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .range((linksPage - 1) * limit, linksPage * limit)
        : Promise.resolve({ data: null, error: null }),
    ])

    if (eventsRes.error) throw eventsRes.error
    if (unlocksRes.error) throw unlocksRes.error
    if (linksRes.error) throw linksRes.error

    const slicePage = <T,>(rows: T[] | null) => {
      const list = rows || []
      return {
        items: list.slice(0, limit),
        hasMore: list.length > limit,
      }
    }

    return NextResponse.json(
      {
        limit,
        events: fetchEvents ? { page: eventsPage, ...slicePage(eventsRes.data) } : undefined,
        unlocks: fetchUnlocks ? { page: unlocksPage, ...slicePage(unlocksRes.data) } : undefined,
        links: fetchLinks ? { page: linksPage, ...slicePage(linksRes.data) } : undefined,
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
