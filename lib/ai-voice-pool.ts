import { GoogleGenAI } from "@google/genai"
import type { VoicePoolExample } from "./ai-reply"

const PLACEHOLDER_RE = /^\[(Attachment|Image|Video|Audio|Reel)\]$/i

export async function embedVoiceText(
  apiKey: string | null | undefined,
  embeddingModel: string | null | undefined,
  text: string,
): Promise<number[] | null> {
  const key = apiKey || process.env.GEMINI_API_KEY
  const model = embeddingModel?.trim() || "gemini-embedding-2"
  if (!key || !text.trim()) return null

  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { timeout: 10000 } })
  const callEmbed = async (targetModel: string) => {
    const res = await ai.models.embedContent({
      model: targetModel,
      contents: text.trim().slice(0, 1000),
      config: { outputDimensionality: 768 },
    })
    return res.embeddings?.[0]?.values ?? null
  }

  try {
    return await callEmbed(model)
  } catch (err: any) {
    const msg = String(err?.message || err || "")
    if ((err?.status === 429 || msg.includes("429")) && model !== "gemini-embedding-1") {
      try {
        return await callEmbed("gemini-embedding-1")
      } catch {
        return null
      }
    }
    console.warn("[voice-pool] embedVoiceText error:", msg.slice(0, 140))
    return null
  }
}

export function toVectorLiteral(values: number[]): string {
  return `[${values.map((v) => Number(v).toFixed(6)).join(",")}]`
}

export async function retrieveVoiceExamples(
  supabase: any,
  params: {
    userId: number
    apiKey: string | null | undefined
    embeddingModel: string | null | undefined
    queryText: string
    limit?: number
  },
): Promise<VoicePoolExample[]> {
  const embedding = await embedVoiceText(params.apiKey, params.embeddingModel, params.queryText)
  if (!embedding) return []

  const { data, error } = await supabase.rpc("match_ai_voice_examples", {
    p_user_id: params.userId,
    p_query_embedding: toVectorLiteral(embedding),
    p_match_count: params.limit ?? 3,
    p_min_similarity: 0.58,
  })

  if (error || !Array.isArray(data)) return []
  return data.map((row: any) => ({
    customer_message: row.customer_message,
    owner_reply: row.owner_reply,
    lang: row.lang || "singlish",
  }))
}

const CURATION_SCHEMA = {
  type: "object",
  properties: {
    examples: {
      type: "array",
      items: {
        type: "object",
        properties: {
          customer_message: { type: "string" },
          owner_reply: { type: "string" },
          intent_category: {
            type: "string",
            enum: ["business_reply", "casual_chat", "pricing", "pushback", "link_help"],
          },
          lang: { type: "string", enum: ["singlish", "en"] },
        },
        required: ["customer_message", "owner_reply", "intent_category", "lang"],
      },
    },
  },
  required: ["examples"],
}

/**
 * Embeds any existing unembedded rows, then mines new clean Q->A pairs
 * incrementally from the owner's real past DM replies.
 */
