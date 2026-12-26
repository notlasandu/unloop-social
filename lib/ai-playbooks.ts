import type { AutomationAIPlaybook, PlaybookPreset } from "./types"

export const PLAYBOOK_PRESETS: Record<
  Exclude<PlaybookPreset, "custom">,
  { label: string; goal: string; beats: string[]; completionUrl: string; escalateWhen: string }
> = {
  bottleneck_to_call: {
    label: "Open Up -> 15m Diagnostic",
    goal: "Learn what business they run, uncover their biggest manual bottleneck, and offer a free 15-min diagnostic call.",
    beats: [
      "Acknowledge their reply briefly and ask what kind of business they run (or team/order volume if already shared).",
      "Ask what their biggest manual bottleneck is right now (proposals, client onboarding, inquiries, or order tracking).",
      "Validate the bottleneck and offer a free 15-min screen-share to map out the system (no pressure, can DIY with AI or get help).",
      "Send the tracked diagnostic booking link and tell them to fill the quick diagnosis + use a working email.",
    ],
    completionUrl: "",
    escalateWhen: "User asks for a custom quote, website audit, or brand collab.",
  },
  tool_validation: {
    label: "Tool / Idea Validation",
    goal: "Confirm their business type & monthly volume, ask if this free tool fits their workflow, and deliver the preview guide.",
    beats: [
      "Confirm whether they run a product or service business and roughly how many orders/projects they handle per month.",
      "Share that the tool is free and built for businesses like theirs, and ask if it fits their current workflow.",
      "Thank them for the feedback, say you'll update them on release, and send the preview guide link.",
    ],
    completionUrl: "",
    escalateWhen: "User asks for custom enterprise features or paid setup.",
  },
  niche_resource: {
    label: "Niche-Tailored Prompt / Guide",
    goal: "Learn their specific service niche, explain why the system saves time for it, and deliver the setup guide.",
    beats: [
      "Ask what specific service or niche they deliver.",
      "Briefly confirm how the workflow saves time for that niche and deliver the setup guide link.",
      "Invite them to message if they get stuck implementing it.",
    ],
    completionUrl: "",
    escalateWhen: "User asks you to build a custom system for a fee.",
  },
}

export function getPacificDateString(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date)
}

export interface QuotaComputeInput {
  manualLevel: number
  autoThrottle: boolean
  tokensUsedToday: number
  requestsUsedToday: number
  dailyTokenBudget: number
  dailyRequestBudget: number
  resetDate: string | null | undefined
  quotaExhaustedUntil: string | null | undefined
}

export interface EffectiveQuotaState {
  effectiveLevel: 0 | 1 | 2 | 3
  tokensUsedToday: number
  requestsUsedToday: number
  usagePct: number
  throttledReason: string | null
}

export function computeEffectiveTalkativeness(input: QuotaComputeInput): EffectiveQuotaState {
  const manual = Math.min(3, Math.max(1, Math.round(input.manualLevel || 2))) as 1 | 2 | 3
  const todayPt = getPacificDateString()
  const isStaleDay = !input.resetDate || input.resetDate < todayPt
  const tokens = isStaleDay ? 0 : Math.max(0, input.tokensUsedToday || 0)
  const requests = isStaleDay ? 0 : Math.max(0, input.requestsUsedToday || 0)

  if (input.quotaExhaustedUntil && new Date(input.quotaExhaustedUntil).getTime() > Date.now()) {
    return {
      effectiveLevel: 0,
      tokensUsedToday: tokens,
      requestsUsedToday: requests,
      usagePct: 100,
      throttledReason: "Gemini daily quota exhausted until midnight PT",
    }
  }

  const tokenBudget = Math.max(1000, input.dailyTokenBudget || 1000000)
  const reqBudget = Math.max(10, input.dailyRequestBudget || 500)
  const usagePct = Math.min(100, Math.round(Math.max(tokens / tokenBudget, requests / reqBudget) * 100))

  if (!input.autoThrottle) {
    return { effectiveLevel: manual, tokensUsedToday: tokens, requestsUsedToday: requests, usagePct, throttledReason: null }
  }

  if (usagePct >= 100) {
    return {
      effectiveLevel: 0,
      tokensUsedToday: tokens,
      requestsUsedToday: requests,
      usagePct: 100,
      throttledReason: "Daily Gemini budget reached",
    }
  }
  if (usagePct >= 85) {
    return {
      effectiveLevel: 1,
      tokensUsedToday: tokens,
      requestsUsedToday: requests,
      usagePct,
      throttledReason: "Auto-throttled to Brief (85%+ quota used)",
    }
  }
  if (usagePct >= 60) {
    const stepped = Math.max(1, manual - 1) as 1 | 2 | 3
    return {
      effectiveLevel: stepped,
      tokensUsedToday: tokens,
      requestsUsedToday: requests,
      usagePct,
      throttledReason: stepped < manual ? "Auto-stepped down 1 level (60%+ quota used)" : null,
    }
  }

  return { effectiveLevel: manual, tokensUsedToday: tokens, requestsUsedToday: requests, usagePct, throttledReason: null }
}

const IGNORED_PROFILE_KEYS = new Set([
  "default_opt_in_message",
  "default_opt_in_button",
  "default_follow_gate_message",
])

export function formatBusinessProfile(aiContext?: string | null): string {
  if (!aiContext?.trim()) return ""
  try {
    const parsed = JSON.parse(aiContext) as Record<string, string>
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.entries(parsed)
        .filter(([k, v]) => !IGNORED_PROFILE_KEYS.has(k) && typeof v === "string" && v.trim())
        .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v.trim()}`)
        .join("\n")
    }
  } catch {
    // Plain-text fallback
  }
  return aiContext.trim()
}

export function normalizePlaybook(raw: unknown): AutomationAIPlaybook | null {
  if (!raw || typeof raw !== "object") return null
  const p = raw as Partial<AutomationAIPlaybook>
  if (!p.enabled) return null
  return {
    enabled: true,
    preset: p.preset || "bottleneck_to_call",
    goal: (p.goal || "").trim(),
    hookQuestion: p.hookQuestion?.trim(),
    beats: Array.isArray(p.beats) ? p.beats.filter((b): b is string => typeof b === "string" && b.trim().length > 0) : [],
    completionUrl: p.completionUrl?.trim(),
    escalateWhen: p.escalateWhen?.trim(),
  }
}
