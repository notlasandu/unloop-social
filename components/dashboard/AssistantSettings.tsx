"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Brain, Check, KeyRound, MessageSquare, RefreshCw, Save, ShieldAlert, Sparkles } from "lucide-react"
import { Spinner } from "@/components/ui/spinner"
import { invalidateCache, readCache, writeCache } from "@/lib/client-cache"

type AiMode = "off" | "shadow" | "live"

interface QuotaInfo {
  effectiveLevel: 0 | 1 | 2 | 3
  tokensUsedToday: number
  requestsUsedToday: number
  usagePct: number
  throttledReason: string | null
}

interface GeminiModelOption {
  id: string
  displayName: string
  description: string
  inputTokenLimit?: number
  outputTokenLimit?: number
  isDecisionModel?: boolean
}

const DEFAULT_GEMINI_MODELS: GeminiModelOption[] = [
  { id: "gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite", description: "Recommended Free Tier (15 RPM · 500 RPD · 250K TPM)" },
  { id: "gemini-3.1-flash-lite", displayName: "Gemini 3.1 Flash-Lite", description: "Great 429 fallback / shadow · Free Tier (15 RPM · 500 RPD · 250K TPM)" },
  { id: "gemma-4-31b-it", displayName: "Gemma 4 31B", description: "High RPD fallback · Free Tier (30 RPM · 14.4K RPD · 16K TPM)" },
  { id: "gemini-helium", displayName: "Gemini Helium", description: "Higher reasoning · Free Tier (5 RPM · 20 RPD)" },
  { id: "gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", description: "Fast general-purpose · Free Tier (5 RPM · 20 RPD)" },
  { id: "gemini-decision-2", displayName: "Gemini Decision 2", description: "Zero-output-token pre-router (200 RPM · 10K RPD · 50K TPM)", isDecisionModel: true },
  { id: "gemini-decision-1", displayName: "Gemini Decision 1", description: "Zero-output-token pre-router (200 RPM · 10K RPD · 50K TPM)", isDecisionModel: true },
]

const TALKATIVENESS_LABELS: Record<number, { title: string; hint: string }> = {
  1: { title: "1 · Brief", hint: "1 short sentence, cuts straight to the link (~3x more leads/day)" },
  2: { title: "2 · Balanced", hint: "1–2 crisp sentences, natural Singlish/English peer tone" },
  3: { title: "3 · Conversational", hint: "2–3 short sentences, full warm opener + icebreaker" },
}

