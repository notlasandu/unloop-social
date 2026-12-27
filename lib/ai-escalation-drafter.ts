import { GoogleGenAI } from "@google/genai"
import { retrieveVoiceExamples } from "./ai-voice-pool"
import { logServerError } from "./error-logger"

/**
 * Generates a high-reasoning suggested reply for a conversation (either automatically
 * on escalation or on-demand from the Inbox composer's "Suggest AI Reply" button).
 */
export async function generateEscalationDraft(params: {
  supabase: any
  conversationId: string
  userId: number
  apiKey: string | null | undefined
  draftModel: string | null | undefined
  fallbackModel?: string | null
  embeddingModel?: string | null
  ownerName?: string | null
  leadSummary?: string | null
  diagnosticData?: Record<string, any> | null
  incomingMessage: string
  hint?: string | null
  persistToConv?: boolean
}): Promise<string | null> {
  const model = params.draftModel?.trim() || "gemini-3.5-flash-lite"
  const key = params.apiKey || process.env.GEMINI_API_KEY
  if (!key) return null

  try {
    const [{ data: recentMsgs }, voiceExamples] = await Promise.all([
      params.supabase
        .from("messages")
        .select("sender_type, content")
        .eq("conversation_id", params.conversationId)
        .order("created_at", { ascending: false })
        .limit(6),
      params.embeddingModel?.trim() && params.incomingMessage.trim()
        ? retrieveVoiceExamples(params.supabase, {
            userId: params.userId,
            apiKey: key,
            embeddingModel: params.embeddingModel,
            queryText: params.incomingMessage,
            limit: 3,
          })
        : Promise.resolve([]),
    ])

    const historyText = (recentMsgs || [])
      .slice()
      .reverse()
      .map((m: any) => `${m.sender_type === "contact" ? "Customer" : "Owner"}: ${m.content}`)
      .join("\n")

    const examplesBlock = voiceExamples.length
      ? `VOICE REFERENCE (MATCH THIS TONE):\n${voiceExamples.map((e) => `- "${e.customer_message}" -> "${e.owner_reply}"`).join("\n")}`
      : ""

    const d = params.diagnosticData
    const diagParts =
      d && Object.keys(d).length > 0
        ? [
            d.source === "booking_confirmed" ? "booking_confirmed=true" : "form_submitted=true",
            d.businessName ? `business=${d.businessName}` : "",
            d.businessModel ? `model=${d.businessModel}` : "",
            d.industry ? `industry=${d.industry}` : "",
            d.bookingStartTime ? `booked_time=${d.bookingStartTime}` : "",
          ].filter(Boolean)
        : []

    const diagBlock = diagParts.length
      ? `SILENT_BACKGROUND_CONTEXT (${diagParts.join(" | ")}):\nDo not recite form details unprompted or mention scores/tiers; only casually confirm if they mention booking or submitting.`
      : ""

    const prompt = [
      `Draft a composed, helpful DM reply for ${params.ownerName || "the founder"} to review and send in their inbox.`,
      "Write plain text only (no JSON, no markdown, no laughs like 'haha'/'hehe', no street slang). Match the customer's language (Romanized Singlish or English).",
      params.hint?.trim() ? `OWNER'S ROUGH NOTE TO EXPAND:\n${params.hint.trim()}` : "",
      params.leadSummary?.trim() ? `LEAD SUMMARY:\n${params.leadSummary.trim()}` : "",
      diagBlock,
      examplesBlock,
      `RECENT CONVERSATION:\n${historyText}`,
      "DRAFT REPLY:",
    ]
      .filter(Boolean)
      .join("\n\n")

    const ai = new GoogleGenAI({ apiKey: key, httpOptions: { timeout: 20000 } })
    const callDraft = (targetModel: string) =>
      ai.interactions.create({
        model: targetModel,
        input: prompt,
        generation_config: { temperature: 0.25, max_output_tokens: 240 },
        store: false,
      })

    let interaction
    try {
      interaction = await callDraft(model)
    } catch (err: any) {
      const fb = params.fallbackModel?.trim()
      if (fb && fb !== model) {
        interaction = await callDraft(fb)
      } else {
        throw err
      }
    }

    const draft = interaction.output_text?.trim()
    if (!draft) return null

    if (params.persistToConv !== false) {
      await params.supabase
        .from("conversations")
        .update({ ai_draft_reply: draft, updated_at: new Date().toISOString() })
        .eq("id", params.conversationId)
    }

    return draft
  } catch (err: any) {
    await logServerError({
      supabase: params.supabase,
      eventType: "ai_escalation_draft_error",
      scope: "escalation-drafter",
      userId: params.userId,
      error: err,
      data: { conversationId: params.conversationId, model },
    })
    return null
  }
}
