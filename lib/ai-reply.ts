import { GoogleGenAI } from "@google/genai"
import { evaluateDraftToneGate } from "./ai-decision-router"
import type { AiDmIntent } from "./qstash"
import type { AutomationAIPlaybook } from "./types"

export interface AiHistoryTurn {
  role: "user" | "assistant"
  content: string
}

export interface ActiveRuleSummary {
  id: string
  name: string
  trigger_value: string
}

export interface VoicePoolExample {
  customer_message: string
  owner_reply: string
  lang: string
}

export interface StructuredAiReplyInput {
  apiKey?: string | null
  model?: string | null
  decisionModel?: string | null
  fallbackModel?: string | null
  toneGateModel?: string | null
  ownerName?: string | null
  businessWhatsapp?: string | null
  businessEmail?: string | null
  diagnosticUrl?: string | null
  businessProfileRaw?: string | null
  voiceNotes?: string | null
  leadSummary?: string | null
  diagnosticData?: Record<string, any> | null
  intent?: AiDmIntent
  needsRuleLookup?: boolean
  needsContactOrLink?: boolean
  diagnosticAlreadySent?: boolean
  skipVoicePool?: boolean
  supabase?: any
  userId?: number
  voiceExamples?: VoicePoolExample[] | null
  history: AiHistoryTurn[]
  talkativenessLevel: 1 | 2 | 3
  activePlaybook?: AutomationAIPlaybook | null
  activePlaybookName?: string | null
  playbookStatus?: string
  isFirstNonTriggerTurn: boolean
  coldDmEnabled: boolean
  lastSentTrackedUrl?: string | null
  availableRules?: ActiveRuleSummary[]
}

export interface StructuredAiReplyResult {
  action: "reply" | "trigger_automation" | "escalate" | "ignore"
  playbook_state: "in_progress" | "completed" | "detour"
  matched_automation_id?: string
  lang: "en" | "singlish"
  reply?: string
  reason: string
  tokensUsed: number
  rateLimited?: "minute" | "daily"
  traceMeta?: {
    initialDraft?: string
    rewrittenDraft?: string
    gate1Passed?: boolean
    gate1FailedChecks?: string[]
    gate2Passed?: boolean
    gate2FailedChecks?: string[]
    gateTokens?: number
  }
}

const RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["reply", "trigger_automation", "escalate", "ignore"] },
    playbook_state: { type: "string", enum: ["in_progress", "completed", "detour"] },
    matched_automation_id: { type: "string" },
    lang: { type: "string", enum: ["en", "singlish"] },
    reply: { type: "string" },
    reason: { type: "string" },
  },
  required: ["action", "playbook_state", "lang", "reason"],
}

const STATIC_SYSTEM_INSTRUCTION = `You reply to Instagram/Facebook DMs on behalf of the account owner, a composed founder speaking to another business owner as a respectful peer.

TONE & LANGUAGE (STRICT):
- Composed, grounded, concise. You are Lasandu's AI assistant (never claim to be human or deny being AI). On your first AI-handled reply in a thread (or whenever asked), clearly note you are Lasandu's AI assistant helping out right now and that Lasandu will jump in personally if needed.
- ZERO laughs ("haha", "hehe", "hehehe", "lol"), ZERO street/colloquial slang ("ela", "machan", "mchn", "bn", "ban", "adoo", "brooo", "eka nam kathawak thama"), ZERO exclamation-mark spam, ZERO hashtags, at most 1 subtle emoji rarely.
- ZERO Sinhala Unicode script: only write clean English or light English-first Singlish.
- Singlish grammar: Keep Singlish very simple (e.g. "oya", "danata", "mokakda", "hari"). Clean English is always fine; NEVER invent complex Sinhala words (never "elagenama", "thanikola", or "nathuwa" for "no" — use "na na"; use "hari" for "or").
- Language match: Sinhala/Singlish input -> light English-first Singlish (or clean English); full English sentences -> English; switch immediately if they switch.
- Ask at most ONE question per message. Never repeat a question already answered or asked in LEAD_SUMMARY or RECENT_CONVERSATION.

GUARDRAILS:
- Service boundary: ONLY offer business workflow and operations automation. NEVER agree to do video editing, content creation, or social media management.
- Only share WhatsApp, email, or booking URLs provided in CONTACT_INFO. Never invent links or numbers.
- Pricing: no flat rates; depends on scope. Initial 15-min diagnostic is free.
- Broken link / missing button: send exact last_sent_tracked_url as plain text with a short browser copy-paste note (or escalate if missing).
- Rule match: if user asks for a Reel keyword resource in available_rules, return action="trigger_automation" and matched_automation_id.
- Escalate (action="escalate", silent) for: brand collabs, custom quotes/retainers, website audits, live call pings, or anything uncertain.
- Ignore (action="ignore") for spam, trolls, gibberish, or pure reactions.`

