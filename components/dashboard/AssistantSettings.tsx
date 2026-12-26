"use client"

import { useEffect, useState } from "react"
import { Brain, RefreshCw, ShieldAlert, Sparkles } from "lucide-react"
import { invalidateCache, readCache, writeCache } from "@/lib/client-cache"
import Link from "next/link"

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
}

const DEFAULT_GEMINI_MODELS: GeminiModelOption[] = [
  { id: "gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite", description: "Recommended Free Tier (15 RPM · 500 RPD · 250K TPM)" },
  { id: "gemini-helium", displayName: "Gemini Helium", description: "Higher reasoning · Free Tier (5 RPM · 20 RPD)" },
  { id: "gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", description: "Fast general-purpose · Free Tier (5 RPM · 20 RPD)" },
]

const TALKATIVENESS_LABELS: Record<number, { title: string; hint: string }> = {
  1: { title: "1 · Brief", hint: "1 short sentence, cuts straight to the link (saves ~3x quota)" },
  2: { title: "2 · Balanced", hint: "1–2 crisp sentences, natural Singlish/English peer tone" },
  3: { title: "3 · Conversational", hint: "2–3 short sentences, full warm opener + icebreaker" },
}

export function AssistantSettings({ userId }: { userId: string }) {
  const [aiMode, setAiMode] = useState<AiMode>("off")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [showConfig, setShowConfig] = useState(false)

  const [apiKey, setApiKey] = useState("")
  const [hasApiKey, setHasApiKey] = useState(false)
  const [showApiKey, setShowApiKey] = useState(false)
  const [aiModel, setAiModel] = useState("gemini-3.5-flash-lite")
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
    if (cachedModels.data?.length) {
      setModelOptions(cachedModels.data)
    }
    const cacheKey = `ai_settings_${userId}`
    const cached = readCache<any>(cacheKey, 60_000)
    if (cached.data) {
      hydrate(cached.data)
      setLoading(false)
      if (!cached.stale) return
    }
    fetch(`/api/groq/auto-reply?userId=${userId}`)
      .then((res) => res.json())
      .then((data) => {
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

  const handleModeChange = async (mode: AiMode) => {
    if (saving || loading) return
    setAiMode(mode)
    await persistUpdate({ ai_mode: mode })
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

  const selectedModelMeta = modelOptions.find((m) => m.id === aiModel)

  const handleSaveAll = async () => {
    if (saving) return
    await persistUpdate({
      ai_mode: aiMode,
      ai_model: aiModel,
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
    <details className="mt-8 border-t border-border pt-5">
      <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-2">
        <Brain className="w-3.5 h-3.5" />
        <span>Gemini AI Assistant Settings</span>
        <span className="ml-1 rounded-full border border-border px-2 py-0.5 text-[10px] uppercase tracking-wider">
          {loading ? "…" : aiMode === "shadow" ? "Shadow (Drafts)" : aiMode}
        </span>
      </summary>

      <div className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-border bg-muted/50 p-1 text-xs">
            {(["off", "shadow", "live"] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={loading || saving}
                onClick={() => void handleModeChange(m)}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  aiMode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === "off" ? "Off" : m === "shadow" ? "Shadow (Draft only)" : "Live (Auto-send)"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowConfig(!showConfig)}
            className="text-xs underline text-muted-foreground hover:text-foreground"
          >
            {showConfig ? "Hide settings" : "Configure Gemini, tone & quota"}
          </button>
        </div>

        {showConfig && (
          <div className="rounded-xl border border-border bg-card p-5 space-y-5">
            {/* Gemini API Key */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-foreground">Gemini API Key (Google AI Studio)</label>
                {hasApiKey && !showApiKey && (
                  <span className="text-[10px] text-emerald-500 font-mono">● key saved</span>
                )}
              </div>
              {showApiKey || !hasApiKey ? (
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={hasApiKey ? "Enter new Gemini key to replace…" : "AIza…"}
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

            {/* Model + Delay */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-foreground">Gemini Model (Saved in DB)</label>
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
                  {!modelOptions.some((m) => m.id === aiModel) && (
                    <option value={aiModel}>{aiModel} (Saved)</option>
                  )}
                  {modelOptions.map((m) => (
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
                {modelRefreshError && (
                  <p className="text-[11px] text-amber-500">{modelRefreshError}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">Human-Like Hold Window (sec)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={5}
                    max={60}
                    value={delayMin}
                    onChange={(e) => setDelayMin(Number(e.target.value))}
                    className="w-20 bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground"
                  />
                  <span className="text-xs text-muted-foreground">to</span>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={delayMax}
                    onChange={(e) => setDelayMax(Number(e.target.value))}
                    className="w-20 bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground"
                  />
                  <span className="text-[11px] text-muted-foreground">sec</span>
                </div>
              </div>
            </div>

            {/* Talkativeness & Gemini Quota Guard */}
            <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Talkativeness &amp; Gemini Quota Guard</span>
                </div>
                {quota && (
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {quota.tokensUsedToday.toLocaleString()} tok · {quota.requestsUsedToday} req ({quota.usagePct}%)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {([1, 2, 3] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setTalkativeness(lvl)}
                    className={`rounded-lg border p-2.5 text-left transition-colors ${
                      talkativeness === lvl
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <div className="text-xs font-semibold">{TALKATIVENESS_LABELS[lvl].title}</div>
                    <div className="text-[10px] mt-0.5 leading-snug opacity-80">{TALKATIVENESS_LABELS[lvl].hint}</div>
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
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground">Daily Token Cap (TPD)</span>
                    <input
                      type="number"
                      min={5000}
                      step={10000}
                      value={dailyTokenBudget}
                      onChange={(e) => setDailyTokenBudget(Number(e.target.value))}
                      className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground">Daily Request Cap (RPD)</span>
                    <input
                      type="number"
                      min={10}
                      step={50}
                      value={dailyRequestBudget}
                      onChange={(e) => setDailyRequestBudget(Number(e.target.value))}
                      className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground"
                    />
                  </label>
                </div>
              )}

              {quota?.throttledReason && (
                <div className="flex items-center gap-2 text-[11px] text-amber-500">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>{quota.throttledReason}</span>
                </div>
              )}
            </div>

            {/* First-time greeting icebreaker */}
            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={coldDmEnabled}
                onChange={(e) => setColdDmEnabled(e.target.checked)}
                className="rounded border-border"
              />
              <span>Enable First-Time Greeting Icebreaker (&quot;Hey / Hi&quot; → ask what business they run, first-ever turn only)</span>
            </label>

            {/* Business Contact & Booking Links (Stored in DB) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Business WhatsApp</span>
                <input
                  type="text"
                  value={businessWhatsapp}
                  onChange={(e) => setBusinessWhatsapp(e.target.value)}
                  placeholder="+94 7X XXX XXXX"
                  className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Business Email</span>
                <input
                  type="email"
                  value={businessEmail}
                  onChange={(e) => setBusinessEmail(e.target.value)}
                  placeholder="hello@yourdomain.com"
                  className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Diagnostic Booking URL</span>
                <input
                  type="text"
                  value={diagnosticUrl}
                  onChange={(e) => setDiagnosticUrl(e.target.value)}
                  placeholder="https://yourdomain.com/#diagnostic"
                  className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground font-mono"
                />
              </label>
            </div>

            {/* Extra Voice / Guardrail Notes */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-foreground">Extra Voice / Guardrail Notes</label>
                <Link href="/dashboard/settings" className="text-[11px] underline text-muted-foreground hover:text-foreground">
                  Edit Business Profile in Preferences →
                </Link>
              </div>
              <textarea
                value={voiceNotes}
                onChange={(e) => setVoiceNotes(e.target.value)}
                placeholder="Optional extra instructions (e.g. current offer focus, holidays, things to emphasize this week)…"
                rows={3}
                className="w-full bg-background border border-border rounded-lg px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium disabled:opacity-50"
            >
              {saving ? "Saving…" : saved ? "Saved ✓" : "Save AI settings"}
            </button>
          </div>
        )}
      </div>
    </details>
  )
}
