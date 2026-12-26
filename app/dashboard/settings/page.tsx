"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Brain, Check, Save } from "lucide-react"
import { PageLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { readCache, writeCache } from "@/lib/client-cache"
import { cn } from "@/lib/utils"

const knowledgeFields = [
  ["business_name", "Brand / Account Name", "e.g. Unloop / Berl Solutions", 1],
  ["business_description", "What You Do & Main Offer", "e.g. Custom AI workflows & automation consulting for Sri Lankan businesses (free guides + 15-min diagnostic calls).", 3],
  ["services", "Pricing & Discovery Call Policy", "e.g. No flat rates; depends on scope. Initial 15-min diagnostic is free, and founders can also DIY with AI.", 3],
  ["faq", "Approved Answers & Guardrails", "Common questions, things you do/don't offer, or specific rules the AI should respect.", 3],
] as const

export default function SettingsPage() {
  const { userId, isLoading: sessionLoading } = useInstagramSession()
  const [tab, setTab] = useState<"knowledge" | "defaults">("knowledge")
  const [knowledge, setKnowledge] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!userId) return
    const cacheKey = `business_profile_${userId}`
    const cached = readCache<Record<string, string>>(cacheKey, 60_000)
    if (cached.data) {
      setKnowledge(cached.data)
      setLoading(false)
      if (!cached.stale) return
    }
    fetch(`/api/business-profile?userId=${userId}`)
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok || !data?.knowledge) return
        setKnowledge(data.knowledge)
        writeCache(cacheKey, data.knowledge)
      })
      .finally(() => setLoading(false))
  }, [userId])

  const update = (key: string, value: string) =>
    setKnowledge((current) => ({ ...current, [key]: value }))

  const save = async () => {
    if (!userId || saving) return
    setSaving(true)
    const res = await fetch("/api/business-profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, knowledge }),
    })
    if (res.ok) {
      writeCache(`business_profile_${userId}`, knowledge)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    }
    setSaving(false)
  }

  if (sessionLoading || loading) return <PageLoader />

  return (
    <div className="mx-auto max-w-4xl px-5 py-7 sm:px-8 lg:px-10 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-sm text-muted-foreground">Workspace settings</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-foreground">Preferences</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage your AI Business Knowledge and default automation opt-in / follower gate messages.
          </p>
        </div>

        <Link
          href="/dashboard/ai-assistant"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-medium hover:bg-accent"
        >
          <Brain className="w-3.5 h-3.5" />
          <span>AI Assistant Settings →</span>
        </Link>
      </div>

      {/* Tabs */}
      <div className="inline-flex rounded-lg border border-border bg-muted/50 p-1 text-xs">
        <button
          type="button"
          onClick={() => setTab("knowledge")}
          className={cn(
            "rounded-md px-3.5 py-1.5 font-medium transition-colors",
            tab === "knowledge" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Business Knowledge (for AI)
        </button>
        <button
          type="button"
          onClick={() => setTab("defaults")}
          className={cn(
            "rounded-md px-3.5 py-1.5 font-medium transition-colors",
            tab === "defaults" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Opt-In &amp; Follow Gate Defaults
        </button>
      </div>

      {tab === "knowledge" ? (
        <div className="space-y-4 rounded-xl border border-border bg-card p-6">
          {knowledgeFields.map(([key, label, placeholder, rows]) => (
            <label key={key} className="block space-y-1.5">
              <span className="text-sm font-medium text-foreground">{label}</span>
              {rows === 1 ? (
                <input
                  type="text"
                  value={knowledge[key] ?? ""}
                  onChange={(e) => update(key, e.target.value)}
                  placeholder={placeholder}
                  className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              ) : (
                <textarea
                  value={knowledge[key] ?? ""}
                  onChange={(e) => update(key, e.target.value)}
                  placeholder={placeholder}
                  rows={rows}
                  className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              )}
            </label>
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">Comment Opt-In Defaults</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Initial DM sent to commenters to prompt them to tap and claim the resource.
              </p>
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-foreground">Default opt-in message</span>
              <textarea
                value={knowledge["default_opt_in_message"] ?? ""}
                onChange={(e) => update("default_opt_in_message", e.target.value)}
                placeholder="e.g. Hey! Tap below and I'll send over the guide 👇"
                rows={3}
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-foreground">Default button label (max 20 chars)</span>
              <input
                type="text"
                maxLength={20}
                value={knowledge["default_opt_in_button"] ?? ""}
                onChange={(e) => update("default_opt_in_button", e.target.value)}
                placeholder="Send me the guide"
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">Follower Gate Default</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Shown with a &quot;Following&quot; button when an automation requires users to follow first.
              </p>
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-foreground">Default follower gate message</span>
              <textarea
                value={knowledge["default_follow_gate_message"] ?? ""}
                onChange={(e) => update("default_follow_gate_message", e.target.value)}
                placeholder="e.g. Almost there! Follow our page, then tap below 👇"
                rows={3}
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button
          onClick={save}
          disabled={saving}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {saving ? <Spinner size="sm" /> : saved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {saving ? "Saving…" : saved ? "Saved" : "Save preferences"}
        </button>
      </div>
    </div>
  )
}
