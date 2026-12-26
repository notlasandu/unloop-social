import type { NextRequest } from "next/server"
import { verifyGateToken } from "@/lib/gate-auth"
import { getSupabaseAdmin } from "@/lib/supabase-admin"

export interface WorkspaceSessionUser {
  id: string
  username: string
  business_account_id: string | null
  page_id: string | null
}

export interface WorkspaceSession {
  connected: boolean
  user: WorkspaceSessionUser | null
}

/**
 * Resolve the connected workspace account on the server.
 * Used by both `app/dashboard/layout.tsx` (SSR seed) and `/api/auth/session`.
 */
export async function getServerWorkspaceSession(): Promise<WorkspaceSession> {
  try {
    const supabase = getSupabaseAdmin()
    const { data: users, error } = await supabase
      .from("users")
      .select("id, username, business_account_id, page_id")
      .order("updated_at", { ascending: false })
      .limit(1)

    if (error || !users || users.length === 0) {
      return { connected: false, user: null }
    }

    const user = users[0]
    const hasPortfolio = Boolean(user.business_account_id && user.page_id)

    return {
      connected: hasPortfolio,
      user: {
        id: String(user.id),
        username: user.username,
        business_account_id: user.business_account_id ? String(user.business_account_id) : null,
        page_id: user.page_id,
      },
    }
  } catch {
    return { connected: false, user: null }
  }
}

/**
 * Resolve the authenticated workspace userId from either `insta_session`
 * or a verified `dashboard_gate_session` cookie.
 */
export async function resolveAuthenticatedUserId(request: NextRequest): Promise<string | null> {
  try {
    const raw = request.cookies.get("insta_session")?.value
    if (raw) {
      const session = JSON.parse(raw) as { userId?: string }
      if (session?.userId) return String(session.userId)
    }
  } catch {}

  const gateToken = request.cookies.get("dashboard_gate_session")?.value
  if (await verifyGateToken(gateToken)) {
    const ws = await getServerWorkspaceSession()
    return ws.user?.id ?? null
  }

  return null
}
