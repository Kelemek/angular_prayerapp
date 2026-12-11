# Setup & Deployment Guide

Complete guide to setting up, configuring, and deploying the Prayer App.

## Table of Contents

1. [Local Development Setup](#local-development-setup)
2. [Environment Configuration](#environment-configuration)
3. [Database Setup](#database-setup)
4. [Email Configuration](#email-configuration)
5. [Planning Center Integration](#planning-center-integration)
6. [Deployment](#deployment)
7. [Post-Deployment](#post-deployment)

---

## Local Development Setup

### Prerequisites

- Node.js **24.x** (see [`.nvmrc`](../.nvmrc); Angular 22 needs **≥ 24.15.0** on this line; Node 20 is not supported) and npm 9+
- Git
- Supabase account (free tier available)
- Microsoft 365 account (for email)
- Planning Center account (optional, for contact lookup)

### Installation

```bash
# Clone repository
git clone https://github.com/cp-church/angular_prayerapp.git
cd angular_prayerapp

# Install dependencies (`nvm use` reads `.nvmrc`, which is Node 24; see nvm/fnm if `ng` reports a Node version error)
npm install

# Start development server
npm run dev

# Navigate to http://localhost:5173
```

### Database Migrations

**Cross Pointe Prayer:** TEST and production were advanced for many releases with `supabase db query -f …` plus `migration repair`, not `supabase db push`. Do not push blindly. See [`supabase/MIGRATION_HISTORY.md`](../supabase/MIGRATION_HISTORY.md) and compare with `supabase migration list --linked` after `supabase link --project-ref jcdhajfqtzipltvfslhu` (TEST).

Migrations are run automatically on greenfield projects. To manually migrate when push is appropriate:

```bash
# Dry-run first on linked TEST
supabase db push --dry-run --linked

# Apply only when dry-run matches intent
supabase db push --linked

# Or through Supabase Dashboard:
# 1. Go to SQL Editor
# 2. Run migration files in supabase/migrations/
```

**RLS Phase 2:** Migration [`20261015180000_rls_phase2_jwt_lockdown.sql`](../supabase/migrations/20261015180000_rls_phase2_jwt_lockdown.sql) is idempotent and is applied on **test** `jcdhajfqtzipltvfslhu` and, as of October 17, 2026, on production `eqiafsygvfaifhoaewxi` together with `20261016100000` through `20261016210000`. Do not use `supabase db push` for this repo. Older remote history uses different version numbers. Ship the matching web/native build (JWT gate + backup bearer) with that database. To apply or refresh (linked project): `supabase db query -f supabase/migrations/20261015180000_rls_phase2_jwt_lockdown.sql --linked`, then `supabase migration repair --status applied 20261015180000` on first apply only. If you previously applied a separate `20261015190000` file locally, delete that row from `supabase_migrations.schema_migrations` or mark it reverted before pushing. Details: [`RLS_PHASE2_ANON_AUDIT.md`](RLS_PHASE2_ANON_AUDIT.md).

**RLS Phase 3:** Migrations `20261017140000` through `20261017200000` are applied on test `jcdhajfqtzipltvfslhu` and, as of October 17, 2026, on production `eqiafsygvfaifhoaewxi`. Details are in [`RLS_PHASE3.md`](RLS_PHASE3.md). Allow new users to sign up is still on for both projects. Leave production sign-up on until you turn that project off. Do not use `supabase db push`.

**Account deletion:** [`20261017220000_delete_subscriber_account.sql`](../supabase/migrations/20261017220000_delete_subscriber_account.sql) removes the subscriber and the matching Supabase auth user in one transaction when an admin deletes a subscriber or someone deletes their own account in Settings. Applied on test `jcdhajfqtzipltvfslhu` and, on October 17, 2026, on production `eqiafsygvfaifhoaewxi`. `20261017210000` was applied first and then removed by `20261017220000`. Do not use `supabase db push`.

**Prayer groups and church-member isolation:** Migrations through [`20261105040000_prayer_groups_universal_eligibility.sql`](../supabase/migrations/20261105040000_prayer_groups_universal_eligibility.sql) are applied on test `jcdhajfqtzipltvfslhu` as agents land them; production `eqiafsygvfaifhoaewxi` follows fork sync. Do not use `supabase db push`. `is_church_member` defaults true for existing subscribers. The Groups tab is always shown on Home; RLS and membership gate group data via `prayer_groups_enabled()` (unblocked subscriber) and `is_prayer_group_member()`. The deprecated `email_subscribers.prayer_groups_enabled` column remains until a follow-up migration drops it.

### PWA Icons & Favicon

The app uses a PWA (Progressive Web App) with custom icons. To regenerate icons:

1. **Prepare source image**
   - Save your image as `public/icon-source.png`
   - Should be square and at least 1024px × 1024px

2. **Install sharp** (if not already installed):
   ```bash
   npm install --save-dev sharp
   ```

3. **Generate icons**
   ```bash
   npm run generate-icons
   ```

This creates the following files:
- `public/icons/icon-192.png` - PWA home screen icon
- `public/icons/icon-512.png` - PWA splash screen icon
- `public/icons/maskable-icon-512.png` - Maskable PWA icon
- `public/apple-touch-icon.png` - iOS home screen icon
- `public/favicon-32.png` - Standard favicon
- `public/favicon-16.png` - Alternative favicon

The PWA manifest (`public/manifest.json`) and `src/index.html` reference these files automatically.

---

## Environment Configuration

### Create `.env.local`

```bash
# Supabase
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGc...

# Azure/Microsoft
VITE_AZURE_TENANT_ID=your-tenant-id
VITE_AZURE_CLIENT_ID=your-client-id

# Planning Center (optional)
VITE_PLANNING_CENTER_API_TOKEN=your-token

# Analytics (PostHog — session replay, product analytics, error tracking)
VITE_POSTHOG_KEY=phc_your_project_api_key
# First-party reverse proxy (ingestion); must forward to us.i.posthog.com with Host header set
VITE_POSTHOG_HOST=https://t.cp-church.org
# PostHog app UI (toolbar, replay player in dashboard) — not proxied
VITE_POSTHOG_UI_HOST=https://us.posthog.com
```

### GitHub Secrets

For GitHub Actions to work, add these secrets (still required for workflows that invoke Supabase, e.g. `process-email-queue`, backup/restore):

```
SUPABASE_URL
SUPABASE_SERVICE_KEY
AZURE_TENANT_ID
AZURE_CLIENT_ID
AZURE_CLIENT_SECRET
MAIL_SENDER_ADDRESS
GITHUB_PAT (for workflow dispatch)
VAPID_PUBLIC_KEY (for push notifications, if enabled)
VAPID_PRIVATE_KEY
```

---

## Database Setup

### Create Supabase Project

1. Go to [supabase.com](https://supabase.com)
2. Create new project
3. Save connection string and API keys
4. Copy to `.env.local`

### Run Migrations

```bash
# Option 1: Via Supabase CLI
npm install -g supabase
supabase db push

# Option 2: Via Supabase Dashboard
# SQL Editor > Run migrations manually
```

### Login verification codes

Migration [`20260926170000_lock_verification_codes.sql`](../supabase/migrations/20260926220642_lock_verification_codes.sql) removes public access to `verification_codes`. It is applied on the **test** project `jcdhajfqtzipltvfslhu` ([`environment.ts`](../src/environments/environment.ts)). Production `eqiafsygvfaifhoaewxi` is unchanged until you apply the same migration there on purpose. After applying, redeploy the two functions that still use the table:

```bash
supabase functions deploy send-verification-code --project-ref jcdhajfqtzipltvfslhu
supabase functions deploy verify-code --project-ref jcdhajfqtzipltvfslhu
```

Anyone with a code already on screen should request a new one. No new secret is required: the hash pepper is the existing service-role key.

Planning Center registration for a person who is not yet a subscriber calls `register-planning-center-member` ([`RLS_PHASE4.md`](RLS_PHASE4.md)). On test, that function is deployed with JWT verification off. Group invites call `notify-group-activity`, and a group-only login that is still in Planning Center calls `upgrade-planning-center-member`. Both require a JWT. Deploy again with:

```bash
supabase functions deploy register-planning-center-member --project-ref jcdhajfqtzipltvfslhu --no-verify-jwt
supabase functions deploy upgrade-planning-center-member notify-group-activity --project-ref jcdhajfqtzipltvfslhu
```

### User prayer / memorization / per-prayer reminders (Vault + pg_cron)

Migration `20260803160000_reminder_quarter_hour_and_prayer_item_reminders.sql` upgrades Settings prayer and memorization slots to **15-minute** matching, reschedules jobs **`invoke-user-hourly-prayer-reminders`** and **`invoke-user-hourly-memorization-reminders`** to **`*/15 * * * *` UTC**, adds **`invoke-user-prayer-item-reminders`** for per-prayer reminders (Edge Function `send-user-prayer-item-reminders`, including latest-update email HTML), and installs triggers that remove per-prayer reminder rows when a prayer is deleted, archived, or answered. It is **safe to re-run** in the SQL editor. Apply **`20260805120000_reminder_item_followups.sql`** after that (idempotent): prompt reminders, purge RPC lockdown, unique schedule indexes, per-channel delivery columns, and partial-retry due-now RPC. Redeploy `send-user-prayer-item-reminders` after applying.

Vault secrets (unchanged names):

| Secret name | Value |
|---------------|--------|
| `project_url` | Your project API URL, e.g. `https://YOUR_PROJECT_REF.supabase.co` (no trailing slash) |
| `service_role_key` | **service_role** JWT from **Settings → API** (same value as GitHub secret `SUPABASE_SERVICE_KEY`) |

```sql
select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'project_url');
select vault.create_secret('YOUR_SERVICE_ROLE_JWT', 'service_role_key');
```

If these already exist from another setup, do not duplicate them—only the names must match.

**Extensions**: If `supabase db push` fails on `CREATE EXTENSION`, enable **pg_net** and **pg_cron** in the Dashboard (**Database → Extensions**) and re-run the migration or apply the SQL from the migration file manually.

Deploy Edge Functions after applying the migration:

```bash
supabase functions deploy dispatch-user-reminders
supabase functions deploy send-user-hourly-prayer-reminders
supabase functions deploy send-user-hourly-memorization-reminders
supabase functions deploy send-user-prayer-item-reminders
```

Verify schedule: `select jobname, schedule from cron.job where jobname like 'invoke-%reminder%';` (expect **`invoke-dispatch-user-reminders`** at `*/15 * * * *`; the three per-function cron jobs are removed by [`20260914183000_dispatch_user_reminders.sql`](../supabase/migrations/20260914183000_dispatch_user_reminders.sql)).

The dispatcher loads **`admin_settings` hourly template keys once** (with retry), passes them into prayer/memorization invokes, pauses **2.5s** between phases, and **retries each failed phase invoke once**—reducing duplicate `admin_settings` reads during PostgREST blips.

**Admin → Settings → Email** still controls prayer/memorization **email templates** (spotlight vs simple). Per-prayer reminders use template key **`user_prayer_item_reminder`**.

### Community prayer reminders (`send-prayer-reminders`)

Migration `20260317120000_schedule_send_prayer_reminders_cron.sql` registers a **daily** job (`invoke-send-prayer-reminders`, **`0 10 * * *` UTC**) that POSTs to the Edge Function **`send-prayer-reminders`** (reminder emails + auto-archive per `admin_settings`). Uses the **same Vault secrets** as above (`project_url`, `service_role_key`).

**Verify manually** (after secrets exist):

```sql
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url' limit 1)
    || '/functions/v1/send-prayer-reminders',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key' limit 1)
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 300000
);

select id, status_code, content, error_msg
from net._http_response
order by created desc
limit 5;
```

Check **Edge Functions → send-prayer-reminders → Logs**. Confirm schedule: `select * from cron.job where jobname = 'invoke-send-prayer-reminders';`

### Device token cleanup (`cleanup-device-tokens`)

Migration `20260318120000_schedule_cleanup_device_tokens_cron.sql` registers a **daily** job (`invoke-cleanup-device-tokens`, **`0 3 * * *` UTC**) that POSTs to the Edge Function **`cleanup-device-tokens`** (stale `device_tokens` and old `push_notification_log` rows). Uses the **same Vault secrets** (`project_url`, `service_role_key`).

**Verify manually** (after secrets exist):

```sql
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url' limit 1)
    || '/functions/v1/cleanup-device-tokens',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key' limit 1)
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 120000
);

select id, status_code, content, error_msg
from net._http_response
order by created desc
limit 5;
```

Confirm schedule: `select * from cron.job where jobname = 'invoke-cleanup-device-tokens';`

### Database Tables

Key tables created by migrations:

- `prayers` - Prayer requests
- `prayer_updates` - Prayer status updates
- `prayer_deletion_requests` - Deletion requests
- `email_subscribers` - Email opt-in/out and per-user preferences (including `show_pray_for_button` and `show_praying_count` for Prayer Encouragement card UI; see [CHANGELOG](CHANGELOG.md))
- `email_queue` - Email processing queue
- `admin_users` - Admin access list
- `admin_settings` - App configuration
- `email_templates` - Email HTML templates

---

## Email Configuration

### Microsoft 365 Setup

1. **Register Azure App**
   - Go to [Azure Portal](https://portal.azure.com)
   - Azure Active Directory > App Registrations > New registration
   - Name: "Prayer App"
   - Redirect: (leave blank for backend)
   - Click Register

2. **Create Client Secret**
   - Certificates & Secrets > New client secret
   - Expiry: 24 months
   - Copy secret value to `AZURE_CLIENT_SECRET`

3. **Grant Mail Permissions**
   - API Permissions > Add permission
   - Microsoft Graph > Application permissions
   - Search "Mail.Send"
   - Grant admin consent

4. **Configure in App**
   - Copy `AZURE_TENANT_ID` and `AZURE_CLIENT_ID` to `.env.local`
   - Email sender address to `MAIL_SENDER_ADDRESS`

### Email Templates

Templates are stored in Supabase `email_templates` table (keys such as `approved_prayer`, `denied_prayer`, `prayer_answered`, `subscriber_welcome`, `group_welcome`, `verification_code`, hourly reminder keys, admin notifications, and account-access templates). Edit them in **Admin → Settings → Email Templates**, or via SQL migrations that `UPDATE` `html_body`.

**Outlook desktop (Windows)**: The Word HTML engine ignores CSS gradients and often strips `<style>` blocks, so headers and buttons can look broken in desktop Outlook while Outlook on the web looks fine. Migration [`20260710120000_email_templates_outlook_desktop_safe.sql`](../supabase/migrations/20260710120000_email_templates_outlook_desktop_safe.sql) rewrites `html_body` for all current template keys with solid colors + nested tables + inline styles. Subjects and plain-text bodies are unchanged.

**Apply order (required):**
1. Apply the migration to a **test** Supabase project (or restore a DB backup into a scratch project).
2. Send sample emails for a few keys (`verification_code`, `approved_prayer`, `admin_invitation`, `subscriber_welcome`) and open them in **Outlook desktop**, Outlook web, and Gmail/Apple Mail.
3. Only then apply the same migration to **production**.

Do not rely on Admin UI paste alone for a full rollout — the migration is the source of truth for the Outlook-safe shells.

### Email Queue Processing

Email queue is processed by GitHub Actions workflow:

```yaml
# .github/workflows/process-email-queue.yml
# Runs every 5 minutes
# Processes up to 20 emails per run
# Respects Microsoft Graph rate limits
```

---

## Planning Center Integration

### Setup

1. Get Planning Center API token
   - Sign in to Planning Center
   - Settings > API Tokens
   - Create new token
   - Copy token to `VITE_PLANNING_CENTER_API_TOKEN`

2. The app will automatically:
   - Look up contacts when user enters email
   - Auto-populate name and phone from Planning Center
   - Link prayers to Planning Center contacts

### Members List Mapping

The app supports mapping email subscribers to Planning Center lists. This allows users to view prayers filtered by specific list members.

**How it works:**

1. **Admin Configuration** (Admin > Planning Center List Mapping):
   - Search for an email subscriber
   - Select a Planning Center list (e.g., "Small Group A")
   - Map subscriber to list
   - Subscriber can now filter prayers by list members

2. **User Experience**:
   - If mapped, user sees member avatars in presentation mode
   - Can filter to show only prayers from their list members
   - Members are sorted alphabetically by last name
   - Handles suffixes (Jr., Sr., III) correctly

3. **Presentation Mode**:
   - Select "Members" content type to show member prayer updates
   - Select "All" to include members along with other prayers
   - Member updates appear in chronological order

**Edge Function Required:**
```bash
supabase functions deploy planning-center-lists
```

**Database Schema:**
```sql
-- email_subscribers table includes:
planning_center_list_id TEXT  -- Maps subscriber to PC list
```

### Disable (Optional)

If you don't use Planning Center, set token to empty string. App will work without it.

---

## ESV API and API.Bible (Memorize tab)

The **Memorize** tab loads passage text from the [Crossway ESV API](https://api.esv.org/) and, for additional translations, [API.Bible](https://api.bible/). **Listen** mode uses ESV passage audio only; other translations are text-only.

### ESV (required for ESV passages and listen)

```bash
supabase secrets set ESV_API_TOKEN=your_token_here
```

### API.Bible (KJV, NASB, LSB, NIV, NLT, CSB)

Register at [API.Bible](https://api.bible/), then set your API key and each text Bible ID (from `GET /v1/bibles` on the REST API):

```bash
supabase secrets set API_BIBLE_KEY=your_api_bible_key
supabase secrets set API_BIBLE_BIBLE_ID_KJV=...
supabase secrets set API_BIBLE_BIBLE_ID_NASB=...
supabase secrets set API_BIBLE_BIBLE_ID_LSB=...
supabase secrets set API_BIBLE_BIBLE_ID_NIV=...
supabase secrets set API_BIBLE_BIBLE_ID_NLT=...
supabase secrets set API_BIBLE_BIBLE_ID_CSB=...
```

Optional: `API_BIBLE_BASE_URL` (default `https://rest.api.bible`), `API_BIBLE_CACHE_TTL_DAYS` (default **14**).

Deploy after setting secrets:

```bash
supabase functions deploy scripture
supabase functions deploy scripture-audio
```

Each function’s [`deno.json`](../supabase/functions/scripture/deno.json) sets **`verify_jwt": false`** so MFA/localStorage logins (anon key only) can fetch passages. Re-deploy after changing that file.

Apply migration [`20260707120000_memorization_esv.sql`](../supabase/migrations/20260707120000_memorization_esv.sql) before testing (`supabase db push`). For admin-curated Memorize recommendations, also apply [`20260710200000_memorization_recommendations.sql`](../supabase/migrations/20260710200000_memorization_recommendations.sql), [`20260710210000_memorization_recommendation_categories.sql`](../supabase/migrations/20260710210000_memorization_recommendation_categories.sql) (categories + required `category_id`; existing rows backfill to **General**), [`20260710220000_apply_memorization_recommendation_placements.sql`](../supabase/migrations/20260710220000_apply_memorization_recommendation_placements.sql) (atomic verse move/reorder RPC), [`20260710230000_reorder_memorization_recommendation_categories.sql`](../supabase/migrations/20260710230000_reorder_memorization_recommendation_categories.sql) (atomic category reorder RPC), [`20260717120000_memorization_recommendations_multi_translation.sql`](../supabase/migrations/20260717120000_memorization_recommendations_multi_translation.sql) (allow non-ESV `translation` on curated recommendations), and [`20260711120000_seed_ibcd_memorization_recommendations.sql`](../supabase/migrations/20260711120000_seed_ibcd_memorization_recommendations.sql) (optional seed: IBCD counseling topics + verse references for the **Recommended** modal; categories A→Z by `display_order`), plus [`20260711130000_sort_ibcd_recommendation_categories_alpha.sql`](../supabase/migrations/20260711130000_sort_ibcd_recommendation_categories_alpha.sql) if the seed was already applied with topic-list order. Optional Edge Function secrets:

| Secret | Default | Purpose |
|--------|---------|---------|
| `ESV_CACHE_TTL_DAYS` | **7** | Drop stale `scripture_cache` rows older than this many days (ESV) |
| `API_BIBLE_CACHE_TTL_DAYS` | **14** | TTL for API.Bible cached passages |
| `ESV_CACHE_MAX_VERSES` | **500** | LRU verse budget across cached passages (oldest `cached_at` evicted first) |

Without `ESV_API_TOKEN`, ESV passages and listen mode fail until the secret is set. Without `API_BIBLE_KEY` and Bible IDs, non-ESV translations fail at fetch time; users can still manage lists in other translations if passages were previously cached.

### In-app feedback (Notion Site issues)

Current apps submit feedback through the Edge Function below. They do not read a GitHub token. Migration [`20261016160000_drop_github_feedback_columns.sql`](../supabase/migrations/20261016160000_drop_github_feedback_columns.sql) removes `admin_settings.github_token`, `github_repo_owner`, `github_repo_name`, and `enabled`. Older binaries that still select those columns are no longer supported.

1. Create a Notion internal integration and share the **Site issues** data source (`collection://53537498-ea76-4f4c-b7f6-38116d48419b`) with it.
2. On the **test** project only:

```bash
supabase secrets set NOTION_TOKEN=ntn_... --project-ref jcdhajfqtzipltvfslhu
# Optional override (default is Site issues data source id):
# supabase secrets set NOTION_SITE_ISSUES_DATA_SOURCE_ID=53537498-ea76-4f4c-b7f6-38116d48419b --project-ref jcdhajfqtzipltvfslhu
supabase functions deploy submit-feedback --project-ref jcdhajfqtzipltvfslhu
```

[`submit-feedback`](../supabase/functions/submit-feedback/index.ts) uses `verify_jwt: false` in [`deno.json`](../supabase/functions/submit-feedback/deno.json) so MFA/localStorage sign-in works (same pattern as scripture/recite). Do not deploy this function or `NOTION_TOKEN` to production until you intentionally roll out there.

Production web/native builds use [`environment.prod.ts`](../src/environments/environment.prod.ts) with `inAppFeedbackEnabled: true` once `submit-feedback` and `NOTION_TOKEN` are on the production Supabase project. Set the flag to `false` and ship if you need to hide **Send Feedback** without redeploying the function.

### xAI speech-to-text (Memorize Recite mode)

Recite mode uses server-side **xAI** speech-to-text (`POST https://api.x.ai/v1/stt`, model `grok-voice-transcribe-2.0`, about $0.10 per hour). Apply migration [`20260721120000_memorization_recite_mode.sql`](../supabase/migrations/20260721120000_memorization_recite_mode.sql) (includes `is_admin` fix, usage ledger, and admin usage RPC) if it is not already applied. There is no new migration for this provider change. Historical `whisper-1` rows in `memorization_recite_usage` stay as they are. The SQL is **idempotent** (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP … IF EXISTS`).

**Already applied?** `supabase db push` skips migrations recorded in `schema_migrations`. To upgrade an older deploy (e.g. RPC still required `mfa_session_start`), re-run the file manually:

```bash
supabase db execute -f supabase/migrations/20260721120000_memorization_recite_mode.sql
```

Or paste the file into the Supabase SQL editor. Safe to run multiple times.

If production briefly had a separate `20260721130000_recite_subscriber_mfa_auth` migration applied, its changes are merged into `120000`; you may mark that version reverted: `supabase migration repair --status reverted 20260721130000`.

Then:

```bash
# The function returns 503 until this secret exists. Do not put the key in git.
# Set it on TEST (jcdhajfqtzipltvfslhu) and, after that deploy is confirmed, on production (eqiafsygvfaifhoaewxi).
supabase secrets set XAI_API_KEY=your_xai_api_key --project-ref jcdhajfqtzipltvfslhu
```

`OPENAI_API_KEY` is no longer read by `transcribe-audio`. Leave it until Recite is confirmed on production, then remove it from both projects.

### Personal prayer Pray For

Apply migration [`20260726120000_personal_prayer_prayed_for_count.sql`](../supabase/migrations/20260726120000_personal_prayer_prayed_for_count.sql) for personal **`prayed_for_count`**, per-user **`personal_prayer_cooldown_hours`**, and RPC **`increment_personal_prayed_for_count`**. The SQL is **idempotent** (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP … IF EXISTS`).

**Fresh local DB:** `supabase db reset` (or `supabase db push` on a new project).

**Already applied incremental `20260727120000`–`20260727150000` files?** Those were consolidated into `20260726120000`. Mark them reverted so `db push` does not look for missing files:

```bash
supabase migration repair --status reverted 20260727120000 20260727130000 20260727140000 20260727150000
```

**Re-run the final schema** (safe any time):

```bash
supabase db execute -f supabase/migrations/20260726120000_personal_prayer_prayed_for_count.sql
```

Or paste the file into the Supabase SQL editor.

---

Enable the feature under **Admin → Settings → Content → Memorization Recite Mode**. **`XAI_API_KEY`** powers xAI Grok voice transcription (`transcribe-audio`). The GitHub Integration deploys the function code and does not set this secret. App-tracked usage (attempts, minutes, estimated cost) is stored in `memorization_recite_usage` without the admin secrets. New rows use model `grok-voice-transcribe-2.0` and `rate_usd_per_minute` `0.001667`. Empty transcripts return HTTP 422 and do not write a usage row.

---

## Deployment

### Supabase GitHub Integration (migrations + Edge Functions)

Both projects deploy through GitHub Integration on push to `main`. **TEST** `jcdhajfqtzipltvfslhu` is linked to `Kelemek/angular_prayerapp`. **Production** `eqiafsygvfaifhoaewxi` is linked to the fork `cp-church/angular_prayerapp` (enabled October 25, 2026), so production deploys when you click **Sync fork** on cp-church. Do not commit directly to the fork.

- **Migrations**: files under [`supabase/migrations/`](../supabase/migrations/). See [`supabase/MIGRATION_HISTORY.md`](../supabase/MIGRATION_HISTORY.md) before changing history on Cross Pointe projects.
- **Edge Functions**: only folders listed in [`supabase/config.toml`](../supabase/config.toml) as `[functions.<name>]` are deployed. Undeclared folders are ignored (integration logs show **No functions to deploy**). Each block sets **`verify_jwt`** for the gateway; match [`deno.json`](../supabase/functions/) and the manual `supabase functions deploy` flags documented below (login/MFA and `send-email` / `planning-center-lookup` use `verify_jwt = false`; group/PC JWT paths and cron-invoked jobs use `true` — cron still passes the **service_role** JWT from Vault).
- **Secrets** (API keys, `NOTION_TOKEN`, APNs, etc.) stay in the Supabase project dashboard; they are not read from git.
- **Not handled by the Integration**: deleting a removed function, setting new secrets, re-running an edited migration, and `config.toml` settings outside `[functions.*]`. `npm run check:deploy-gaps` (also run by the `.githooks/pre-push` hook, which `npm install` enables through `prepare`) lists these for the commits being pushed and prints the manual command for each ([`scripts/supabase-deploy-gaps.mjs`](../scripts/supabase-deploy-gaps.mjs)). It never blocks the push.

After changing `config.toml` or a function, push to `main` and confirm **Manage branches → main → View logs** lists function deploy steps. Manual deploy remains available: `supabase functions deploy <name> --project-ref jcdhajfqtzipltvfslhu` (add `--no-verify-jwt` only when `config.toml` has `verify_jwt = false` for that name).

### Vercel Deployment

#### Step 1: Connect to Vercel

```bash
npm install -g vercel
vercel login
vercel link
```

#### Step 2: Configure Environment

1. Go to Vercel dashboard
2. Project settings > Environment Variables
3. Add all variables from `.env.local` (without VITE_ prefix)

Example:
```
SUPABASE_URL=...
SUPABASE_ANON_KEY=...
AZURE_TENANT_ID=...
# etc
```

#### Step 3: Configure Build

Node.js: **`24.x`** for local, CI, and Vercel (`engines.node` in [`package.json`](../package.json), [`.nvmrc`](../.nvmrc), GitHub Actions). Vercel’s old **`22.x`** runtime was **22.22.2**, below Angular 22’s **22.22.3** minimum, so do not set `engines.node` back to `22.x`.

```bash
# Build command
npm run build

# Output directory
dist
```

#### Step 4: Deploy

```bash
# Deploy to staging
vercel

# Deploy to production
vercel --prod
```

### GitHub Actions Automation

Push to `main` branch automatically deploys to Vercel via GitHub Actions.

---

## Post-Deployment

### Verify Installation

- [ ] App loads at your domain
- [ ] Can submit prayer request
- [ ] Admin can login and approve
- [ ] Email notifications send

### Configure Domain

1. Go to Vercel project settings
2. Domains > Add domain
3. Point your domain to Vercel nameservers

### SSL Certificate

Vercel automatically provides free SSL. No additional setup needed.

### Monitoring

- **PostHog**: Product analytics, session replay, web vitals, and error tracking at [posthog.com](https://posthog.com). Set `posthogKey`, `posthogHost` (first-party proxy, e.g. `https://t.cp-church.org`), and `posthogUiHost` (`https://us.posthog.com` for US Cloud). See [`src/lib/posthog.ts`](../src/lib/posthog.ts). Vercel Analytics / Speed Insights are not used.
- **Supabase**: Monitor database at project dashboard; admin **Site Analytics** uses first-party page-view data in Postgres.

### Backups

Supabase backs up daily. To restore from that product backup:

1. Go to Supabase project
2. Database > Backups
3. Select backup and restore

The app also runs a **GitHub Actions** JSON dump ([`.github/workflows/backup-database-api.yml`](../.github/workflows/backup-database-api.yml), 2 AM CST). That job installs only `@supabase/supabase-js` and `ws` in a temp directory (not a full `npm ci`) so native modules such as `sharp` are not compiled on the runner. Restore from an artifact with [`.github/workflows/restore-database.yml`](../.github/workflows/restore-database.yml).

---

## Troubleshooting

### Build Fails

```bash
# Clear cache and rebuild
rm -rf node_modules package-lock.json .next dist
npm install
npm run build
```

### Email Not Sending

1. Check email queue: `SELECT * FROM email_queue WHERE status = 'failed'`
2. Check logs: GitHub Actions > process-email-queue workflow
3. Verify Microsoft 365 credentials in `.env`
4. Check email templates exist in database

---

## Next Steps

- Read [README.md](README.md) for product capabilities and doc index
- Read [TROUBLESHOOTING.md](TROUBLESHOOTING.md) for common issues
- Read [DEVELOPMENT.md](DEVELOPMENT.md) if you'll be coding
