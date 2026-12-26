import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"

const EXCLUDED_MODEL_RE = /(embedding|imagen|veo|lyria|tts|transcribe|live|genie|banana|aqa|bisect)/i

export async function GET(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const userId = request.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = await getSupabaseServerClient()
  const { data: user } = await supabase
    .from("users")
    .select("groq_api_key")
    .eq("id", userId)
    .maybeSingle()

  const apiKey = decryptApiKey(user?.groq_api_key) || process.env.GEMINI_API_KEY
  if (!apiKey) {
    return NextResponse.json({ error: "Save a Gemini API key first" }, { status: 400 })
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100`,
      {
        headers: { "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(10000),
      },
    )
    if (!res.ok) {
      const errText = await res.text()
      return NextResponse.json({ error: `Gemini API ${res.status}: ${errText.slice(0, 140)}` }, { status: res.status })
    }

    const json = (await res.json()) as { models?: any[] }
    const models = (json.models || [])
      .filter((m) => {
        const name = String(m.name || "")
        const methods: string[] = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : []
        if (EXCLUDED_MODEL_RE.test(name)) return false
        return (
          methods.includes("generateContent") ||
          methods.includes("createInteraction") ||
          methods.includes("createDecision") ||
          /decision/i.test(name) ||
          methods.length === 0
        )
      })
      .map((m) => {
        const id = String(m.name || "").replace(/^models\//, "")
        const methods: string[] = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : []
        return {
          id,
          displayName: String(m.displayName || m.name || "").replace(/^models\//, ""),
          description: String(m.description || "").slice(0, 160),
          inputTokenLimit: Number(m.inputTokenLimit || 0),
          outputTokenLimit: Number(m.outputTokenLimit || 0),
          isDecisionModel: methods.includes("createDecision") || /decision/i.test(id),
        }
      })
      .sort((a, b) => b.id.localeCompare(a.id))

    return NextResponse.json({ models, fetchedAt: new Date().toISOString() })
  } catch (err) {
    console.error("[ai/models] fetch error:", err)
    return NextResponse.json({ error: "Failed to fetch Gemini models" }, { status: 500 })
  }
}
