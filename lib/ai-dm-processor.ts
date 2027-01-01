import { getSupabaseAdmin } from "./supabase-admin"
import { generateStructuredAIReply, type ActiveRuleSummary, type AiHistoryTurn } from "./ai-reply"
import { computeEffectiveTalkativeness, formatBusinessProfile, getPacificDateString, normalizePlaybook } from "./ai-playbooks"
import { appendRefParam, createTrackedLink, injectTrackedLinks } from "./link-tracking"
import { sendCardDM, sendSenderAction, sendTextDM } from "./instagram-api"
import { updateRollingLeadSummary } from "./ai-lead-summary"
import { retrieveVoiceExamples } from "./ai-voice-pool"
import { normalizeMessageId } from "./message-id"
import { decryptApiKey } from "./secret-crypto"
import { updateAgentTrace, type AgentTraceStep } from "./ai-trace"
import { sendPushToUser } from "./push-notifications"
import type { DelayedAiDmPayload } from "./qstash"

function nextMidnightPacificIso(): string {
  const todayPt = getPacificDateString()
  // Midnight PT is 08:00 UTC (PST) or 07:00 UTC (PDT); adding 24h from today's 08:00 UTC safely covers reset
  const approx = new Date(`${todayPt}T08:00:00Z`).getTime() + 24 * 60 * 60 * 1000
  return new Date(approx).toISOString()
}

function mergeBurstTurns(rows: Array<{ sender_type: string | null; content: string }>): AiHistoryTurn[] {
  const turns: AiHistoryTurn[] = []
  for (const r of rows) {
    const text = (r.content || "").trim()
    if (!text) continue
    const role: "user" | "assistant" = r.sender_type === "contact" ? "user" : "assistant"
    const prev = turns[turns.length - 1]
    if (prev && prev.role === role) {
      prev.content = `${prev.content}\n${text}`
    } else {
      turns.push({ role, content: text })
    }
  }
  return turns
}

async function wrapUntrackedLinks(
  reply: string,
  ctx: { userId: number; automationId?: string | null; recipientId: string; recipientUsername?: string | null; platform: "ig" | "fb"; accessToken: string },
): Promise<string> {
  const urlRe = /https?:\/\/[^\s)]+/g
  const matches = reply.match(urlRe)
  if (!matches?.length) return reply

  let out = reply
  for (const rawUrl of [...new Set(matches)]) {
    if (rawUrl.includes("ref=")) continue
    const tracked = await createTrackedLink(rawUrl, {
      userId: ctx.userId,
      automationId: ctx.automationId || null,
      recipientId: ctx.recipientId,
      recipientUsername: ctx.recipientUsername || null,
      triggerSource: "ai_reply",
      platform: ctx.platform,
      accessToken: ctx.accessToken,
    })
    out = out.split(rawUrl).join(tracked)
  }
  return out
}

