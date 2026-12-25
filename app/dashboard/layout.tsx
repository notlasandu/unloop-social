import { getServerWorkspaceSession } from "@/lib/session-server"
import { SessionProvider } from "@/components/providers/session-provider"
import { DashboardShell } from "@/components/layout/dashboard-shell"

export const dynamic = "force-dynamic"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const initialSession = await getServerWorkspaceSession()

  return (
    <SessionProvider initialSession={initialSession}>
      <DashboardShell>{children}</DashboardShell>
    </SessionProvider>
  )
}
