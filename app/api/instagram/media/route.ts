import { after, type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"

const MEDIA_CACHE_TTL_MS = 5 * 60 * 1000
const RESPONSE_HEADERS = { "Cache-Control": "private, max-age=60, stale-while-revalidate=300" }

export async function GET(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const searchParams = request.nextUrl.searchParams
    const requestedUserId = searchParams.get("userId")
    if (requestedUserId && requestedUserId !== authUserId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const userId = authUserId
    const forceRefresh = searchParams.get("refresh") === "true"

    const supabase = getSupabaseAdmin()

    // 0. Serve from public.media_cache if fresh (< 5 minutes) and not forced
    if (!forceRefresh) {
      const { data: cachedRows } = await supabase
        .from("media_cache")
        .select("media_id, media_type, caption, image_url, video_url, permalink, timestamp, cached_at")
        .eq("user_id", userId)
        .order("timestamp", { ascending: false })
        .limit(48)

      if (cachedRows && cachedRows.length > 0) {
        const newestCachedAt = cachedRows.reduce((max, row) => {
          const ts = row.cached_at ? Date.parse(row.cached_at) : 0
          return ts > max ? ts : max
        }, 0)

        if (Date.now() - newestCachedAt < MEDIA_CACHE_TTL_MS) {
          const cachedNormalized = cachedRows
            .filter((m) => typeof m.image_url === "string" && m.image_url.length > 0)
            .map((m) => ({
              id: m.media_id,
              caption: m.caption,
              media_type: m.media_type,
              media_url: m.video_url || m.image_url,
              thumbnail_url: m.image_url,
              permalink: m.permalink,
              timestamp: m.timestamp,
              image_url: m.image_url,
            }))

          return NextResponse.json({ data: cachedNormalized, cached: true }, { headers: RESPONSE_HEADERS })
        }
      }
    }

    // 1. Get Access Token, IG Business Account ID, and FB Page ID
    const { data: user } = await supabase
      .from("users")
      .select("access_token, business_account_id, page_id")
      .eq("id", userId)
      .single()

    if (!user?.access_token) {
      return NextResponse.json({ error: "Instagram not connected" }, { status: 401 })
    }

    if (!user?.business_account_id && !user?.page_id) {
      return NextResponse.json({ error: "No accounts linked to this profile" }, { status: 400 })
    }

    // 2. Fetch Media Concurrently
    const accessToken = decryptApiKey(user.access_token) || user.access_token
    const promises = []

    if (user.business_account_id) {
      const igUrl = `https://graph.facebook.com/v20.0/${user.business_account_id}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp&limit=24&access_token=${encodeURIComponent(accessToken)}`
      promises.push(
        fetch(igUrl, { cache: "no-store" })
          .then((res) => res.json())
          .then((data) => ({ source: "ig", data }))
          .catch((err) => ({ source: "ig", error: err })),
      )
    }

    if (user.page_id) {
      const fbUrl = `https://graph.facebook.com/v20.0/${user.page_id}/posts?fields=id,message,created_time,full_picture,permalink_url&limit=24&access_token=${encodeURIComponent(accessToken)}`
      promises.push(
        fetch(fbUrl, { cache: "no-store" })
          .then((res) => res.json())
          .then((data) => ({ source: "fb", data }))
          .catch((err) => ({ source: "fb", error: err })),
      )
    }

    const results = await Promise.all(promises)
    let allMedia: any[] = []

    for (const result of results as any[]) {
      if (result.error || result.data?.error) {
        console.error(`[v0] ${result.source.toUpperCase()} Media Error:`, result.error || result.data.error)
        if (result.data?.error?.code === 190) {
          return NextResponse.json({ error: "Session Expired. Please Logout & Login." }, { status: 401 })
        }
        continue
      }

      if (result.source === "ig") {
        const igMedia = (result.data.data || []).map((m: any) => ({
          ...m,
          image_url: m.thumbnail_url || m.media_url || null,
        }))
        allMedia = [...allMedia, ...igMedia]
      } else if (result.source === "fb") {
        const fbMedia = (result.data.data || []).map((p: any) => ({
          id: p.id,
          caption: p.message,
          media_type: "FB_POST",
          media_url: p.full_picture,
          thumbnail_url: p.full_picture,
          permalink: p.permalink_url,
          timestamp: p.created_time,
          image_url: p.full_picture || null,
        }))
        allMedia = [...allMedia, ...fbMedia]
      }
    }

    const normalized = allMedia
      .filter((m: any) => typeof m.image_url === "string" && m.image_url.length > 0)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())

    // Persist to media_cache asynchronously after response is sent
    if (normalized.length > 0) {
      const nowIso = new Date().toISOString()
      const rows = normalized.map((m) => ({
        user_id: Number(userId),
        media_id: String(m.id),
        media_type: String(m.media_type || "IMAGE"),
        caption: m.caption ?? null,
        image_url: m.image_url ?? null,
        video_url: m.media_type === "VIDEO" ? (m.media_url ?? null) : null,
        permalink: m.permalink ?? null,
        timestamp: m.timestamp ?? nowIso,
        cached_at: nowIso,
      }))

      after(async () => {
        try {
          await supabase.from("media_cache").upsert(rows, { onConflict: "user_id,media_id" })
        } catch (err) {
          console.warn("[media] Failed to update media_cache:", err)
        }
      })
    }

    return NextResponse.json({ data: normalized }, { headers: RESPONSE_HEADERS })
  } catch (error) {
    console.error("[v0] Server Error:", error)
    return NextResponse.json({ error: "Server Error" }, { status: 500 })
  }
}
