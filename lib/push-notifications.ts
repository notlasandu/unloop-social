import * as webpush from "web-push"
import { getSupabaseAdmin } from "@/lib/supabase-admin"

export interface PushNotificationPayload {
  title: string
  body: string
  href?: string
  tag?: string
  kind?: "escalated" | "error" | "quota" | "ai_ignored" | "draft"
}

let vapidConfigured = false

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true
  const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY)?.trim()
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim()
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:alerts@unloop.social"

  if (!publicKey || !privateKey) {
    return false
  }

  webpush.setVapidDetails(subject, publicKey, privateKey)
  vapidConfigured = true
  return true
}

/**
 * Send a Web Push notification to all registered browser subscriptions for a user.
 * Automatically prunes expired (404/410) subscriptions. Safe to call fire-and-forget.
 */
export async function sendPushToUser(
  userId: number | string | null | undefined,
  payload: PushNotificationPayload,
): Promise<{ sent: number; failed: number }> {
  if (!userId) return { sent: 0, failed: 0 }
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0 }
  }

  try {
    const supabase = getSupabaseAdmin()
    const { data: subs, error } = await supabase
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", userId)

    if (error || !subs || subs.length === 0) {
      return { sent: 0, failed: 0 }
    }

    const body = JSON.stringify({
      title: payload.title,
      body: payload.body,
      href: payload.href || "/dashboard",
      tag: payload.tag || `unloop-${payload.kind || "alert"}`,
      kind: payload.kind || "error",
    })

    let sent = 0
    let failed = 0
    const staleIds: string[] = []

    await Promise.all(
      subs.map(async (sub: any) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            body,
          )
          sent += 1
        } catch (err: any) {
          failed += 1
          const status = err?.statusCode
          if (status === 404 || status === 410) {
            staleIds.push(sub.id)
          } else {
            console.warn(`[push] Failed to deliver to ${sub.endpoint?.slice(0, 48)}:`, err?.message || err)
          }
        }
      }),
    )

    if (staleIds.length > 0) {
      await supabase.from("push_subscriptions").delete().in("id", staleIds)
    }

    return { sent, failed }
  } catch (err: any) {
    console.warn("[push] sendPushToUser error:", err?.message || err)
    return { sent: 0, failed: 0 }
  }
}
