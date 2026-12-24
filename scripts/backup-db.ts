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

const TABLES = [
  "users",
  "conversations",
  "messages",
  "webhook_events",
  "automations",
  "media_cache",
  "ice_breakers",
  "content_pool",
  "scheduler_config",
  "reels_posts",
  "dm_queue",
  "unlock_attempts",
  "account_daily_analytics",
  "account_latest_snapshots",
  "post_comments",
  "content_posts",
  "account_strategy",
  "dm_link_executions",
]

async function exportTable(table: string, outDir: string) {
  const rows: any[] = []
  const pageSize = 1000
  let from = 0

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .range(from, from + pageSize - 1)

    if (error) {
      throw new Error(`Failed exporting ${table}: ${error.message}`)
    }
    if (!data || data.length === 0) break
    rows.push(...data)
    if (data.length < pageSize) break
    from += pageSize
  }

  const outFile = path.join(outDir, `${table}.json`)
  fs.writeFileSync(outFile, JSON.stringify(rows, null, 2), "utf8")
  return rows.length
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const outDir = path.join(process.cwd(), "backups", stamp)
  fs.mkdirSync(outDir, { recursive: true })

  console.log(`Backing up ${TABLES.length} tables to ${outDir}...`)
  const summary: Record<string, number> = {}
  for (const table of TABLES) {
    const count = await exportTable(table, outDir)
    summary[table] = count
    console.log(`  ${table}: ${count} rows`)
  }
  fs.writeFileSync(path.join(outDir, "_manifest.json"), JSON.stringify({ created_at: new Date().toISOString(), summary }, null, 2))
  console.log("Backup complete.")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
