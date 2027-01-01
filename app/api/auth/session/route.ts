import { type NextRequest, NextResponse } from "next/server"
import { getServerWorkspaceSession, resolveAuthenticatedUserId } from "@/lib/session-server"

export async function GET(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) {
      return NextResponse.json({ connected: false, error: "Unauthorized" }, { status: 401 })
    }
    const session = await getServerWorkspaceSession()
    return NextResponse.json(session)
  } catch (err: any) {
    return NextResponse.json({ connected: false, error: err.message }, { status: 500 })
  }
}