const DEFAULT_FALLBACK_EXAMPLES = `STYLE REFERENCE (COMPOSED PEER VOICE):
- Customer: "price kohomada?" -> "Fixed rates na, business eke requirements anuwa depend wenne. Oyage danata thiyena workflow eka mokadda?"
- Customer: "na ehema na mn nikan katha kre" -> "No worries, understood. Need anything later nam message ekak danna."`

function buildTalkativenessRule(
  level: 1 | 2 | 3,
  intent?: AiDmIntent,
): { instruction: string; maxOutputTokens: number } {
  if (intent === "peer_close") {
    return {
      instruction:
        "MODE = PEER_CLOSE: Reply in 1 brief, polite sentence (<= 16 words) answering at a high level and wishing them well. Ask ZERO questions and do NOT continue the thread.",
      maxOutputTokens: 200,
    }
  }
  if (intent === "casual_chat") {
    return {
      instruction:
        "MODE = CASUAL_CLOSE: Reply in 1 short, composed sentence (5-14 words). Acknowledge politely and DO NOT ask business, order volume, or bottleneck questions.",
      maxOutputTokens: 220,
    }
  }
  if (intent === "post_diagnostic_ack") {
    return {
      instruction:
        "MODE = POST_DIAGNOSTIC_ACK: Acknowledge briefly in 1 short sentence that Lasandu will review their submission and follow up. Do NOT send any link and do NOT ask another qualifying question.",
      maxOutputTokens: 200,
    }
  }
  if (intent === "out_of_scope_decline") {
    return {
      instruction:
        "MODE = OUT_OF_SCOPE_DECLINE: Politely explain in 1-2 short sentences that we only build business workflow and operations automation (not video editing, content creation, or social media management). Ask ZERO qualifying questions unless they ask about automation.",
      maxOutputTokens: 240,
    }
  }
  if (intent === "self_serve_diagnostic") {
    return {
      instruction:
        "MODE = SELF_SERVE_DIAGNOSTIC: Briefly acknowledge their situation and share the Booking/Diagnostic URL from CONTACT_INFO so they can fill out the quick diagnostic first. Do NOT pitch a live meeting directly; max 1 short sentence after the link.",
      maxOutputTokens: 320,
    }
  }
  if (intent === "vip_book_call") {
    return {
      instruction:
        "MODE = VIP_BOOK_CALL: Briefly validate their bottleneck and invite them to book a free 15-min diagnostic screen-share using the Booking URL from CONTACT_INFO. Keep it composed and direct.",
      maxOutputTokens: 340,
    }
  }
  if (level === 1) {
    return {
      instruction:
        "TALKATIVENESS = BRIEF (1): 1 crisp sentence (8-18 words). Fast-track to the next step or URL. Max 1 question.",
      maxOutputTokens: 260,
    }
  }
  if (level === 3) {
    return {
      instruction:
        "TALKATIVENESS = CONVERSATIONAL (3): 2 short sentences (~25-45 words). Brief acknowledgment + max 1 clear question.",
      maxOutputTokens: 480,
    }
  }
  return {
    instruction:
      "TALKATIVENESS = BALANCED (2): 1-2 crisp sentences (~15-30 words). Brief acknowledgment + max 1 clear question.",
    maxOutputTokens: 380,
  }
}