export async function mineVoiceExamplesFromHistory(
  supabase: any,
  params: {
    userId: number
    apiKey: string | null | undefined
    curationModel?: string | null
    fallbackModel?: string | null
    embeddingModel?: string | null
  },
): Promise<{ inserted: number; embeddedExisting: number; scannedPairs: number }> {
  const key = params.apiKey || process.env.GEMINI_API_KEY
  if (!key) throw new Error("Gemini API key required to mine voice examples")

  // 1. Embed any existing rows missing embeddings (e.g. seeded directly in DB)
  let embeddedExisting = 0
  const { data: unembedded } = await supabase
    .from("ai_voice_examples")
    .select("id, customer_message")
    .eq("user_id", params.userId)
    .is("embedding", null)
    .limit(50)

  if (unembedded && unembedded.length > 0) {
    await Promise.all(
      unembedded.map(async (row: { id: string; customer_message: string }) => {
        const vec = await embedVoiceText(key, params.embeddingModel, row.customer_message)
        if (vec) {
          await supabase
            .from("ai_voice_examples")
            .update({ embedding: toVectorLiteral(vec) })
            .eq("id", row.id)
          embeddedExisting++
        }
      }),
    )
  }

  // 2. Skip pairs already present in ai_voice_examples
  const { data: existingRows } = await supabase
    .from("ai_voice_examples")
    .select("customer_message")
    .eq("user_id", params.userId)
    .limit(500)

  const alreadyKnown = new Set<string>(
    (existingRows || []).map((r: any) => String(r.customer_message || "").toLowerCase().trim().slice(0, 80)),
  )

  const { data: rows, error } = await supabase
    .from("messages")
    .select("conversation_id, sender_type, content, created_at")
    .eq("user_id", params.userId)
    .in("sender_type", ["contact", "user"])
    .order("created_at", { ascending: true })
    .limit(700)

  if (error) throw new Error(error.message)

  const candidates: Array<{ customer: string; owner: string }> = []
  const seenCustomer = new Set<string>()
  const lastByConv = new Map<string, { sender_type: string; content: string }>()

  for (const r of rows || []) {
    const text = String(r.content || "").trim()
    if (!text || PLACEHOLDER_RE.test(text) || text.length < 2 || text.length > 360) continue
    if (/^https?:\/\/\S+$/i.test(text)) continue

    const prev = lastByConv.get(r.conversation_id)
    if (r.sender_type === "user" && prev?.sender_type === "contact") {
      const normKey = prev.content.toLowerCase().trim().slice(0, 80)
      if (!seenCustomer.has(normKey) && !alreadyKnown.has(normKey) && text.length >= 6) {
        seenCustomer.add(normKey)
        candidates.push({ customer: prev.content, owner: text })
      }
    }
    lastByConv.set(r.conversation_id, { sender_type: r.sender_type, content: text })
  }

  if (candidates.length === 0) return { inserted: 0, embeddedExisting, scannedPairs: 0 }

  const batch = candidates.slice(-25)
  const curationModel = params.curationModel?.trim() || "gemini-3.8-flash"
  const fallbackModel = params.fallbackModel?.trim()
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { timeout: 25000 } })

  const prompt = [
    "Select up to 12 of the best, most composed, natural Instagram DM Q->A pairs that represent the account owner's authentic voice.",
    "Rules:",
    "- Exclude pairs with laughs ('haha', 'hehe', 'lol'), street slang, broken fragments, or one-word 'ok' replies.",
    "- Redact any personal phone numbers, emails, or full person names with [PHONE], [EMAIL], or [NAME].",
    "- Prefer a balanced mix of business_reply, casual_chat, pricing, pushback, and link_help.",
    "CANDIDATE PAIRS:",
    batch.map((c, i) => `${i + 1}. Customer: ${JSON.stringify(c.customer)} -> Owner: ${JSON.stringify(c.owner)}`).join("\n"),
  ].join("\n\n")

  const callCurate = (modelId: string) =>
    ai.interactions.create({
      model: modelId,
      input: prompt,
      generation_config: {
        temperature: 0.2,
        max_output_tokens: 4096,
      },
      response_format: { type: "text", mime_type: "application/json", schema: CURATION_SCHEMA },
      store: false,
    })

  let interaction
  try {
    interaction = await callCurate(curationModel)
  } catch (err: any) {
    if (fallbackModel && fallbackModel !== curationModel) {
      console.warn(`[voice-pool/mine] ${curationModel} failed (${String(err?.message || err).slice(0, 120)}); falling back to ${fallbackModel}`)
      interaction = await callCurate(fallbackModel)
    } else {
      throw err
    }
  }

  const rawJson = (interaction.output_text || "").trim()
  let parsed: {
    examples?: Array<{
      customer_message: string
      owner_reply: string
      intent_category: string
      lang: string
    }>
  } = {}
  try {
    parsed = JSON.parse(rawJson)
  } catch (parseErr) {
    console.error("[voice-pool/mine] Malformed JSON from curation model:", rawJson.slice(0, 400))
    throw parseErr
  }

  const selected = parsed.examples || []
  const rowsToInsert = await Promise.all(
    selected
      .filter((item) => item?.customer_message?.trim() && item?.owner_reply?.trim())
      .map(async (item) => {
        const vec = await embedVoiceText(key, params.embeddingModel, item.customer_message)
        return {
          user_id: params.userId,
          intent_category: item.intent_category || "business_reply",
          lang: item.lang === "en" ? "en" : "singlish",
          customer_message: item.customer_message.trim(),
          owner_reply: item.owner_reply.trim(),
          embedding: vec ? toVectorLiteral(vec) : null,
          source: "mined",
          is_active: false, // Pending user review in Assistant Settings
        }
      }),
  )

  let inserted = 0
  if (rowsToInsert.length > 0) {
    const { error: insertErr } = await supabase.from("ai_voice_examples").insert(rowsToInsert)
    if (insertErr) throw new Error(insertErr.message)
    inserted = rowsToInsert.length
  }

  return { inserted, embeddedExisting, scannedPairs: candidates.length }
}
