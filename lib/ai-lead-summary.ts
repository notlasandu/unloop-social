import { GoogleGenAI } from "@google/genai"

const modelsWithoutMinimalThinking = new Set<string>()

/**
 * Compresses older conversation turns into a compact 1-2 line factual lead
 * summary using a background model (e.g. gemma-4-31b-it) so the primary reply
 * model only needs the summary + last 3 messages.
 */
export async function updateRollingLeadSummary(params: {
  supabase: any
  conversationId: string
  userId?: number
  apiKey: string | null | undefined
  summaryModel: string | null | undefined
  fallbackModel?: string | null
  previousSummary: string | null | undefined
  recentTurns: Array<{ role: "user" | "assistant"; content: string }>
}): Promise<{ summary: string | null; error?: string }> {
  const primaryModel = params.summaryModel?.trim() || params.fallbackModel?.trim()
  const apiKey = params.apiKey || process.env.GEMINI_API_KEY
  if (!primaryModel || !apiKey || params.recentTurns.length === 0) {
    return { summary: null, error: "missing_model_key_or_turns" }
  }

  const transcript = params.recentTurns
    .slice(-10)
    .map((t) => `${t.role === "user" ? "Lead" : "Owner"}: ${t.content}`)
    .join("\n")

  const prompt = [
    "Update this 1-2 sentence factual CRM lead summary (max 45 words, plain text, no bullet points, no markdown).",
    "Capture only confirmed facts: business type, monthly order/project volume, main bottleneck, links/offers already sent, and questions already asked.",
    params.previousSummary?.trim() ? `PREVIOUS SUMMARY:\n${params.previousSummary.trim()}` : "PREVIOUS SUMMARY:\nNone",
    `LATEST MESSAGES:\n${transcript}`,
    "UPDATED SUMMARY:",
  ].join("\n\n")

  const candidates = Array.from(
    new Set(
      [
        primaryModel,
        primaryModel === "gemma-4-31b-it" ? "gemma-4-26b-a4b-it" : "",
        params.fallbackModel?.trim() || "",
      ].filter(Boolean),
    ),
  )

  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 15000 } })
  const attempts: Array<{ model: string; reason: string; status?: number | string }> = []

  for (const targetModel of candidates) {
    const callSummary = async (useMinimal: boolean) =>
      ai.interactions.create({
        model: targetModel,
        input: prompt,
        generation_config: {
          temperature: 0.1,
          max_output_tokens: 512,
          ...(useMinimal ? { thinking_level: "minimal" as const } : {}),
        },
        store: false,
      })

    try {
      let interaction
      try {
        interaction = await callSummary(!modelsWithoutMinimalThinking.has(targetModel))
      } catch (err: any) {
        const msg = String(err?.message || err || "")
        if (/thinking_level|thinking level/i.test(msg)) {
          modelsWithoutMinimalThinking.add(targetModel)
          interaction = await callSummary(false)
        } else {
          throw err
        }
      }

      const summary = interaction.output_text?.trim().replace(/\s+/g, " ").slice(0, 320)
      if (!summary) {
        attempts.push({ model: targetModel, reason: "empty_output_text" })
        continue
      }

      const { error: dbErr } = await params.supabase
        .from("conversations")
        .update({ ai_lead_summary: summary, updated_at: new Date().toISOString() })
        .eq("id", params.conversationId)

      if (dbErr) {
        attempts.push({ model: targetModel, reason: `db_update_error: ${dbErr.message}` })
        break
      }

      return { summary }
    } catch (err: any) {
      const msg = String(err?.message || err || "").slice(0, 180)
      attempts.push({ model: targetModel, reason: msg, status: err?.status || err?.code })
      console.warn(`[lead-summary] ${targetModel} failed: ${msg}`)
    }
  }

  // Persist failure details in webhook_events so root causes are never hidden
  try {
    await params.supabase.from("webhook_events").insert({
      event_type: "ai_lead_summary_error",
      user_id: params.userId ?? null,
      data: {
        conversationId: params.conversationId,
        attempts,
      },
    })
  } catch {}

  return { summary: null, error: attempts[attempts.length - 1]?.reason || "summary_failed" }
}