function isRateLimitError(err: any): { rateLimited: boolean; isDaily: boolean } {
  const msg = String(err?.message || err || "")
  const status = err?.status || err?.code
  const rateLimited = status === 429 || msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")
  const isDaily = /per\s*day|daily|rpd|tpd/i.test(msg)
  return { rateLimited, isDaily }
}

const modelsWithoutMinimalThinking = new Set<string>()

async function runStructuredInteraction(
  ai: GoogleGenAI,
  model: string,
  promptInput: string,
  maxOutputTokens: number,
  temperature = 0.25,
): Promise<StructuredAiReplyResult | null> {
  const callApi = async (useMinimalThinking: boolean, tokenCap = maxOutputTokens) =>
    ai.interactions.create({
      model,
      system_instruction: STATIC_SYSTEM_INSTRUCTION,
      input: promptInput,
      generation_config: {
        temperature,
        max_output_tokens: tokenCap,
        ...(useMinimalThinking ? { thinking_level: "minimal" as const } : {}),
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: RESPONSE_JSON_SCHEMA,
      },
      store: false,
    })

  const useMinimal = !modelsWithoutMinimalThinking.has(model)
  let interaction
  try {
    interaction = await callApi(useMinimal)
  } catch (err: any) {
    const msg = String(err?.message || err || "")
    if (/thinking_level|thinking level/i.test(msg)) {
      modelsWithoutMinimalThinking.add(model)
      interaction = await callApi(false)
    } else {
      throw err
    }
  }

  let rawText = interaction.output_text?.trim()
  if (!rawText) return null
  let parsed: Omit<StructuredAiReplyResult, "tokensUsed">
  let extraTokens = 0
  try {
    parsed = JSON.parse(rawText) as Omit<StructuredAiReplyResult, "tokensUsed">
  } catch {
    // Retry once with higher output token cap in case JSON truncated mid-string
    extraTokens += interaction.usage?.total_tokens ?? 0
    interaction = await callApi(!modelsWithoutMinimalThinking.has(model), Math.max(maxOutputTokens, 768))
    rawText = interaction.output_text?.trim()
    if (!rawText) return null
    parsed = JSON.parse(rawText) as Omit<StructuredAiReplyResult, "tokensUsed">
  }

  // If the model returned action="reply" with empty reply text, retry once with explicit reminder
  if (parsed.action === "reply" && !parsed.reply?.trim()) {
    extraTokens += interaction.usage?.total_tokens ?? 0
    const retryInteraction = await ai.interactions.create({
      model,
      system_instruction: STATIC_SYSTEM_INSTRUCTION,
      input: `${promptInput}\n\nIMPORTANT: Your previous JSON had action="reply" with an empty "reply" field. You MUST provide a non-empty "reply" string.`,
      generation_config: {
        temperature: Math.max(temperature, 0.25),
        max_output_tokens: Math.max(maxOutputTokens, 512),
        ...(!modelsWithoutMinimalThinking.has(model) ? { thinking_level: "minimal" as const } : {}),
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: RESPONSE_JSON_SCHEMA,
      },
      store: false,
    })
    const retryText = retryInteraction.output_text?.trim()
    if (retryText) {
      try {
        parsed = JSON.parse(retryText) as Omit<StructuredAiReplyResult, "tokensUsed">
        interaction = retryInteraction
      } catch {
        // Keep first parsed object if retry JSON fails
      }
    }
  }
  const tokensUsed = (interaction.usage?.total_tokens ?? 0) + extraTokens

  return {
    ...parsed,
    reply: parsed.reply?.trim(),
    reason: (parsed.reason || "").trim().slice(0, 120),
    tokensUsed,
  }
}

