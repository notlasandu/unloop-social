import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"
import { decryptApiKey } from "@/lib/secret-crypto"
import { transcribeAudioAttachmentDetailed } from "@/lib/ai-transcribe"

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const messageId = decodeURIComponent(id)
  const supabase = getSupabaseAdmin()

  const [{ data: msg }, { data: user }] = await Promise.all([
    supabase
      .from("messages")
      .select("id, user_id, conversation_id, sender_id, content, attachments")
      .eq("id", messageId)
      .eq("user_id", sessionUserId)
      .maybeSingle(),
    supabase
      .from("users")
      .select("id, groq_api_key, ai_transcribe_model")
      .eq("id", sessionUserId)
      .maybeSingle(),
  ])

  if (!msg) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 })
  }

  const audioAtt = Array.isArray(msg.attachments)
    ? msg.attachments.find((att: any) => att?.type === "audio" && att?.payload?.url)
    : null

  if (!audioAtt?.payload?.url) {
    return NextResponse.json({ error: "No audio attachment found on this message" }, { status: 400 })
  }

  const transcribeModel = user?.ai_transcribe_model?.trim()
  if (!transcribeModel) {
    return NextResponse.json(
      { error: "Configure a Voice Note Transcribe model in Assistant Settings first." },
      { status: 400 },
    )
  }

  const apiKey = decryptApiKey(user?.groq_api_key) || process.env.GEMINI_API_KEY
  const result = await transcribeAudioAttachmentDetailed({
    apiKey,
    transcribeModel,
    audioUrl: String(audioAtt.payload.url),
    supabase,
    userId: Number(sessionUserId),
    senderId: msg.sender_id,
  })

  if (!result.transcript) {
    return NextResponse.json(
      { error: result.error || "Could not transcribe audio.", stage: result.stage || null },
      { status: 422 },
    )
  }

  const transcript = result.transcript

  const nextContent = `🎤 [Voice Note]: ${transcript}`
  const { error: updateError } = await supabase
    .from("messages")
    .update({ content: nextContent })
    .eq("id", msg.id)
    .eq("user_id", sessionUserId)

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, content: nextContent, transcript })
}
