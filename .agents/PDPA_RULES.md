# PDPA Compliance & Security Rules — `unloop-social`

**Reference:** Sri Lanka Personal Data Protection Act, No. 9 of 2022 (as amended by Act No. 22 of 2025; Sec 2, Sec 3, Part I, and Part III effective **Jan 1, 2027**).  
**Use this file** whenever adding new AI flows, webhooks, DB tables, storage buckets, cookies, or third-party integrations.

---

## 1. Non-Negotiable Rules for New Features

1. **AI Transparency & Human Handover (`Sec 11`, `Sch V(1)(m)`, `Sec 18`)**
   - **Never** instruct the AI to hide its identity (do not use `"Never reveal you are AI"`).
   - Automated DM turns must clearly introduce the assistant (e.g., *"I'm Lasandu's AI assistant helping out right now — Lasandu will jump in personally if needed"*).
   - Manual human takeover replies after escalation should open with a clear human cue (e.g., *"Lasandu jumping in here personally..."*) so leads do not mistake human replies for AI.
   - Any new automated scoring, profiling, or audio/text AI processing must be reflected in `/privacy` under functional categories.

2. **Tokens, Cookies & Storage Security (`Sec 10`)**
   - **Encrypt all stored credentials/tokens** at rest using `encryptApiKey` / `decryptApiKey` (`lib/secret-crypto.ts`). Never store plaintext `access_token` values in `users`, `dm_queue`, or new tables.
   - **Never** trust unsigned client cookies. Any session cookie must be `httpOnly: true`, `secure` in production, and HMAC-signed (like `lib/gate-auth.ts`), never plain JSON like an unsigned `insta_session`.
   - **Never** create `TO public` insert/delete policies on Supabase Storage buckets (restrict `reels` and any new buckets to authenticated/server-side access).

3. **Data Minimisation, Retention & Anonymisation (`Sec 9`, `Sec 16`, `Sec 56`)**
   - Every new table storing personal data (DMs, comments, leads, voice examples) must support **account disconnect / erasure**.
   - To retain `ai_voice_examples` or analytics after a user disconnects or requests deletion, **anonymise** them per `Sec 56`: decouple `user_id` (`NULL` or move to an unlinked style pool) and scrub any names, `@handles`, phone numbers, or emails from `customer_message` and `owner_reply`.
   - Keep `webhook_events` and temporary logs pruned on a schedule (e.g., `prune_old_webhook_events`).

4. **Privacy Notice & Cross-Border Flows (`Sec 11`, `Sec 26`, `Sch V`)**
   - In `app/privacy/page.tsx`, disclose third-party processors using **functional provider categories** (e.g., *"cloud hosting & database providers, AI text and audio-transcription processors, background job queues, analytics providers, and our internal lead/booking tools"*)—do not hardcode vendor brand names unless required.
   - Always disclose cross-border transfers outside Sri Lanka, retention/anonymisation practices, automated scoring/AI, and Sri Lanka PDPA rights.
   - If you add a new external SaaS/API vendor, add its DPA to your private compliance folder and update your 1-page DPIA.

---

## 2. Reusable Patterns Already Built in This Repo
- **Field-level AES-256-GCM encryption:** `encryptApiKey` / `decryptApiKey` in `lib/secret-crypto.ts` (reuse for Meta `access_token` and any new API keys).
- **HMAC-signed `httpOnly` cookie auth:** `hashPasscode` / `verifyGateToken` in `lib/gate-auth.ts` and `app/api/auth/gate/route.ts`.
- **Timing-safe webhook secret verification:** `safeEqual` in `app/api/webhooks/lead-intake/route.ts` and HMAC verification in `app/api/instagram/webhook/route.ts`.
- **Scheduled DB pruning RPC:** `prune_old_webhook_events` in `schema.sql`.
