<p align="center">
  <img src="https://img.shields.io/github/stars/notlasandu/unloop-social?style=for-the-badge&color=facc15" alt="GitHub stars" />
  <img src="https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react" alt="React" />
  <img src="https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=for-the-badge&logo=supabase" alt="Supabase" />
  <img src="https://img.shields.io/badge/Instagram%20%26%20Facebook-Automation-E4405F?style=for-the-badge&logo=meta" alt="Instagram and Facebook automation" />
</p>

<h1 align="center">⚡ Unloop Social</h1>

<p align="center">
  <strong>Self-hosted Instagram & Facebook automation platform — DM keyword funnels, comment-to-DM triggers, story replies, follow-gate flows, AI auto-replies, unified live inbox, and MCP integration.</strong>
</p>

<p align="center">
  No monthly SaaS fees. No vendor lock-in. Your data stays in your Supabase.
</p>

---

## 📖 Guides & Live Testing Grounds

Looking for setup guides, feature walkthroughs, or want to see **Unloop Social** running live before self-hosting?

- **Instagram:** [@copiumbuilder](https://www.instagram.com/copiumbuilder/)
- **Guides & Updates:** Follow [@copiumbuilder](https://www.instagram.com/copiumbuilder/) for tutorials, tips, and walkthroughs.
- **Live Testing Grounds:** Interact with posts, comments, stories, or DMs on [@copiumbuilder](https://www.instagram.com/copiumbuilder/) to see comment-to-DM funnels, follow-gates, and AI auto-replies in action.

---

## ✨ Features

### 💬 DM & Comment-to-DM Automation
- **Two-Pane Rule Builder** with live mobile preview, `{keyword}` placeholders, and rule duplication
- **DM Keyword Triggers** with multi-keyword matching, rich response cards, quick-reply chips, and button payloads
- **Comment-to-DM Funnels** for specific posts or global keywords, with public comment replies and reply-all mode
- **Follow-Gate Flows** with 1-step postback verification and 3-attempt cap tracking (`unlock_attempts`)
- **Comment Reconciliation** cron job to catch missed webhook events

### 📖 Story & Ice Breaker Automation
- **Story Replies, Mentions & Reactions** with emoji trigger matching
- **Instagram Ice Breakers** — configure up to 4 prompts, sync to your Messenger profile, and handle postbacks

### 🤖 AI Auto-Replies & Unified Live Inbox
- **AI Fallback Replies** when no keyword rule matches, with custom account personality and conversation history context
- **Unified FB & IG Live Inbox** for viewing Instagram and Facebook Page conversations, message history, and sending manual replies
- **Analytics & Diagnostics** dashboard for monitoring Instagram & Facebook automation health and webhook events
- **MCP Server** (`packages/copium-builder-mcp`) for managing automations, inbox, and analytics from MCP-compatible clients

---

## 🧱 Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Frontend:** React 19, TypeScript, Tailwind CSS, Radix UI
- **Database & Storage:** Supabase (Postgres + RLS + Storage)
- **Package Manager:** pnpm
- **Deployment:** Vercel + Vercel Analytics
- **Instagram API:** Meta / Instagram Graph API
- **AI Gateway:** Groq / OpenAI-compatible proxy

---

## 🏗️ Architecture

```txt
app/api/instagram/callback       OAuth login + token exchange
app/api/instagram/webhook        DM / comment / story webhook handler
app/api/instagram/media          User media list (reels, photos)
app/api/automations              Automation CRUD
app/api/ice-breakers             Ice Breaker management + sync
app/api/inbox                    Conversations, messages, manual send & sync
app/api/groq                     AI auto-reply settings + chat proxy
app/api/diagnostics              Webhook & system diagnostics
app/api/cron/reconcile-comments  Scheduled comment reconciliation
app/dashboard                    Analytics, automations, inbox, ice-breakers, diagnostics, MCP, settings
packages/copium-builder-mcp      Local MCP server package
lib/supabase-server.ts           Supabase server client (RLS-aware)
lib/supabase-admin.ts            Service-role client (bypasses RLS)
lib/supabase-migrate.ts          Runtime migration runner
lib/unlock-tracking.ts           Follow-gate attempt counter (RPC-backed)
lib/instagram-api.ts             Instagram Graph API helpers
schema.sql                       Canonical database schema
```

---

## ⚡ Quick Start: Self-Host

### 1. Clone the repository

```bash
git clone https://github.com/notlasandu/unloop-social.git
cd unloop-social
```

### 2. Install dependencies

```bash
pnpm install
```

### 3. Set up Supabase

1. Create a new Supabase project and copy your **Project URL**, **Anon Key**, and **Service Role Key**.
2. Open **Database → SQL Editor → New query** and run the entire contents of `schema.sql` (idempotent; safe to re-run).
3. *(Recommended)* Enable `pg_cron` under **Database → Extensions** and schedule hourly cleanup for follow-gate tracking:

```sql
SELECT cron.schedule('purge-unlock-attempts', '0 * * * *',
  $$DELETE FROM public.unlock_attempts WHERE updated_at < NOW() - INTERVAL '24 hours'$$);
```

### 4. Configure environment variables

Create `.env.local` (see `.env.example` for reference):

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

NEXT_PUBLIC_INSTAGRAM_APP_ID=your_instagram_app_id
INSTAGRAM_APP_ID=your_instagram_app_id
INSTAGRAM_APP_SECRET=your_instagram_app_secret
NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI=http://localhost:3000/api/instagram/callback
INSTAGRAM_WEBHOOK_VERIFY_TOKEN=choose_a_strong_verify_token

GATEWAY_SECRET=your_ai_gateway_secret
API_SECRET_KEY=your_internal_hook_secret
```

> **Security:** Never expose `SUPABASE_SERVICE_ROLE_KEY`, `INSTAGRAM_APP_SECRET`, user access tokens, or `API_SECRET_KEY` in client-side code.

### 5. Run locally

```bash
pnpm dev
```

Open `http://localhost:3000`.

---

## ▲ Deploy to Vercel

1. Import `notlasandu/unloop-social` into Vercel.
2. Add the environment variables from `.env.local` (updating `NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI` to your production domain).
3. In the Meta Developer Console, set your OAuth redirect URI and webhook callback URL:
   - **Redirect URI:** `https://your-domain.com/api/instagram/callback`
   - **Webhook URL:** `https://your-domain.com/api/instagram/webhook`
4. Deploy and connect your Facebook Page & Instagram Business/Creator account.

---

## 📜 Project History

Unloop Social started from [insta-p8](https://github.com/ayuuxh2/insta-p8) and grew with ideas and workflows from OpenReply mixed in, evolving into a unified self-hosted **Instagram & Facebook** automation platform with a two-pane rule builder, unified inbox, diagnostics, and MCP support.

---

## 📄 License

MIT License. See [LICENSE](LICENSE) for details.
