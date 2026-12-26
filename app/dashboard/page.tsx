"use client"

import Link from "next/link"
import { ArrowRight, Bot, CheckCircle2, MessageSquare, Plus, Users, Workflow } from "lucide-react"
import { PageLoader } from "@/components/ui/unloop-loader"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { useCachedQuery } from "@/lib/client-cache"

interface DashboardStats {
  metrics: { totalAutomations: number; activeTriggers: number; audienceReached: number; messagesSent: number }
  pulse7d?: {
    activeConversations: number
    inboundMessages: number
    outboundMessages: number
    commentsReceived: number
    responseRate: number
  } | null
  recentActivity: Array<{ id: string; content: string; created_at: string; recipient?: { recipient_username: string } }>
}

export default function DashboardPage() {
  const { username, userId, isLoading: sessionLoading } = useInstagramSession()
  const { data: stats, loading } = useCachedQuery<DashboardStats>({
    key: userId ? `dashboard_stats_${userId}` : null,
    url: userId ? `/api/dashboard/stats?userId=${userId}` : null,
    maxAgeMs: 20_000,
    enabled: Boolean(userId),
  })

  if (sessionLoading || (loading && !stats)) return <PageLoader />

  const metrics = stats?.metrics
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-8 sm:py-7 lg:px-10 min-w-0">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:gap-5 sm:pb-7 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground truncate">Welcome back, {username || "creator"}</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-[-0.03em]">Your workspace</h1>
        </div>
        <Link
          href="/dashboard/automations"
          className="inline-flex h-11 sm:h-10 w-full sm:w-fit items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 shrink-0"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>Create workflow</span>
        </Link>
      </header>

      <section className="grid grid-cols-2 border-b border-border lg:grid-cols-4" aria-label="Account summary">
        <Metric label="Workflows" value={metrics?.totalAutomations ?? 0} icon={Workflow} />
        <Metric label="Active triggers" value={metrics?.activeTriggers ?? 0} icon={CheckCircle2} />
        <Metric label="Messages sent" value={metrics?.messagesSent ?? 0} icon={MessageSquare} />
        <Metric label="People reached" value={metrics?.audienceReached ?? 0} icon={Users} />
      </section>

      <div className="grid gap-5 py-5 sm:gap-6 sm:py-7 lg:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.8fr)]">
        <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">Recent conversations</h2>
              <p className="mt-0.5 text-xs text-muted-foreground truncate">Latest replies sent by your workflows</p>
            </div>
            <Link
              href="/dashboard/inbox"
              className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground shrink-0"
            >
              <span>View all</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="divide-y divide-border">
            {stats?.recentActivity?.length ? (
              stats.recentActivity.slice(0, 6).map((message) => (
                <Link
                  key={message.id}
                  href="/dashboard/inbox"
                  className="flex items-center gap-3 px-4 py-3.5 sm:px-5 sm:py-4 hover:bg-accent/50 transition-colors"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary">
                    <MessageSquare className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      @{message.recipient?.recipient_username || "instagram_user"}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{message.content}</p>
                  </div>
                  <time className="text-xs text-muted-foreground shrink-0">
                    {new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </time>
                </Link>
              ))
            ) : (
              <EmptyState icon={MessageSquare} title="No conversations yet" description="New automated replies will appear here." />
            )}
          </div>
        </section>

        <aside className="min-w-0 space-y-5 sm:space-y-6">
          <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary">
                  <Bot className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold">7-day pulse</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground truncate">Surface engagement overview</p>
                </div>
              </div>
              <Link
                href="/dashboard/analytics"
                className="inline-flex min-h-9 items-center text-xs font-medium text-muted-foreground hover:text-foreground shrink-0"
              >
                Insights →
              </Link>
            </div>
            <dl className="mt-4 sm:mt-5 space-y-3 border-t border-border pt-4 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Active threads (7d)</dt>
                <dd className="font-medium shrink-0">{stats?.pulse7d?.activeConversations ?? 0}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Incoming DMs (7d)</dt>
                <dd className="font-medium shrink-0">{stats?.pulse7d?.inboundMessages ?? 0}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Replies sent (7d)</dt>
                <dd className="font-medium shrink-0">{stats?.pulse7d?.outboundMessages ?? 0}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Comments (7d)</dt>
                <dd className="font-medium shrink-0">{stats?.pulse7d?.commentsReceived ?? 0}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Response rate (7d)</dt>
                <dd className="font-medium shrink-0">{stats?.pulse7d ? `${stats.pulse7d.responseRate}%` : "—"}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-xl bg-primary p-4 sm:p-5 text-primary-foreground">
            <h2 className="text-sm font-semibold">Build your next workflow</h2>
            <p className="mt-2 text-xs leading-5 text-primary-foreground/75">
              Turn a comment, direct message, or story reply into an automatic response.
            </p>
            <Link
              href="/dashboard/automations"
              className="mt-4 sm:mt-5 inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold"
            >
              <span>Open workflow builder</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </section>
        </aside>
      </div>
    </div>
  )
}

function Metric({ label, value, icon: Icon }: { label: string; value: number; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="border-border py-4 px-3 odd:pl-0 odd:border-r even:pr-0 border-b nth-[n+3]:border-b-0 sm:py-5 sm:px-5 lg:py-6 lg:px-6 lg:border-b-0 lg:border-r lg:first:pl-0 lg:last:border-r-0">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground truncate">{label}</p>
        <Icon className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
      </div>
      <p className="mt-2 sm:mt-3 text-2xl sm:text-3xl font-semibold tracking-tight">{value.toLocaleString()}</p>
    </div>
  )
}

function EmptyState({ icon: Icon, title, description }: { icon: React.ComponentType<{ className?: string }>; title: string; description: string }) {
  return (
    <div className="flex min-h-56 sm:min-h-64 flex-col items-center justify-center px-6 text-center">
      <span className="flex size-10 items-center justify-center rounded-lg bg-secondary">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      </span>
      <h3 className="mt-4 text-sm font-medium">{title}</h3>
      <p className="mt-1.5 text-xs text-muted-foreground">{description}</p>
    </div>
  )
}
