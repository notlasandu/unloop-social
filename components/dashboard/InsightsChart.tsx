"use client"

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

export interface DailyInsightPoint {
  date: string
  inbound: number
  outbound: number
  comments: number
}

export default function InsightsChart({ daily }: { daily: DailyInsightPoint[] }) {
  return (
    <div className="h-64 sm:h-80 w-full px-1.5 py-4 sm:px-5 sm:py-5">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={daily} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
          <defs>
            <linearGradient id="gradOutbound" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
              <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gradInbound" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.25} />
              <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gradComments" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(v: string) => v.slice(5)}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
            axisLine={false}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            width={36}
            allowDecimals={false}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "hsl(var(--card))",
              borderColor: "hsl(var(--border))",
              borderRadius: "0.75rem",
              fontSize: "12px",
            }}
          />
          <Area
            type="monotone"
            dataKey="outbound"
            name="Replies sent"
            stroke="#10b981"
            strokeWidth={2}
            fill="url(#gradOutbound)"
          />
          <Area
            type="monotone"
            dataKey="inbound"
            name="Incoming DMs"
            stroke="#0ea5e9"
            strokeWidth={2}
            fill="url(#gradInbound)"
          />
          <Area
            type="monotone"
            dataKey="comments"
            name="Comments"
            stroke="#f59e0b"
            strokeWidth={1.75}
            fill="url(#gradComments)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
