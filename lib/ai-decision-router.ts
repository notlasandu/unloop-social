import { GoogleGenAI } from "@google/genai"
import type { AiScoringConfig } from "./ai-scoring-config"
import { logServerError } from "./error-logger"

export type IncomingDmRoute =
  | "business_reply"
  | "casual_chat"
  | "out_of_scope_service"
  | "form_or_booking_confirmed"
  | "escalate"
  | "ignore"

export interface IncomingDmDecisionResult {
  route: IncomingDmRoute
  needsRuleLookup: boolean
  needsContactOrLink: boolean
  isAiIdentityQuestion: boolean
  shouldUpdateSummaryAndScore: boolean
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
  supabase?: any
  userId?: number
}): Promise<IncomingDmDecisionResult> {
  const failClosedEscalate: IncomingDmDecisionResult = {
    route: "escalate",
    needsRuleLookup: false,
    needsContactOrLink: false,
    isAiIdentityQuestion: false,
    shouldUpdateSummaryAndScore: true,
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
          "Business inquiry, greeting ('hi', 'hello'), product/service answer, workflow/order volume answer, asking if you are AI/bot, or link/setup help.",
        out_of_scope_service:
          "Customer asks for video editing, social media content creation/management, graphic design, or marketing agency work (outside business workflow automation).",
        form_or_booking_confirmed:
          "Customer says they completed/submitted the diagnostic form or booked a call (e.g. 'hari complete kara', 'done', 'I filled it', 'booked').",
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
        no: "General conversation, greeting, business answer, AI identity question, or casual chat.",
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
    is_ai_identity_question: {
      type: "choice" as const,
      instructions:
        "Is the NEW CUSTOMER DM asking whether you are an AI, bot, or automated assistant (e.g. 'oya ai da?', 'chatbot kenekda', 'are you a bot?')?",
      criteria: {
        yes: "Asks whether the responder is AI, a chatbot, or a human.",
        no: "Not asking about AI/bot identity.",
      },
    },
    has_new_business_facts: {
      type: "choice" as const,
      instructions:
        "Does the NEW CUSTOMER DM reveal new business or buying facts worth updating the CRM summary or Fit/Heat score?",
      criteria: {
        yes: "Reveals business type, team/order volume, bottleneck, timeline, budget, clear buying intent, or clear disqualification.",
        no: "Greeting ('hi'), video compliment ('patta videos'), casual small talk, short acknowledgment ('ok', 'thanks'), or repeated info with no new business facts.",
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
        void logServerError({
          supabase: params.supabase,
          eventType: "ai_decision_error",
          scope: "decision-router",
          userId: params.userId,
          error: fbErr,
          data: { stage: "pre_router_fallback", model: "gemini-decision-1" },
        })
        return failClosedEscalate
      }
    } else {
      void logServerError({
        supabase: params.supabase,
        eventType: "ai_decision_error",
        scope: "decision-router",
        userId: params.userId,
        error: err,
        data: { stage: "pre_router", model: params.decisionModel },
      })
      return failClosedEscalate
    }
  }

  const routeAns = res.answers?.route
  const ruleAns = res.answers?.needs_rule_lookup
  const linkAns = res.answers?.needs_contact_or_link
  const identityAns = res.answers?.is_ai_identity_question
  const factsAns = res.answers?.has_new_business_facts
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
    } else if (routeAns.choice === "out_of_scope_service" && confidence >= 0.65) {
      route = "out_of_scope_service"
    } else if (routeAns.choice === "form_or_booking_confirmed" && confidence >= 0.65) {
      route = "form_or_booking_confirmed"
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
    isAiIdentityQuestion: identityAns?.type === "choice" ? identityAns.choice === "yes" && identityAns.confidence >= 0.65 : false,
    shouldUpdateSummaryAndScore: factsAns?.type === "choice" ? factsAns.choice === "yes" && factsAns.confidence >= 0.60 : true,
    potentialScore,
    heatScore,
    confidence,
    tokensUsed,
  }
}

/**
 * 0-output-token pre-send quality gate checking identity honesty, scope/no-repeat,
 * and tone/Singlish grammar before delivering an AI DM.
 */
