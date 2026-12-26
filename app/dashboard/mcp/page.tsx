"use client"

import { useState } from "react"
import { Check, Copy, Cpu } from "lucide-react"
import { toast } from "sonner"

const TOOL_GROUPS = [
  {
    label: "Analytics",
    tools: [
      ["get_account_overview", "Profile details, follower counts, and account metadata"],
      ["get_historical_analytics", "Daily reach, engagement, views, and follower series"],
      ["get_top_posts", "Published posts ranked by likes, comments, or shares"],
      ["get_growth_summary", "Recent audience growth and 24h reach momentum"],
    ],
  },
  {
    label: "Inbox & Comments",
    tools: [
      ["list_conversations", "List DM threads across Instagram Direct and Messenger"],
      ["get_conversation_messages", "Fetch message history for a conversation"],
      ["send_direct_message", "Send a DM reply to an IG or FB contact"],
      ["search_inbox", "Search messages across threads by keyword"],
      ["list_post_comments", "List recent comments on posts and reels"],
      ["reply_to_comment", "Post a public reply to a comment"],
    ],
  },
  {
    label: "Automations & AI",
    tools: [
      ["list_automations", "List comment-to-DM, story, and DM keyword rules"],
      ["create_automation", "Create a new automated reply workflow"],
      ["toggle_automation", "Pause or activate an automation rule"],
      ["delete_automation", "Delete an automation rule"],
      ["get_assistant_settings", "Read current AI Assistant configuration"],
      ["update_assistant_settings", "Update AI toggle or system prompt context"],
    ],
  },
  {
    label: "Content & Bullseye",
    tools: [
      ["list_content_pipeline", "List pipeline posts (idea, draft, ready, posted)"],
      ["create_or_update_content_post", "Create or update a content pipeline post"],
      ["get_topic_bullseye", "Fetch 5-Ring Topic Bullseye audience targeting"],
      ["update_topic_bullseye", "Update 5-Ring Topic Bullseye descriptions"],
      ["get_post_analysis", "Get post performance learnings and top hooks"],
    ],
  },
] as const

const CONFIG_SNIPPET = `{
  "mcpServers": {
    "copium-builder-mcp": {
      "command": "node",
      "args": ["/path/to/unloop-social/packages/copium-builder-mcp/dist/index.js"],
      "env": {
        "SUPABASE_URL": "https://your-project.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": "your-service-role-key"
      }
    }
  }
}`

export default function McpDocsPage() {
  const [copied, setCopied] = useState(false)

  const copyConfig = () => {
    navigator.clipboard.writeText(CONFIG_SNIPPET)
    setCopied(true)
    toast.success("MCP config copied")
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-7 sm:px-8 lg:px-10 space-y-7">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-sm text-muted-foreground">Developer &amp; Agent Access</p>
          <h1 className="mt-1 flex items-center gap-2 text-3xl font-semibold tracking-[-0.03em] text-foreground">
            <Cpu className="size-6 text-muted-foreground" />
            <span>MCP Server</span>
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Connect Claude, Cursor, or Antigravity to your inbox, automations, and analytics via <code className="font-mono text-xs">copium-builder-mcp</code>.
          </p>
        </div>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-500">
          stdio · 21 tools
        </span>
      </header>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Quick Connect</h2>
            <p className="text-xs text-muted-foreground">Add to your MCP client config (`mcp_config.json` / `claude_desktop_config.json`).</p>
          </div>
          <button
            type="button"
            onClick={copyConfig}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
            <span>{copied ? "Copied" : "Copy JSON"}</span>
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3.5 text-xs font-mono text-foreground">
          {CONFIG_SNIPPET}
        </pre>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-foreground">Available Tools</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {TOOL_GROUPS.map((group) => (
            <div key={group.label} className="rounded-xl border border-border bg-card p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </h3>
              <ul className="divide-y divide-border/60">
                {group.tools.map(([name, desc]) => (
                  <li key={name} className="py-2 first:pt-0 last:pb-0">
                    <p className="text-xs font-mono font-medium text-foreground">{name}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{desc}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
