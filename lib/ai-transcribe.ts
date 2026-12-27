import { GoogleGenAI } from "@google/genai"

const MAX_AUDIO_BYTES = 6 * 1024 * 1024 // 6 MB guard for serverless memory

async function logTranscribeError(
  params: { supabase?: any; userId?: number; senderId?: string },
  detail: Record<string, any>,
) {
  if (!params.supabase || !params.userId) return
  try {
    await params.supabase.from("webhook_events").insert({
      event_type: "ai_transcribe_error",
      user_id: params.userId,
      data: { senderId: params.senderId || null, ...detail },
    })
  } catch {
    // Non-fatal logging
  }
}

/**
 * Downloads an Instagram/Facebook audio attachment and transcribes it using
 * the configured Gemini Transcribe model (e.g. gemini-transcribe-1).
 */
export async function transcribeAudioAttachment(params: {
  apiKey: string | null | undefined
  transcribeModel: string | null | undefined
  audioUrl: string
  supabase?: any
  userId?: number
  senderId?: string
}): Promise<string | null> {
  const model = params.transcribeModel?.trim()
  const key = params.apiKey || process.env.GEMINI_API_KEY
  if (!model || !key || !params.audioUrl) return null

  try {
    const res = await fetch(params.audioUrl, { signal: AbortSignal.timeout(12000) })
    const rawMime = (res.headers.get("content-type") || "audio/mp4").split(";")[0].trim()
    if (!res.ok) {
      await logTranscribeError(params, { stage: "fetch", status: res.status, contentType: rawMime })
      return null
    }

    const arrayBuf = await res.arrayBuffer()
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_AUDIO_BYTES) {
      await logTranscribeError(params, { stage: "size_guard", byteLength: arrayBuf.byteLength, contentType: rawMime })
      return null
    }

    const base64Data = Buffer.from(arrayBuf).toString("base64")

    const ai = new GoogleGenAI({ apiKey: key })
    const interaction = await ai.interactions.create({
      model,
      input: [
        {
          type: "audio",
          data: base64Data,
          mime_type: rawMime as any,
        },
      ],
      generation_config: {
        transcription_config: {
          mode: "smart",
        },
      },
      store: false,
    })

    const transcript = interaction.output_text?.trim()
    if (!transcript) {
      await logTranscribeError(params, { stage: "empty_transcript", model, byteLength: arrayBuf.byteLength, contentType: rawMime })
      return null
    }
    return transcript
  } catch (err: any) {
    const msg = String(err?.message || err || "").slice(0, 200)
    console.warn("[ai-transcribe] Audio transcription failed:", msg)
    await logTranscribeError(params, { stage: "gemini", model, error: msg })
    return null
  }
}
