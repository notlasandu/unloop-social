import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"
import { embedVoiceText, toVectorLiteral } from "@/lib/ai-voice-pool"

export async function GET(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const userId = request.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from("ai_voice_examples")
    .select("id, intent_category, lang, customer_message, owner_reply, source, is_active, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ examples: data || [] })
}

export async function POST(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const body = await request.json()
  const { userId, customer_message, owner_reply, intent_category, lang, is_active } = body
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!customer_message?.trim() || !owner_reply?.trim()) {
    return NextResponse.json({ error: "customer_message and owner_reply required" }, { status: 400 })
  }

  const supabase = getSupabaseAdmin()
  const { data: user } = await supabase
    .from("users")
    .select("groq_api_key, ai_embedding_model")
    .eq("id", userId)
    .maybeSingle()

  const vec = await embedVoiceText(
    decryptApiKey(user?.groq_api_key),
    user?.ai_embedding_model,
    customer_message.trim(),
  )

  const { data, error } = await supabase
    .from("ai_voice_examples")
    .insert({
      user_id: userId,
      customer_message: customer_message.trim(),
      owner_reply: owner_reply.trim(),
      intent_category: intent_category || "business_reply",
      lang: lang === "en" ? "en" : "singlish",
      embedding: vec ? toVectorLiteral(vec) : null,
      source: "manual",
      is_active: typeof is_active === "boolean" ? is_active : true,
    })
    .select("id, intent_category, lang, customer_message, owner_reply, source, is_active, created_at")
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ example: data })
}

export async function PATCH(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const body = await request.json()
  const { userId, id, customer_message, owner_reply, intent_category, lang, is_active } = body
  if (!userId || !id) return NextResponse.json({ error: "userId and id required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = getSupabaseAdmin()
  const update: Record<string, unknown> = {}
  if (typeof is_active === "boolean") update.is_active = is_active
  if (typeof owner_reply === "string" && owner_reply.trim()) update.owner_reply = owner_reply.trim()
  if (typeof intent_category === "string") update.intent_category = intent_category
  if (lang === "en" || lang === "singlish") update.lang = lang

  if (typeof customer_message === "string" && customer_message.trim()) {
    update.customer_message = customer_message.trim()
    const { data: user } = await supabase
      .from("users")
      .select("groq_api_key, ai_embedding_model")
      .eq("id", userId)
      .maybeSingle()
    const vec = await embedVoiceText(
      decryptApiKey(user?.groq_api_key),
      user?.ai_embedding_model,
      customer_message.trim(),
    )
    if (vec) update.embedding = toVectorLiteral(vec)
  }

  const { data, error } = await supabase
    .from("ai_voice_examples")
    .update(update)
    .eq("id", id)
    .eq("user_id", userId)
    .select("id, intent_category, lang, customer_message, owner_reply, source, is_active, created_at")
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ example: data })
}

export async function DELETE(request: NextRequest) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  const userId = request.nextUrl.searchParams.get("userId")
  const id = request.nextUrl.searchParams.get("id")
  if (!userId || !id) return NextResponse.json({ error: "userId and id required" }, { status: 400 })
  if (!sessionUserId || sessionUserId !== String(userId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = getSupabaseAdmin()
  const { error } = await supabase.from("ai_voice_examples").delete().eq("id", id).eq("user_id", userId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
