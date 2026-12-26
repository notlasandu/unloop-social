import { GoogleGenAI } from "@google/genai"
import type { AiScoringConfig } from "./ai-scoring-config"

export type IncomingDmRoute = "business_reply" | "casual_chat" | "escalate" | "ignore"

export interface IncomingDmDecisionResult {
  route: IncomingDmRoute
  needsRuleLookup: boolean
  needsContactOrLink: boolean
  potentialScore: number | null
  heatScore: number | null
  confidence: number
  tokensUsed: number
}

function toModelPath(model: string): string {
  const trimmed = model.trim()
  return trimmed.startsWith("models/") ? trimmed : `models/${trimmed}`
}

function isRateLimit(err: any): boolean {
  const msg = String(err?.message || err || "")
  const status = err?.status || err?.code
  return status === 429 || msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")
}

/**
 * Evaluates incoming DM intent, rule-lookup need, and contact/link need
 * in a single 0-output-token Decisions API call before marking the DM seen.
 */
export async function evaluateIncomingDmDecision(params: {
  apiKey: string
  decisionModel: string
  incomingMessage: string
  leadSummary?: string | null
  recentHistory?: string | null
  diagnosticSummary?: string | null
  scoringConfig?: AiScoringConfig | null
}): Promise<IncomingDmDecisionResult> {
  const failClosedEscalate: IncomingDmDecisionResult = {
    route: "escalate",
    needsRuleLookup: false,
    needsContactOrLink: false,
    potentialScore: null,
    heatScore: null,
    confidence: 0,
    tokensUsed: 0,
  }

  const ai = new GoogleGenAI({ apiKey: params.apiKey })
  const inputParts: string[] = []
  if (params.leadSummary?.trim()) inputParts.push(`LEAD SUMMARY:\n${params.leadSummary.trim()}`)
  if (params.diagnosticSummary?.trim()) inputParts.push(`DIAGNOSTIC FORM:\n${params.diagnosticSummary.trim()}`)
  if (params.recentHistory?.trim()) inputParts.push(`RECENT TURNS:\n${params.recentHistory.trim()}`)
  inputParts.push(`NEW CUSTOMER DM:\n${params.incomingMessage.trim()}`)
  const input = inputParts.join("\n\n")

  const questions: Record<string, any> = {
    route: {
      type: "choice" as const,
      instructions:
        "Classify how the account owner's DM assistant should handle the NEW CUSTOMER DM.",
      criteria: {
        business_reply:
          "Business inquiry, greeting ('hi', 'hello'), product/service answer, workflow/order volume answer, or link/setup help.",
        casual_chat:
          "Customer explicitly says they are just chatting casually with no business need (e.g. 'nikan katha kre', 'just saying hi'), light small talk, or simple thank-you/goodbye.",
        escalate:
          "Brand collab, affiliate, custom pricing/retainer, website audit, live meeting/call ping ('join meet', 'missed call'), frustrated/sensitive message, or complex follow-up requiring the human owner.",
        ignore:
          "Spam, troll, nonsensical test ('therumk nathi deyk kiyannada'), gibberish, or pure reaction.",
      },
    },
    needs_rule_lookup: {
      type: "choice" as const,
      instructions:
        "Does the NEW CUSTOMER DM ask for a specific Reel resource, keyword guide, or automated link they saw?",
      criteria: {
        yes: "Mentions a reel, post, comment keyword, guide, or asks to send a resource.",
        no: "General conversation, greeting, business answer, or casual chat.",
      },
    },
    needs_contact_or_link: {
      type: "choice" as const,
      instructions:
        "Does the NEW CUSTOMER DM ask for WhatsApp, email, booking link, or report a broken button/link?",
      criteria: {
        yes: "Asks for contact info, booking call link, or says button/link is missing or broken.",
        no: "Does not ask for contact details or links.",
      },
    },
  }

  if (params.scoringConfig?.enabled) {
    questions.potential = {
      type: "score" as const,
      instructions:
        "Score the lead's commercial potential / fit as a client (index 0 = score 1, index 4 = score 5) using the rubric.",
      criteria: params.scoringConfig.potentialCriteria,
    }
    questions.heat = {
      type: "score" as const,
      instructions:
        "Score the lead's current buying heat / readiness to take action right now (index 0 = score 1, index 4 = score 5) using the rubric.",
      criteria: params.scoringConfig.heatCriteria,
    }
  }

  const runWithModel = async (modelId: string) =>
    ai.decisions.create({
      api_version: "v1beta",
      model: toModelPath(modelId),
      input,
      questions,
    })

  let res: Awaited<ReturnType<typeof runWithModel>>
  try {
    res = await runWithModel(params.decisionModel)
  } catch (err: any) {
    if (isRateLimit(err) && params.decisionModel.trim() !== "gemini-decision-1") {
      try {
        res = await runWithModel("gemini-decision-1")
      } catch (fbErr: any) {
        console.warn("[decision-router] Pre-router fallback failed; escalating:", String(fbErr?.message || fbErr || "").slice(0, 140))
        return failClosedEscalate
      }
    } else {
      console.warn("[decision-router] Pre-router error; escalating:", String(err?.message || err || "").slice(0, 140))
      return failClosedEscalate
    }
  }

  const routeAns = res.answers?.route
  const ruleAns = res.answers?.needs_rule_lookup
  const linkAns = res.answers?.needs_contact_or_link
  const potentialAns = res.answers?.potential
  const heatAns = res.answers?.heat
  const tokensUsed = res.usage?.total_tokens ?? 0

  let route: IncomingDmRoute = "business_reply"
  let confidence = 0
  if (routeAns?.type === "choice") {
    confidence = routeAns.confidence
    if (routeAns.choice === "ignore" && confidence >= 0.70) {
      route = "ignore"
    } else if (routeAns.choice === "escalate" && confidence >= 0.70) {
      route = "escalate"
    } else if (routeAns.choice === "casual_chat" && confidence >= 0.65) {
      route = "casual_chat"
    }
  }

  const potentialScore =
    potentialAns?.type === "score"
      ? Math.min(5, Math.max(1, Math.round(potentialAns.score + 1)))
      : null
  const heatScore =
    heatAns?.type === "score"
      ? Math.min(5, Math.max(1, Math.round(heatAns.score + 1)))
      : null

  return {
    route,
    needsRuleLookup: ruleAns?.type === "choice" ? ruleAns.choice === "yes" : true,
    needsContactOrLink: linkAns?.type === "choice" ? linkAns.choice === "yes" : true,
    potentialScore,
    heatScore,
    confidence,
    tokensUsed,
  }
}

