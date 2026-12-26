"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Brain, Check, ChevronDown, ChevronRight, Copy, Database, Flame, KeyRound, MessageSquare, Plus, RefreshCw, Save, ShieldAlert, Sparkles, Trash2 } from "lucide-react"
import { Spinner } from "@/components/ui/spinner"
import { invalidateCache, readCache, writeCache } from "@/lib/client-cache"
import { DEFAULT_SCORING_CONFIG, normalizeScoringConfig, type AiScoringConfig } from "@/lib/ai-scoring-config"

type AiMode = "off" | "shadow" | "live"
type ModelCapability = "text" | "decision" | "embedding" | "transcribe"

interface VoiceExampleItem {
  id: string
  intent_category: string
  lang: string
  customer_message: string
  owner_reply: string
  source: string
  is_active: boolean
}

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
  capabilities?: ModelCapability[]
}

const DEFAULT_GEMINI_MODELS: GeminiModelOption[] = [
  { id: "gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite", description: "Recommended Free Tier (15 RPM · 500 RPD · 250K TPM)", capabilities: ["text"] },
  { id: "gemini-3.1-flash-lite", displayName: "Gemini 3.1 Flash-Lite", description: "Great 429 fallback / shadow · Free Tier (15 RPM · 500 RPD · 250K TPM)", capabilities: ["text"] },
  { id: "gemma-4-31b-it", displayName: "Gemma 4 31B", description: "Background summary / high RPD · Free Tier (30 RPM · 14.4K RPD · 16K TPM)", capabilities: ["text"] },
  { id: "gemma-4-26b-a4b-it", displayName: "Gemma 4 26B", description: "Background summary / high RPD · Free Tier (30 RPM · 14.4K RPD · 16K TPM)", capabilities: ["text"] },
  { id: "gemini-3.8-flash", displayName: "Gemini 3.8 Flash", description: "High-reasoning escalation drafts & curation · Free Tier (5 RPM · 20 RPD)", capabilities: ["text"] },
  { id: "gemini-helium", displayName: "Gemini Helium", description: "Higher reasoning · Free Tier (5 RPM · 20 RPD)", capabilities: ["text"] },
  { id: "gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", description: "Fast general-purpose · Free Tier (5 RPM · 20 RPD)", capabilities: ["text"] },
  { id: "gemini-decision-2", displayName: "Gemini Decision 2", description: "Zero-output-token pre-router (200 RPM · 10K RPD · 50K TPM)", isDecisionModel: true, capabilities: ["decision"] },
  { id: "gemini-decision-1", displayName: "Gemini Decision 1", description: "Zero-output-token tone gate / backup (200 RPM · 10K RPD · 50K TPM)", isDecisionModel: true, capabilities: ["decision"] },
  { id: "gemini-embedding-2", displayName: "Gemini Embedding 2", description: "Voice Pool embeddings (100 RPM · 1K RPD · 30K TPM)", capabilities: ["embedding"] },
  { id: "gemini-embedding-1", displayName: "Gemini Embedding 1", description: "Voice Pool backup embeddings (100 RPM · 1K RPD · 30K TPM)", capabilities: ["embedding"] },
  { id: "gemini-transcribe-1", displayName: "Gemini Transcribe 1", description: "Voice note transcription (30 RPM · 300 RPD · 100K TPM)", capabilities: ["transcribe"] },
  { id: "gemini-3.5-transcribe", displayName: "Gemini 3.5 Transcribe", description: "Voice note transcription backup (3 RPM · 25 RPD · 10K TPM)", capabilities: ["transcribe"] },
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
  const [aiSummaryModel, setAiSummaryModel] = useState("")
  const [aiToneGateModel, setAiToneGateModel] = useState("")
  const [aiEmbeddingModel, setAiEmbeddingModel] = useState("")
  const [aiCurationModel, setAiCurationModel] = useState("")
  const [aiEscalationDraftModel, setAiEscalationDraftModel] = useState("")
  const [aiTranscribeModel, setAiTranscribeModel] = useState("")
  const [scoringConfig, setScoringConfig] = useState<AiScoringConfig>(DEFAULT_SCORING_CONFIG)
  const [intakeSecret, setIntakeSecret] = useState("")
  const [showRubrics, setShowRubrics] = useState(false)
  const [copiedKey, setCopiedKey] = useState<"" | "url" | "secret">("")
  const [modelOptions, setModelOptions] = useState<GeminiModelOption[]>(DEFAULT_GEMINI_MODELS)

  const [voiceExamples, setVoiceExamples] = useState<VoiceExampleItem[]>([])
  const [showQuotaDetails, setShowQuotaDetails] = useState(false)
  const [loadingQuotaDetails, setLoadingQuotaDetails] = useState(false)
  const [quotaDetails, setQuotaDetails] = useState<any>(null)
  const [voiceFilter, setVoiceFilter] = useState<"all" | "active" | "pending">("all")
  const [miningVoice, setMiningVoice] = useState(false)
  const [voiceStatusMsg, setVoiceStatusMsg] = useState("")
  const [newExCustomer, setNewExCustomer] = useState("")
  const [newExOwner, setNewExOwner] = useState("")
  const [newExIntent, setNewExIntent] = useState("business_reply")
  const [newExLang, setNewExLang] = useState<"singlish" | "en">("singlish")
  const [addingVoiceEx, setAddingVoiceEx] = useState(false)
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
    setAiSummaryModel(data.ai_summary_model ?? "")
    setAiToneGateModel(data.ai_tone_gate_model ?? "")
    setAiEmbeddingModel(data.ai_embedding_model ?? "")
    setAiCurationModel(data.ai_curation_model ?? "")
    setAiEscalationDraftModel(data.ai_escalation_draft_model ?? "")
    setAiTranscribeModel(data.ai_transcribe_model ?? "")
    if (data.ai_scoring_config) setScoringConfig(normalizeScoringConfig(data.ai_scoring_config))
    if (typeof data.ai_intake_webhook_secret === "string") setIntakeSecret(data.ai_intake_webhook_secret)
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

    fetch(`/api/ai/voice-pool?userId=${userId}`)
      .then(async (res) => {
        const data = await res.json()
        if (res.ok && Array.isArray(data?.examples)) setVoiceExamples(data.examples)
      })
      .catch(() => {})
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

  const hasCap = (m: GeminiModelOption, cap: ModelCapability) => {
    if (m.capabilities?.length) return m.capabilities.includes(cap)
    if (cap === "decision") return Boolean(m.isDecisionModel) || /decision/i.test(m.id)
    if (cap === "embedding") return /embedding/i.test(m.id)
    if (cap === "transcribe") return /transcribe/i.test(m.id)
    return !m.isDecisionModel && !/decision|embedding|transcribe/i.test(m.id)
  }

  const textModels = modelOptions.filter((m) => hasCap(m, "text"))
  const decisionModels = modelOptions.filter((m) => hasCap(m, "decision"))
  const embeddingModels = modelOptions.filter((m) => hasCap(m, "embedding"))
  const transcribeModels = modelOptions.filter((m) => hasCap(m, "transcribe"))
  const selectedModelMeta = modelOptions.find((m) => m.id === aiModel)

  const handleToggleQuotaDetails = async () => {
    const next = !showQuotaDetails
    setShowQuotaDetails(next)
    if (next && !quotaDetails && userId) {
      setLoadingQuotaDetails(true)
      try {
        const res = await fetch(`/api/ai/quota?userId=${userId}`)
        const data = await res.json()
        if (res.ok) setQuotaDetails(data)
      } catch {}
      setLoadingQuotaDetails(false)
    }
  }

  const handleMineVoicePool = async () => {
    if (miningVoice || !userId) return
    setMiningVoice(true)
    setVoiceStatusMsg("")
    try {
      const res = await fetch("/api/ai/voice-pool/mine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      })
      const data = await res.json()
      if (!res.ok) {
        setVoiceStatusMsg(data?.error || "Failed to mine past DMs")
      } else {
        const parts = [
          data.embeddedExisting ? `embedded ${data.embeddedExisting} existing` : "",
          `scanned ${data.scannedPairs ?? 0} new pairs`,
          `added ${data.inserted ?? 0} for review`,
        ].filter(Boolean)
        setVoiceStatusMsg(parts.join(" · "))
        const listRes = await fetch(`/api/ai/voice-pool?userId=${userId}`)
        const listData = await listRes.json()
        if (listRes.ok && Array.isArray(listData?.examples)) setVoiceExamples(listData.examples)
      }
    } catch {
      setVoiceStatusMsg("Network error mining past DMs")
    } finally {
      setMiningVoice(false)
    }
  }

  const handleAddVoiceExample = async () => {
    if (addingVoiceEx || !newExCustomer.trim() || !newExOwner.trim()) return
    setAddingVoiceEx(true)
    setVoiceStatusMsg("")
    try {
      const res = await fetch("/api/ai/voice-pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          customer_message: newExCustomer.trim(),
          owner_reply: newExOwner.trim(),
          intent_category: newExIntent,
          lang: newExLang,
          is_active: true,
        }),
      })
      const data = await res.json()
      if (res.ok && data?.example) {
        setVoiceExamples((prev) => [data.example, ...prev])
        setNewExCustomer("")
        setNewExOwner("")
      } else {
        setVoiceStatusMsg(data?.error || "Failed to add example")
      }
    } catch {
      setVoiceStatusMsg("Network error adding example")
    } finally {
      setAddingVoiceEx(false)
    }
  }

  const handleToggleVoiceExample = async (item: VoiceExampleItem) => {
    const nextActive = !item.is_active
    setVoiceExamples((prev) => prev.map((e) => (e.id === item.id ? { ...e, is_active: nextActive } : e)))
    await fetch("/api/ai/voice-pool", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, id: item.id, is_active: nextActive }),
    })
  }

  const handleDeleteVoiceExample = async (id: string) => {
    setVoiceExamples((prev) => prev.filter((e) => e.id !== id))
    await fetch(`/api/ai/voice-pool?userId=${userId}&id=${id}`, { method: "DELETE" })
  }

  const filteredVoiceExamples = voiceExamples.filter((e) => {
    if (voiceFilter === "active") return e.is_active
    if (voiceFilter === "pending") return !e.is_active
    return true
  })

  const handleSaveAll = async () => {
    if (saving) return
    await persistUpdate({
      ai_mode: aiMode,
      ai_model: aiModel,
      ai_decision_model: aiDecisionModel,
      ai_fallback_model: aiFallbackModel,
      ai_shadow_model: aiShadowModel,
      ai_summary_model: aiSummaryModel,
      ai_tone_gate_model: aiToneGateModel,
      ai_embedding_model: aiEmbeddingModel,
      ai_curation_model: aiCurationModel,
      ai_escalation_draft_model: aiEscalationDraftModel,
      ai_transcribe_model: aiTranscribeModel,
      ai_scoring_config: scoringConfig,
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-border/60">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Tone Gate (Pre-Send)</label>
            <select
              value={aiToneGateModel}
              onChange={(e) => setAiToneGateModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Off</option>
              {aiToneGateModel && !decisionModels.some((m) => m.id === aiToneGateModel) && (
                <option value={aiToneGateModel}>{aiToneGateModel} (Saved)</option>
              )}
              {decisionModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Catches cheesy laughs or pushy pitching before sending.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Lead Summary Model</label>
            <select
              value={aiSummaryModel}
              onChange={(e) => setAiSummaryModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Off</option>
              {aiSummaryModel && !textModels.some((m) => m.id === aiSummaryModel) && (
                <option value={aiSummaryModel}>{aiSummaryModel} (Saved)</option>
              )}
              {textModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Compresses older messages into 1–2 line memory (e.g. Gemma 4 31B).
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Voice Pool Embedding</label>
            <select
              value={aiEmbeddingModel}
              onChange={(e) => setAiEmbeddingModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Off</option>
              {aiEmbeddingModel && !embeddingModels.some((m) => m.id === aiEmbeddingModel) && (
                <option value={aiEmbeddingModel}>{aiEmbeddingModel} (Saved)</option>
              )}
              {embeddingModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Matches incoming DMs to your closest real replies.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Voice Pool Curation</label>
            <select
              value={aiCurationModel}
              onChange={(e) => setAiCurationModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Use Primary Model</option>
              {aiCurationModel && !textModels.some((m) => m.id === aiCurationModel) && (
                <option value={aiCurationModel}>{aiCurationModel} (Saved)</option>
              )}
              {textModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Model used when mining past DMs into the Voice Pool.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Escalation Draft Co-Pilot</label>
            <select
              value={aiEscalationDraftModel}
              onChange={(e) => setAiEscalationDraftModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Off</option>
              {aiEscalationDraftModel && !textModels.some((m) => m.id === aiEscalationDraftModel) && (
                <option value={aiEscalationDraftModel}>{aiEscalationDraftModel} (Saved)</option>
              )}
              {textModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Writes suggested replies in Inbox for escalated leads.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Voice Note Transcribe</label>
            <select
              value={aiTranscribeModel}
              onChange={(e) => setAiTranscribeModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Off</option>
              {aiTranscribeModel && !transcribeModels.some((m) => m.id === aiTranscribeModel) && (
                <option value={aiTranscribeModel}>{aiTranscribeModel} (Saved)</option>
              )}
              {transcribeModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Transcribes incoming IG audio voice notes automatically.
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

        <div className="pt-2 border-t border-border/60">
          <button
            type="button"
            onClick={() => void handleToggleQuotaDetails()}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {showQuotaDetails ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            <span>Saved DB Quotas &amp; Today&apos;s Pipeline Usage</span>
          </button>

          {showQuotaDetails && (
            <div className="mt-3 rounded-lg border border-border/70 bg-background/50 p-3.5 space-y-3 text-xs">
              {loadingQuotaDetails ? (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Spinner size="sm" />
                  <span>Loading saved quota stats…</span>
                </div>
              ) : quotaDetails ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-md border border-border bg-background p-2.5">
                      <span className="text-[10px] text-muted-foreground block">Primary RPD Used</span>
                      <span className="font-mono font-semibold text-foreground">
                        {quotaDetails.quota.requestsUsedToday} / {quotaDetails.dailyRequestBudget}
                      </span>
                    </div>
                    <div className="rounded-md border border-border bg-background p-2.5">
                      <span className="text-[10px] text-muted-foreground block">Tokens Used Today</span>
                      <span className="font-mono font-semibold text-foreground">
                        {quotaDetails.quota.tokensUsedToday.toLocaleString()} / {quotaDetails.dailyTokenBudget.toLocaleString()}
                      </span>
                    </div>
                    <div className="rounded-md border border-border bg-background p-2.5">
                      <span className="text-[10px] text-muted-foreground block">Decision Ignores / Esc</span>
                      <span className="font-mono font-semibold text-foreground">
                        {quotaDetails.breakdown.decisionIgnored} / {quotaDetails.breakdown.decisionEscalated}
                      </span>
                    </div>
                    <div className="rounded-md border border-border bg-background p-2.5">
                      <span className="text-[10px] text-muted-foreground block">Reset Date (PT)</span>
                      <span className="font-mono font-semibold text-foreground">{quotaDetails.resetDate}</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Synced with <code className="font-mono">users</code> &amp; <code className="font-mono">webhook_events</code>. Note: Google&apos;s <code className="font-mono">/v1beta/models</code> API only returns model metadata and token limits, not live RPM/RPD counters.
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">Could not load quota details.</p>
              )}
            </div>
          )}
        </div>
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

      {/* Card 4.5: Lead Scoring, Routing Rules & Diagnostic Sync */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-500" />
            <div>
              <h2 className="text-base font-semibold text-foreground">Lead Scoring, Routing Rules &amp; Diagnostic Sync</h2>
              <p className="text-xs text-muted-foreground">
                Zero-output-token 1–5 Potential &amp; Heat scoring via Decision Pre-Router, plus live Diagnostic Form sync.
              </p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={scoringConfig.enabled}
              onChange={(e) => setScoringConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="rounded border-border"
            />
            <span>Enable 2-Axis Scoring</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">Non-Lead Max Fit (1–5)</span>
            <input
              type="number"
              min={0}
              max={3}
              value={scoringConfig.nonLeadMaxPotential}
              onChange={(e) => setScoringConfig((p) => ({ ...p, nonLeadMaxPotential: Number(e.target.value) }))}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            />
            <span className="block text-[10px] text-muted-foreground">Peers/competitors at or below this get dead-end close.</span>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">Max Non-Lead Replies</span>
            <input
              type="number"
              min={0}
              max={5}
              value={scoringConfig.maxNonLeadReplies}
              onChange={(e) => setScoringConfig((p) => ({ ...p, maxNonLeadReplies: Number(e.target.value) }))}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            />
            <span className="block text-[10px] text-muted-foreground">Auto-ignores unseen after this many replies.</span>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">Self-Serve Fit Range</span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={5}
                value={scoringConfig.selfServeMinPotential}
                onChange={(e) => setScoringConfig((p) => ({ ...p, selfServeMinPotential: Number(e.target.value) }))}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-2 text-xs text-foreground"
              />
              <span className="text-xs text-muted-foreground">–</span>
              <input
                type="number"
                min={1}
                max={5}
                value={scoringConfig.selfServeMaxPotential}
                onChange={(e) => setScoringConfig((p) => ({ ...p, selfServeMaxPotential: Number(e.target.value) }))}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-2 text-xs text-foreground"
              />
            </div>
            <span className="block text-[10px] text-muted-foreground">At Heat ≥ {scoringConfig.selfServeMinHeat}, sends Diagnostic URL.</span>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">Self-Serve Min Heat</span>
            <input
              type="number"
              min={1}
              max={5}
              value={scoringConfig.selfServeMinHeat}
              onChange={(e) => setScoringConfig((p) => ({ ...p, selfServeMinHeat: Number(e.target.value) }))}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            />
            <span className="block text-[10px] text-muted-foreground">Solo leads prove intent via form first.</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/60">
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">VIP Min Fit (1–5)</span>
            <input
              type="number"
              min={2}
              max={5}
              value={scoringConfig.vipMinPotential}
              onChange={(e) => setScoringConfig((p) => ({ ...p, vipMinPotential: Number(e.target.value) }))}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">VIP Min Heat (1–5)</span>
            <input
              type="number"
              min={1}
              max={5}
              value={scoringConfig.vipMinHeat}
              onChange={(e) => setScoringConfig((p) => ({ ...p, vipMinHeat: Number(e.target.value) }))}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">VIP Action</span>
            <select
              value={scoringConfig.vipAction}
              onChange={(e) =>
                setScoringConfig((p) => ({
                  ...p,
                  vipAction: e.target.value as AiScoringConfig["vipAction"],
                }))
              }
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
            >
              <option value="priority_call_pitch">Pitch 15m Call (AI + 🔥 VIP badge)</option>
              <option value="escalate_with_draft">Auto-Escalate Unseen + Draft</option>
            </select>
          </label>
        </div>

        <div className="pt-2 border-t border-border/60 space-y-2">
          <button
            type="button"
            onClick={() => setShowRubrics((v) => !v)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground underline"
          >
            {showRubrics ? "Hide 1–5 Scoring Rubrics" : "Edit 1–5 Potential & Heat Rubrics"}
          </button>

          {showRubrics && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Potential / Fit Criteria (1 → 5)</p>
                {scoringConfig.potentialCriteria.map((text, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="text-[11px] font-mono text-muted-foreground pt-2 w-4">{idx + 1}.</span>
                    <input
                      type="text"
                      value={text}
                      onChange={(e) => {
                        const next = [...scoringConfig.potentialCriteria] as AiScoringConfig["potentialCriteria"]
                        next[idx] = e.target.value
                        setScoringConfig((p) => ({ ...p, potentialCriteria: next }))
                      }}
                      className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
                    />
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Heat / Convertibility Criteria (1 → 5)</p>
                {scoringConfig.heatCriteria.map((text, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="text-[11px] font-mono text-muted-foreground pt-2 w-4">{idx + 1}.</span>
                    <input
                      type="text"
                      value={text}
                      onChange={(e) => {
                        const next = [...scoringConfig.heatCriteria] as AiScoringConfig["heatCriteria"]
                        next[idx] = e.target.value
                        setScoringConfig((p) => ({ ...p, heatCriteria: next }))
                      }}
                      className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-border/70 bg-background/50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">Diagnostic Form Sync Webhook</span>
            <button
              type="button"
              onClick={async () => {
                const res = await fetch("/api/groq/auto-reply", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ userId, rotate_intake_secret: true }),
                })
                const data = await res.json().catch(() => ({}))
                if (data?.ai_intake_webhook_secret) setIntakeSecret(data.ai_intake_webhook_secret)
              }}
              className="text-[11px] text-muted-foreground hover:text-foreground underline"
            >
              Rotate secret
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={typeof window !== "undefined" ? `${window.location.origin}/api/webhooks/lead-intake` : "/api/webhooks/lead-intake"}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground"
              />
              <button
                type="button"
                onClick={() => {
                  const u = `${window.location.origin}/api/webhooks/lead-intake`
                  void navigator.clipboard.writeText(u)
                  setCopiedKey("url")
                  setTimeout(() => setCopiedKey(""), 1500)
                }}
                className="shrink-0 rounded-lg border border-border px-2.5 py-1.5 text-[11px] hover:bg-muted inline-flex items-center gap-1"
              >
                {copiedKey === "url" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>URL</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={intakeSecret || "Generating…"}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground"
              />
              <button
                type="button"
                onClick={() => {
                  if (!intakeSecret) return
                  void navigator.clipboard.writeText(intakeSecret)
                  setCopiedKey("secret")
                  setTimeout(() => setCopiedKey(""), 1500)
                }}
                className="shrink-0 rounded-lg border border-border px-2.5 py-1.5 text-[11px] hover:bg-muted inline-flex items-center gap-1"
              >
                {copiedKey === "secret" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>Secret</span>
              </button>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Set <code className="font-mono">UNLOOP_SOCIAL_URL</code> and <code className="font-mono">UNLOOP_LEAD_WEBHOOK_SECRET</code> in <code className="font-mono">copium-builder</code> to sync diagnostic form &amp; booking completions live via <code className="font-mono">?ref=</code>.
          </p>
        </div>
      </section>

      {/* Card 5: Real Voice Data Pool */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-foreground" />
            <div>
              <h2 className="text-base font-semibold text-foreground">Real Voice Data Pool</h2>
              <p className="text-xs text-muted-foreground">
                Real Q→A examples from your DMs. Top 3 closest matches are injected per reply when Embedding is enabled.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleMineVoicePool()}
            disabled={miningVoice}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            {miningVoice ? <Spinner size="sm" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{miningVoice ? "Mining past DMs…" : "Mine from My Past DMs"}</span>
          </button>
        </div>

        {voiceStatusMsg && <p className="text-xs text-muted-foreground">{voiceStatusMsg}</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-border/70 bg-background/50 p-3.5">
          <input
            type="text"
            value={newExCustomer}
            onChange={(e) => setNewExCustomer(e.target.value)}
            placeholder="Customer says (e.g. price kohomada?)"
            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
          />
          <input
            type="text"
            value={newExOwner}
            onChange={(e) => setNewExOwner(e.target.value)}
            placeholder="Your ideal reply"
            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
          />
          <div className="flex items-center gap-2">
            <select
              value={newExIntent}
              onChange={(e) => setNewExIntent(e.target.value)}
              className="bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="business_reply">business_reply</option>
              <option value="casual_chat">casual_chat</option>
              <option value="pricing">pricing</option>
              <option value="pushback">pushback</option>
              <option value="link_help">link_help</option>
            </select>
            <select
              value={newExLang}
              onChange={(e) => setNewExLang(e.target.value as "singlish" | "en")}
              className="bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="singlish">singlish</option>
              <option value="en">en</option>
            </select>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleAddVoiceExample()}
              disabled={addingVoiceEx || !newExCustomer.trim() || !newExOwner.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingVoiceEx ? "Adding…" : "Add Example"}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            {(["all", "active", "pending"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setVoiceFilter(tab)}
                className={`rounded-md px-2.5 py-1 capitalize ${
                  voiceFilter === tab ? "bg-primary/15 text-foreground font-medium" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab} ({tab === "all" ? voiceExamples.length : tab === "active" ? voiceExamples.filter((e) => e.is_active).length : voiceExamples.filter((e) => !e.is_active).length})
              </button>
            ))}
          </div>
        </div>

        {filteredVoiceExamples.length > 0 ? (
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {filteredVoiceExamples.map((ex) => (
              <div key={ex.id} className="rounded-lg border border-border/70 bg-background p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {ex.intent_category} · {ex.lang} · {ex.source}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleVoiceExample(ex)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        ex.is_active ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"
                      }`}
                    >
                      {ex.is_active ? "Active" : "Pending Review"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteVoiceExample(ex.id)}
                      className="text-muted-foreground hover:text-destructive"
                      aria-label="Delete example"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-muted-foreground">
                  <strong className="text-foreground">Customer:</strong> {ex.customer_message}
                </p>
                <p className="text-foreground">
                  <strong>You:</strong> {ex.owner_reply}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground py-2">
            No voice examples in this view yet. Add one above or click &ldquo;Mine from My Past DMs&rdquo;.
          </p>
        )}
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
