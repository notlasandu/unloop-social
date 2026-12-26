import { GoogleGenAI } from "@google/genai"
import { retrieveVoiceExamples } from "./ai-voice-pool"

/**
 * Generates a high-reasoning suggested reply for an escalated conversation
 * and stores it in conversations.ai_draft_reply for the human owner to review
 * in /dashboard/inbox (never auto-sent, never marks DM seen).
 */
export async function generateEscalationDraft(params: {
  supabase: any
  conversationId: string
  userId: number
  apiKey: string | null | undefined
  draftModel: string | null | undefined
  embeddingModel?: string | null
  ownerName?: string | null
  leadSummary?: string | null
  incomingMessage: string
}): Promise<string | null> {
  const model = params.draftModel?.trim()
  const key = params.apiKey || process.env.GEMINI_API_KEY
  if (!model || !key || !params.incomingMessage.trim()) return null

  try {
    const [{ data: recentMsgs }, voiceExamples] = await Promise.all([
      params.supabase
        .from("messages")
        .select("sender_type, content")
        .eq("conversation_id", params.conversationId)
        .order("created_at", { ascending: false })
        .limit(5),
      params.embeddingModel?.trim()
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
      ? `VOICE REFERENCE:\n${voiceExamples.map((e) => `- "${e.customer_message}" -> "${e.owner_reply}"`).join("\n")}`
      : ""

    const prompt = [
      `Draft a composed, helpful reply for ${params.ownerName || "the founder"} to send to an escalated Instagram/Facebook DM.`,
      "Write plain text only (no JSON, no markdown, no laughs, no street slang). Match the customer's language (Romanized Singlish or English).",
      params.leadSummary?.trim() ? `LEAD SUMMARY:\n${params.leadSummary.trim()}` : "",
      examplesBlock,
      `RECENT CONVERSATION:\n${historyText}`,
      "DRAFT REPLY:",
    ]
      .filter(Boolean)
      .join("\n\n")

    const ai = new GoogleGenAI({ apiKey: key })
    const interaction = await ai.interactions.create({
      model,
      input: prompt,
      generation_config: { temperature: 0.3, max_output_tokens: 220 },
      store: false,
    })

    const draft = interaction.output_text?.trim()
    if (!draft) return null

    await params.supabase
      .from("conversations")
      .update({ ai_draft_reply: draft, updated_at: new Date().toISOString() })
      .eq("id", params.conversationId)

    return draft
  } catch (err: any) {
    console.warn("[escalation-drafter] Failed:", String(err?.message || err || "").slice(0, 140))
    return null
  }
}
