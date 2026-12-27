import { Client } from "@upstash/qstash"

export type AiDmIntent =
  | "business_reply"
  | "casual_chat"
  | "peer_close"
  | "self_serve_diagnostic"
  | "vip_book_call"
  | "post_diagnostic_ack"
  | "out_of_scope_decline"

export interface DelayedAiDmPayload {
  conversationId: string
  userId: number
  triggerMid: string
  platform: "ig" | "fb"
  recipientId: string
  intent?: AiDmIntent
  needsRuleLookup?: boolean
  needsContactOrLink?: boolean
  diagnosticAlreadySent?: boolean
  skipVoicePool?: boolean
  shouldUpdateSummary?: boolean
  traceId?: string | null
}

export function computeHumanDelaySeconds(minSec = 15, maxSec = 25): number {
  const low = Math.max(5, Math.min(60, Math.round(minSec || 15)))
  const high = Math.max(low, Math.min(90, Math.round(maxSec || 25)))
  return low + Math.floor(Math.random() * (high - low + 1))
}

function resolveBaseUrl(requestOrigin?: string): string {
  const envUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "") ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "")
  return (envUrl || requestOrigin || "http://localhost:3000").replace(/\/+$/, "")
}

export async function enqueueDelayedAiDm(
  payload: DelayedAiDmPayload,
  options: { delaySeconds?: number; requestOrigin?: string } = {},
): Promise<{ queued: boolean; mode: "qstash" | "local" | "skipped"; delaySeconds: number }> {
  const delaySeconds = options.delaySeconds ?? computeHumanDelaySeconds()
  const baseUrl = resolveBaseUrl(options.requestOrigin)
  const destinationUrl = `${baseUrl}/api/ai/process-dm`
  const token = process.env.QSTASH_TOKEN?.trim()

  if (token) {
    try {
      const client = new Client({ token })
      await client.publishJSON({
        url: destinationUrl,
        body: payload,
        delay: delaySeconds,
        retries: 1,
      })
      return { queued: true, mode: "qstash", delaySeconds }
    } catch (err) {
      console.error("[qstash] Failed to enqueue AI DM job:", err)
      return { queued: false, mode: "qstash", delaySeconds }
    }
  }

  // Local development fallback when QSTASH_TOKEN is not configured
  if (baseUrl.includes("localhost") || baseUrl.includes("127.0.0.1")) {
    setTimeout(() => {
      void fetch(destinationUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env.CRON_SECRET ? { "x-internal-secret": process.env.CRON_SECRET } : {}),
        },
        body: JSON.stringify(payload),
      }).catch((err) => console.error("[qstash-local] Failed to trigger process-dm:", err))
    }, delaySeconds * 1000)
    return { queued: true, mode: "local", delaySeconds }
  }

  console.warn("[qstash] QSTASH_TOKEN missing in non-local environment; skipping AI DM enqueue")
  return { queued: false, mode: "skipped", delaySeconds }
}
