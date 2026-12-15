import { fetchProfile } from "./instagram-api"
import { getSupabaseAdmin } from "./supabase-admin"

export interface LinkTrackingContext {
  userId: number
  automationId?: string | null
  recipientId?: string | null
  recipientUsername?: string | null
  triggerSource?: string
  platform?: "ig" | "fb"
  accessToken?: string
}

export function appendRefParam(rawUrl: string, refId: string): string {
  try {
    const url = new URL(rawUrl)
    url.searchParams.set("ref", refId)
    return url.toString()
  } catch {
    const sep = rawUrl.includes("?") ? "&" : "?"
    return `${rawUrl}${sep}ref=${encodeURIComponent(refId)}`
  }
}

function isHttpUrl(value: unknown): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim())
}

async function resolveRecipientUsername(ctx: LinkTrackingContext): Promise<string | null> {
  const direct = ctx.recipientUsername?.trim()
  if (direct && direct !== "User" && !direct.startsWith("cnt_")) {
    return direct
  }
  if (!ctx.recipientId) return direct || null

  try {
    const supabase = getSupabaseAdmin()
    const { data } = await supabase
      .from("conversations")
      .select("recipient_username")
      .eq("user_id", ctx.userId)
      .eq("recipient_id", ctx.recipientId)
      .limit(1)
      .maybeSingle()

    const cached = data?.recipient_username?.trim()
    if (cached && !cached.startsWith("cnt_")) return cached
  } catch {
    // Non-fatal: fall through to Graph API lookup
  }

  if (ctx.accessToken) {
    const profile = await fetchProfile(ctx.accessToken, ctx.recipientId, ctx.platform || "ig")
    if (profile?.username?.trim()) return profile.username.trim()
    if (profile?.name?.trim()) return profile.name.trim()
  }

  return direct || null
}

export async function createTrackedLink(
  targetUrl: string,
  ctx: LinkTrackingContext,
): Promise<string> {
  if (!isHttpUrl(targetUrl) || !ctx.recipientId) return targetUrl

  try {
    const supabase = getSupabaseAdmin()
    const recipientUsername = await resolveRecipientUsername(ctx)

    const { data, error } = await supabase
      .from("dm_link_executions")
      .insert({
        user_id: ctx.userId,
        automation_id: ctx.automationId || null,
        recipient_id: ctx.recipientId,
        recipient_username: recipientUsername,
        target_url: targetUrl.trim(),
        trigger_source: ctx.triggerSource || null,
        platform: ctx.platform || "ig",
      })
      .select("id")
      .single()

    if (error || !data?.id) {
      console.warn("[link-tracking] Failed to create dm_link_executions row:", error?.message)
      return targetUrl
    }

    return appendRefParam(targetUrl.trim(), data.id)
  } catch (err) {
    console.warn("[link-tracking] Unexpected error creating tracked link:", err)
    return targetUrl
  }
}

export async function injectTrackedLinks<T extends Record<string, any>>(
  content: T,
  ctx?: LinkTrackingContext,
): Promise<T> {
  if (!content || !ctx?.recipientId) return content

  const next: Record<string, any> = { ...content }

  if (isHttpUrl(content.link_url)) {
    next.link_url = await createTrackedLink(content.link_url, ctx)
  }

  if (Array.isArray(content.card?.elements)) {
    const elements = await Promise.all(
      content.card.elements.map(async (el: any) => {
        if (!Array.isArray(el?.buttons)) return el
        const buttons = await Promise.all(
          el.buttons.map(async (btn: any) => {
            if (btn?.type === "web_url" && isHttpUrl(btn.url)) {
              return { ...btn, url: await createTrackedLink(btn.url, ctx) }
            }
            return btn
          }),
        )
        return { ...el, buttons }
      }),
    )
    next.card = { ...content.card, elements }
  }

  return next as T
}
