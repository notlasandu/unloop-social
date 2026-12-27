import { getSupabaseAdmin } from "./supabase-admin"

export type AgentTraceStepStatus = "running" | "done" | "skipped" | "failed"
export type AgentTraceStatus = "running" | "completed" | "escalated" | "ignored" | "failed"

export interface AgentTraceStep {
  id: string
  label: string
  status: AgentTraceStepStatus
  detail?: string
  meta?: Record<string, any>
  ts: string
}

export async function createAgentTrace(params: {
  supabase?: any
  userId: number
  conversationId: string
  triggerMid?: string | null
  initialSteps?: AgentTraceStep[]
}): Promise<string | null> {
  try {
    const sb = params.supabase || getSupabaseAdmin()
    const { data, error } = await sb
      .from("ai_agent_traces")
      .insert({
        user_id: params.userId,
        conversation_id: params.conversationId,
        trigger_mid: params.triggerMid || null,
        status: "running",
        steps: params.initialSteps || [],
      })
      .select("id")
      .single()
    if (error) {
      console.warn("[ai-trace] createAgentTrace failed:", error.message)
      return null
    }
    return data?.id || null
  } catch (err: any) {
    console.warn("[ai-trace] createAgentTrace error:", String(err?.message || err || "").slice(0, 120))
    return null
  }
}

export async function updateAgentTrace(params: {
  supabase?: any
  traceId?: string | null
  appendSteps?: AgentTraceStep[]
  replaceStep?: AgentTraceStep
  status?: AgentTraceStatus
  model?: string | null
  addTokens?: number
}): Promise<void> {
  if (!params.traceId) return
  try {
    const sb = params.supabase || getSupabaseAdmin()
    const { data: row } = await sb
      .from("ai_agent_traces")
      .select("steps, tokens_used")
      .eq("id", params.traceId)
      .maybeSingle()

    const prevSteps: AgentTraceStep[] = Array.isArray(row?.steps) ? row.steps : []
    let nextSteps = [...prevSteps]

    if (params.replaceStep) {
      const idx = nextSteps.findIndex((s) => s.id === params.replaceStep!.id)
      if (idx !== -1) {
        nextSteps[idx] = params.replaceStep
      } else {
        nextSteps.push(params.replaceStep)
      }
    }

    if (params.appendSteps?.length) {
      for (const step of params.appendSteps) {
        const idx = nextSteps.findIndex((s) => s.id === step.id)
        if (idx !== -1) {
          nextSteps[idx] = step
        } else {
          nextSteps.push(step)
        }
      }
    }

    const patch: Record<string, any> = {
      steps: nextSteps,
      updated_at: new Date().toISOString(),
    }
    if (params.status) patch.status = params.status
    if (params.model !== undefined) patch.model = params.model
    if (typeof params.addTokens === "number" && params.addTokens > 0) {
      patch.tokens_used = Number(row?.tokens_used || 0) + params.addTokens
    }

    await sb.from("ai_agent_traces").update(patch).eq("id", params.traceId)
  } catch (err: any) {
    console.warn("[ai-trace] updateAgentTrace error:", String(err?.message || err || "").slice(0, 120))
  }
}
