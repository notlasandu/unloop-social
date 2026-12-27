import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sessionUserId = await resolveAuthenticatedUserId(request)
  if (!sessionUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const supabase = getSupabaseAdmin()

  const { data, error } = await supabase
    .from("ai_agent_traces")
    .select("id, user_id, conversation_id, trigger_mid, status, model, tokens_used, steps, created_at, updated_at")
    .eq("conversation_id", id)
    .eq("user_id", sessionUserId)
    .order("created_at", { ascending: false })
    .limit(15)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ items: data || [] })
}
