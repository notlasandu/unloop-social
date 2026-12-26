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
    const callSummary = (targetModel: string) =>
      ai.interactions.create({
        model: targetModel,
        input: prompt,
        generation_config: {
          temperature: 0.1,
          max_output_tokens: 90,
        },
        store: false,
      })

    let interaction
    try {
      interaction = await callSummary(model)
    } catch (err: any) {
      const msg = String(err?.message || err || "")
      const transient = err?.status === 503 || err?.status === 429 || /503|429|high demand|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(msg)
      if (transient && model !== "gemma-4-26b-a4b-it") {
        console.warn(`[lead-summary] ${model} busy; falling back to gemma-4-26b-a4b-it`)
        interaction = await callSummary("gemma-4-26b-a4b-it")
      } else {
        throw err
      }
    }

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
