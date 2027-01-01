import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

export async function GET() {
  const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || "").trim()
  return NextResponse.json({
    configured: Boolean(publicKey && process.env.VAPID_PRIVATE_KEY?.trim()),
    publicKey: publicKey || null,
  })
}

export async function POST(request: NextRequest) {
  const userId = await resolveAuthenticatedUserId(request)
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const sub = body?.subscription
    const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint.trim() : ""
    const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh.trim() : ""
    const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth.trim() : ""

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const { error } = await supabase.from("push_subscriptions").upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: (request.headers.get("user-agent") || "").slice(0, 250),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    )

    if (error) {
      console.error("[push/subscribe] Upsert error:", error)
      return NextResponse.json({ error: "Failed to save subscription" }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[push/subscribe] POST error:", err)
    return NextResponse.json({ error: "Failed to subscribe" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const userId = await resolveAuthenticatedUserId(request)
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : ""
    const supabase = getSupabaseAdmin()

    if (endpoint) {
      await supabase.from("push_subscriptions").delete().eq("user_id", userId).eq("endpoint", endpoint)
    } else {
      await supabase.from("push_subscriptions").delete().eq("user_id", userId)
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[push/subscribe] DELETE error:", err)
    return NextResponse.json({ error: "Failed to unsubscribe" }, { status: 500 })
  }
}
