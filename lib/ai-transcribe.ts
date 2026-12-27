import { GoogleGenAI } from "@google/genai"
import { logServerError } from "./error-logger"

const MAX_AUDIO_BYTES = 6 * 1024 * 1024 // 6 MB guard for serverless memory

async function logTranscribeError(
  params: { supabase?: any; userId?: number; senderId?: string },
  detail: Record<string, any>,
) {
  await logServerError({
    supabase: params.supabase,
    eventType: "ai_transcribe_error",
    scope: "ai-transcribe",
    userId: params.userId ?? null,
    data: { senderId: params.senderId || null, ...detail },
  })
}

export interface TranscribeResult {
  transcript: string | null
  error?: string
  stage?: string
}

/**
 * Downloads an Instagram/Facebook audio attachment and transcribes it using
 * the configured Gemini Transcribe model (e.g. gemini-transcribe-1).
 */
export async function transcribeAudioAttachmentDetailed(params: {
  apiKey: string | null | undefined
  transcribeModel: string | null | undefined
  audioUrl: string
  supabase?: any
  userId?: number
  senderId?: string
}): Promise<TranscribeResult> {
  const model = params.transcribeModel?.trim()
  const key = params.apiKey || process.env.GEMINI_API_KEY
  if (!model || !key || !params.audioUrl) {
    const msg = `Missing config (model=${Boolean(model)}, key=${Boolean(key)}, url=${Boolean(params.audioUrl)})`
    await logTranscribeError(params, { stage: "missing_config", error: msg })
    return { transcript: null, stage: "missing_config", error: msg }
  }

  try {
    const res = await fetch(params.audioUrl, { signal: AbortSignal.timeout(12000) })
    const rawMime = (res.headers.get("content-type") || "audio/mp4").split(";")[0].trim().toLowerCase()
    const audioMime =
      rawMime === "video/mp4" || rawMime === "application/mp4" || !rawMime.startsWith("audio/")
        ? "audio/mp4"
        : rawMime
    if (!res.ok) {
      const msg = `Audio fetch failed (${res.status}, ${rawMime})`
      await logTranscribeError(params, { stage: "fetch", status: res.status, contentType: rawMime })
      return { transcript: null, stage: "fetch", error: msg }
    }

    const arrayBuf = await res.arrayBuffer()
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_AUDIO_BYTES) {
      const msg = `Audio size invalid (${arrayBuf.byteLength} bytes, ${rawMime})`
      await logTranscribeError(params, { stage: "size_guard", byteLength: arrayBuf.byteLength, contentType: rawMime })
      return { transcript: null, stage: "size_guard", error: msg }
    }

    const base64Data = Buffer.from(arrayBuf).toString("base64")

    const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: "v1beta" } })
    const interaction = await ai.interactions.create({
      model,
      input: [
        {
          type: "audio",
          data: base64Data,
          mime_type: audioMime as any,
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
      const msg = `Empty transcript from ${model} (${arrayBuf.byteLength} bytes, ${rawMime})`
      await logTranscribeError(params, { stage: "empty_transcript", model, byteLength: arrayBuf.byteLength, contentType: rawMime })
      return { transcript: null, stage: "empty_transcript", error: msg }
    }
    return { transcript }
  } catch (err: any) {
    const msg = String(err?.message || err || "").slice(0, 200)
    console.warn("[ai-transcribe] Audio transcription failed:", msg)
    await logTranscribeError(params, { stage: "gemini", model, error: msg })
    return { transcript: null, stage: "gemini", error: msg }
  }
}

export async function transcribeAudioAttachment(params: {
  apiKey: string | null | undefined
  transcribeModel: string | null | undefined
  audioUrl: string
  supabase?: any
  userId?: number
  senderId?: string
}): Promise<string | null> {
  const result = await transcribeAudioAttachmentDetailed(params)
  return result.transcript
}
