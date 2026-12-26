import { GoogleGenAI } from "@google/genai"

/**
 * Compresses older conversation turns into a compact 1-2 line factual lead
 * summary using a background model (e.g. gemma-4-31b-it) so the primary reply
 * model only needs the summary + last 3 messages.
 */
export async function updateRollingLeadSummary(params: {
  supabase: any
  conversationId: string
  apiKey: string | null | undefined
  summaryModel: string | null | undefined
  previousSummary: string | null | undefined
  recentTurns: Array<{ role: "user" | "assistant"; content: string }>
}): Promise<string | null> {
  const model = params.summaryModel?.trim()
  const apiKey = params.apiKey || process.env.GEMINI_API_KEY
  if (!model || !apiKey || params.recentTurns.length === 0) return null

  const transcript = params.recentTurns
    .slice(-4)
    .map((t) => `${t.role === "user" ? "Lead" : "Owner"}: ${t.content}`)
    .join("\n")

  const prompt = [
    "Update this 1-2 sentence factual CRM lead summary (max 45 words, plain text, no bullet points, no markdown).",
    "Capture only confirmed facts: business type, monthly order/project volume, main bottleneck, links/offers already sent, and questions already asked.",
    params.previousSummary?.trim() ? `PREVIOUS SUMMARY:\n${params.previousSummary.trim()}` : "PREVIOUS SUMMARY:\nNone",
    `LATEST MESSAGES:\n${transcript}`,
    "UPDATED SUMMARY:",
  ].join("\n\n")

  try {
    const ai = new GoogleGenAI({ apiKey })
    const interaction = await ai.interactions.create({
      model,
      input: prompt,
      generation_config: {
        temperature: 0.1,
        max_output_tokens: 90,
      },
      store: false,
    })

    const summary = interaction.output_text?.trim().replace(/\s+/g, " ").slice(0, 320)
    if (!summary) return null

    await params.supabase
      .from("conversations")
      .update({ ai_lead_summary: summary })
      .eq("id", params.conversationId)

    return summary
  } catch (err: any) {
    console.warn("[lead-summary] Failed to update rolling summary:", String(err?.message || err || "").slice(0, 140))
    return null
  }
}
