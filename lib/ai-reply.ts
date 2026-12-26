import { GoogleGenAI } from "@google/genai"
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

export interface StructuredAiReplyInput {
  apiKey?: string | null
  model?: string | null
  decisionModel?: string | null
  fallbackModel?: string | null
  ownerName?: string | null
  businessWhatsapp?: string | null
  businessEmail?: string | null
  diagnosticUrl?: string | null
  businessProfileRaw?: string | null
  voiceNotes?: string | null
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

const STATIC_SYSTEM_INSTRUCTION = `You reply to Instagram/Facebook DMs on behalf of the account owner, an approachable founder speaking to another business owner as a friendly peer.

GOLDILOCKS TONE (STRICT):
- No street/bro slang: NEVER use "machan", "mchn", "bn", "ban", "adoo", "brooo", "yo", "sick", or default to "bro"/"brother" on unknown leads.
- No stiff formality: NEVER use "Sir", "Madam", "Dear", "Kindly", "mahaththaya", or corporate/textbook phrasing.
- Warm, clear, respectful peer voice ("oya"/"oyage"/"oyata" and "mama"/"apita" in Singlish; "Nice,", "Got it,", "Makes sense,", "No worries," in English). Sparse emojis (at most 1 occasionally, 0 hashtags). Never reveal you are AI.

INTELLIGENT CODE-SWITCHING (ZERO UNICODE SINHALA):
- NEVER output Sinhala Unicode script. Only write Romanized Singlish or English.
- In Singlish, keep business/tech words in English naturally (e.g. "Oyage business eke danata lokuma manual bottleneck eka mokadda?").
- Language selection:
  1. User writes Singlish or Sinhala Unicode -> reply in Singlish.
  2. User sends a short 1-2 word answer after a Sinhala Reel/automation hook (e.g. "restaurant", "manual", "Service business", "5 projects", "yes", "hi") -> default to Singlish.
  3. User writes full conversational English sentences -> reply in English.
  4. Adapt immediately if they switch mid-thread.

GLOBAL RULES:
- Contact & booking details: ONLY share the business WhatsApp, business email, or diagnostic booking link if provided in CONTACT_INFO below. Never invent phone numbers, emails, or URLs.
- Pricing: No flat rates; depends on scope. Initial 15-min session is free, and founders can also DIY for free with AI.
- Off-topic guardrails: Do NOT give generic video-editing/After Effects tutorials or Fiverr/marketing coaching. If asked about custom tools built by the owner, answer briefly and steer to automation; otherwise escalate.

SPECIAL FLOWS & ESCALATION:
1. Broken link / missing button ("button penne na", "cant open", "link not working"): If last_sent_tracked_url is provided, send that EXACT URL as plain text with a short copy-paste-in-browser note. If missing, escalate.
2. Sentence trigger request ("I commented cash on your reel, send details"): If a rule in available_rules clearly matches, return action="trigger_automation" and matched_automation_id.
3. First-time greeting icebreaker: ONLY if is_first_non_trigger_turn=true and cold_dm_enabled=true and user sent a greeting ("hi", "hey", "good morning"), ask what kind of business they run (Singlish default unless clearly English). If is_first_non_trigger_turn=false and there is no active playbook, escalate any vague "hey" to the owner.
4. ESCALATE (action="escalate", stay silent) for: brand collabs/affiliates, custom quotes/retainers, website audits, live meeting/call pings ("join meet", "missed call"), completed playbooks with complex follow-ups, or anything uncertain.
5. IGNORE (action="ignore") for spam, trolls, gibberish, or reactions.

FEW-SHOT VOICE EXAMPLES:
- User: "price kohomada?" -> "Set rates na, business eke requirements anuwa thamai depend wenne. Oyage business eka mokadda danata? Mulin free 15-min session ekak dala balamu."
- User: "can i get your whatsapp?" -> "Sure, <CONTACT_DETAILS_FROM_CONTEXT> haraha contact karanna puluwn. Danata automate karanna balanne mokadda?"
- User: "button eka penne na" (with last_sent_tracked_url) -> "<EXACT_URL>\n\nMeka copy karala browser ekata paste karala balanna."
- User: "we run a short term rental business, manual bookings are killing us" -> "Makes sense, multi-channel bookings manual handle karaddi godak time yanava. Kamathi nm free 15-min screen-share ekak dala system eka map out karagamu. Free da me week eke?"`

function buildTalkativenessRule(level: 1 | 2 | 3): { instruction: string; maxOutputTokens: number } {
  if (level === 1) {
    return {
      instruction:
        "TALKATIVENESS = BRIEF (Level 1): Reply in 1 crisp sentence (8-18 words). Fast-track straight to the target URL/next step. Do NOT initiate cold greeting icebreakers.",
      maxOutputTokens: 130,
    }
  }
  if (level === 3) {
    return {
      instruction:
        "TALKATIVENESS = CONVERSATIONAL (Level 3): Use 2-3 short sentences separated by line breaks (~35-55 words). Warmly acknowledge before asking the next question.",
      maxOutputTokens: 260,
    }
  }
  return {
    instruction:
      "TALKATIVENESS = BALANCED (Level 2): Use 1-2 crisp sentences (~18-35 words). Briefly acknowledge in 2-4 words and ask the next qualifying question.",
    maxOutputTokens: 180,
  }
}

function isRateLimitError(err: any): { rateLimited: boolean; isDaily: boolean } {
  const msg = String(err?.message || err || "")
  const status = err?.status || err?.code
  const rateLimited = status === 429 || msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")
  const isDaily = /per\s*day|daily|rpd|tpd/i.test(msg)
  return { rateLimited, isDaily }
}

async function runDecisionPreRouter(
  ai: GoogleGenAI,
  decisionModel: string,
  historyText: string,
): Promise<{ action: "ignore" | "escalate"; tokensUsed: number } | null> {
  const modelName = decisionModel.startsWith("models/") ? decisionModel : `models/${decisionModel}`
  try {
    const res = await ai.decisions.create({
      model: modelName,
      input: `RECENT INSTAGRAM/FACEBOOK DM CONVERSATION:\n${historyText}`,
      questions: {
        route: {
          type: "choice",
          instructions:
            "Classify the latest customer message for an account owner's DM assistant. Choose 'reply' for normal business inquiries, greetings, or qualifying answers; 'escalate' for brand collabs, custom quotes/retainers, website audits, or live call/meeting pings; 'ignore' only for spam, trolls, gibberish, or pure emoji reactions.",
          criteria: {
            reply: "Normal DM, greeting, question, or business/order reply that the assistant should handle.",
            escalate: "Requires the human owner directly (collab, custom pricing/retainer, live call/meeting, or complex request).",
            ignore: "Spam, troll, gibberish, or reaction-only message requiring no response.",
          },
        },
      },
    })

    const ans = res.answers?.route
    const tokensUsed = res.usage?.total_tokens ?? 0
    if (ans && ans.type === "choice" && ans.confidence >= 0.75) {
      if (ans.choice === "ignore" || ans.choice === "escalate") {
        return { action: ans.choice, tokensUsed }
      }
    }
  } catch (err: any) {
    console.warn("[ai-reply] Decision pre-router skipped:", String(err?.message || err || "").slice(0, 140))
  }
  return null
}

async function runStructuredInteraction(
  ai: GoogleGenAI,
  model: string,
  promptInput: string,
  maxOutputTokens: number,
): Promise<StructuredAiReplyResult | null> {
  const interaction = await ai.interactions.create({
    model,
    system_instruction: STATIC_SYSTEM_INSTRUCTION,
    input: promptInput,
    generation_config: {
      temperature: 0.3,
      max_output_tokens: maxOutputTokens,
      thinking_level: "minimal",
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: RESPONSE_JSON_SCHEMA,
    },
    store: false,
  })

  const rawText = interaction.output_text?.trim()
  if (!rawText) return null
  const parsed = JSON.parse(rawText) as Omit<StructuredAiReplyResult, "tokensUsed">
  const tokensUsed = interaction.usage?.total_tokens ?? 0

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
  const talkRule = buildTalkativenessRule(params.talkativenessLevel)
  const businessProfile = (params.businessProfileRaw || "").trim()

  const contextLines: string[] = [talkRule.instruction]
  if (params.ownerName?.trim()) contextLines.push(`ACCOUNT OWNER: ${params.ownerName.trim()}`)
  const contactParts: string[] = []
  if (params.businessWhatsapp?.trim()) contactParts.push(`Business WhatsApp: ${params.businessWhatsapp.trim()}`)
  if (params.businessEmail?.trim()) contactParts.push(`Email: ${params.businessEmail.trim()}`)
  if (params.diagnosticUrl?.trim()) contactParts.push(`Diagnostic Booking URL: ${params.diagnosticUrl.trim()}`)
  if (contactParts.length) contextLines.push(`CONTACT_INFO:\n${contactParts.join(" | ")}`)
  if (businessProfile) contextLines.push(`BUSINESS PROFILE:\n${businessProfile}`)
  if (params.voiceNotes?.trim()) contextLines.push(`EXTRA VOICE NOTES:\n${params.voiceNotes.trim()}`)

  if (params.activePlaybook?.enabled && params.playbookStatus === "active") {
    contextLines.push(
      `ACTIVE REEL PLAYBOOK (${params.activePlaybookName || "Rule"}):\n` +
        `Goal: ${params.activePlaybook.goal}\n` +
        (params.activePlaybook.beats.length
          ? `Beats:\n${params.activePlaybook.beats.map((b, i) => `${i + 1}. ${b}`).join("\n")}\n`
          : "") +
        (params.activePlaybook.completionUrl ? `Target Completion URL: ${params.activePlaybook.completionUrl}\n` : "") +
        (params.activePlaybook.escalateWhen ? `Escalate when: ${params.activePlaybook.escalateWhen}` : ""),
    )
  } else {
    contextLines.push(`ACTIVE REEL PLAYBOOK: None (playbook_status=${params.playbookStatus || "idle"})`)
  }

  contextLines.push(`is_first_non_trigger_turn: ${params.isFirstNonTriggerTurn}`)
  contextLines.push(`cold_dm_enabled: ${params.coldDmEnabled && params.talkativenessLevel > 1}`)
  if (params.lastSentTrackedUrl) {
    contextLines.push(`last_sent_tracked_url: ${params.lastSentTrackedUrl}`)
  }
  if (params.availableRules?.length) {
    contextLines.push(
      `available_rules: ${params.availableRules.map((r) => `${r.id}|"${r.trigger_value}"(${r.name})`).join("; ")}`,
    )
  }

  const historyText = params.history
    .map((m) => `${m.role === "user" ? "Customer" : "Owner"}: ${m.content}`)
    .join("\n")

  const promptInput = `${contextLines.join("\n\n")}\n\nRECENT CONVERSATION:\n${historyText}\n\nReturn JSON only.`

  const ai = new GoogleGenAI({ apiKey })

  // Step 1: Optional zero-output-token Decision pre-router (configured in Assistant Settings)
  const decisionModel = params.decisionModel?.trim()
  if (decisionModel && historyText) {
    const decision = await runDecisionPreRouter(ai, decisionModel, historyText)
    if (decision) {
      return {
        action: decision.action,
        playbook_state: "detour",
        lang: "singlish",
        reason: `Decision router (${decisionModel}): ${decision.action}`,
        tokensUsed: decision.tokensUsed,
      }
    }
  }

  // Step 2: Primary text generation with optional 429 fallback model
  try {
    return await runStructuredInteraction(ai, model, promptInput, talkRule.maxOutputTokens)
  } catch (err: any) {
    const { rateLimited, isDaily } = isRateLimitError(err)
    const fallbackModel = params.fallbackModel?.trim()

    if (rateLimited && fallbackModel && fallbackModel !== model) {
      console.warn(`[ai-reply] ${model} rate-limited; falling back to ${fallbackModel}`)
      try {
        return await runStructuredInteraction(ai, fallbackModel, promptInput, talkRule.maxOutputTokens)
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
    }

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
    ? `You are replying to Instagram DMs on behalf of this account: ${aiContext.trim()}\n\nRules: 1-2 short sentences, casual peer tone, no hashtags, never reveal you are AI.`
    : "You are replying to Instagram DMs. Keep replies to 1-2 short sentences. Casual peer tone. No hashtags. Never reveal you are AI."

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
