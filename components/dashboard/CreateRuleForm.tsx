"use client"

import { useState, useEffect, useMemo } from "react"
import {
  Plus, Trash2, Film, Check, MessageCircle, Send, AtSign, Heart,
  MessageSquare, Image as ImageIcon, Timer, Eye, Megaphone, Lock,
  Link2, ExternalLink, Zap, ChevronDown, ChevronRight, ChevronLeft, X,
  ArrowLeft, Phone, Video, Info, Sparkles, Smile, Camera, Mic, Image as PicIcon,
  Globe
} from "lucide-react"
import { SectionLoader } from "@/components/ui/unloop-loader"
import { Spinner } from "@/components/ui/spinner"
import { TagInput } from "@/components/ui/tag-input"
import { RulePreviewPhone, type PreviewTab } from "@/components/dashboard/RulePreviewPhone"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { readCache, writeCache } from "@/lib/client-cache"
import { PLAYBOOK_PRESETS } from "@/lib/ai-playbooks"
import type { ProButton, QuickReplyOption, Automation, AutomationAIPlaybook, PlaybookPreset } from "@/lib/types"
import { toast } from "sonner"

/* ============================================================
   AESTHETIC & SEXY WIZARD FOR INSTAGRAM AUTOMATION RULES
   Step 1: TRIGGER  — Select Reel/Post first, then set keywords
   Step 2: RESPONSE — What do they get?
   Step 3: SETTINGS — Name it & delivery options
   ============================================================ */

interface CreateRuleFormProps {
  userId: string
  triggerSource: "comment" | "dm" | "story"
  onSuccess: () => void
  editRule?: Automation | null
}

const DEFAULT_PUBLIC_REPLIES = [
  "sent you a dm",
  "just sent. check your inbox",
  "check your inbox now",
  "check your dm's"
]

const DEFAULT_FOLLOW_GATE_MESSAGE =
  'Thanks for commenting "{keyword}" 🙌 මේක මගෙ followersලට විතරයි — @{username} follow කරලා පහළ button එක tap කරන්න 👇'

const STEPS = [
  { key: "trigger", label: "When", sub: "Choose what starts it" },
  { key: "response", label: "Reply", sub: "Write what people receive" },
  { key: "settings", label: "Review", sub: "Name and publish" },
] as const