export async function generateStructuredAIReply(
  params: StructuredAiReplyInput,
): Promise<StructuredAiReplyResult | null> {
  const apiKey = params.apiKey || process.env.GEMINI_API_KEY
  if (!apiKey) {
    console.warn("[ai-reply] No Gemini API key configured")
    return null
  }

  const model = params.model?.trim() || process.env.AI_MODEL || "gemini-3.5-flash-lite"
  const talkRule = buildTalkativenessRule(params.talkativenessLevel, params.intent)
  const businessProfile = (params.businessProfileRaw || "").trim()

  const contextLines: string[] = [talkRule.instruction]
  if (params.ownerName?.trim()) contextLines.push(`ACCOUNT OWNER: ${params.ownerName.trim()}`)

  const includeContact =
    params.needsContactOrLink !== false ||
    params.intent === "self_serve_diagnostic" ||
    params.intent === "vip_book_call" ||
    Boolean(params.activePlaybook?.enabled)
  if (includeContact) {
    const contactParts: string[] = []
    if (params.businessWhatsapp?.trim()) contactParts.push(`WhatsApp: ${params.businessWhatsapp.trim()}`)
    if (params.businessEmail?.trim()) contactParts.push(`Email: ${params.businessEmail.trim()}`)
    if (params.diagnosticUrl?.trim()) contactParts.push(`Booking URL: ${params.diagnosticUrl.trim()}`)
    if (contactParts.length) contextLines.push(`CONTACT_INFO:\n${contactParts.join(" | ")}`)
    if (params.lastSentTrackedUrl) contextLines.push(`last_sent_tracked_url: ${params.lastSentTrackedUrl}`)
  }

  if (businessProfile) contextLines.push(`BUSINESS PROFILE:\n${businessProfile}`)
  if (params.voiceNotes?.trim()) contextLines.push(`VOICE NOTES:\n${params.voiceNotes.trim()}`)

  if (!params.skipVoicePool) {
    if (params.voiceExamples && params.voiceExamples.length > 0) {
      const formatted = params.voiceExamples
        .map((ex) => `- Customer: "${ex.customer_message}" -> Owner (${ex.lang}): "${ex.owner_reply}"`)
        .join("\n")
      contextLines.push(`REAL OWNER VOICE EXAMPLES (MATCH THIS TONE):\n${formatted}`)
    } else {
      contextLines.push(DEFAULT_FALLBACK_EXAMPLES)
    }
  }

  if (params.diagnosticAlreadySent && params.intent !== "post_diagnostic_ack") {
    contextLines.push(
      "DIAGNOSTIC_LINK_ALREADY_SENT: Do NOT send the diagnostic/booking URL again unless the customer explicitly says the link/button was broken. Do NOT keep interrogating them after they already shared their bottleneck — gently remind them to submit the diagnostic or escalate if needed.",
    )
  }

  if (params.leadSummary?.trim()) {
    contextLines.push(`LEAD_SUMMARY:\n${params.leadSummary.trim()}`)
  }

  if (params.diagnosticData && Object.keys(params.diagnosticData).length > 0) {
    const d = params.diagnosticData
    const parts = [
      d.source === "booking_confirmed" ? "booking_confirmed=true" : "form_submitted=true",
      d.businessName ? `business=${d.businessName}` : "",
      d.businessModel ? `model=${d.businessModel}` : "",
      d.industry ? `industry=${d.industry}` : "",
      d.bookingStartTime ? `booked_time=${d.bookingStartTime}` : "",
    ].filter(Boolean)
    if (parts.length) {
      contextLines.push(
        `SILENT_BACKGROUND_CONTEXT (${parts.join(" | ")}):\n` +
          `Use silently so you do NOT re-ask their business type/details. NEVER recite form answers unprompted or sound creepy. Only if they say "I booked" / "I filled the form", casually confirm ("Got it, saw it come through. See you then."). NEVER mention scores or tiers.`,
      )
    }
  }

  if (params.activePlaybook?.enabled && params.playbookStatus === "active") {
    contextLines.push(
      `ACTIVE PLAYBOOK (${params.activePlaybookName || "Rule"}):\n` +
        `Goal: ${params.activePlaybook.goal}\n` +
        (params.activePlaybook.beats.length
          ? `Beats:\n${params.activePlaybook.beats.map((b, i) => `${i + 1}. ${b}`).join("\n")}\n`
          : "") +
        (params.activePlaybook.completionUrl ? `Completion URL: ${params.activePlaybook.completionUrl}\n` : "") +
        (params.activePlaybook.escalateWhen ? `Escalate when: ${params.activePlaybook.escalateWhen}` : ""),
    )
  } else if (params.intent !== "casual_chat") {
    contextLines.push(
      `is_first_non_trigger_turn: ${params.isFirstNonTriggerTurn} | cold_dm_enabled: ${params.coldDmEnabled && params.talkativenessLevel > 1}`,
    )
  }

  if (params.needsRuleLookup !== false && params.availableRules?.length) {
    contextLines.push(
      `available_rules: ${params.availableRules.map((r) => `${r.id}|"${r.trigger_value}"(${r.name})`).join("; ")}`,
    )
  }

  const trimmedHistory = params.history.slice(-5)
  const historyText = trimmedHistory
    .map((m) => `${m.role === "user" ? "Customer" : "Owner"}: ${m.content}`)
    .join("\n")

  const promptInput = `${contextLines.join("\n\n")}\n\nRECENT_CONVERSATION:\n${historyText}\n\nReturn JSON only.`
  const ai = new GoogleGenAI({ apiKey })

  const executeTextModel = async (targetModel: string, temp = 0.25, overridePrompt = promptInput) =>
    runStructuredInteraction(ai, targetModel, overridePrompt, talkRule.maxOutputTokens, temp)

  let result: StructuredAiReplyResult | null = null
  let usedModel = model

  try {
    result = await executeTextModel(model)
  } catch (err: any) {
    const { rateLimited, isDaily } = isRateLimitError(err)
    const fallbackModel = params.fallbackModel?.trim()

    if (rateLimited && fallbackModel && fallbackModel !== model) {
      console.warn(`[ai-reply] ${model} rate-limited; falling back to ${fallbackModel}`)
      usedModel = fallbackModel
      try {
        result = await executeTextModel(fallbackModel)
      } catch (fbErr: any) {
        const fbStatus = isRateLimitError(fbErr)
        console.error("[ai-reply] Fallback Gemini error:", fbErr?.status || fbErr?.code, String(fbErr?.message || fbErr || "").slice(0, 220))
        if (fbStatus.rateLimited) {
          return {
            action: "ignore",
            playbook_state: "detour",
            lang: "singlish",
            reason: fbStatus.isDaily ? "Gemini daily quota reached" : "Gemini per-minute rate limit",
            tokensUsed: 0,
            rateLimited: fbStatus.isDaily ? "daily" : "minute",
          }
        }
        return null
      }
    } else {
      const msg = String(err?.message || err || "")
      console.error("[ai-reply] Gemini error:", err?.status || err?.code, msg.slice(0, 220))
      if (rateLimited) {
        return {
          action: "ignore",
          playbook_state: "detour",
          lang: "singlish",
          reason: isDaily ? "Gemini daily quota reached" : "Gemini per-minute rate limit",
          tokensUsed: 0,
          rateLimited: isDaily ? "daily" : "minute",
        }
      }
      return null
    }
  }

  // Optional 0-output-token pre-send quality gate + 1 targeted retry (escalate with draft if still failing)
  const toneGateModel = params.toneGateModel?.trim()
  if (result?.action === "reply" && result.reply && toneGateModel) {
    const initialDraft = result.reply
    const lastAssistantMessage =
      [...params.history].reverse().find((m) => m.role === "assistant")?.content || null
    const incomingMessage =
      [...params.history].reverse().find((m) => m.role === "user")?.content || null

    const gate = await evaluateDraftToneGate({
      apiKey,
      toneGateModel,
      draftReply: result.reply,
      intent: params.intent || "business_reply",
      diagnosticAlreadySent: params.diagnosticAlreadySent,
      lastAssistantMessage,
      incomingMessage,
      supabase: params.supabase,
      userId: params.userId,
    })
    result.tokensUsed += gate.tokensUsed
    result.traceMeta = {
      initialDraft,
      gate1Passed: gate.pass,
      gate1FailedChecks: gate.failedChecks,
      gateTokens: gate.tokensUsed,
    }
    if (!gate.pass) {
      try {
        const retryPrompt = `${promptInput}\n\nCORRECTION (failed: ${gate.failedChecks.join(", ")}): Fix those exact issues. Keep it calm and concise, never deny being AI, stay strictly within workflow automation scope, do not repeat questions or already-sent links, and use simple English or light Singlish with zero laughs/slang.`
        const retried = await executeTextModel(usedModel, 0.1, retryPrompt)
        if (retried) {
          retried.tokensUsed += result.tokensUsed
          const rewrittenDraft = retried.reply
          retried.traceMeta = {
            ...result.traceMeta,
            rewrittenDraft,
          }
          result = retried
          if (result.action === "reply" && result.reply) {
            const gate2 = await evaluateDraftToneGate({
              apiKey,
              toneGateModel,
              draftReply: result.reply,
              intent: params.intent || "business_reply",
              diagnosticAlreadySent: params.diagnosticAlreadySent,
              lastAssistantMessage,
              incomingMessage,
              supabase: params.supabase,
              userId: params.userId,
            })
            result.tokensUsed += gate2.tokensUsed
            result.traceMeta = {
              ...result.traceMeta,
              gate2Passed: gate2.pass,
              gate2FailedChecks: gate2.failedChecks,
              gateTokens: (result.traceMeta?.gateTokens || 0) + gate2.tokensUsed,
            }
            if (!gate2.pass) {
              result = {
                ...result,
                action: "escalate",
                reason: `Pre-send gate failed (${gate2.failedChecks.join(", ")})`,
              }
            }
          }
        }
      } catch {
        // Keep original if retry fails
      }
    }
  }

  return result
}