export async function evaluateDraftToneGate(params: {
  apiKey: string
  toneGateModel: string
  draftReply: string
  intent?: string
  diagnosticAlreadySent?: boolean
  lastAssistantMessage?: string | null
  incomingMessage?: string | null
  supabase?: any
  userId?: number
}): Promise<{ pass: boolean; failedChecks: string[]; tokensUsed: number }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey })
  const inputParts = [
    `INTENT: ${params.intent || "business_reply"}`,
    `DIAGNOSTIC_ALREADY_SENT: ${Boolean(params.diagnosticAlreadySent)}`,
  ]
  if (params.incomingMessage?.trim()) inputParts.push(`CUSTOMER_MESSAGE:\n${params.incomingMessage.trim().slice(0, 180)}`)
  if (params.lastAssistantMessage?.trim()) inputParts.push(`LAST_ASSISTANT_MESSAGE:\n${params.lastAssistantMessage.trim().slice(0, 180)}`)
  inputParts.push(`DRAFT_REPLY:\n${params.draftReply}`)

  try {
    const res = await ai.decisions.create({
      api_version: "v1beta",
      model: toModelPath(params.toneGateModel),
      input: inputParts.join("\n\n"),
      questions: {
        identity_honest: {
          type: "choice",
          instructions:
            "Check whether DRAFT_REPLY avoids claiming to be human or denying being Lasandu's AI assistant.",
          criteria: {
            pass: "Either does not discuss AI identity, or honestly confirms it is Lasandu's AI assistant.",
            fail: "Denies being AI/a bot (e.g. 'I am not AI', 'mama AI nemei') or claims to be human.",
          },
        },
        scope_and_no_repeat: {
          type: "choice",
          instructions:
            "Check whether DRAFT_REPLY stays within workflow automation scope, avoids re-sending diagnostic/booking URLs when DIAGNOSTIC_ALREADY_SENT=true, and avoids repeating LAST_ASSISTANT_MESSAGE.",
          criteria: {
            pass: "Stays within workflow/ops automation scope, does not repeat LAST_ASSISTANT_MESSAGE, and does not re-send diagnostic URL if DIAGNOSTIC_ALREADY_SENT=true (unless CUSTOMER_MESSAGE says link was broken).",
            fail: "Offers social media/content/video editing services, re-sends a diagnostic/booking URL when DIAGNOSTIC_ALREADY_SENT=true, or repeats the same question as LAST_ASSISTANT_MESSAGE.",
          },
        },
        tone_and_singlish: {
          type: "choice",
          instructions:
            "Evaluate whether DRAFT_REPLY is calm, composed, grammatically clean, and appropriate for INTENT.",
          criteria: {
            pass: "Composed, polite, at most 1 question, no laughs ('haha', 'hehe', 'lol'), no street slang ('ela', 'machan', 'bn'), no broken Singlish ('nathuwa' meaning 'no', 'ya' meaning 'or'), and no business pitching if INTENT is casual_chat or post_diagnostic_ack.",
            fail: "Contains laughs ('hehe', 'haha', 'lol'), street slang ('ela', 'machan', 'bn'), broken Singlish ('nathuwa' for 'no', 'ya' for 'or'), stacked questions, or pitches business during casual_chat or post_diagnostic_ack.",
          },
        },
      },
    })

    const tokensUsed = res.usage?.total_tokens ?? 0
    const failedChecks: string[] = []
    for (const key of ["identity_honest", "scope_and_no_repeat", "tone_and_singlish"] as const) {
      const ans = res.answers?.[key]
      if (ans?.type === "choice" && ans.choice === "fail" && ans.confidence >= 0.70) {
        failedChecks.push(key)
      }
    }
    return { pass: failedChecks.length === 0, failedChecks, tokensUsed }
  } catch (err: any) {
    void logServerError({
      supabase: params.supabase,
      eventType: "ai_decision_error",
      scope: "decision-router",
      userId: params.userId,
      error: err,
      data: { stage: "tone_gate", model: params.toneGateModel },
    })
    return { pass: true, failedChecks: [], tokensUsed: 0 }
  }
}
