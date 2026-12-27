import { getSupabaseAdmin } from "./supabase-admin"

export interface ServerErrorLogInput {
  supabase?: any
  eventType: string
  scope: string
  userId?: number | null
  error?: unknown
  data?: Record<string, any>
}

/**
 * Logs an error to both Vercel server logs (`console.error`) and Supabase
 * `webhook_events` so failures are always visible in both places.
 */
export async function logServerError(input: ServerErrorLogInput): Promise<void> {
  const errMsg =
    input.error instanceof Error
      ? input.error.message
      : input.error != null
        ? String(input.error)
        : undefined

  const payload = {
    ...(input.data || {}),
    ...(errMsg ? { error: errMsg.slice(0, 400) } : {}),
  }

  console.error(`[${input.scope}] ${input.eventType}:`, JSON.stringify(payload))

  try {
    const sb = input.supabase || getSupabaseAdmin()
    const { error: dbErr } = await sb.from("webhook_events").insert({
      event_type: input.eventType,
      user_id: input.userId ?? null,
      data: payload,
    })
    if (dbErr) {
      console.error(`[error-logger] Failed to insert ${input.eventType} into webhook_events:`, dbErr.message)
    }
  } catch (err: any) {
    console.error(`[error-logger] Unexpected insert error for ${input.eventType}:`, String(err?.message || err || "").slice(0, 200))
  }
}
