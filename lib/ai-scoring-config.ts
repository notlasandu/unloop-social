export type VipRoutingAction = "priority_call_pitch" | "escalate_with_draft"

export interface AiScoringConfig {
  enabled: boolean
  potentialCriteria: [string, string, string, string, string]
  heatCriteria: [string, string, string, string, string]
  nonLeadMaxPotential: number
  maxNonLeadReplies: number
  selfServeMinPotential: number
  selfServeMaxPotential: number
  selfServeMinHeat: number
  vipMinPotential: number
  vipMinHeat: number
  vipAction: VipRoutingAction
}

export const DEFAULT_SCORING_CONFIG: AiScoringConfig = {
  enabled: true,
  potentialCriteria: [
    "Non-lead: fellow automation/AI builder, developer peer picking brains about tools/stack, competitor, student, or spam.",
    "Low-ticket / very early solo: brand-new side hustle, <5 orders/projects per month, no team, minimal budget.",
    "Growing solo / small business: active product or service business with real manual workload (5-25 orders/projects/mo).",
    "Established SME: active business with a team (3-15 staff) or steady volume (25+ orders/projects/mo) and clear manual bottlenecks.",
    "High-value SME / enterprise: established company (15+ staff, manufacturing, multi-property, agency, high volume) with urgent operational pain.",
  ],
  heatCriteria: [
    "Cold: vague 1-word greeting, emoji, off-topic remark, or just browsing.",
    "Lukewarm: general curiosity or surface-level question without sharing their own business pain.",
    "Warm: shared their business model, team/order volume, or a concrete manual bottleneck.",
    "Hot: asking how to work together, pricing, diagnostic link, or expressing clear urgency to fix their workflow.",
    "Ready to close: explicitly asking to book a meeting/call, sharing WhatsApp/email, or completed the diagnostic form.",
  ],
  nonLeadMaxPotential: 1,
  maxNonLeadReplies: 1,
  selfServeMinPotential: 2,
  selfServeMaxPotential: 3,
  selfServeMinHeat: 3,
  vipMinPotential: 4,
  vipMinHeat: 3,
  vipAction: "priority_call_pitch",
}

function clampScore(val: unknown, fallback: number, min = 1, max = 5): number {
  const n = Number(val)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function normalizeCriteriaTuple(
  raw: unknown,
  fallback: [string, string, string, string, string],
): [string, string, string, string, string] {
  if (!Array.isArray(raw)) return [...fallback] as [string, string, string, string, string]
  const out = fallback.map((def, idx) => {
    const item = typeof raw[idx] === "string" ? raw[idx].trim() : ""
    return item || def
  })
  return out as [string, string, string, string, string]
}

export function normalizeScoringConfig(raw: unknown): AiScoringConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SCORING_CONFIG }
  const obj = raw as Record<string, unknown>

  const nonLeadMaxPotential = clampScore(obj.nonLeadMaxPotential, DEFAULT_SCORING_CONFIG.nonLeadMaxPotential, 0, 3)
  const selfServeMinPotential = clampScore(obj.selfServeMinPotential, DEFAULT_SCORING_CONFIG.selfServeMinPotential, 1, 5)
  const selfServeMaxPotential = Math.max(
    selfServeMinPotential,
    clampScore(obj.selfServeMaxPotential, DEFAULT_SCORING_CONFIG.selfServeMaxPotential, 1, 5),
  )

  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : DEFAULT_SCORING_CONFIG.enabled,
    potentialCriteria: normalizeCriteriaTuple(obj.potentialCriteria, DEFAULT_SCORING_CONFIG.potentialCriteria),
    heatCriteria: normalizeCriteriaTuple(obj.heatCriteria, DEFAULT_SCORING_CONFIG.heatCriteria),
    nonLeadMaxPotential,
    maxNonLeadReplies: clampScore(obj.maxNonLeadReplies, DEFAULT_SCORING_CONFIG.maxNonLeadReplies, 0, 5),
    selfServeMinPotential,
    selfServeMaxPotential,
    selfServeMinHeat: clampScore(obj.selfServeMinHeat, DEFAULT_SCORING_CONFIG.selfServeMinHeat, 1, 5),
    vipMinPotential: clampScore(obj.vipMinPotential, DEFAULT_SCORING_CONFIG.vipMinPotential, 2, 5),
    vipMinHeat: clampScore(obj.vipMinHeat, DEFAULT_SCORING_CONFIG.vipMinHeat, 1, 5),
    vipAction:
      obj.vipAction === "escalate_with_draft" || obj.vipAction === "priority_call_pitch"
        ? obj.vipAction
        : DEFAULT_SCORING_CONFIG.vipAction,
  }
}
