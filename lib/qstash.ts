import { Client, Receiver } from "@upstash/qstash"
import type { NextRequest } from "next/server"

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

export interface FollowRecheckPayload {
  userId: number
  automationId: string
  senderId: string
  conversationId?: string | null
  platform: "ig" | "fb"
  dmPlatform: "instagram" | "facebook"
}

export interface DelayedAutomationSendPayload {
  userId: number
  automationId: string
  recipient: { id?: string; comment_id?: string }
  senderId: string
  recipientUsername?: string | null
  triggerSource: "comment" | "dm" | "story"
  platform: "ig" | "fb"
  dmPlatform: "instagram" | "facebook"
  conversationId?: string | null
  rawContent: any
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

export async function verifyQstashRequest(request: NextRequest, rawBody: string): Promise<boolean> {
  const sig = request.headers.get("upstash-signature")
  const currentKey = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim()
  const nextKey = process.env.QSTASH_NEXT_SIGNING_KEY?.trim()

  if (sig && currentKey) {
    const receiver = new Receiver({
      currentSigningKey: currentKey,
      nextSigningKey: nextKey || currentKey,
    })
    try {
      return await receiver.verify({ signature: sig, body: rawBody })
    } catch {
      return false
    }
  }

  // Allow local-dev fallback when QStash keys are not configured on localhost
  const host = request.headers.get("host") || ""
  if (!currentKey && (host.startsWith("localhost") || host.startsWith("127.0.0.1"))) {
    const secret = process.env.CRON_SECRET
    if (!secret) return true
    return request.headers.get("x-internal-secret") === secret
  }

  return false
}

export function hasQstashConfigured(requestOrigin?: string): boolean {
  if (process.env.QSTASH_TOKEN?.trim()) return true
  const baseUrl = resolveBaseUrl(requestOrigin)
  return baseUrl.includes("localhost") || baseUrl.includes("127.0.0.1")
}

async function publishDelayedJson<T>(
  path: string,
  payload: T,
  delaySeconds: number,
  requestOrigin?: string,
): Promise<{ queued: boolean; mode: "qstash" | "local" | "skipped"; delaySeconds: number }> {
  const baseUrl = resolveBaseUrl(requestOrigin)
  const destinationUrl = `${baseUrl}${path}`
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
      console.error(`[qstash] Failed to enqueue ${path}:`, err)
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
      }).catch((err) => console.error(`[qstash-local] Failed to trigger ${path}:`, err))
    }, delaySeconds * 1000)
    return { queued: true, mode: "local", delaySeconds }
  }

  console.warn(`[qstash] QSTASH_TOKEN missing in non-local environment; skipping ${path} enqueue`)
  return { queued: false, mode: "skipped", delaySeconds }
}

export async function enqueueDelayedAiDm(
  payload: DelayedAiDmPayload,
  options: { delaySeconds?: number; requestOrigin?: string } = {},
) {
  const delaySeconds = options.delaySeconds ?? computeHumanDelaySeconds()
  return publishDelayedJson("/api/ai/process-dm", payload, delaySeconds, options.requestOrigin)
}

export async function enqueueFollowRecheck(
  payload: FollowRecheckPayload,
  options: { delaySeconds?: number; requestOrigin?: string } = {},
) {
  const delaySeconds = options.delaySeconds ?? 18
  return publishDelayedJson("/api/instagram/follow-recheck", payload, delaySeconds, options.requestOrigin)
}

export async function enqueueDelayedAutomationSend(
  payload: DelayedAutomationSendPayload,
  options: { delaySeconds: number; requestOrigin?: string },
) {
  return publishDelayedJson("/api/instagram/send-delayed", payload, options.delaySeconds, options.requestOrigin)
}
