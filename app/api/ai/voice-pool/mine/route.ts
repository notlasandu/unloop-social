import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"
import { mineVoiceExamplesFromHistory } from "@/lib/ai-voice-pool"

export async function POST(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const body = await request.json()
  const { userId } = body
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = getSupabaseAdmin()
  const { data: user } = await supabase
    .from("users")
    .select("groq_api_key, ai_curation_model, ai_embedding_model, ai_model")
    .eq("id", userId)
    .maybeSingle()

  try {
    const result = await mineVoiceExamplesFromHistory(supabase, {
      userId: Number(userId),
      apiKey: decryptApiKey(user?.groq_api_key),
      curationModel: user?.ai_curation_model || user?.ai_model,
      fallbackModel: user?.ai_model,
      embeddingModel: user?.ai_embedding_model,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (err: any) {
    console.error("[voice-pool/mine] Error:", err)
    return NextResponse.json({ error: err?.message || "Failed to mine voice examples" }, { status: 500 })
  }
}
