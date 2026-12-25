import { NextResponse } from "next/server"
import { getServerWorkspaceSession } from "@/lib/session-server"

export async function GET() {
  try {
    const session = await getServerWorkspaceSession()
    return NextResponse.json(session)
  } catch (err: any) {
    return NextResponse.json({ connected: false, error: err.message }, { status: 500 })
  }
}