export function CreateRuleForm({ userId, triggerSource, onSuccess, editRule }: CreateRuleFormProps) {
  const isEditing = !!editRule
  const { username: sessionUsername, profilePic } = useInstagramSession()
  const [previewTab, setPreviewTab] = useState<PreviewTab>("dm")

  /* ---------- WHEN ---------- */
  const [triggers, setTriggers] = useState<string[]>([])
  const [storyTriggerType, setStoryTriggerType] = useState<"mention" | "reaction" | "reply">("mention")
  const [mediaScope, setMediaScope] = useState<"all" | "specific">("all")
  const [selectedReelIds, setSelectedReelIds] = useState<string[]>([])
  const [hasSelectedReelOption, setHasSelectedReelOption] = useState<boolean>(false)

  /* ---------- THEN ---------- */
  const [type, setType] = useState<"text" | "card" | "media">("text")
  const [messageText, setMessageText] = useState("")
  const [linkUrl, setLinkUrl] = useState("")
  const [linkTitle, setLinkTitle] = useState("Open Guide")
  const [cardTitle, setCardTitle] = useState("")
  const [cardSubtitle, setCardSubtitle] = useState("")
  const [cardImage, setCardImage] = useState("")
  const [buttons, setButtons] = useState<ProButton[]>([])
  const [mediaUrl, setMediaUrl] = useState("")
  const [mediaType, setMediaType] = useState<"image" | "video" | "audio">("image")
  const [quickReplies, setQuickReplies] = useState<QuickReplyOption[]>([])

  /* ---------- Public comment reply ---------- */
  const [replyMode, setReplyMode] = useState<"both" | "dm_only" | "public_only">("both")
  const [publicReplies, setPublicReplies] = useState<string[]>(DEFAULT_PUBLIC_REPLIES)
  const [includeReplies, setIncludeReplies] = useState(false)

  /* ---------- EXTRAS ---------- */
  const [name, setName] = useState("")
  const [checkFollow, setCheckFollow] = useState(true)
  const [followGateMessage, setFollowGateMessage] = useState(DEFAULT_FOLLOW_GATE_MESSAGE)
  const [optInMessage, setOptInMessage] = useState("")
  const [optInButton, setOptInButton] = useState("")
  const [delaySeconds, setDelaySeconds] = useState(0)
  const [typingIndicator, setTypingIndicator] = useState(false)
  const [allowDmTrigger, setAllowDmTrigger] = useState(true)
  const [aiPlaybook, setAiPlaybook] = useState<AutomationAIPlaybook>({
    enabled: false,
    preset: "bottleneck_to_call",
    goal: PLAYBOOK_PRESETS.bottleneck_to_call.goal,
    beats: PLAYBOOK_PRESETS.bottleneck_to_call.beats,
    completionUrl: PLAYBOOK_PRESETS.bottleneck_to_call.completionUrl,
    escalateWhen: PLAYBOOK_PRESETS.bottleneck_to_call.escalateWhen,
  })

  const [saving, setSaving] = useState(false)
  const [reels, setReels] = useState<any[]>([])
  const [loadingReels, setLoadingReels] = useState(false)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const cacheKey = `ig_media_${userId}`
    const cached = readCache<any[]>(cacheKey, 5 * 60 * 1000)
    if (cached.data && cached.data.length > 0) {
      setReels(cached.data)
      if (!cached.stale) return
    } else {
      setLoadingReels(true)
    }
    fetch(`/api/instagram/media?userId=${userId}`)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return
        const list = j.data && Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : []
        setReels(list)
        writeCache(cacheKey, list)
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoadingReels(false))
    return () => { cancelled = true }
  }, [userId])

  /* Prefill on edit */
  useEffect(() => {
    if (!editRule) return
    const content: any =
      typeof editRule.response_content === "string"
        ? JSON.parse(editRule.response_content as any)
        : editRule.response_content || {}

    setName(editRule.name)
    if (["mention", "reaction", "reply"].includes(editRule.trigger_type)) {
      setStoryTriggerType(editRule.trigger_type as any)
    }
    const rawTriggers = (editRule.trigger_value || "")
      .split(",").map((t) => t.trim())
      .filter((t) => t && !["ALL", "ALL_COMMENTS", "ALL_MENTIONS", "ALL_REACTIONS"].includes(t.toUpperCase()))
    setTriggers(rawTriggers)

    if (content.media?.url) {
      setType("media"); setMediaUrl(content.media.url); setMediaType(content.media.type || "image"); setMessageText(content.message || "")
    } else if (content.card) {
      setType("card"); setCardTitle(content.card.title || ""); setCardSubtitle(content.card.subtitle || ""); setCardImage(content.card.image_url || "")
      setButtons((content.card.buttons || []).map((b: any, i: number) => ({ id: `${Date.now()}_${i}`, ...b })))
    } else {
      setType("text"); setMessageText(content.message || "")
    }
    setLinkUrl(content.link_url || "")
    setLinkTitle(content.link_title || "Open Guide")
    setQuickReplies((content.quick_replies || []).map((q: any, i: number) => ({ id: `${Date.now()}_qr${i}`, title: q.title, payload: q.payload })))
    setReplyMode(content.reply_mode || "both")
    setPublicReplies(content.public_replies && content.public_replies.length > 0 ? content.public_replies : DEFAULT_PUBLIC_REPLIES)
    setIncludeReplies(content.include_replies === true)
    setCheckFollow(content.check_follow === true)
    setFollowGateMessage(content.follow_gate_message || DEFAULT_FOLLOW_GATE_MESSAGE)
    setOptInMessage(content.opt_in_message || "")
    setOptInButton(content.opt_in_button || "")
    setDelaySeconds(Number(content.delay_seconds) || 0)
    setTypingIndicator(content.typing_indicator === true)
    setAllowDmTrigger(editRule.allow_dm_trigger !== false)
    if (editRule.follow_up_steps) {
      setAiPlaybook(editRule.follow_up_steps)
    }
    
    if (editRule.trigger_source === "comment") {
      if (editRule.specific_media_id) {
        const ids = editRule.specific_media_id
          .split(",")
          .map((id: string) => id.trim())
          .filter(Boolean)
        setSelectedReelIds(ids)
        setMediaScope("specific")
        setHasSelectedReelOption(true)
      } else {
        setSelectedReelIds([])
        setMediaScope("all")
        setHasSelectedReelOption(true)
      }
    } else {
      setHasSelectedReelOption(true)
    }
  }, [editRule])

  /* Auto name */
  useEffect(() => {
    if (name || isEditing) return
    const isReplyAll = triggerSource === "comment" && triggers.length === 0
    if (isReplyAll) setName("Reply to every comment")
    else if (triggers.length > 0) setName(`Reply to "${triggers[0]}"`)
  }, [triggers, name, isEditing, triggerSource])

  /* ---------- helpers ---------- */
  const addButton = () => {
    if (buttons.length >= 3) return
    setButtons([...buttons, { id: Date.now().toString(), type: "web_url", title: "", url: "", payload: "" }])
  }
  const updateButton = (id: string, field: keyof ProButton, value: string) =>
    setButtons(buttons.map((b) => (b.id === id ? { ...b, [field]: value } : b)))
  const removeButton = (id: string) => setButtons(buttons.filter((b) => b.id !== id))

  const addQuickReply = () => {
    if (quickReplies.length >= 4) return
    setQuickReplies([...quickReplies, { id: Date.now().toString(), title: "" }])
  }
  const updateQuickReply = (id: string, title: string) =>
    setQuickReplies(quickReplies.map((q) => (q.id === id ? { ...q, title } : q)))
  const removeQuickReply = (id: string) => setQuickReplies(quickReplies.filter((q) => q.id !== id))

  const needsKeywords = triggerSource === "dm" || (triggerSource === "story" && storyTriggerType !== "mention")

  const whenValid = triggerSource === "comment" 
    ? hasSelectedReelOption && (mediaScope === "all" || selectedReelIds.length > 0)
    : !needsKeywords || triggers.length > 0

  const thenValid =
    replyMode === "public_only" ||
    (type === "text" ? messageText.trim().length > 0 : type === "card" ? cardTitle.trim().length > 0 : mediaUrl.trim().length > 0)
  const canSave = whenValid && thenValid && name.trim().length > 0

  const sourceLabel = triggerSource === "comment" ? "comment" : triggerSource === "dm" ? "direct message" : "story"
  const validationHint = !whenValid
    ? triggerSource === "comment" && (!hasSelectedReelOption || (mediaScope === "specific" && selectedReelIds.length === 0))
      ? (mediaScope === "specific" && selectedReelIds.length === 0 ? "Select at least one post or reel." : "Choose All posts or select specific content.")
      : needsKeywords && triggers.length === 0 ? "Add at least one keyword." : ""
    : !thenValid ? "Add the reply people should receive." : !name.trim() ? "Give this workflow a name before publishing." : ""

  const selectedPost = useMemo(() => {
    if (mediaScope !== "specific" || selectedReelIds.length === 0) return reels[0] || null
    return reels.find((r) => r.id === selectedReelIds[0]) || reels[0] || null
  }, [reels, mediaScope, selectedReelIds])

  /* Plain-language summary sentence */
  const summary = useMemo(() => {
    const isReplyAll = triggerSource === "comment" && triggers.length === 0
    const targetDesc =
      triggerSource === "comment"
        ? mediaScope === "all" || selectedReelIds.length === 0
          ? "your posts"
          : selectedReelIds.length === 1
            ? "your selected post"
            : `${selectedReelIds.length} selected posts`
        : ""
    const who =
      triggerSource === "comment"
        ? isReplyAll ? `anyone comments on ${targetDesc}` : `someone comments ${triggers.length ? `"${triggers[0]}"` : "a keyword"} on ${targetDesc}`
        : triggerSource === "dm"
          ? `someone DMs you ${triggers.length ? `"${triggers[0]}"` : "a keyword"}`
          : storyTriggerType === "mention" ? "someone mentions you in a story"
            : storyTriggerType === "reaction" ? "someone reacts to your story"
              : "someone replies to your story"
    const what =
      replyMode === "public_only" ? "reply publicly"
        : type === "card" ? "send them a card with buttons"
          : type === "media" ? `send them ${mediaType === "image" ? "an image" : `a ${mediaType}`}`
            : "send them a DM"
    return { who, what }
  }, [triggerSource, triggers, storyTriggerType, replyMode, type, mediaType, mediaScope, selectedReelIds])

  /* ---------- save ---------- */
  const handleSubmit = async () => {
    if (!canSave || saving) return
    setSaving(true)

    const isReplyAll = triggerSource === "comment" && triggers.length === 0

    const content: any = { check_follow: checkFollow }
    if (checkFollow && followGateMessage.trim()) content.follow_gate_message = followGateMessage.trim()
    if (optInMessage.trim()) content.opt_in_message = optInMessage.trim()
    if (optInButton.trim()) content.opt_in_button = optInButton.trim()
    if (delaySeconds > 0) content.delay_seconds = delaySeconds
    if (typingIndicator) content.typing_indicator = true
    if (triggerSource === "comment") {
      content.reply_mode = replyMode
      if (publicReplies.length > 0) content.public_replies = publicReplies
      if (includeReplies) content.include_replies = true
    }
    if (quickReplies.filter((q) => q.title.trim()).length > 0) {
      content.quick_replies = quickReplies.filter((q) => q.title.trim()).map((q) => ({ title: q.title.trim(), payload: q.payload }))
    }

    if (type === "text") {
      content.message = messageText
      if (linkUrl.trim()) {
        content.link_url = linkUrl.trim()
        content.link_title = linkTitle.trim() || "Open Link"
      }
    } else if (type === "media") {
      content.media = { type: mediaType, url: mediaUrl.trim() }
      if (messageText.trim()) content.message = messageText
      if (linkUrl.trim()) {
        content.link_url = linkUrl.trim()
        content.link_title = linkTitle.trim() || "Open Link"
      }
    } else {
      const cleanButtons = buttons
        .map((b) => {
          if (b.type === "web_url") {
            let cleanUrl = b.url?.trim() || ""
            if (cleanUrl.startsWith("https://https://")) cleanUrl = cleanUrl.replace("https://https://", "https://")
            return { type: "web_url" as const, title: b.title, url: cleanUrl }
          }
          return { type: "postback" as const, title: b.title, payload: b.payload }
        })
        .filter((b) => b.title)
      content.card = { title: cardTitle, subtitle: cardSubtitle || undefined, image_url: cardImage || undefined, buttons: cleanButtons }
    }

    const finalSpecificMediaId =
      triggerSource === "comment" && mediaScope === "specific" && selectedReelIds.length > 0
        ? selectedReelIds.join(",")
        : null

    const payload = {
      userId,
      name,
      trigger_source: triggerSource,
      trigger_type: isReplyAll ? "reply_all" : triggerSource === "story" ? storyTriggerType : "keyword",
      trigger_value: isReplyAll ? "ALL_COMMENTS"
        : triggerSource === "story" && storyTriggerType === "mention" ? "ALL_MENTIONS"
          : triggerSource === "story" && storyTriggerType === "reaction" && triggers.length === 0 ? "ALL_REACTIONS"
            : triggers.length > 0 ? triggers.join(", ") : "ALL",
      content,
      specific_media_id: finalSpecificMediaId,
      allow_dm_trigger: allowDmTrigger,
      follow_up_steps: aiPlaybook.enabled ? aiPlaybook : null,
    }

    try {
      const res = await fetch("/api/automations", {
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEditing ? { ...payload, id: editRule!.id } : payload),
      })
      if (res.ok) {
        toast.success(isEditing ? "Automation updated" : "Automation is live")
        onSuccess()
      } else {
        toast.error("Could not save — try again")
      }
    } catch {
      toast.error("Network error")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="workflow-builder space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="text-xs text-muted-foreground">{isEditing ? "Editing workflow" : "New workflow"}</p>
          <p className="mt-0.5 text-base font-semibold capitalize">Started by an Instagram {sourceLabel}</p>
        </div>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSave || saving}
          className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {saving ? <Spinner size="sm" /> : <Zap className="w-3.5 h-3.5 stroke-[2.5]" />}
          {saving ? "Saving..." : isEditing ? "Save workflow" : "Publish workflow"}
        </button>
      </div>

      {/* ── Two Column Workspace (Single-Page Controls + Live Phone Preview) ── */}
      <div className="grid min-w-0 lg:grid-cols-[1fr_310px] xl:grid-cols-[1fr_330px] gap-6 xl:gap-8 items-start">
        {/* ── LEFT: All Sections on One Page ── */}
        <div className="bg-card border border-border rounded-lg p-4 sm:p-5 space-y-8 min-w-0">
          {/* ===== SECTION 1: TRIGGER ===== */}
          <div className="space-y-6">
              <StepHeader
                number={1}
                title={triggerSource === "comment" ? "Where should this workflow run?" : triggerSource === "dm" ? "Which messages should start it?" : "Which story action should start it?"}
                description={triggerSource === "comment" ? "Choose all content or select specific posts and reels." : "Choose the simple condition that starts this workflow."}
              />

              {triggerSource === "story" && (
                <div className="space-y-3">
                  <FieldLabel>Select Story Interaction Type</FieldLabel>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {([
                      { key: "mention" as const, icon: <AtSign className="w-5 h-5" />, label: "Mentions me", desc: "Tagged in a story" },
                      { key: "reaction" as const, icon: <Heart className="w-5 h-5" />, label: "Reacts", desc: "Sends emoji reaction" },
                      { key: "reply" as const, icon: <MessageSquare className="w-5 h-5" />, label: "Replies", desc: "Text reply to story" },
                    ]).map(({ key, icon, label, desc }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStoryTriggerType(key)}
                        className={`p-4 rounded-xl border text-left flex flex-col gap-2 transition-all duration-200 ${
                          storyTriggerType === key
                            ? "border-accent-yellow bg-accent-yellow/10 text-accent-yellow-foreground"
                            : "border-border text-muted-foreground hover:border-border hover:text-foreground bg-muted/30"
                        }`}
                      >
                        <span className={storyTriggerType === key ? "text-accent-yellow-foreground" : "text-muted-foreground"}>{icon}</span>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider">{label}</p>
                          <p className="text-[10px] text-muted-foreground font-normal mt-0.5">{desc}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {triggerSource === "comment" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <FieldLabel>Automate which content?</FieldLabel>
                    {mediaScope === "specific" && selectedReelIds.length > 0 && (
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-accent-yellow/15 text-accent-yellow-foreground border border-accent-yellow/30">
                        {selectedReelIds.length} {selectedReelIds.length === 1 ? "video / post" : "videos / posts"} selected
                      </span>
                    )}
                  </div>

                  {/* Mode Selector: All Content vs Specific Posts */}
                  <div className="grid grid-cols-2 gap-2 p-1.5 bg-muted/40 rounded-xl border border-border">
                    <button
                      type="button"
                      onClick={() => {
                        setMediaScope("all")
                        setHasSelectedReelOption(true)
                      }}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
                        hasSelectedReelOption && mediaScope === "all"
                          ? "bg-card text-foreground shadow-sm border border-border"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Globe className="w-4 h-4 text-accent-blue" />
                      <span>All Posts & Reels</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMediaScope("specific")
                        setHasSelectedReelOption(true)
                      }}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
                        hasSelectedReelOption && mediaScope === "specific"
                          ? "bg-card text-foreground shadow-sm border border-border"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Film className="w-4 h-4 text-accent-pink" />
                      <span>Selected Content {selectedReelIds.length > 0 ? `(${selectedReelIds.length})` : ""}</span>
                    </button>
                  </div>

                  {/* All Posts Explanation Card */}
                  {hasSelectedReelOption && mediaScope === "all" && (
                    <div className="p-4 rounded-xl border border-border bg-card/60 flex items-start gap-3 animate-in fade-in duration-200">
                      <div className="w-9 h-9 rounded-lg bg-accent-blue/10 text-accent-blue flex items-center justify-center shrink-0 mt-0.5 border border-accent-blue/20">
                        <Globe className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-foreground">Global Trigger Active</p>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          This automation will run across all your existing Instagram reels, posts, and any new content you post in the future.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Specific Content Picker */}
                  {hasSelectedReelOption && mediaScope === "specific" && (
                    <div className="space-y-3 animate-in fade-in duration-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-0.5">
                        <p className="text-[11px] text-muted-foreground">
                          Choose one or more videos / posts to automate:
                        </p>
                        <div className="flex items-center gap-2 font-mono-ui">
                          {reels.length > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (selectedReelIds.length === reels.length) {
                                    setSelectedReelIds([])
                                  } else {
                                    setSelectedReelIds(reels.map((r) => r.id))
                                  }
                                }}
                                className="text-[11px] text-accent-yellow-foreground hover:underline font-semibold"
                              >
                                {selectedReelIds.length === reels.length ? "Deselect all" : `Select all (${reels.length})`}
                              </button>
                              {selectedReelIds.length > 0 && (
                                <>
                                  <span className="text-muted-foreground">•</span>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedReelIds([])}
                                    className="text-[11px] text-muted-foreground hover:text-foreground"
                                  >
                                    Clear
                                  </button>
                                </>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {loadingReels ? (
                        <div className="p-8 flex flex-col items-center justify-center gap-3 border border-border rounded-2xl bg-white/[0.01]">
                          <SectionLoader className="py-2" label="Fetching Instagram feed" />
                          <span className="text-xs text-muted-foreground font-mono-ui">Fetching Instagram feed...</span>
                        </div>
                      ) : reels.length === 0 ? (
                        <div className="p-8 text-center border border-dashed border-border rounded-xl">
                          <Film className="w-8 h-8 text-muted-foreground mx-auto mb-2 opacity-50" />
                          <p className="text-xs font-semibold text-foreground">No posts or reels found</p>
                          <p className="text-[11px] text-muted-foreground mt-1">Make sure your Instagram account has published media.</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 sm:grid-cols-3 gap-2 sm:gap-3 max-h-[55vh] sm:max-h-[420px] overflow-y-auto pr-1 pb-1">
                          {reels.map((reel) => {
                            const isSelected = selectedReelIds.includes(reel.id)
                            return (
                              <button
                                key={reel.id}
                                type="button"
                                onClick={() => {
                                  setSelectedReelIds((prev) =>
                                    prev.includes(reel.id)
                                      ? prev.filter((id) => id !== reel.id)
                                      : [...prev, reel.id]
                                  )
                                }}
                                className={`aspect-square rounded-xl border overflow-hidden relative group text-left transition-all duration-200 bg-neutral-900 ${
                                  isSelected
                                    ? "border-accent-yellow ring-2 ring-accent-yellow/40"
                                    : "border-border hover:border-foreground/40"
                                }`}
                              >
                                {reel.image_url ? (
                                  <img
                                    src={reel.image_url}
                                    alt=""
                                    loading="lazy"
                                    className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                                  />
                                ) : (
                                  <div className="w-full h-full bg-neutral-900 flex items-center justify-center">
                                    <Film className="w-6 h-6 text-neutral-500" />
                                  </div>
                                )}

                                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent pointer-events-none" />

                                <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/70 text-[9px] font-mono-ui text-white uppercase tracking-wider border border-white/10">
                                  {reel.media_type === "STORY" ? "IG Story" : reel.media_type === "VIDEO" ? "IG Reel" : reel.media_type === "FB_POST" ? "FB Post" : "IG Post"}
                                </span>

                                <div className="absolute top-2 right-2">
                                  {isSelected ? (
                                    <div className="w-6 h-6 rounded-md bg-accent-yellow text-accent-yellow-foreground flex items-center justify-center shadow-md ring-1 ring-accent-yellow-foreground">
                                      <Check className="w-4 h-4 stroke-[3]" />
                                    </div>
                                  ) : (
                                    <div className="w-6 h-6 rounded-md border border-white/50 bg-black/40 group-hover:border-white transition-colors flex items-center justify-center" />
                                  )}
                                </div>

                                <div className="absolute inset-x-0 bottom-0 px-2 pt-6 pb-2 pointer-events-none">
                                  <p className="text-[10px] text-white line-clamp-1 font-sans drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                                    {reel.caption || "Untitled"}
                                  </p>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Configure keywords only after selection (for Comment triggers) or always for others */}
              {(triggerSource !== "comment" || hasSelectedReelOption) && (
                <div className="space-y-4 pt-3 border-t border-border animate-in fade-in slide-in-from-top-2 duration-300">
                  {triggerSource === "comment" ? (
                    <div className="space-y-2">
                      <FieldLabel>Keywords to match</FieldLabel>
                      <p className="text-[11px] text-muted-foreground">
                        What keyword triggers this DM? <span className="text-accent-yellow-foreground font-semibold">Keep empty to reply to every comment.</span>
                      </p>
                      <TagInput
                        value={triggers}
                        onChange={setTriggers}
                        placeholder="type keyword, press Enter (e.g. guide)"
                      />
                    </div>
                  ) : needsKeywords ? (
                    <div className="space-y-2 bg-muted/40 p-5 rounded-2xl border border-border">
                      <FieldLabel>
                        {triggerSource === "story" && storyTriggerType === "reaction"
                          ? "Only react on these emojis"
                          : "Trigger keywords"}
                      </FieldLabel>
                      <p className="text-[11px] text-muted-foreground mb-3">
                        {triggerSource === "story" && storyTriggerType === "reaction"
                          ? "Leave empty to trigger on any emoji reaction."
                          : "Matches exact phrases or words (case-insensitive)."}
                      </p>
                      <TagInput
                        value={triggers}
                        onChange={setTriggers}
                        placeholder={
                          triggerSource === "story" && storyTriggerType === "reaction" ? "e.g. ❤️, 🔥, 👍" : "type keyword, press Enter (e.g. price)"
                        }
                      />
                    </div>
                  ) : null}

                  {triggerSource === "comment" && triggers.length > 0 && (
                    <ToggleRow
                      icon={<MessageSquare className="w-5 h-5" />}
                      title="Check replies to comments"
                      sub="Normally only primary post comments trigger replies"
                      on={includeReplies}
                      onToggle={() => setIncludeReplies(!includeReplies)}
                    />
                  )}
                </div>
              )}
          </div>
          {/* ===== SECTION 2: RESPONSE ===== */}
          <div className="space-y-6 pt-6 border-t border-border">
              <StepHeader
                number={2}
                title="What should people receive?"
                description="Choose one reply format, then write the message exactly as it should be sent."
              />

              {triggerSource === "comment" && (
                <div className="space-y-2">
                  <FieldLabel>Flow direction</FieldLabel>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {([
                      { key: "both" as const, label: "Reply + DM" },
                      { key: "public_only" as const, label: "Reply only" },
                      { key: "dm_only" as const, label: "DM only" },
                    ]).map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReplyMode(key)}
                        className={`h-11 rounded-xl border text-xs font-bold uppercase tracking-wider transition-all ${
                          replyMode === key ? "border-accent-yellow bg-accent-yellow/10 text-accent-yellow-foreground" : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {triggerSource === "comment" && replyMode !== "dm_only" && (
                <div className="space-y-2 bg-muted/40 p-5 rounded-2xl border border-border">
                  <FieldLabel>Public comments rotation</FieldLabel>
                  <p className="text-[11px] text-muted-foreground mb-3">Add multiple phrases. We rotate them dynamically to look human.</p>
                  <TagInput value={publicReplies} onChange={setPublicReplies} placeholder={'e.g. "Sent you a DM!", "Check your inbox!"'} />
                </div>
              )}

              {replyMode !== "public_only" && (
                <div className="space-y-5 pt-2">
                  <div className="space-y-2">
                    <FieldLabel>Direct Message Format</FieldLabel>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {([
                        { key: "text" as const, icon: <MessageCircle className="w-4.5 h-4.5" />, label: "Text Only" },
                        { key: "card" as const, icon: <Link2 className="w-4.5 h-4.5" />, label: "Card / Link" },
                        { key: "media" as const, icon: <ImageIcon className="w-4.5 h-4.5" />, label: "Rich Media" },
                      ]).map(({ key, icon, label }) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setType(key)}
                          className={`p-3 rounded-xl border text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                            type === key ? "border-accent-yellow bg-accent-yellow/10 text-accent-yellow-foreground" : "border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {icon}
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {type === "text" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <FieldLabel>DM Message Text</FieldLabel>
                        <textarea
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          rows={5}
                          maxLength={linkUrl.trim() ? 640 : 1000}
                          className="w-full bg-muted/30 border border-border rounded-2xl px-4 py-3.5 text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none focus:border-accent-yellow/50 transition-colors"
                          placeholder="Type the message to send in DMs..."
                        />
                        <div className="flex justify-between items-center text-[10px] font-mono-ui">
                          <span className="text-muted-foreground">
                            {linkUrl.trim() ? "⚡ Button Template limit: max 640 chars" : "Standard text limit: max 1000 chars"}
                          </span>
                          <span className={messageText.length > (linkUrl.trim() ? 640 : 1000) ? "text-red-400 font-bold" : "text-muted-foreground"}>
                            {messageText.length}/{linkUrl.trim() ? 640 : 1000}
                          </span>
                        </div>
                      </div>

                      {/* Separate Link & Button Configuration */}
                      <div className="p-4 rounded-2xl bg-muted/20 border border-border space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Link2 className="w-4 h-4 text-accent-yellow" />
                            <FieldLabel>Message Link Button (Optional)</FieldLabel>
                          </div>
                          {linkUrl && (
                            <button
                              type="button"
                              onClick={() => { setLinkUrl(""); setLinkTitle(""); }}
                              className="text-[11px] text-muted-foreground hover:text-red-400 transition-colors"
                            >
                              Clear link
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Attaches a native Instagram CTA button beneath your message instead of pasting raw links in the text.
                        </p>
                        <div className="grid sm:grid-cols-2 gap-3 pt-1">
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-medium text-muted-foreground">Button Label</label>
                            <input
                              type="text"
                              value={linkTitle}
                              onChange={(e) => setLinkTitle(e.target.value.slice(0, 20))}
                              placeholder="e.g. Open Guide, Visit Site"
                              className="w-full bg-muted/30 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-accent-yellow/50 transition-colors"
                            />
                            <div className="flex justify-between text-[10px] text-muted-foreground">
                              <span>Appears on button</span>
                              <span>{linkTitle.length}/20</span>
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-medium text-muted-foreground">Destination URL</label>
                            <input
                              type="url"
                              value={linkUrl}
                              onChange={(e) => setLinkUrl(e.target.value)}
                              placeholder="https://..."
                              className="w-full bg-muted/30 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-accent-yellow/50 transition-colors font-mono"
                            />
                            <p className="text-[10px] text-muted-foreground">Where the button leads</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {type === "card" && (
                    <div className="space-y-4">
                      <div className="space-y-3">
                        <FieldLabel>Card configuration</FieldLabel>
                        <TextField value={cardTitle} onChange={setCardTitle} placeholder="Card main title" />
                        <TextField value={cardSubtitle} onChange={setCardSubtitle} placeholder="Subtitle description (optional)" />
                        <TextField value={cardImage} onChange={setCardImage} placeholder="Cover image URL (optional)" />
                      </div>
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between border-b border-border pb-2">
                          <FieldLabel>Interactive buttons ({buttons.length}/3)</FieldLabel>
                          <button type="button" onClick={addButton} disabled={buttons.length >= 3}
                            className="font-mono-ui text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40 flex items-center gap-1 transition-colors">
                            <Plus className="w-3 h-3" /> Add button
                          </button>
                        </div>
                        {buttons.map((btn) => (
                          <div key={btn.id} className="flex gap-2 items-center bg-white/[0.02] p-3 rounded-2xl border border-border">
                            <input
                              value={btn.title}
                              onChange={(e) => updateButton(btn.id, "title", e.target.value)}
                              className="h-8 text-xs flex-1 bg-transparent border-none px-2 text-foreground placeholder:text-muted-foreground focus:outline-none"
                              placeholder="Button label"
                            />
                            <select
                              value={btn.type}
                              onChange={(e) => updateButton(btn.id, "type", e.target.value)}
                              className="h-8 text-[11px] bg-black border border-border rounded-lg px-2 text-foreground focus:outline-none"
                            >
                              <option value="web_url">Open Link</option>
                              <option value="postback">Trigger Flow</option>
                            </select>
                            <input
                              value={btn.type === "web_url" ? btn.url : btn.payload}
                              onChange={(e) => updateButton(btn.id, btn.type === "web_url" ? "url" : "payload", e.target.value)}
                              className="h-8 text-xs flex-1 bg-transparent border-none px-2 text-foreground placeholder:text-muted-foreground focus:outline-none font-mono"
                              placeholder={btn.type === "web_url" ? "https://link" : "flow_keyword"}
                            />
                            <button type="button" onClick={() => removeButton(btn.id)} className="text-muted-foreground hover:text-red-400 p-1.5 transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {type === "media" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <FieldLabel>Select File Type</FieldLabel>
                        <div className="grid grid-cols-3 gap-2">
                          {(["image", "video", "audio"] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setMediaType(m)}
                              className={`h-10 rounded-xl border text-xs font-bold uppercase transition-all ${
                                mediaType === m ? "border-accent-yellow bg-accent-yellow/10 text-accent-yellow-foreground" : "border-border text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {m === "image" ? "Photo" : m === "video" ? "Video" : "Audio"}
                            </button>
                          ))}
                        </div>
                      </div>
                      <TextField value={mediaUrl} onChange={setMediaUrl} placeholder="Link to public media file (e.g. mp4, jpg)" />
                      <TextField value={messageText} onChange={setMessageText} placeholder="Optional caption message to send after..." />
                    </div>
                  )}

                  {type !== "card" && (
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between border-b border-border pb-2">
                        <FieldLabel>Quick Reply chips ({quickReplies.length}/4)</FieldLabel>
                        <button type="button" onClick={addQuickReply} disabled={quickReplies.length >= 4}
                          className="font-mono-ui text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40 flex items-center gap-1 transition-colors">
                          <Plus className="w-3 h-3" /> Add chip
                        </button>
                      </div>
                      {quickReplies.length > 0 && (
                        <div className="space-y-2">
                          {quickReplies.map((q) => (
                            <div key={q.id} className="flex gap-2 items-center">
                              <input
                                value={q.title}
                                onChange={(e) => updateQuickReply(q.id, e.target.value)}
                                maxLength={20}
                                className="h-10 text-xs flex-1 bg-muted/30 border border-border rounded-xl px-4 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-accent-yellow/50"
                                placeholder='e.g. "Send Details!"'
                              />
                              <button type="button" onClick={() => removeQuickReply(q.id)} className="text-muted-foreground hover:text-red-400 p-1.5 transition-colors">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
          </div>

          {/* ===== SECTION 3: SETTINGS ===== */}
          <div className="space-y-6 pt-6 border-t border-border">
              <StepHeader
                number={3}
                title="Review and publish"
                description="Give the workflow a clear internal name and confirm optional delivery rules."
              />

              <div className="space-y-2">
                <FieldLabel>Workflow name</FieldLabel>
                <TextField value={name} onChange={setName} placeholder='e.g. "Send the free guide"' />
              </div>

              <div className="space-y-4">
                <FieldLabel>Delivery options</FieldLabel>
                <ToggleRow icon={<Lock className="w-5 h-5" />} title="Follow gate required" sub="Only followers get the payload. Non-followers get follow prompt first." on={checkFollow} onToggle={() => setCheckFollow(!checkFollow)} />
                {checkFollow && (
                  <div className="ml-2 sm:ml-12 space-y-3 rounded-xl border border-border/70 bg-card/60 p-3.5">
                    {triggerSource === "comment" && (
                      <div className="space-y-3 pb-3 border-b border-border/50">
                        <div>
                          <p className="text-xs font-semibold text-foreground">Comment Opt-In (&quot;Send me the guide&quot;)</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Initial message and button sent privately to commenters to prompt them to claim the content.
                          </p>
                        </div>
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-foreground">Custom opt-in message <span className="text-muted-foreground font-normal">(optional)</span></span>
                          <textarea
                            value={optInMessage}
                            onChange={(e) => setOptInMessage(e.target.value)}
                            placeholder="Leave blank to use default opt-in message from Preferences..."
                            rows={2}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-foreground">Button label <span className="text-muted-foreground font-normal">(optional, max 20 chars)</span></span>
                          <input
                            type="text"
                            maxLength={20}
                            value={optInButton}
                            onChange={(e) => setOptInButton(e.target.value)}
                            placeholder='e.g. "Send me the guide"'
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </label>
                      </div>
                    )}
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-foreground">Follower gate message <span className="text-muted-foreground font-normal">(supports {"{keyword}"} and {"{username}"})</span></span>
                      <textarea
                        value={followGateMessage}
                        onChange={(e) => setFollowGateMessage(e.target.value)}
                        placeholder={DEFAULT_FOLLOW_GATE_MESSAGE}
                        rows={2}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </label>
                    <p className="text-[11px] text-muted-foreground">
                      Sent with a &quot;Following&quot; verification button before unlocking content.
                    </p>
                  </div>
                )}
                <ToggleRow icon={<Eye className="w-5 h-5" />} title="Mimic active typing status" sub="Displays typing bubble indicators to look completely organic." on={typingIndicator} onToggle={() => setTypingIndicator(!typingIndicator)} />
                
                <div className="flex items-center justify-between p-4 rounded-2xl border border-border bg-white/[0.01]">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center border border-border">
                      <Timer className="w-4.5 h-4.5 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">Randomized delivery delay</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Waits before sending to simulate real human delays.</p>
                    </div>
                  </div>
                  <select
                    value={delaySeconds}
                    onChange={(e) => setDelaySeconds(Number(e.target.value))}
                    className="bg-black border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none hover:border-border transition-all cursor-pointer"
                  >
                    <option value={0}>Send Immediately</option>
                    <option value={3}>3s delay</option>
                    <option value={5}>5s delay</option>
                    <option value={10}>10s delay</option>
                    <option value={30}>30s delay</option>
                  </select>
                </div>
                {/* Per-Reel AI Follow-Up Playbook */}
                <div className="rounded-2xl border border-border bg-white/[0.01] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-foreground">AI Follow-Up Playbook</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Optional 2–4 beat Gemini arc when they reply to this automation&apos;s DM.</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={aiPlaybook.enabled}
                      onChange={(e) => setAiPlaybook((p) => ({ ...p, enabled: e.target.checked }))}
                      className="h-4 w-4 rounded border-border"
                    />
                  </div>
                  {triggerSource === "comment" && (
                    <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowDmTrigger}
                        onChange={(e) => setAllowDmTrigger(e.target.checked)}
                        className="rounded border-border"
                      />
                      <span>Also trigger if someone DMs this keyword directly</span>
                    </label>
                  )}
                  {aiPlaybook.enabled && (
                    <div className="space-y-3 pt-2 border-t border-border">
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Playbook Preset</label>
                        <select
                          value={aiPlaybook.preset}
                          onChange={(e) => {
                            const preset = e.target.value as PlaybookPreset
                            if (preset === "custom") {
                              setAiPlaybook((p) => ({ ...p, preset }))
                            } else {
                              const def = PLAYBOOK_PRESETS[preset]
                              setAiPlaybook((p) => ({
                                ...p,
                                preset,
                                goal: def.goal,
                                beats: def.beats,
                                completionUrl: def.completionUrl,
                                escalateWhen: def.escalateWhen,
                              }))
                            }
                          }}
                          className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground"
                        >
                          <option value="bottleneck_to_call">Open Up → 15m Diagnostic Call</option>
                          <option value="tool_validation">Tool / Idea Validation</option>
                          <option value="niche_resource">Niche-Tailored Prompt / Guide</option>
                          <option value="custom">Custom Beats</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Goal</label>
                        <input
                          type="text"
                          value={aiPlaybook.goal}
                          onChange={(e) => setAiPlaybook((p) => ({ ...p, goal: e.target.value }))}
                          className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Beats (1 per line)</label>
                        <textarea
                          rows={3}
                          value={aiPlaybook.beats.join("\n")}
                          onChange={(e) => setAiPlaybook((p) => ({ ...p, beats: e.target.value.split("\n") }))}
                          className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground resize-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Target Completion URL (auto-tracked with ?ref=)</label>
                        <input
                          type="text"
                          value={aiPlaybook.completionUrl || ""}
                          onChange={(e) => setAiPlaybook((p) => ({ ...p, completionUrl: e.target.value }))}
                          placeholder="https://yourdomain.com/#diagnostic"
                          className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

              </div>

              {/* Plain-text Summary Panel */}
              <div className="rounded-2xl border border-accent-yellow/15 bg-accent-yellow/[0.03] p-5 space-y-2">
                              <div className="flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-accent-yellow-foreground" />
                                <span className="text-xs font-mono-ui uppercase tracking-widest text-accent-yellow-foreground font-bold">Rule Logic Summary</span>
                              </div>
                              <p className="text-xs text-muted-foreground leading-relaxed">
                                When <span className="text-foreground font-semibold underline decoration-accent-yellow/40 decoration-2">{summary.who}</span>, we will <span className="text-accent-yellow-foreground font-semibold">{summary.what}</span>.
                              </p>
              </div>
          </div>
          {/* ── Single-Page Footer Action ── */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
            {validationHint ? (
              <p className="text-xs text-muted-foreground">{validationHint}</p>
            ) : (
              <span className="text-xs text-muted-foreground">Ready to publish</span>
            )}
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSave || saving}
              className="flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-primary text-primary-foreground text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ml-auto"
            >
              {saving ? <Spinner size="sm" /> : <Zap className="w-4 h-4 stroke-[2.5]" />}
              {saving ? "Saving..." : isEditing ? "Save workflow" : "Publish workflow"}
            </button>
          </div>
        </div>

        {/* ── RIGHT: Live iPhone Preview ── */}
        <div className="hidden lg:block sticky top-6">
          <RulePreviewPhone
            tab={previewTab}
            onTabChange={setPreviewTab}
            triggerSource={triggerSource}
            username={sessionUsername || "copiumbuilder"}
            avatarUrl={profilePic}
            postThumb={selectedPost?.thumbnail_url || selectedPost?.media_url || null}
            caption={selectedPost?.caption}
            sampleKeyword={triggers[0] || "tracking"}
            replyMode={replyMode}
            publicReplyMessage={publicReplies[0] || "just sent. check your inbox"}
            checkFollow={checkFollow}
            followGateMessage={followGateMessage}
            responseType={type}
            messageText={messageText}
            linkUrl={linkUrl}
            linkTitle={linkTitle}
            cardTitle={cardTitle}
            cardSubtitle={cardSubtitle}
            cardImage={cardImage}
            buttons={buttons}
            quickReplies={quickReplies}
            mediaUrl={mediaUrl}
            mediaType={mediaType}
          />
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   Helper renders & string parsers
   ============================================================ */

function incomingMsg(triggerSource: string, triggers: string[]): string {
  const primaryKw = triggers.length > 0 ? triggers[0] : null
  if (triggerSource === "comment") {
    return primaryKw ? `Commented "${primaryKw}"` : "Commented on post"
  }
  if (triggerSource === "story") {
    return "Interacted with your Story"
  }
  return primaryKw ? `DMed keyword "${primaryKw}"` : "Sent you a message"
}

function hasDMContent(type: string, messageText: string, cardTitle: string, mediaUrl: string): boolean {
  if (type === "text" && messageText.trim().length > 0) return true
  if (type === "card" && cardTitle.trim().length > 0) return true
  if (type === "media" && mediaUrl.trim().length > 0) return true
  return false
}

function StepHeader({ number, title, description }: { number: number; title: string; description: string }) {
  return (
    <div className="border-b border-border pb-4">
      <div className="flex items-center gap-2 mb-1.5">
        <div className="px-2 py-0.5 rounded-md bg-secondary text-[10px] font-medium text-muted-foreground">
          Step {number}
        </div>
      </div>
      <h3 className="text-xl font-semibold text-foreground tracking-tight">{title}</h3>
      <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{description}</p>
    </div>
  )
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium text-foreground mb-2">{children}</p>
}

function TextField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full h-11 bg-card border border-border rounded-lg px-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all"
    />
  )
}

function ToggleRow({
  icon, title, sub, on, onToggle,
}: {
  icon: React.ReactNode
  title: string
  sub: string
  on: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`w-full p-4 rounded-xl border text-left flex items-center gap-3.5 transition-colors bg-card ${
        on ? "border-foreground bg-accent" : "border-border hover:border-foreground"
      }`}
    >
      <span className={on ? "text-foreground" : "text-muted-foreground"}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="block text-xs text-muted-foreground mt-0.5 leading-relaxed">{sub}</span>
      </span>
      <span className={`w-10 h-5.5 rounded-full relative transition-colors shrink-0 ${on ? "bg-primary" : "bg-muted"}`}>
        <span className={`absolute top-0.5 w-4.5 h-4.5 rounded-full bg-card transition-all ${on ? "left-[20px]" : "left-0.5"}`} />
      </span>
    </button>
  )
}
