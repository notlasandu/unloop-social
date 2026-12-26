"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { Activity, ArrowUpRight, BarChart3, MessageSquare, MessageCircle, Users } from "lucide-react"
import { PageLoader, SectionLoader } from "@/components/ui/unloop-loader"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { useCachedQuery } from "@/lib/client-cache"
import { cn } from "@/lib/utils"

const InsightsChart = dynamic(() => import("@/components/dashboard/InsightsChart"), {
  ssr: false,
  loading: () => <SectionLoader className="h-64 sm:h-80" />,
})

interface InsightsPayload {
  days: number
  summary: {
    activeConversations: number
    totalPeopleReached: number
    inboundMessages: number
    outboundMessages: number
    commentsReceived: number
    responseRate: number
  }
  daily: Array<{
    date: string
    inbound: number
    outbound: number
    comments: number
  }>
}

const RANGES = [7, 30, 90] as const

export default function AnalyticsPage() {
  const { userId, isLoading: sessionLoading } = useInstagramSession()
  const [days, setDays] = useState<7 | 30 | 90>(30)
  const { data, loading } = useCachedQuery<InsightsPayload>({
    key: userId ? `insights_${userId}_${days}` : null,
    url: userId ? `/api/analytics/insights?userId=${userId}&days=${days}` : null,
    maxAgeMs: 60_000,
    enabled: Boolean(userId),
  })

  if (sessionLoading || (loading && !data)) {
    return <PageLoader />
  }

  const summary = data?.summary
  const daily = data?.daily || []
  const hasActivity = daily.some((d) => d.inbound > 0 || d.outbound > 0 || d.comments > 0)

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-8 sm:py-7 lg:px-10 min-w-0">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:pb-7 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Performance</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-[-0.03em]">Insights</h1>
          <p className="mt-1.5 sm:mt-2 text-sm text-muted-foreground">
            Understand how people engage with your DMs, replies, and post comments.
          </p>
        </div>
        <div className="grid grid-cols-3 sm:flex items-center gap-1 rounded-lg bg-secondary p-1 w-full sm:w-fit shrink-0">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              className={cn(
                "rounded-md px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors text-center",
                days === r
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {r}d
            </button>
          ))}
        </div>
      </header>

      <div className="grid grid-cols-2 border-b border-border lg:grid-cols-4">
        <Metric
          label={`Active chats (${days}d)`}
          value={summary ? summary.activeConversations.toLocaleString() : "—"}
          sub={summary ? `${summary.inboundMessages.toLocaleString()} incoming DMs` : undefined}
          icon={MessageSquare}
        />
        <Metric
          label="People reached"
          value={summary ? summary.totalPeopleReached.toLocaleString() : "—"}
          sub={summary ? `${summary.outboundMessages.toLocaleString()} sent (${days}d)` : undefined}
          icon={Users}
        />
        <Metric
          label={`Response rate (${days}d)`}
          value={summary ? `${summary.responseRate}%` : "—"}
          sub="Threads with a reply"
          icon={Activity}
        />
        <Metric
          label={`Comments (${days}d)`}
          value={summary ? summary.commentsReceived.toLocaleString() : "—"}
          sub="Post & Reel comments"
          icon={MessageCircle}
        />
      </div>

      <section className="mt-5 sm:mt-7 rounded-xl border border-border bg-card min-w-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Performance over time</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Daily replies sent, incoming DMs, and post comments
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-emerald-500" />
              Replies sent
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-sky-500" />
              Incoming DMs
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-amber-500" />
              Comments
            </span>
          </div>
        </div>

        {hasActivity ? (
          <InsightsChart daily={daily} />
        ) : (
          <div className="flex min-h-64 sm:min-h-80 flex-col items-center justify-center px-6 text-center">
            <span className="flex size-11 items-center justify-center rounded-xl bg-secondary">
              <BarChart3 className="size-5 text-muted-foreground" aria-hidden="true" />
            </span>
            <h3 className="mt-4 text-sm font-medium">No activity in the last {days} days</h3>
            <p className="mt-1.5 max-w-sm text-xs leading-5 text-muted-foreground">
              Once your workflows or inbox start receiving DMs and comments, trends will appear here.
            </p>
            <Link href="/dashboard/automations" className="mt-5 inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold">
              <span>Review workflows</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}
      </section>
    </div>
  )
}

function Metric({
  label,
  value,
  sub,
  icon: Icon,
}: {
  label: string
  value: string
  sub?: string
  icon: React.ComponentType<{ className?: string }>
}) {
  return (
    <div className="border-border py-4 px-3 odd:pl-0 odd:border-r even:pr-0 border-b nth-[n+3]:border-b-0 sm:py-5 sm:px-5 lg:py-6 lg:px-6 lg:border-b-0 lg:border-r lg:first:pl-0 lg:last:border-r-0 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground truncate">{label}</p>
        <Icon className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
      </div>
      <p className="mt-2 sm:mt-3 text-2xl sm:text-3xl font-semibold tracking-tight">{value}</p>
      {sub && <p className="mt-1 text-[11px] sm:text-xs text-muted-foreground truncate">{sub}</p>}
    </div>
  )
}