export function AssistantSettings({ userId }: { userId: string }) {
  const [aiMode, setAiMode] = useState<AiMode>("off")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const [apiKey, setApiKey] = useState("")
  const [hasApiKey, setHasApiKey] = useState(false)
  const [showApiKey, setShowApiKey] = useState(false)
  const [aiModel, setAiModel] = useState("gemini-3.5-flash-lite")
  const [aiDecisionModel, setAiDecisionModel] = useState("")
  const [aiFallbackModel, setAiFallbackModel] = useState("")
  const [aiShadowModel, setAiShadowModel] = useState("")
  const [modelOptions, setModelOptions] = useState<GeminiModelOption[]>(DEFAULT_GEMINI_MODELS)
  const [refreshingModels, setRefreshingModels] = useState(false)
  const [modelRefreshError, setModelRefreshError] = useState("")

  const [voiceNotes, setVoiceNotes] = useState("")
  const [coldDmEnabled, setColdDmEnabled] = useState(true)
  const [delayMin, setDelayMin] = useState(15)
  const [delayMax, setDelayMax] = useState(25)
  const [talkativeness, setTalkativeness] = useState<1 | 2 | 3>(2)
  const [autoThrottle, setAutoThrottle] = useState(true)
  const [dailyTokenBudget, setDailyTokenBudget] = useState(250000)
  const [dailyRequestBudget, setDailyRequestBudget] = useState(500)
  const [businessWhatsapp, setBusinessWhatsapp] = useState("")
  const [businessEmail, setBusinessEmail] = useState("")
  const [diagnosticUrl, setDiagnosticUrl] = useState("")
  const [quota, setQuota] = useState<QuotaInfo | null>(null)

  const hydrate = (data: any) => {
    setAiMode((data.ai_mode as AiMode) || (data.enabled ? "live" : "off"))
    setHasApiKey(Boolean(data.has_api_key))
    setAiModel(data.ai_model || "gemini-3.5-flash-lite")
    setAiDecisionModel(data.ai_decision_model ?? "")
    setAiFallbackModel(data.ai_fallback_model ?? "")
    setAiShadowModel(data.ai_shadow_model ?? "")
    setVoiceNotes(data.ai_voice_notes ?? "")
    setColdDmEnabled(data.ai_cold_dm_enabled ?? true)
    setDelayMin(data.ai_delay_min_sec ?? 15)
    setDelayMax(data.ai_delay_max_sec ?? 25)
    setTalkativeness((data.ai_talkativeness as 1 | 2 | 3) || 2)
    setAutoThrottle(data.ai_auto_throttle ?? true)
    setDailyTokenBudget(data.ai_daily_token_budget ?? 250000)
    setDailyRequestBudget(data.ai_daily_request_budget ?? 500)
    setBusinessWhatsapp(data.ai_business_whatsapp ?? "")
    setBusinessEmail(data.ai_business_email ?? "")
    setDiagnosticUrl(data.ai_diagnostic_url ?? "")
    if (data.quota) setQuota(data.quota)
  }

  useEffect(() => {
    if (!userId) return
    const cachedModels = readCache<GeminiModelOption[]>(`gemini_models_${userId}`, 7 * 24 * 60 * 60 * 1000)
    if (cachedModels.data?.length) setModelOptions(cachedModels.data)

    const cacheKey = `ai_settings_${userId}`
    const cached = readCache<any>(cacheKey, 60_000)
    if (cached.data && !cached.data.error) {
      hydrate(cached.data)
      setLoading(false)
      if (!cached.stale) return
    }
    fetch(`/api/groq/auto-reply?userId=${userId}`)
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok || data?.error) return
        hydrate(data)
        writeCache(cacheKey, data)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [userId])

  const persistUpdate = async (patch: Record<string, unknown>) => {
    setSaving(true)
    try {
      const res = await fetch("/api/groq/auto-reply", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...patch }),
      })
      if (res.ok) {
        invalidateCache(`ai_settings_${userId}`)
        setSaved(true)
        setTimeout(() => setSaved(false), 2000)
      }
    } catch {}
    setSaving(false)
  }

  const handleRefreshModels = async () => {
    if (refreshingModels || !userId) return
    setRefreshingModels(true)
    setModelRefreshError("")
    try {
      const res = await fetch(`/api/ai/models?userId=${userId}`)
      const data = await res.json()
      if (!res.ok || !Array.isArray(data.models)) {
        setModelRefreshError(data?.error || "Could not load models")
      } else if (data.models.length > 0) {
        setModelOptions(data.models)
        writeCache(`gemini_models_${userId}`, data.models)
      }
    } catch {
      setModelRefreshError("Network error fetching models")
    } finally {
      setRefreshingModels(false)
    }
  }

  const textModels = modelOptions.filter((m) => !m.isDecisionModel && !/decision/i.test(m.id))
  const decisionModels = modelOptions.filter((m) => m.isDecisionModel || /decision/i.test(m.id))
  const selectedModelMeta = modelOptions.find((m) => m.id === aiModel)

  const handleSaveAll = async () => {
    if (saving) return
    await persistUpdate({
      ai_mode: aiMode,
      ai_model: aiModel,
      ai_decision_model: aiDecisionModel,
      ai_fallback_model: aiFallbackModel,
      ai_shadow_model: aiShadowModel,
      ai_voice_notes: voiceNotes,
      ai_cold_dm_enabled: coldDmEnabled,
      ai_delay_min_sec: delayMin,
      ai_delay_max_sec: delayMax,
      ai_talkativeness: talkativeness,
      ai_auto_throttle: autoThrottle,
      ai_daily_token_budget: dailyTokenBudget,
      ai_daily_request_budget: dailyRequestBudget,
      ai_business_whatsapp: businessWhatsapp,
      ai_business_email: businessEmail,
      ai_diagnostic_url: diagnosticUrl,
      ...(apiKey.trim() !== "" ? { groq_api_key: apiKey.trim() } : {}),
    })
    if (apiKey.trim()) {
      setHasApiKey(true)
      setApiKey("")
      setShowApiKey(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Card 1: Mode & Delivery Timing */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-foreground" />
            <div>
              <h2 className="text-base font-semibold text-foreground">Operating Mode &amp; Timing</h2>
              <p className="text-xs text-muted-foreground">Start in Shadow mode to review drafts in Conversations before going Live.</p>
            </div>
          </div>
          <span className="rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {loading ? "…" : aiMode}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(
            [
              { id: "off", title: "Off", desc: "Only deterministic keyword rules run (0 AI calls)." },
              { id: "shadow", title: "Shadow (Drafts)", desc: "AI drafts replies into Inbox for 1-click Send / Edit." },
              { id: "live", title: "Live (Auto-send)", desc: "Sends automatically after the 15–25s human hold." },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={loading || saving}
              onClick={() => {
                setAiMode(m.id)
                void persistUpdate({ ai_mode: m.id })
              }}
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                aiMode === m.id
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              <div className="text-sm font-semibold">{m.title}</div>
              <div className="text-xs mt-1 opacity-80 leading-snug">{m.desc}</div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={coldDmEnabled}
              onChange={(e) => setColdDmEnabled(e.target.checked)}
              className="rounded border-border"
            />
            <span>First-Time Greeting Icebreaker (&quot;Hey / Hi&quot; → ask what business they run, first-ever turn only)</span>
          </label>

          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Hold window:</span>
            <input
              type="number"
              min={5}
              max={60}
              value={delayMin}
              onChange={(e) => setDelayMin(Number(e.target.value))}
              className="w-16 bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <input
              type="number"
              min={5}
              max={90}
              value={delayMax}
              onChange={(e) => setDelayMax(Number(e.target.value))}
              className="w-16 bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
            />
            <span className="text-xs text-muted-foreground">sec</span>
          </div>
        </div>
      </section>

      {/* Card 2: Gemini Model & Encrypted API Key */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex items-center gap-2 border-b border-border pb-4">
          <KeyRound className="w-4 h-4 text-foreground" />
          <div>
            <h2 className="text-base font-semibold text-foreground">Gemini Model &amp; Credentials</h2>
            <p className="text-xs text-muted-foreground">API key is encrypted (AES-256-GCM) in Supabase. Model choice is saved in DB.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-foreground">Gemini API Key (Google AI Studio)</label>
              {hasApiKey && !showApiKey && <span className="text-[11px] text-emerald-500 font-mono">● encrypted &amp; saved</span>}
            </div>
            {showApiKey || !hasApiKey ? (
              <div className="flex gap-2">
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={hasApiKey ? "Enter new key to replace…" : "AIza… or AQ.…"}
                  className="flex-1 bg-background border border-border rounded-lg px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring font-mono"
                />
                {hasApiKey && (
                  <button
                    type="button"
                    onClick={() => setShowApiKey(false)}
                    className="px-3 py-2 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowApiKey(true)}
                className="w-full text-left px-3.5 py-2 rounded-lg border border-border text-muted-foreground text-sm hover:text-foreground transition-colors"
              >
                •••••••••••••••••••• <span className="text-xs ml-2">click to replace</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-foreground">Active Model</label>
              <button
                type="button"
                onClick={() => void handleRefreshModels()}
                disabled={refreshingModels}
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${refreshingModels ? "animate-spin" : ""}`} />
                <span>{refreshingModels ? "Fetching…" : "Refresh models"}</span>
              </button>
            </div>
            <select
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {!textModels.some((m) => m.id === aiModel) && <option value={aiModel}>{aiModel} (Saved)</option>}
              {textModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            {selectedModelMeta?.description && (
              <p className="text-[11px] text-muted-foreground leading-snug">
                {selectedModelMeta.description}
                {selectedModelMeta.inputTokenLimit ? ` · ${(selectedModelMeta.inputTokenLimit / 1000).toFixed(0)}K ctx` : ""}
              </p>
            )}
            {modelRefreshError && <p className="text-[11px] text-amber-500">{modelRefreshError}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-border/60">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Fallback Model (on 429)</label>
            <select
              value={aiFallbackModel}
              onChange={(e) => setAiFallbackModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">None (No fallback)</option>
              {aiFallbackModel && !textModels.some((m) => m.id === aiFallbackModel) && (
                <option value={aiFallbackModel}>{aiFallbackModel} (Saved)</option>
              )}
              {textModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Auto-used when Primary Model hits rate/daily limits.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Decision Pre-Router</label>
            <select
              value={aiDecisionModel}
              onChange={(e) => setAiDecisionModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Off (Single-call mode)</option>
              {aiDecisionModel && !decisionModels.some((m) => m.id === aiDecisionModel) && (
                <option value={aiDecisionModel}>{aiDecisionModel} (Saved)</option>
              )}
              {decisionModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Filters spam/escalations before calling the Primary Model.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Shadow Mode Model</label>
            <select
              value={aiShadowModel}
              onChange={(e) => setAiShadowModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Same as Primary Model</option>
              {aiShadowModel && !textModels.some((m) => m.id === aiShadowModel) && (
                <option value={aiShadowModel}>{aiShadowModel} (Saved)</option>
              )}
              {textModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Separate model for Shadow drafts to preserve Live quota.
            </p>
          </div>
        </div>
      </section>

      {/* Card 3: Talkativeness & Gemini Quota Guard */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-foreground" />
            <div>
              <h2 className="text-base font-semibold text-foreground">Talkativeness &amp; Gemini Quota Guard</h2>
              <p className="text-xs text-muted-foreground">Automatically scales down reply length &amp; turns as daily Gemini Free Tier quota fills.</p>
            </div>
          </div>
          {quota && (
            <span className="text-xs font-mono text-muted-foreground">
              {quota.tokensUsedToday.toLocaleString()} tok · {quota.requestsUsedToday} req ({quota.usagePct}%)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {([1, 2, 3] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setTalkativeness(lvl)}
              className={`rounded-xl border p-3 text-left transition-colors ${
                talkativeness === lvl
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              <div className="text-xs font-semibold">{TALKATIVENESS_LABELS[lvl].title}</div>
              <div className="text-[11px] mt-1 opacity-80 leading-snug">{TALKATIVENESS_LABELS[lvl].hint}</div>
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={autoThrottle}
            onChange={(e) => setAutoThrottle(e.target.checked)}
            className="rounded border-border"
          />
          <span>Auto-step down talkativeness as daily Gemini quota fills (resets midnight PT)</span>
        </label>

        {autoThrottle && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Daily Token Cap (TPD)</span>
              <input
                type="number"
                min={5000}
                step={10000}
                value={dailyTokenBudget}
                onChange={(e) => setDailyTokenBudget(Number(e.target.value))}
                className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Daily Request Cap (RPD)</span>
              <input
                type="number"
                min={10}
                step={50}
                value={dailyRequestBudget}
                onChange={(e) => setDailyRequestBudget(Number(e.target.value))}
                className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
              />
            </label>
          </div>
        )}

        {quota?.throttledReason && (
          <div className="flex items-center gap-2 text-xs text-amber-500">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{quota.throttledReason}</span>
          </div>
        )}
      </section>

      {/* Card 4: Contact Info & Voice Notes */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-foreground" />
            <div>
              <h2 className="text-base font-semibold text-foreground">Contact Info &amp; Extra Voice Notes</h2>
              <p className="text-xs text-muted-foreground">Injected dynamically into prompts so nothing is hardcoded in the repo.</p>
            </div>
          </div>
          <Link href="/dashboard/settings" className="text-xs underline text-muted-foreground hover:text-foreground">
            Business Knowledge in Preferences →
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-foreground">Business WhatsApp</span>
            <input
              type="text"
              value={businessWhatsapp}
              onChange={(e) => setBusinessWhatsapp(e.target.value)}
              placeholder="+94 7X XXX XXXX"
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-foreground">Business Email</span>
            <input
              type="email"
              value={businessEmail}
              onChange={(e) => setBusinessEmail(e.target.value)}
              placeholder="hello@yourdomain.com"
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-foreground">Diagnostic Booking URL</span>
            <input
              type="text"
              value={diagnosticUrl}
              onChange={(e) => setDiagnosticUrl(e.target.value)}
              placeholder="https://yourdomain.com/#diagnostic"
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground font-mono"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground">Extra Voice / Guardrail Notes</span>
          <textarea
            value={voiceNotes}
            onChange={(e) => setVoiceNotes(e.target.value)}
            placeholder="Optional weekly focus, offers to mention, or extra guardrails…"
            rows={3}
            className="w-full bg-background border border-border rounded-lg px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </label>
      </section>

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={saving}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {saving ? <Spinner size="sm" /> : saved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          <span>{saving ? "Saving…" : saved ? "Saved" : "Save AI settings"}</span>
        </button>
      </div>
    </div>
  )
}