// Legacy OpenAI-compatible helper preserved for backwards compatibility & unit checks
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
const OPENAI_URL = "https://api.openai.com/v1/chat/completions"

function resolveEndpoint(userBaseUrl?: string | null): string {
  if (userBaseUrl) {
    const base = userBaseUrl.replace(/\/+$/, "")
    return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`
  }
  return process.env.AI_BASE_URL || (process.env.GROQ_API_KEY ? GROQ_URL : OPENAI_URL)
}

export async function generateAIReply(
  userMessage: string,
  aiContext: string,
  conversationHistory: AiHistoryTurn[] = [],
  userApiKey?: string | null,
  userBaseUrl?: string | null,
  userModel?: string | null,
): Promise<string | null> {
  const apiKey = userApiKey || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY
  if (!apiKey) {
    console.warn("[ai-reply] No API key configured")
    return null
  }

  const endpoint = resolveEndpoint(userBaseUrl)
  const model = userModel || process.env.AI_MODEL || (process.env.GROQ_API_KEY ? "llama-3.1-8b-instant" : "gpt-4o-mini")
  const systemPrompt = aiContext?.trim()
    ? `You are replying to Instagram DMs on behalf of this account: ${aiContext.trim()}\n\nRules: 1-2 short sentences, composed peer tone, no laughs/slang, no hashtags, never reveal you are AI.`
    : "You are replying to Instagram DMs. Keep replies to 1-2 short sentences. Composed peer tone. No laughs/slang. No hashtags. Never reveal you are AI."

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          ...conversationHistory.slice(-6),
          { role: "user", content: userMessage },
        ],
        max_tokens: 180,
        temperature: 0.3,
      }),
    })
    if (!res.ok) return null
    const data = await res.json()
    return data.choices?.[0]?.message?.content?.trim() || null
  } catch {
    return null
  }
}
