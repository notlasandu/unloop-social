import * as fs from "fs"
import * as path from "path"
import { createClient } from "@supabase/supabase-js"

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local")
  if (!fs.existsSync(envPath)) return
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const idx = trimmed.indexOf("=")
    if (idx === -1) continue
    const k = trimmed.slice(0, idx).trim()
    let v = trimmed.slice(idx + 1).trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1)
    }
    if (!process.env[k]) process.env[k] = v
  }
}

loadEnvLocal()

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
  process.exit(1)
}

const supabase = createClient(url, key, { auth: { persistSession: false } })
const MAX_MESSAGES_PER_THREAD = 100
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function batchUpsertMessages(rows: any[]) {
  let inserted = 0
  const CHUNK = 100
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK)
    const { error } = await supabase
      .from("messages")
      .upsert(chunk, { onConflict: "id", ignoreDuplicates: true })
    if (error) {
      console.error("Batch upsert error:", error.message)
    } else {
      inserted += chunk.length
    }
  }
  return inserted
}

async function main() {
  const { data: user, error: userErr } = await supabase
    .from("users")
    .select("id, username, access_token, business_account_id, page_id")
    .limit(1)
    .single()

  if (userErr || !user?.access_token) {
    throw new Error(`No user or access_token found: ${userErr?.message}`)
  }

  const igId = String(user.business_account_id || "17841423877461958")
  const token = user.access_token
  const syncNow = new Date().toISOString()

  console.log(`Starting IG DM backfill for @${user.username} (IG ID: ${igId})...`)

  const convIdByRecipient = new Map<string, string>()
  const allMessages: any[] = []
  let threadCount = 0
  let nextUrl: string | null =
    `https://graph.facebook.com/v21.0/${igId}/conversations?fields=id,updated_time,participants,messages.limit(25){id,message,from,created_time}&limit=25&access_token=${encodeURIComponent(token)}`

  while (nextUrl) {
    const res: Response = await fetch(nextUrl)
    const json: any = await res.json()
    if (json.error) {
      console.error("Graph API error:", JSON.stringify(json.error))
      break
    }
    const threads = json.data || []
    if (threads.length === 0) break

    for (const thread of threads) {
      const participants = thread.participants?.data || []
      const contact = participants.find((p: any) => String(p.id) !== igId)
      if (!contact?.id) continue

      const contactId = String(contact.id)
      const contactName = contact.username || contact.name || `cnt_${contactId.slice(0, 5)}...`

      // Collect messages up to MAX_MESSAGES_PER_THREAD
      const threadMsgs: any[] = [...(thread.messages?.data || [])]
      let msgNext: string | null = thread.messages?.paging?.next || null
      while (msgNext && threadMsgs.length < MAX_MESSAGES_PER_THREAD) {
        await sleep(80)
        const mRes = await fetch(msgNext)
        const mJson = await mRes.json()
        if (!mJson.data || mJson.data.length === 0) break
        threadMsgs.push(...mJson.data)
        msgNext = mJson.paging?.next || null
      }

      const limitedMsgs = threadMsgs.slice(0, MAX_MESSAGES_PER_THREAD)
      const latestMsg = limitedMsgs[0]
      const snippet = (latestMsg?.message || (latestMsg ? "[Attachment]" : "")).slice(0, 150)

      const { data: conv, error: convErr } = await supabase
        .from("conversations")
        .upsert(
          {
            user_id: user.id,
            recipient_id: contactId,
            recipient_username: contactName,
            platform: "instagram",
            thread_id: thread.id,
            last_message_snippet: snippet || undefined,
            last_message_at: thread.updated_time || latestMsg?.created_time || syncNow,
            last_synced_at: syncNow,
            updated_at: syncNow,
          },
          { onConflict: "user_id,platform,recipient_id" }
        )
        .select("id")
        .single()

      if (convErr || !conv) {
        console.warn(`Conv upsert failed for ${contactId}: ${convErr?.message}`)
        continue
      }

      convIdByRecipient.set(contactId, conv.id)
      threadCount++

      for (const msg of limitedMsgs) {
        const text = msg.message?.trim() || "[Attachment]"
        const fromId = String(msg.from?.id || contactId)
        const isSelf = fromId === igId
        allMessages.push({
          id: msg.id,
          conversation_id: conv.id,
          user_id: user.id,
          sender_id: fromId,
          sender_username: msg.from?.username || msg.from?.name || (isSelf ? user.username : contactName),
          content: text,
          platform: "instagram",
          sender_type: isSelf ? "user" : "contact",
          is_from_instagram: true,
          status: "delivered",
          created_at: msg.created_time || syncNow,
        })
      }
    }

    console.log(`  Processed ${threadCount} threads, ${allMessages.length} messages so far...`)
    nextUrl = json.paging?.next || null
    if (nextUrl) await sleep(120)
  }

  console.log(`Batch upserting ${allMessages.length} Graph API messages...`)
  await batchUpsertMessages(allMessages)

  // Secondary source: replay any historical is_echo webhooks not covered by the Graph API window
  console.log("Checking historical webhook_events for any additional is_echo messages...")
  const { data: existingConvs } = await supabase
    .from("conversations")
    .select("id, recipient_id, platform")
    .eq("user_id", user.id)
    .eq("platform", "instagram")

  for (const c of existingConvs || []) {
    convIdByRecipient.set(c.recipient_id, c.id)
  }

  const { data: echoRows } = await supabase
    .from("webhook_events")
    .select("processed_at, data")
    .filter("data->>rawBody", "like", '%"is_echo":true%')

  const echoMessages: any[] = []
  for (const row of echoRows || []) {
    const rawBody = row.data?.rawBody
    if (!rawBody) continue
    try {
      const body = JSON.parse(rawBody)
      for (const entry of body.entry || []) {
        for (const event of entry.messaging || []) {
          if (!event.message?.is_echo || !event.message?.mid) continue
          const contactId = event.recipient?.id ? String(event.recipient.id) : null
          const convId = contactId ? convIdByRecipient.get(contactId) : null
          if (!convId) continue
          const text =
            event.message?.text?.trim() ||
            (Array.isArray(event.message?.attachments) && event.message.attachments.length > 0 ? "[Attachment]" : "")
          if (!text) continue
          const createdAt =
            typeof event.timestamp === "number"
              ? new Date(event.timestamp > 1e12 ? event.timestamp : event.timestamp * 1000).toISOString()
              : row.processed_at
          echoMessages.push({
            id: event.message.mid,
            conversation_id: convId,
            user_id: user.id,
            sender_id: String(event.sender?.id || igId),
            sender_username: user.username || "Me",
            content: text,
            platform: "instagram",
            sender_type: "user",
            is_from_instagram: true,
            status: "delivered",
            created_at: createdAt,
          })
        }
      }
    } catch {}
  }

  if (echoMessages.length > 0) {
    console.log(`Batch upserting ${echoMessages.length} echo messages from webhook_events (deduplicating on id)...`)
    await batchUpsertMessages(echoMessages)
  }

  // Prune webhook_events older than 14 days
  const { data: pruned, error: pruneErr } = await supabase.rpc("prune_old_webhook_events", { p_days: 14 })
  if (pruneErr) {
    console.warn("Prune warning:", pruneErr.message)
  } else {
    console.log(`Pruned ${pruned} webhook_events older than 14 days.`)
  }

  console.log("Backfill complete!")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