export async function processDelayedAiDm(payload: DelayedAiDmPayload): Promise<{ status: string; detail?: string }> {
  const supabase = getSupabaseAdmin()

  const [{ data: conv }, { data: user }] = await Promise.all([
    supabase
      .from("conversations")
      .select("id, recipient_id, recipient_username, platform, active_automation_id, ai_playbook_status, ai_paused_until, ai_last_trigger_mid, ai_lead_summary, ai_diagnostic_data")
      .eq("id", payload.conversationId)
      .maybeSingle(),
    supabase
      .from("users")
      .select("id, username, access_token, business_account_id, groq_api_key, ai_model, ai_decision_model, ai_fallback_model, ai_shadow_model, ai_summary_model, ai_tone_gate_model, ai_embedding_model, ai_context, ai_mode, ai_voice_notes, ai_cold_dm_enabled, ai_talkativeness, ai_auto_throttle, ai_daily_token_budget, ai_daily_request_budget, ai_tokens_used_today, ai_requests_used_today, ai_quota_exhausted_until, ai_tokens_reset_date, ai_business_whatsapp, ai_business_email, ai_diagnostic_url, groq_auto_reply_enabled")
      .eq("id", payload.userId)
      .maybeSingle(),
  ])

  if (!conv || !user) return { status: "aborted", detail: "missing_conv_or_user" }

  const effectiveMode = user.ai_mode && user.ai_mode !== "off"
    ? user.ai_mode
    : user.groq_auto_reply_enabled
      ? "live"
      : "off"
  if (effectiveMode === "off") return { status: "aborted", detail: "ai_off" }

  // Guard 1: Burst coalescing — abort if a newer DM arrived during the 15-25s wait
  if (conv.ai_last_trigger_mid && conv.ai_last_trigger_mid !== payload.triggerMid) {
    return { status: "aborted", detail: "superseded_by_newer_dm" }
  }

  // Guard 2: Human takeover / escalation pause
  if (conv.ai_playbook_status === "escalated") return { status: "aborted", detail: "already_escalated" }
  if (conv.ai_paused_until && new Date(conv.ai_paused_until).getTime() > Date.now()) {
    return { status: "aborted", detail: "human_paused" }
  }

  // Guard 3: Gemini daily quota / talkativeness check
  const quota = computeEffectiveTalkativeness({
    manualLevel: user.ai_talkativeness ?? 2,
    autoThrottle: user.ai_auto_throttle ?? true,
    tokensUsedToday: user.ai_tokens_used_today ?? 0,
    requestsUsedToday: user.ai_requests_used_today ?? 0,
    dailyTokenBudget: user.ai_daily_token_budget ?? 250000,
    dailyRequestBudget: user.ai_daily_request_budget ?? 500,
    resetDate: user.ai_tokens_reset_date,
    quotaExhaustedUntil: user.ai_quota_exhausted_until,
  })
  if (quota.effectiveLevel === 0) return { status: "aborted", detail: quota.throttledReason || "quota_exhausted" }

  // Guard 4: Atomically claim ai_last_trigger_mid so duplicate jobs or QStash retries
  // for the same triggerMid can never send a second reply.
  const { data: claimed, error: claimErr } = await supabase
    .from("conversations")
    .update({ ai_last_trigger_mid: null })
    .eq("id", conv.id)
    .eq("ai_last_trigger_mid", payload.triggerMid)
    .select("id")
  if (claimErr || !claimed || claimed.length === 0) {
    return { status: "aborted", detail: "already_claimed_or_superseded" }
  }

  const historyLimit = quota.effectiveLevel === 1 ? 4 : 6
  const [{ data: recentMsgs }, { data: priorHuman }, { data: lastLink }, { data: activeRules }] = await Promise.all([
    supabase
      .from("messages")
      .select("sender_type, content, created_at")
      .eq("conversation_id", conv.id)
      .order("created_at", { ascending: false })
      .limit(historyLimit),
    supabase
      .from("messages")
      .select("id")
      .eq("conversation_id", conv.id)
      .eq("sender_type", "user")
      .limit(1),
    supabase
      .from("dm_link_executions")
      .select("id, target_url")
      .eq("user_id", user.id)
      .eq("recipient_id", conv.recipient_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("automations")
      .select("id, name, trigger_value, trigger_source, trigger_type, response_content, follow_up_steps, allow_dm_trigger")
      .eq("user_id", user.id)
      .eq("is_active", true),
  ])

  const chronological = (recentMsgs || []).slice().reverse()
  const latest = chronological[chronological.length - 1]
  if (!latest || latest.sender_type !== "contact") {
    return { status: "aborted", detail: "human_replied_last" }
  }

  const activeRule = conv.active_automation_id
    ? (activeRules || []).find((r: any) => r.id === conv.active_automation_id)
    : null
  const activePlaybook = activeRule ? normalizePlaybook(activeRule.follow_up_steps) : null
  const lastSentTrackedUrl = lastLink?.id && lastLink?.target_url
    ? appendRefParam(lastLink.target_url, lastLink.id)
    : null

  const availableRules: ActiveRuleSummary[] = (activeRules || [])
    .filter((r: any) => r.trigger_type === "keyword" && r.trigger_value && r.trigger_value !== "ALL" && r.allow_dm_trigger !== false)
    .slice(0, 15)
    .map((r: any) => ({ id: r.id, name: r.name, trigger_value: r.trigger_value }))

  const isFirstNonTriggerTurn =
    (!priorHuman || priorHuman.length === 0) &&
    (conv.ai_playbook_status === "idle" || !conv.ai_playbook_status) &&
    !activePlaybook

  const activeTextModel =
    effectiveMode === "shadow" && user.ai_shadow_model?.trim()
      ? user.ai_shadow_model.trim()
      : user.ai_model

  const mergedTurns = mergeBurstTurns(chronological)
  const decryptedKey = decryptApiKey(user.groq_api_key)

  await updateAgentTrace({
    supabase,
    traceId: payload.traceId,
    model: activeTextModel,
    replaceStep: {
      id: "delay_queue",
      label: "Human Delay Queue",
      status: "done",
      detail: `Completed (${effectiveMode} · ${payload.intent || "business_reply"})`,
      ts: new Date().toISOString(),
    },
    appendSteps: [
      {
        id: "voice_pool",
        label: "Voice Pool Retrieval",
        status: payload.skipVoicePool ? "skipped" : "running",
        detail: payload.skipVoicePool ? "Skipped for AI identity question" : "Matching similar past replies...",
        ts: new Date().toISOString(),
      },
    ],
  })

  const voiceExamples =
    user.ai_embedding_model?.trim() && !payload.skipVoicePool
      ? await retrieveVoiceExamples(supabase, {
          userId: user.id,
          apiKey: decryptedKey,
          embeddingModel: user.ai_embedding_model,
          queryText: latest.content,
          limit: 3,
        })
      : []

  await updateAgentTrace({
    supabase,
    traceId: payload.traceId,
    replaceStep: {
      id: "voice_pool",
      label: "Voice Pool Retrieval",
      status: payload.skipVoicePool ? "skipped" : "done",
      detail: payload.skipVoicePool
        ? "Skipped for AI identity question"
        : `${voiceExamples.length} example${voiceExamples.length === 1 ? "" : "s"} matched`,
      meta: voiceExamples.length
        ? {
            model: user.ai_embedding_model,
            examples: voiceExamples.map((e) => ({ customer: e.customer_message, owner: e.owner_reply })),
          }
        : undefined,
      ts: new Date().toISOString(),
    },
    appendSteps: [
      {
        id: "drafting",
        label: "Drafting Reply",
        status: "running",
        detail: `Generating with ${activeTextModel}...`,
        ts: new Date().toISOString(),
      },
    ],
  })

  if (effectiveMode === "live") {
    void sendSenderAction(user.access_token, conv.recipient_id, "typing_on", payload.platform)
  }

  const aiResult = await generateStructuredAIReply({
    apiKey: decryptedKey,
    model: activeTextModel,
    decisionModel: user.ai_decision_model,
    fallbackModel: user.ai_fallback_model,
    toneGateModel: user.ai_tone_gate_model,
    ownerName: user.username,
    businessWhatsapp: user.ai_business_whatsapp,
    businessEmail: user.ai_business_email,
    diagnosticUrl: user.ai_diagnostic_url,
    businessProfileRaw: formatBusinessProfile(user.ai_context),
    voiceNotes: user.ai_voice_notes,
    leadSummary: conv.ai_lead_summary,
    diagnosticData: conv.ai_diagnostic_data,
    intent: payload.intent,
    needsRuleLookup: payload.needsRuleLookup,
    needsContactOrLink: payload.needsContactOrLink,
    diagnosticAlreadySent: payload.diagnosticAlreadySent,
    skipVoicePool: payload.skipVoicePool,
    supabase,
    userId: user.id,
    voiceExamples,
    history: mergedTurns,
    talkativenessLevel: quota.effectiveLevel as 1 | 2 | 3,
    activePlaybook,
    activePlaybookName: activeRule?.name,
    playbookStatus: conv.ai_playbook_status || "idle",
    isFirstNonTriggerTurn,
    coldDmEnabled: user.ai_cold_dm_enabled ?? true,
    lastSentTrackedUrl,
    availableRules,
  })

  if (!aiResult) {
    await Promise.all([
      supabase.from("webhook_events").insert({
        event_type: "ai_reply_failed",
        user_id: user.id,
        data: { conversationId: conv.id, recipientId: conv.recipient_id, reason: "gemini_null" },
      }),
      updateAgentTrace({
        supabase,
        traceId: payload.traceId,
        status: "failed",
        replaceStep: {
          id: "drafting",
          label: "Drafting Reply",
          status: "failed",
          detail: "Gemini returned null",
          ts: new Date().toISOString(),
        },
      }),
    ])
    return { status: "failed", detail: "gemini_null" }
  }

  const traceUpdates: AgentTraceStep[] = [
    {
      id: "drafting",
      label: "Drafting Reply",
      status: "done",
      detail: `${aiResult.action} (${aiResult.lang}) · ${aiResult.tokensUsed} tokens`,
      meta: {
        model: activeTextModel,
        action: aiResult.action,
        lang: aiResult.lang,
        reason: aiResult.reason,
        draft: aiResult.traceMeta?.initialDraft || aiResult.reply || null,
        tokensUsed: aiResult.tokensUsed,
      },
      ts: new Date().toISOString(),
    },
  ]

  if (aiResult.traceMeta) {
    const tm = aiResult.traceMeta
    traceUpdates.push({
      id: "decision_1",
      label: "Decision 1 Pre-Send Gate",
      status: tm.gate1Passed ? "done" : "failed",
      detail: tm.gate1Passed
        ? "Passed all checks (identity, scope, tone)"
        : `Failed (${(tm.gate1FailedChecks || []).join(", ")}) -> Escalated`,
      meta: {
        model: user.ai_tone_gate_model || null,
        draft1: tm.initialDraft,
        draft2: tm.rewrittenDraft,
        gate1FailedChecks: tm.gate1FailedChecks,
        gate2FailedChecks: tm.gate2FailedChecks,
        gateTokens: tm.gateTokens,
      },
      ts: new Date().toISOString(),
    })
  }

  await updateAgentTrace({
    supabase,
    traceId: payload.traceId,
    appendSteps: traceUpdates,
    addTokens: aiResult.tokensUsed,
  })

  if (aiResult.rateLimited === "daily") {
    await Promise.all([
      supabase
        .from("users")
        .update({ ai_quota_exhausted_until: nextMidnightPacificIso() })
        .eq("id", user.id),
      supabase.from("webhook_events").insert({
        event_type: "ai_quota_exhausted",
        user_id: user.id,
        data: { conversationId: conv.id, recipientId: conv.recipient_id, reason: aiResult.reason },
      }),
      sendPushToUser(user.id, {
        title: "Daily AI Quota Exhausted",
        body: aiResult.reason || "Gemini daily limit reached; AI replies paused until reset.",
        href: "/dashboard/ai-assistant",
        tag: `quota-exhausted-${user.id}`,
        kind: "quota",
      }),
      updateAgentTrace({
        supabase,
        traceId: payload.traceId,
        status: "failed",
        appendSteps: [{ id: "delivery", label: "Rate Limited (Daily)", status: "failed", detail: aiResult.reason, ts: new Date().toISOString() }],
      }),
    ])
    return { status: "aborted", detail: "gemini_daily_429" }
  }
  if (aiResult.rateLimited === "minute") {
    await updateAgentTrace({
      supabase,
      traceId: payload.traceId,
      status: "failed",
      appendSteps: [{ id: "delivery", label: "Rate Limited (Minute)", status: "failed", detail: aiResult.reason, ts: new Date().toISOString() }],
    })
    return { status: "rate_limited", detail: "gemini_minute_429" }
  }

  if (aiResult.tokensUsed > 0) {
    await supabase.rpc("record_gemini_usage", {
      p_user_id: user.id,
      p_tokens: aiResult.tokensUsed,
    })
  }

  if (aiResult.action === "ignore") {
    await updateAgentTrace({
      supabase,
      traceId: payload.traceId,
      status: "ignored",
      appendSteps: [
        {
          id: "delivery",
          label: "Outcome",
          status: "skipped",
          detail: aiResult.reason || "Ignored",
          ts: new Date().toISOString(),
        },
      ],
    })
    return { status: "ignored", detail: aiResult.reason }
  }

  if (aiResult.action === "escalate") {
    if (effectiveMode === "live") {
      void sendSenderAction(user.access_token, conv.recipient_id, "typing_off", payload.platform)
    }
    await Promise.all([
      supabase
        .from("conversations")
        .update({
          ai_playbook_status: "escalated",
          ai_escalation_reason: aiResult.reason || "Needs your attention",
          ...(aiResult.reply ? { ai_draft_reply: aiResult.reply } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", conv.id),
      supabase.from("webhook_events").insert({
        event_type: "ai_escalated",
        user_id: user.id,
        data: { conversationId: conv.id, recipient: conv.recipient_username, reason: aiResult.reason, tokensUsed: aiResult.tokensUsed },
      }),
      updateAgentTrace({
        supabase,
        traceId: payload.traceId,
        status: "escalated",
        appendSteps: [
          {
            id: "delivery",
            label: "Escalated to Owner",
            status: "done",
            detail: aiResult.reason || "Needs your attention",
            ts: new Date().toISOString(),
          },
        ],
      }),
    ])
    return { status: "escalated", detail: aiResult.reason }
  }

  if (aiResult.action === "trigger_automation" && aiResult.matched_automation_id) {
    const matched = (activeRules || []).find((r: any) => r.id === aiResult.matched_automation_id)
    if (matched) {
      if (effectiveMode === "shadow") {
        await supabase
          .from("conversations")
          .update({
            ai_draft_reply: `[Trigger rule: ${matched.name}] ${matched.response_content?.message || ""}`.trim(),
            active_automation_id: matched.id,
            updated_at: new Date().toISOString(),
          })
          .eq("id", conv.id)
        return { status: "shadow_draft", detail: `trigger:${matched.name}` }
      }

      await sendSenderAction(user.access_token, conv.recipient_id, "mark_seen", payload.platform)
      const tracked = await injectTrackedLinks(matched.response_content || {}, {
        userId: user.id,
        automationId: matched.id,
        recipientId: conv.recipient_id,
        recipientUsername: conv.recipient_username,
        triggerSource: "ai_trigger",
        platform: payload.platform,
        accessToken: user.access_token,
      })
      if (tracked.card) {
        await sendCardDM(user.access_token, { id: conv.recipient_id }, tracked.card, payload.platform)
      } else if (tracked.message) {
        const textWithLink = tracked.link_url ? `${tracked.message}\n\n${tracked.link_url}` : tracked.message
        await sendTextDM(user.access_token, { id: conv.recipient_id }, textWithLink, undefined, payload.platform)
      }
      const matchedPlaybook = normalizePlaybook(matched.follow_up_steps)
      await Promise.all([
        supabase
          .from("conversations")
          .update({
            active_automation_id: matched.id,
            ai_playbook_status: matchedPlaybook?.enabled ? "active" : "idle",
            updated_at: new Date().toISOString(),
          })
          .eq("id", conv.id),
        updateAgentTrace({
          supabase,
          traceId: payload.traceId,
          status: "completed",
          appendSteps: [
            {
              id: "delivery",
              label: "Triggered Rule",
              status: "done",
              detail: matched.name,
              ts: new Date().toISOString(),
            },
          ],
        }),
      ])
      return { status: "triggered_automation", detail: matched.name }
    }
  }

  if (aiResult.action !== "reply" || !aiResult.reply) {
    await updateAgentTrace({
      supabase,
      traceId: payload.traceId,
      status: "failed",
      appendSteps: [
        {
          id: "delivery",
          label: "Aborted",
          status: "failed",
          detail: "Model returned empty reply text",
          ts: new Date().toISOString(),
        },
      ],
    })
    return { status: "ignored", detail: "empty_reply" }
  }

  const rawDiagUrl = user.ai_diagnostic_url?.trim() || ""
  const diagUrlBase = rawDiagUrl.replace(/\/+$/, "")
  const containsDiagUrl = Boolean(
    diagUrlBase &&
      (aiResult.reply.includes(rawDiagUrl) || aiResult.reply.includes(diagUrlBase)),
  )

  let textBody = aiResult.reply
  let trackedDiagUrl: string | null = null
  if (containsDiagUrl && rawDiagUrl) {
    const escaped = diagUrlBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    textBody = aiResult.reply
      .replace(new RegExp(`${escaped}\\/?`, "g"), "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()

    trackedDiagUrl = await createTrackedLink(rawDiagUrl, {
      userId: user.id,
      automationId: conv.active_automation_id,
      recipientId: conv.recipient_id,
      recipientUsername: conv.recipient_username,
      triggerSource: "ai_diagnostic_card",
      platform: payload.platform,
      accessToken: user.access_token,
    })
  }

  const finalReply = textBody
    ? await wrapUntrackedLinks(textBody, {
        userId: user.id,
        automationId: conv.active_automation_id,
        recipientId: conv.recipient_id,
        recipientUsername: conv.recipient_username,
        platform: payload.platform,
        accessToken: user.access_token,
      })
    : ""

  if (effectiveMode === "shadow") {
    const shadowText = trackedDiagUrl ? [finalReply, trackedDiagUrl].filter(Boolean).join("\n\n") : finalReply
    await Promise.all([
      supabase
        .from("conversations")
        .update({
          ai_draft_reply: shadowText,
          updated_at: new Date().toISOString(),
        })
        .eq("id", conv.id),
      supabase.from("webhook_events").insert({
        event_type: "ai_shadow_draft",
        user_id: user.id,
        data: { conversationId: conv.id, recipient: conv.recipient_username, lang: aiResult.lang, tokensUsed: aiResult.tokensUsed, reason: aiResult.reason },
      }),
      updateAgentTrace({
        supabase,
        traceId: payload.traceId,
        status: "completed",
        appendSteps: [
          {
            id: "delivery",
            label: "Shadow Draft Saved",
            status: "done",
            detail: trackedDiagUrl ? "Draft + diagnostic link saved" : "Draft saved to composer",
            ts: new Date().toISOString(),
          },
        ],
      }),
    ])
    return { status: "shadow_draft", detail: aiResult.reason }
  }

  await sendSenderAction(user.access_token, conv.recipient_id, "mark_seen", payload.platform)

  let sendResult: { ok: boolean; id?: string } = { ok: false }
  if (finalReply) {
    sendResult = await sendTextDM(user.access_token, { id: conv.recipient_id }, finalReply, undefined, payload.platform)
    if (!sendResult?.ok && !trackedDiagUrl) {
      await updateAgentTrace({
        supabase,
        traceId: payload.traceId,
        status: "failed",
        appendSteps: [{ id: "delivery", label: "Delivery", status: "failed", detail: "Meta sendTextDM failed", ts: new Date().toISOString() }],
      })
      return { status: "send_failed", detail: "meta_send_error" }
    }
  }

  let cardResult: { ok: boolean; id?: string } | null = null
  let diagCardPayload: { title: string; subtitle: string; buttons: Array<{ type: "web_url"; title: string; url: string }> } | null = null
  if (trackedDiagUrl) {
    diagCardPayload = {
      title: "Free Business Diagnostic",
      subtitle: "2-min breakdown so we can map your workflow automation",
      buttons: [{ type: "web_url", title: "Open Diagnostic", url: trackedDiagUrl }],
    }
    cardResult = await sendCardDM(user.access_token, { id: conv.recipient_id }, diagCardPayload, payload.platform)
    if (!cardResult?.ok) {
      // Graceful fallback to plain tracked link if Meta rejects card template
      const fbRes = await sendTextDM(user.access_token, { id: conv.recipient_id }, trackedDiagUrl, undefined, payload.platform)
      if (!fbRes?.ok && !sendResult.ok) {
        await updateAgentTrace({
          supabase,
          traceId: payload.traceId,
          status: "failed",
          appendSteps: [{ id: "delivery", label: "Delivery", status: "failed", detail: "Meta card & text fallback failed", ts: new Date().toISOString() }],
        })
        return { status: "send_failed", detail: "meta_send_error" }
      }
      cardResult = null
      sendResult = fbRes
    }
  }

  const nowIso = new Date().toISOString()
  const cardNowIso = new Date(Date.now() + 50).toISOString()
  const messageRows: Array<Record<string, any>> = []
  if (finalReply && sendResult?.ok) {
    messageRows.push({
      id: sendResult.id ? normalizeMessageId(sendResult.id) : `mid_ai_${Date.now()}_${Math.random()}`,
      conversation_id: conv.id,
      user_id: user.id,
      sender_id: String(user.business_account_id || user.id),
      sender_username: user.username,
      content: finalReply,
      platform: conv.platform,
      sender_type: "bot",
      is_from_instagram: payload.platform === "ig",
      created_at: nowIso,
    })
  }
  if (cardResult?.ok && diagCardPayload) {
    messageRows.push({
      id: cardResult.id ? normalizeMessageId(cardResult.id) : `mid_ai_card_${Date.now()}_${Math.random()}`,
      conversation_id: conv.id,
      user_id: user.id,
      sender_id: String(user.business_account_id || user.id),
      sender_username: user.username,
      content: "[Diagnostic Card]",
      attachments: [{ type: "template", payload: diagCardPayload }],
      platform: conv.platform,
      sender_type: "bot",
      is_from_instagram: payload.platform === "ig",
      created_at: cardNowIso,
    })
  }

  const latestSnippet = (cardResult?.ok ? "Free Business Diagnostic (Card)" : finalReply || trackedDiagUrl || "").slice(0, 150)

  await Promise.all([
    messageRows.length
      ? supabase.from("messages").upsert(messageRows, { onConflict: "id", ignoreDuplicates: true })
      : Promise.resolve(),
    supabase
      .from("conversations")
      .update({
        last_message_snippet: latestSnippet,
        last_message_at: cardResult?.ok ? cardNowIso : nowIso,
        ai_draft_reply: null,
        ai_playbook_status: aiResult.playbook_state === "completed" ? "completed" : "active",
        updated_at: nowIso,
      })
      .eq("id", conv.id),
    supabase.from("webhook_events").insert({
      event_type: "ai_reply_sent",
      user_id: user.id,
      data: {
        conversationId: conv.id,
        recipient: conv.recipient_username,
        lang: aiResult.lang,
        tokensUsed: aiResult.tokensUsed,
        reason: aiResult.reason,
        messageId: sendResult.id || cardResult?.id || null,
        sentDiagnosticCard: Boolean(cardResult?.ok),
      },
    }),
    updateAgentTrace({
      supabase,
      traceId: payload.traceId,
      status: "completed",
      appendSteps: [
        {
          id: "delivery",
          label: cardResult?.ok ? "Delivered Text + Diagnostic Card" : "Delivered DM",
          status: "done",
          detail: `${aiResult.tokensUsed} total tokens`,
          ts: nowIso,
        },
      ],
    }),
  ])

  const shouldRunSummary =
    payload.shouldUpdateSummary !== false || Boolean(cardResult?.ok) || !conv.ai_lead_summary

  if (shouldRunSummary && (user.ai_summary_model?.trim() || user.ai_fallback_model?.trim())) {
    const sumRes = await updateRollingLeadSummary({
      supabase,
      conversationId: conv.id,
      userId: user.id,
      apiKey: decryptedKey,
      summaryModel: user.ai_summary_model || user.ai_fallback_model,
      fallbackModel: user.ai_fallback_model || user.ai_model,
      previousSummary: conv.ai_lead_summary,
      recentTurns: [...mergedTurns, { role: "assistant", content: finalReply || trackedDiagUrl || "" }],
    })
    await updateAgentTrace({
      supabase,
      traceId: payload.traceId,
      appendSteps: [
        {
          id: "lead_summary",
          label: "Lead Summary",
          status: sumRes.summary ? "done" : "failed",
          detail: sumRes.summary ? "Updated CRM summary" : sumRes.error || "Summary update failed",
          meta: {
            model: user.ai_summary_model || user.ai_fallback_model || null,
            summary: sumRes.summary || null,
          },
          ts: new Date().toISOString(),
        },
      ],
    })
  } else if (!shouldRunSummary) {
    await updateAgentTrace({
      supabase,
      traceId: payload.traceId,
      appendSteps: [
        {
          id: "lead_summary",
          label: "Lead Summary",
          status: "skipped",
          detail: "No new business facts (Decision 2 gated)",
          ts: new Date().toISOString(),
        },
      ],
    })
  }

  return { status: "sent", detail: aiResult.reason }
}
