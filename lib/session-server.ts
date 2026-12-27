import crypto from "crypto"
import type { NextRequest } from "next/server"
import { verifyGateToken } from "@/lib/gate-auth"
import { getSupabaseAdmin } from "@/lib/supabase-admin"

function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.INSTAGRAM_APP_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "unloop_social_session_fallback"
  )
}

export function signInstaSession(payload: { username: string; userId: string }): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url")
  return `${encoded}.${sig}`
}

export function verifyInstaSession(raw?: string | null): { username?: string; userId: string } | null {
  if (!raw?.trim()) return null
  const parts = raw.trim().split(".")
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  const expected = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url")
  const a = Buffer.from(sig, "utf8")
  const b = Buffer.from(expected, "utf8")
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      username?: string
      userId?: string
    }
    if (!parsed?.userId) return null
    return { username: parsed.username, userId: String(parsed.userId) }
  } catch {
    return null
  }
}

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
  const verified = verifyInstaSession(request.cookies.get("insta_session")?.value)
  if (verified?.userId) return verified.userId

  const gateToken = request.cookies.get("dashboard_gate_session")?.value
  if (await verifyGateToken(gateToken)) {
    const ws = await getServerWorkspaceSession()
    return ws.user?.id ?? null
  }

  return null
}
