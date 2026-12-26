"use client"

import { useCallback, useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { ArrowLeft, Brain, Copy, Pencil, Plus, Search, Trash2 } from "lucide-react"
import { PageLoader, SectionLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { QuickAutomationForm } from "@/components/dashboard/QuickAutomationForm"
import { invalidateCache, readCache, writeCache } from "@/lib/client-cache"
import type { Automation } from "@/lib/types"

const CreateRuleForm = dynamic(
  () => import("@/components/dashboard/CreateRuleForm").then((mod) => mod.CreateRuleForm),
  { ssr: false, loading: () => <SectionLoader className="py-12" /> },
)

export default function AutomationsPage() {
  const { userId, isLoading: sessionLoading } = useInstagramSession()
  const [rules, setRules] = useState<Automation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [query, setQuery] = useState("")
  const [edit, setEdit] = useState<Automation | null>(null)
  const [creatingNew, setCreatingNew] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const refresh = useCallback(async () => {
    if (!userId) return
    const cacheKey = `automations_${userId}`
    const cached = readCache<Automation[]>(cacheKey, 60 * 1000)
    if (cached.data && loading) {
      setRules(cached.data)
      setLoading(false)
    }
    try {
      const response = await fetch(`/api/automations?userId=${userId}`)
      const data = await response.json()
      if (!response.ok || !Array.isArray(data)) throw new Error()
      setRules(data)
      writeCache(cacheKey, data)
      setError("")
    } catch { setError("Could not load automations. Please retry.") }
    finally { setLoading(false) }
  }, [userId, loading])
  useEffect(() => { void refresh() }, [refresh])

  async function duplicate(rule: Automation) {
    if (busy || !userId) return
    setBusy(rule.id)
    try {
      const response = await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          name: `${rule.name} (copy)`,
          trigger_source: rule.trigger_source,
          trigger_type: rule.trigger_type,
          trigger_value: rule.trigger_value,
          content: rule.response_content,
          specific_media_id: rule.specific_media_id ?? null,
        }),
      })
      if (!response.ok) throw new Error()
      if (userId) invalidateCache(`dashboard_stats_${userId}`)
      await refresh()
    } catch { setError("Could not duplicate that rule. Please try again.") }
    finally { setBusy(null) }
  }

  async function update(rule: Automation, remove = false) {
    if (busy || !userId) return
    const prevRules = rules
    const cacheKey = `automations_${userId}`
    const nextRules = remove
      ? rules.filter(item => item.id !== rule.id)
      : rules.map(item => item.id === rule.id ? { ...item, is_active: !item.is_active } : item)

    // Optimistic UI update
    setRules(nextRules)
    writeCache(cacheKey, nextRules)
    if (remove) setDeleting(null)
    setBusy(rule.id)

    try {
      const response = await fetch(remove ? `/api/automations?id=${rule.id}` : "/api/automations", {
        method: remove ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        ...(remove ? {} : { body: JSON.stringify({ id: rule.id, is_active: !rule.is_active }) }),
      })
      if (!response.ok) throw new Error()
      invalidateCache(`dashboard_stats_${userId}`)
    } catch {
      setRules(prevRules)
      writeCache(cacheKey, prevRules)
      setError("Could not save that change. Please try again.")
    } finally {
      setBusy(null)
    }
  }

  if (sessionLoading) return <PageLoader />
  if (!userId) return <p className="p-8 text-sm text-muted-foreground">Connect your Instagram account to create automations.</p>

  const filtered = rules.filter(rule => `${rule.name} ${rule.trigger_value} ${rule.response_content?.message || ""}`.toLowerCase().includes(query.toLowerCase()))
  const button = "rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  return <div className={`mx-auto px-4 py-6 sm:px-8 sm:py-10 ${edit || creatingNew ? "max-w-7xl" : "max-w-5xl"}`}>
    <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-2xl font-semibold tracking-tight">Auto replies</h1><p className="mt-1.5 text-sm text-muted-foreground">A keyword comes in. Your answer goes out.</p></div>
      <div className="flex items-center gap-3">
        <button
          onClick={() => { setEdit(null); setCreatingNew(true) }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <Plus className="size-3.5" />
          New workflow
        </button>
        <span className="text-xs text-muted-foreground">{rules.filter(rule => rule.is_active).length} active</span>
      </div>
    </header>
    {edit ? <section>
      <button className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => setEdit(null)}><ArrowLeft className="size-4" />Back to auto replies</button>
      <CreateRuleForm key={edit.id} userId={userId} triggerSource={edit.trigger_source} editRule={edit} onSuccess={() => { setEdit(null); void refresh() }} />
    </section> : creatingNew ? <section>
      <button className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => setCreatingNew(false)}><ArrowLeft className="size-4" />Back to auto replies</button>
      <CreateRuleForm userId={userId} triggerSource="comment" onSuccess={() => { setCreatingNew(false); void refresh() }} />
    </section> : <>
      <QuickAutomationForm userId={userId} initialSource="dm" onSuccess={() => { setSaved(true); void refresh() }} />
      {saved && <p role="status" className="mt-3 text-xs text-muted-foreground">Saved and active. You can add another reply above.</p>}
      <section className="mt-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Your replies <span className="ml-1 text-muted-foreground">{rules.length}</span></h2>
          {rules.length > 0 && <label className="flex items-center gap-2 text-muted-foreground"><Search className="size-3.5" /><input aria-label="Search replies" placeholder="Find a keyword..." value={query} onChange={event => setQuery(event.target.value)} className="w-40 bg-background py-1 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label>}
        </div>
        {error && <div role="alert" className="mb-3 flex items-center justify-between text-sm"><span>{error}</span><button onClick={() => void refresh()} className="underline">Retry</button></div>}
        {loading ? <SectionLoader className="py-10" /> :
          <div className="divide-y divide-border border-y border-border">
            {filtered.map(rule => <div key={rule.id} className="flex flex-wrap items-center gap-3 py-4 sm:flex-nowrap">
              <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                <p className="truncate text-sm font-medium">{rule.trigger_value}</p>
                <p className="mt-1 truncate text-sm text-muted-foreground">{rule.response_content?.message || rule.response_content?.card?.title || rule.name}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {rule.trigger_source === "dm" ? "Direct message" : rule.trigger_source === "comment" ? "Post comment" : "Story"}
                  {rule.specific_media_id
                    ? rule.specific_media_id.includes(",")
                      ? ` · ${rule.specific_media_id.split(",").filter(Boolean).length} selected posts`
                      : " · 1 selected post"
                    : rule.trigger_source === "comment"
                      ? " · All posts"
                      : ""}
                </p>
              </div>
              {deleting === rule.id ? <div className="flex items-center gap-2 text-xs"><span>Delete this reply?</span><button disabled={!!busy} onClick={() => void update(rule, true)} className="rounded-md bg-primary px-3 py-2 text-primary-foreground">Delete</button><button onClick={() => setDeleting(null)} className={button}>Cancel</button></div> :
                <div className="flex items-center gap-1">
                  <button disabled={!!busy} onClick={() => void update(rule)} aria-label={`${rule.is_active ? "Pause" : "Activate"} ${rule.name}`} aria-pressed={rule.is_active} className="mr-2 flex min-w-16 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2 py-1.5 text-xs">{busy === rule.id ? <Spinner size="xs" /> : <span className={`size-1.5 rounded-full ${rule.is_active ? "bg-foreground" : "bg-muted-foreground"}`} />}{rule.is_active ? "On" : "Paused"}</button>
                  <button onClick={() => setEdit(rule)} aria-label={`Edit ${rule.name}`} title="Edit" className={button}><Pencil className="size-3.5" /></button>
                  <button disabled={!!busy} onClick={() => void duplicate(rule)} aria-label={`Duplicate ${rule.name}`} title="Duplicate" className={button}><Copy className="size-3.5" /></button>
                  <button onClick={() => setDeleting(rule.id)} aria-label={`Delete ${rule.name}`} title="Delete" className={button}><Trash2 className="size-3.5" /></button>
                </div>}
            </div>)}
            {!filtered.length && <p className="py-8 text-sm text-muted-foreground">{query ? "No matching replies." : "No replies yet. Add your first keyword and answer above."}</p>}
          </div>}
      </section>
      <div className="mt-8 flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <Brain className="size-4 text-muted-foreground shrink-0" />
          <div>
            <p className="text-sm font-medium">Gemini AI Assistant</p>
            <p className="text-xs text-muted-foreground">Manage Shadow/Live mode, model, talkativeness &amp; quota guard on its own page.</p>
          </div>
        </div>
        <Link href="/dashboard/ai-assistant" className="shrink-0 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent">
          Open AI Assistant →
        </Link>
      </div>
    </>}
  </div>
}
