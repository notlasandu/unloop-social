import { GoogleGenAI } from "@google/genai"

const MAX_AUDIO_BYTES = 6 * 1024 * 1024 // 6 MB guard for serverless memory

/**
 * Downloads an Instagram/Facebook audio attachment and transcribes it using
 * the configured Gemini Transcribe model (e.g. gemini-transcribe-1).
 */
export async function transcribeAudioAttachment(params: {
  apiKey: string | null | undefined
  transcribeModel: string | null | undefined
  audioUrl: string
}): Promise<string | null> {
  const model = params.transcribeModel?.trim()
  const key = params.apiKey || process.env.GEMINI_API_KEY
  if (!model || !key || !params.audioUrl) return null

  try {
    const res = await fetch(params.audioUrl, { signal: AbortSignal.timeout(12000) })
    if (!res.ok) return null

    const arrayBuf = await res.arrayBuffer()
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_AUDIO_BYTES) return null

    const rawMime = (res.headers.get("content-type") || "audio/mp4").split(";")[0].trim()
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
    return transcript || null
  } catch (err: any) {
    console.warn("[ai-transcribe] Audio transcription failed:", String(err?.message || err || "").slice(0, 140))
    return null
  }
}
