/**
 * Atomic, cross-instance webhook event deduplication backed by Postgres.
 *
 * Uses `webhook_dedup(event_key PRIMARY KEY)` so concurrent Vercel serverless
 * invocations receiving duplicate Meta webhook deliveries race on INSERT:
 * exactly one invocation succeeds (`true`) and all duplicates hit SQLSTATE
 * `23505` (`false`) and skip processing.
 *
 * Fails open (`true`) if the table has not been migrated yet or on transient
 * DB errors so real-time replies are never silently dropped.
 */
export async function claimWebhookEvent(supabase: any, eventKey: string): Promise<boolean> {
  if (!eventKey) return true
  try {
    const { error } = await supabase.from("webhook_dedup").insert({ event_key: eventKey })
    if (!error) return true
    if (error.code === "23505") return false
    console.warn(`[webhook-dedup] Failed to claim "${eventKey}" (${error.code || "err"}): ${error.message}`)
    return true
  } catch (err: any) {
    console.warn(`[webhook-dedup] Exception claiming "${eventKey}":`, err?.message || err)
    return true
  }
}
