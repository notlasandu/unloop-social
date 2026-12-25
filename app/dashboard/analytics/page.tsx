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
  loading: () => <SectionLoader className="h-80" />,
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
    <div className="mx-auto w-full max-w-[1440px] px-5 py-7 sm:px-8 lg:px-10">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-7 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm text-muted-foreground">Performance</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em]">Insights</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Understand how people engage with your DMs, replies, and post comments.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-secondary p-1 w-fit">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setDays(r)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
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

      <div className="grid border-b border-border sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label={`Active conversations (${days}d)`}
          value={summary ? summary.activeConversations.toLocaleString() : "—"}
          sub={summary ? `${summary.inboundMessages.toLocaleString()} incoming DMs` : undefined}
          icon={MessageSquare}
        />
        <Metric
          label="People reached (all time)"
          value={summary ? summary.totalPeopleReached.toLocaleString() : "—"}
          sub={summary ? `${summary.outboundMessages.toLocaleString()} replies sent (${days}d)` : undefined}
          icon={Users}
        />
        <Metric
          label={`Response rate (${days}d)`}
          value={summary ? `${summary.responseRate}%` : "—"}
          sub="Active threads with a reply"
          icon={Activity}
        />
        <Metric
          label={`Comments received (${days}d)`}
          value={summary ? summary.commentsReceived.toLocaleString() : "—"}
          sub="Post & Reel comments"
          icon={MessageCircle}
        />
      </div>

      <section className="mt-7 rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold">Performance over time</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Daily replies sent, incoming DMs, and post comments
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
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
          <div className="flex min-h-80 flex-col items-center justify-center px-6 text-center">
            <span className="flex size-11 items-center justify-center rounded-xl bg-secondary">
              <BarChart3 className="size-5 text-muted-foreground" />
            </span>
            <h3 className="mt-4 text-sm font-medium">No activity in the last {days} days</h3>
            <p className="mt-1.5 max-w-sm text-xs leading-5 text-muted-foreground">
              Once your workflows or inbox start receiving DMs and comments, trends will appear here.
            </p>
            <Link href="/dashboard/automations" className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold">
              Review workflows
              <ArrowUpRight className="size-3.5" />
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
    <div className="border-border py-6 sm:border-r sm:px-6 first:pl-0 last:border-r-0">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-tight">{value}</p>
      {sub && <p className="mt-1.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  )
}