/**
 * Optional 0-output-token pre-send tone check to catch cheesy laughs,
 * street slang, stacked questions, or sales pitching during casual chat.
 */
export async function evaluateDraftToneGate(params: {
  apiKey: string
  toneGateModel: string
  draftReply: string
  intent?: "business_reply" | "casual_chat"
}): Promise<{ pass: boolean; tokensUsed: number }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey })
  try {
    const res = await ai.decisions.create({
      api_version: "v1beta",
      model: toModelPath(params.toneGateModel),
      input: `INTENT: ${params.intent || "business_reply"}\nDRAFT REPLY:\n${params.draftReply}`,
      questions: {
        tone_check: {
          type: "choice",
          instructions:
            "Evaluate whether DRAFT REPLY is calm, composed, and professional for a founder.",
          criteria: {
            pass: "Composed, polite, at most 1 question, no laughs ('haha', 'hehe', 'lol'), no street slang ('ela', 'machan', 'bn'), and no business pitching if INTENT is casual_chat.",
            fail: "Contains laughs ('hehe', 'haha', 'lol'), overly colloquial slang ('ela', 'eka nam kathawak'), multiple stacked questions, or pitches business during casual_chat.",
          },
        },
      },
    })

    const ans = res.answers?.tone_check
    const tokensUsed = res.usage?.total_tokens ?? 0
    if (ans?.type === "choice" && ans.choice === "fail" && ans.confidence >= 0.72) {
      return { pass: false, tokensUsed }
    }
    return { pass: true, tokensUsed }
  } catch (err: any) {
    console.warn("[decision-router] Tone gate skipped:", String(err?.message || err || "").slice(0, 120))
    return { pass: true, tokensUsed: 0 }
  }
}
