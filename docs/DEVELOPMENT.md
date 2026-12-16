# Development Guide

For developers working on the Prayer App codebase.

## Table of Contents

1. [Architecture](#architecture) (includes [Public Routes](#public-routes), [Info Page](#info-page), and [Admin portal: nested settings](#admin-portal-nested-settings-cards-and-change-detection))
2. [Testing](#testing) (includes [Quality gate](#quality-gate))
3. [Code Quality](#code-quality)
4. [Performance](#performance)
5. [Timezone Implementation](#timezone-implementation)
6. [Prayer Encouragement (Pray For)](#prayer-encouragement-pray-for)
7. [Prayer group owners](#prayer-group-owners)
8. [Prayer Archiving System](#prayer-archiving-system)
9. [Contributing](#contributing)

---

## Architecture

### Toolchain (2026)

| Area | Version |
|------|---------|
| Angular | 22.x (standalone components, application builder) |
| TypeScript | 6.x |
| Node | **24.x** everywhere ([`.nvmrc`](../.nvmrc) is `24`, GitHub Actions `node-version: 24.x`, Vercel via `engines.node`). Angular 22 needs **≥ 24.15.0** on this line. Do not point Vercel at `22.x`: that image was **22.22.2**, below Angular’s **22.22.3** minimum. |
| Capacitor | 8.4.x (iOS/Android) |
| Tailwind | 4.3.x |
| Unit tests | Vitest 4.1 + @testing-library/angular |
| Edge Functions | Deno (`Deno.serve`; `supabase-js` pinned in [`supabase/functions/deno.json`](../supabase/functions/deno.json)) |

After Capacitor dependency bumps, run **`npm run cap:sync`** (or `cap:dev` / `cap:prod`) before native builds.

### Appearance themes

Home **Settings** and the presentation settings modal share two [`theme-select-dropdown`](../src/app/components/theme-select-dropdown/theme-select-dropdown.component.ts) controls: **Family** and **Mode** (options in [`theme-options.ts`](../src/app/lib/theme-options.ts)). Families: **Default**, **High Contrast**, **Blossom**, **Christmas**. Modes: **Light**, **Dark**, **System**. Persistence uses `themeFamily` and `themeMode` in localStorage and in `email_subscribers.client_preferences` jsonb (alongside other keys). A one-time read migrates legacy single-key `theme` strings; no SQL migration.

[`ThemeService`](../src/app/services/theme.service.ts) resolves **family + mode** to overlay classes on `html`: Default → standard `light` / `dark` (with `dark` class for dark); High Contrast → **`day`** (light) or **`dark` + `black`** (Night); Blossom → **`blossom`** or **`dark` + `blossom-dark`**; Christmas → **`christmas-light`** or **`dark` + `christmas-dark`**. **`day`** is a **high-contrast light** stack (cool slate page, white cards, strong chrome) and is **not** the same as Default Light’s warm cream. Modal shells and settings/help scroll wells use the same **page tint vs card** split via `html.day` rules in [`styles.css`](../src/styles.css) (not the default cream body + green modal borders). **System** mode follows `prefers-color-scheme` *within the selected family* (for example Christmas + System picks Christmas Light or Christmas Dark). Light-mode `@utility` grays, text, borders, and primary button greens/blues read **`--theme-*` bridge variables** on `:root`; each overlay replaces those variables plus `@theme` church/primary tokens, modal/settings chrome, safe-area strips, and seasonal accents. Surface overrides also live at the end of [`styles.css`](../src/styles.css). The boot script in [`src/index.html`](../src/index.html) mirrors the same resolution before Angular loads; [`ThemeService`](../src/app/services/theme.service.ts) keeps the meta tag in sync when the preference changes.

**Supabase migration history:** This repo’s TEST/prod databases often land SQL via `supabase db query -f` and `migration repair` instead of `db push`. Filenames must match `supabase_migrations.schema_migrations` before Supabase GitHub Integration. Odd 8-digit versions and hour-24–32 timestamps are intentional; re-stamp rename table and operator rules live in [`supabase/MIGRATION_HISTORY.md`](../supabase/MIGRATION_HISTORY.md). **Edge Functions on GitHub Integration** deploy only when declared under `[functions.*]` in [`supabase/config.toml`](../supabase/config.toml) (see [SETUP.md](SETUP.md#supabase-github-integration-migrations--edge-functions)). `npm run check:deploy-gaps` lists what a push needs beyond the Integration (deletes, secrets, edited migrations).

**Native hybrid boot**: On a cold start, the installed app loads bundled `webDir`, bootstraps Angular, then [`maybeRedirectNativeToLiveSite`](../src/lib/capacitor-live-boot.ts) in [`main.ts`](../src/main.ts) probes production `appUrl` and navigates there when online (so a blocked redirect never leaves a blank bundled WebView). [`siteAuthGuard`](../src/app/guards/site-auth.guard.ts) will not show home until auth `loading$` is false. After that, the guard calls [`checkBlockedStatusInBackground`](../src/app/services/admin-auth.service.ts). The same method runs on window `focus`. It returns immediately when `userSubject` has no trimmed email, so a logged-out focus does not query `email_subscribers` as anon. With a known email it selects `is_blocked` at most once a minute and logs the session out when that row is blocked. A saved MFA email is marked signed in before `getSession()`, and a 2.5s budget opens the shell if restore is still hung. [`whenAuthLoadingFinishes`](../src/lib/auth-loading-gate.ts) waits for that flag without unsubscribing in the same turn, which crashed bootstrap when the flag was already false. The admin-status query does not keep `loading$` true. Most UI changes ship via web deploy without a store update. [`capacitor.config.ts`](../capacitor.config.ts) sets `allowNavigation` for `cpprayer.cp-church.org`; optional `.env.capacitor` `CAPACITOR_SERVER_URL` points a dev build at `ng serve`.

**RLS Phase 2 (JWT lockdown)**: After migration [`20261015180000_rls_phase2_jwt_lockdown.sql`](../supabase/migrations/20261015180000_rls_phase2_jwt_lockdown.sql) (idempotent; includes member writes and approval-link RPCs), signed-in PostgREST calls require a Supabase JWT (anon MFA bypass policies removed). [`20261016140000_rls_lockdown_leftover_policies.sql`](../supabase/migrations/20261016140000_rls_lockdown_leftover_policies.sql) drops older allow-all policies that were still OR'd with those rules, and adds the own-row and admin policies the app still calls. [`20261016150000_member_prayer_update_author.sql`](../supabase/migrations/20261016150000_member_prayer_update_author.sql) records `member_prayer_updates.author_email` and limits update and delete to that email or an admin. `admin_settings.updates_allowed` and `deletions_allowed` stay UI rules for community prayers ([`prayer-card-permissions.ts`](../src/app/lib/prayer-card-permissions.ts)). Admin email and push use `admin_notification_recipients()` so a member does not select full admin subscriber rows. [`SupabaseDataAccessGateService`](../src/app/services/supabase-data-access-gate.service.ts) (`ready$`, `waitForReady`) is the canonical wait; [`supabase-jwt-readiness.ts`](../src/lib/supabase-jwt-readiness.ts) holds pure JWT helpers. Use [`SupabaseService.getClientWhenReady()`](../src/app/services/supabase.service.ts) before `client.from()` when the user may be signed in; `directQuery` / `directMutation` / `getRestAuthorizationBearer` already await the gate. Raw REST (manual backup) uses [`resolveSupabaseRestBearer`](../src/lib/supabase-rest-bearer.ts). See [`RLS_PHASE2_ANON_AUDIT.md`](RLS_PHASE2_ANON_AUDIT.md).

**RLS Phase 3**: Migrations `20261017140000` through `20261017200000` are on test `jcdhajfqtzipltvfslhu` and production `eqiafsygvfaifhoaewxi`. [`RLS_PHASE3.md`](RLS_PHASE3.md) lists the anonymous grants that remain. After [`20261017200000_rls_phase3_default_function_privileges.sql`](../supabase/migrations/20261017200000_rls_phase3_default_function_privileges.sql), a new function created by `postgres` does not receive `PUBLIC` execute. Each function migration must revoke `PUBLIC` and anon, then grant execute only to the roles that need it.

**RLS Phase 4**: [`20261018180000_church_member_flag.sql`](../supabase/migrations/20261018180000_church_member_flag.sql) and [`20261018190000_church_member_rls.sql`](../supabase/migrations/20261018190000_church_member_rls.sql) add `is_church_member` and require it for church data. A new Planning Center person is inserted by [`register-planning-center-member`](../supabase/functions/register-planning-center-member/index.ts), not by a browser insert. Prayer groups live in [`20261018200000_prayer_groups.sql`](../supabase/migrations/20261018200000_prayer_groups.sql) and [`prayer-group.service.ts`](../src/app/services/prayer-group.service.ts). Group prayer/update/answered notifications use the same `approved_prayer` / `approved_update` / `prayer_answered` templates as admin subscriber broadcast, but [`notify-group-activity`](../supabase/functions/notify-group-activity/index.ts) queues one row per **other group member** (service role) instead of all `email_subscribers`. Group **invites** load the **`group_welcome`** template and send immediately via `send-email` (not the queue). [`20261019220000_prayer_groups_feature_flag.sql`](../supabase/migrations/20261019220000_prayer_groups_feature_flag.sql) adds `email_subscribers.prayer_groups_enabled` (default **false**), `prayer_groups_enabled()`, and ties `is_prayer_group_member()` to that flag so production can ship group schema with the UI off until an admin enables the account in **Edit Subscriber** or the person is invited to a group ([`20261020000100_invite_enables_prayer_groups.sql`](../supabase/migrations/20261020000100_invite_enables_prayer_groups.sql)). **Initial rollout:** per-account toggles in Admin → Email Subscribers for beta testers. **GA (enable for everyone):** run a one-time backfill, e.g. `UPDATE public.email_subscribers SET prayer_groups_enabled = true WHERE coalesce(is_blocked, false) = false;` (optionally set `ALTER COLUMN … DEFAULT true` for new signups). The column and `prayer_groups_enabled()` can stay as the long-term kill switch; removing the gate later would mean dropping the check from `is_prayer_group_member()` and simplifying the app gating in [`prayer-groups-feature.ts`](../src/app/lib/prayer-groups-feature.ts). The Groups tab reads `groups$`, `prayers$`, and `updates$` from that service (cache-first catalog load in [`prayer-group-catalog-load-wire.ts`](../src/app/lib/prayer-group-catalog-load-wire.ts), same pattern as community/personal catalogs). Home shows them on the Groups tab when `UserSessionData.prayerGroupsEnabled` is true. Request includes Group Prayer when the signed-in person belongs to a group and the flag is on. Group prayer cards honor the same Settings → Prayer encouragement on cards toggles and personal or member cooldown as personal prayers; counts use `increment_group_prayer_prayed_for_count`. Applied on test `jcdhajfqtzipltvfslhu` on October 18, 2026. Applied on production `eqiafsygvfaifhoaewxi` on October 21, 2026. See [`RLS_PHASE4.md`](RLS_PHASE4.md).

**Group-only church isolation (round 3):** Migrations `20261021260000` through `20261021320000` are on TEST `jcdhajfqtzipltvfslhu` and, as of October 21, 2026, production `eqiafsygvfaifhoaewxi`. Membership columns `is_church_member` and `church_downgraded_at` change through `admin_upgrade_to_church_member` and `admin_downgrade_to_group_only`, which set `prayerapp.membership_rpc` for that transaction. A direct PostgREST update of those columns raises. Downgrade deletes `community`, `pc_member`, and `prompt` reminders, and pending church `email_queue` rows for that recipient. Group templates stay queued. Rule 7b lives only in `email_queue_reject_group_only_church_mail`: a group template is queued, a group-only subscriber is skipped with `RETURN NULL`, and a missing subscriber row is queued for `approved_prayer`, `approved_update`, and `prayer_answered` but skipped for the two blast keys. Rule 8: `is_church_member` and `is_prayer_group_member` return false with no JWT. `is_church_member_row` and `is_prayer_group_member_row` are not granted to `anon` or `authenticated`. Transfer, remove, last-account delete, and downgrade call those row helpers for the other person. Granted `is_prayer_group_owner` and `is_any_prayer_group_member` use the same caller-email guard. Rate limits, invite sendability, and notify dedupe are `consume_rate_limit`, `assert_group_invite_sendable`, and `claim_group_activity_notify`. Group notify consumes the actor budget when there is email or push delivery. `claim_group_activity_notify` runs once per recipient before both channels, so a retry does not send a second push. [`clearChurchContentStorage`](../src/app/lib/church-content-cache.ts) is the call site that clears Preferences. It returns `{ layers }` and [`ChurchContentCacheService.clear`](../src/app/services/church-content-cache.service.ts) does not wait on that promise. Church storage keys live in [`church-content-cache-keys.ts`](../src/app/lib/church-content-cache-keys.ts). Home uses `churchContentVisible`. Reminder and group-activity push taps wait for `sessionInitialized$`. Reminders then use `churchPushTarget`. An offline native cold start keeps running the JS that was bundled in the store build until the next online start, so Preferences church keys can remain until that start. Native store builds were not rebuilt; online devices load the live site. Probes: [`scripts/sql/prayer-groups-security-round3.sql`](../scripts/sql/prayer-groups-security-round3.sql).

**Group-only church isolation (round 2):** Migrations `20261021200000` through `20261021250000` fix the privilege trigger (`is_admin(text)`), tombstone block/downgrade across delete, `email_templates.is_group` queue gating, admin-only template reads (subscriber welcome in `send-email`), scoped membership helpers, and column grants plus `set_group_prayer_status` on `group_prayers`. Client cache clear includes Cache Storage, IndexedDB, and Preferences via [`church-content-cache-layers.ts`](../src/app/lib/church-content-cache-layers.ts). Probes: [`scripts/sql/prayer-groups-security-round2.sql`](../scripts/sql/prayer-groups-security-round2.sql). Applied on TEST `jcdhajfqtzipltvfslhu` on October 21, 2026 with redeploy of `send-email`, `notify-group-activity`, and `register-planning-center-member`. Applied on production `eqiafsygvfaifhoaewxi` on October 21, 2026.

**Group-only church isolation (follow-up):** Migrations `20261021140000` through `20261021170000` reject church `email_queue` inserts to group-only addresses (service-role group mail still allowed), drop `email_subscribers_delete_own` and `email_subscribers_insert_own`, freeze privilege columns on UPDATE, and require current group membership plus immutable identity on `group_prayer_updates`. Planning Center church calls use [`requireChurchMemberCaller`](../supabase/functions/shared/reject-group-only-caller.ts) after `auth.getUser`. Login lookup is a separate boolean path with a resume token in [`login-lookup-gate.ts`](../supabase/functions/planning-center-lookup/login-lookup-gate.ts). The client waits for [`sessionInitialized$`](../src/app/services/user-session.service.ts) before church routes, Home Church tab, and cache clear via [`ChurchContentCacheService`](../src/app/services/church-content-cache.service.ts). Presentation mixed-use for group-only is `groups`/`personal` only ([`church-member-access.ts`](../src/app/lib/church-member-access.ts), [`presentationAccessGuard`](../src/app/guards/presentation-access.guard.ts)). Applied on TEST `jcdhajfqtzipltvfslhu` on October 21, 2026 with `supabase db query --linked` and a redeploy of `planning-center-lists` and `planning-center-lookup`. SQL checks: [`scripts/sql/prayer-groups-security-checks.sql`](../scripts/sql/prayer-groups-security-checks.sql). Applied on production `eqiafsygvfaifhoaewxi` on October 21, 2026.

**Email queue and session writes**: Migration [`20261016200000_lock_email_queue_and_session_writes.sql`](../supabase/migrations/20261016200000_lock_email_queue_and_session_writes.sql) restricts `email_queue` inserts to a signed-in admin. A person requesting an account calls [`notify-account-approval`](../supabase/functions/notify-account-approval/index.ts) ([`email-notification.service.ts`](../src/app/services/email-notification.service.ts)). That function accepts the call only when the signed-in email matches the request, then calls `enqueue_account_approval_admin_emails()` (service role only, [`20261016210000_account_approval_notify_one_query.sql`](../supabase/migrations/20261016210000_account_approval_notify_one_query.sql)). A repeat within an hour returns no queue rows and no push recipients. The hour is `account_approval_requests.admin_notified_at`, claimed in the same update that loads the pending request. Otherwise one admin query queues the notice and returns the push recipients. The browser receives a queue count. Push then goes to [`send-push-notification`](../supabase/functions/send-push-notification/index.ts) as a title, body, and address list chosen on the server. That function accepts a caller-supplied address list from the service role or a signed-in admin. A member reaches only admins with admin push enabled. Account-approval and `notify_admins` links must be the production or local `/admin` URL. Personal prayer reorder and badge writes require the session email. `admin_notification_recipients()` is for a signed-in subscriber or admin. [`send-email`](../supabase/functions/send-email/index.ts) accepts a composed message from the service role or a signed-in admin. A member prayer, update, or deletion notice uses `action: notify_admins`, which sends only to admins from a fixed template.

**Auth dual-run (Supabase user link)**: [`verify-code`](../supabase/functions/verify-code/index.ts) returns `auth_resume_token` after successful `admin_login` MFA; clients store it via [`auth-storage-keys.ts`](../src/lib/auth-storage-keys.ts). [`resume-auth-link`](../supabase/functions/resume-auth-link/index.ts) requires that token; both edge handlers mint magic links through [`mint-subscriber-magic-link.ts`](../supabase/functions/shared/mint-subscriber-magic-link.ts). Init restore flow: [`admin-auth-session-restore.ts`](../src/lib/admin-auth-session-restore.ts) + [`AdminAuthService`](../src/app/services/admin-auth.service.ts) (`refreshSession` when MFA is present but `getSession` is empty, then `ensureSubscriberAuthOnLoad`). If that check finishes with a saved MFA email and no matching Supabase session, startup calls `logout()` so the next church code can create the Auth user. A timed-out session read does not, and neither does a subscriber link that is still running when its startup deadline fires. That in-flight link is checked again when it finishes. A link that reports success keeps the saved login. A finished link that did not create a session, with a completed session read that still does not match, calls `logout()`. Migration [`20261008030000_backfill_email_subscribers_auth_user_id.sql`](../supabase/migrations/20261008040221_backfill_email_subscribers_auth_user_id.sql) links existing `auth.users` to `email_subscribers` by email without a client login. Optional env `AUTH_RESUME_HMAC_SECRET`. Native: [`native-auth-storage-bridge.ts`](../src/lib/native-auth-storage-bridge.ts). Logout still writes the native revoked flag after a Preferences timeout, and records the same flag in `localStorage` so that origin will not hydrate a bridge the native write failed to delete. Live redirect persists bundled MFA only after a forced read shows the native revoked flag is clear. Re-login clears the same-origin revoked marker immediately, and hydrate will not wipe that login when the native revoke timestamp is older or while a legacy `true` flag is still being removed. Rows with `auth_linked_at IS NULL` still need a client JWT or resume token unless only the DB backfill applied.

### Project Structure

```
src/
├── app/
│   ├── components/
│   │   ├── home/                    # Home page
│   │   ├── admin/                   # Admin dashboard
│   │   ├── prayer-cards/            # Prayer display components
│   │   ├── pending-*/               # Admin approval cards

│   │   └── ...other components
│   ├── pages/
│   │   ├── admin/                   # Admin portal
│   │   ├── home.component.ts        # Main app page (shell; template in home.component.html)
│   │   ├── home.component.html
│   │   ├── home.component.css
│   │   ├── info/                    # Info/landing page (public, /info)
│   │   └── ...other pages
│   ├── services/
│   │   ├── supabase.service.ts      # Database client
│   │   ├── prayer.service.ts        # Prayer facade (community + personal)
│   │   ├── admin-data.service.ts    # Admin operations
│   │   ├── email-notification.service.ts # Email queue

│   │   ├── user-session.service.ts  # Auth & session
│   │   └── ...other services
│   ├── guards/
│   │   ├── admin.guard.ts           # Admin access control
│   │   └── site-auth.guard.ts       # General auth
│   ├── types/
│   │   ├── prayer.ts                # Prayer interfaces
│   │   └── ...other types
│   ├── app.component.ts             # Root component
│   └── app.routes.ts                # Route definitions
├── environments/
│   ├── environment.ts               # Development config
│   └── environment.prod.ts          # Production config
├── lib/
│   ├── supabase.ts                  # Supabase client config
│   └── ...utilities
└── main.ts                           # Bootstrap
```

Returning to a background Safari tab runs change detection in [`app.component.ts`](../src/app/app.component.ts) on the hidden-to-visible edge, and again when the back-forward cache restores a visible page. A restore while the document is still hidden leaves that edge armed for the next show. A short reflow makes WebKit paint a layer it dropped while the tab was frozen.

### Public Routes

| Path | Guard | Purpose |
|------|--------|--------|
| `/` | siteAuthGuard | Home – prayer list, filters, prompts, personal, memorize |
| `/info` | none | Info/landing page – app overview, CTAs, feature preview |
| `/login` | none | Login / MFA verification |

### Login Page

The **login page** (`/login`) handles MFA email verification and first-time subscriber registration:

- **MFA flow**: Email → verification code → post-verify routing (existing subscriber, registration form, or pending approval). [`send-verification-code`](../supabase/functions/send-verification-code/index.ts) emails the code and stores an HMAC-SHA256 of it (pepper is the service-role key; see [`verification-code-hash.ts`](../src/lib/verification-code-hash.ts)). [`verify-code`](../supabase/functions/verify-code/index.ts) compares that hash. When the configured test account signs in, that function emails admins only if the request origin is the production site (`https://cpprayer.cp-church.org`); local and other hosts do not send it. The fixed tester codes are not part of anonymous or member select on `admin_settings`. [`get_test_account_login_codes()`](../supabase/migrations/20261016180000_test_account_login_codes.sql) returns them to an admin session or to the configured tester account. `verification_codes` has no anon or authenticated grants. Manual backup skips that table.
- **Phase model**: [`login-phase.ts`](../src/app/lib/login-phase.ts) defines `LoginPhase` (`email`, `mfa`, `registration`, `pending_approval`, `blocked`). The template switches on `phase.kind`; `?blocked=true` can show the blocked UI even on the email phase.
- **Coordinators** (page-scoped providers on [`login.component.ts`](../src/app/pages/login/login.component.ts)):
  - [`login-mfa.coordinator.ts`](../src/app/services/login-mfa.coordinator.ts) — send/verify/resend MFA, `sessionStorage` restore, code sanitization, post-verify phase transitions.
  - [`login-lifecycle.coordinator.ts`](../src/app/services/login-lifecycle.coordinator.ts) — `ngOnInit`: branding, query params (`returnUrl`, `email`, `sessionExpired`, `blocked`), `requireSiteLogin$`, code length, pending MFA session restore, authenticated admin redirect.
  - [`login-auth.coordinator.ts`](../src/app/services/login-auth.coordinator.ts) — Supabase/Planning Center after MFA (`resolvePostVerificationFlow`, `saveNewSubscriber`, `fetchVerificationCodeLength`).
- **Shell**: [`login-page-shell.ts`](../src/app/lib/login-page-shell.ts) exposes `shell.handlers` (submit email, verify MFA, save registration, reset) and `shell.isValidEmail()`; the page implements [`login-page-bindings.ts`](../src/app/services/login-page-bindings.ts) for coordinator host binding. [`login-coordinator-wiring.ts`](../src/app/services/login-coordinator-wiring.ts) centralizes `bindLoginPageCoordinators` (used by the page constructor) and `createLoginCoordinators` (tests / manual setup).
- **Child components**: [`login-page-layout`](../src/app/components/login-page-layout/login-page-layout.component.ts) (gradient + centered column), [`login-header`](../src/app/components/login-header/login-header.component.ts) (branding + info link), [`login-phase-panels`](../src/app/components/login-phase-panels/login-phase-panels.component.ts) (phase `@switch` delegating to [`login-email-form`](../src/app/components/login-email-form/login-email-form.component.ts), [`login-mfa-panel`](../src/app/components/login-mfa-panel/login-mfa-panel.component.ts), [`login-registration-form`](../src/app/components/login-registration-form/login-registration-form.component.ts), and [`login-account-status`](../src/app/components/login-account-status/login-account-status.component.ts)). MFA focus uses `LoginPhasePanelsComponent.focusMfaInput()` → `LoginMfaPanelComponent.focusCodeInput()` on the page.
- **Template**: [`login.component.html`](../src/app/pages/login/login.component.html) / [`login.component.css`](../src/app/pages/login/login.component.css) (same external-template pattern as Home and Presentation).

### Info Page

The **info page** (`/info`) is a public landing/overview. It is used to introduce the app and drive installs:

- **Hero + CTAs**: [`info-hero-section`](../src/app/components/info-hero-section/info-hero-section.component.ts) — title, verse, Web / App Store / Play Store buttons with QR tiles; owns store URLs and `window.open` handlers.
- **Interactive preview**: [`info-feature-overview`](../src/app/components/info-feature-overview/info-feature-overview.component.ts) composes [`info-mock-app-header`](../src/app/components/info-mock-app-header/info-mock-app-header.component.ts) (Help, **Search** toggle, Settings, Pray, Request), a collapsed [`info-mock-search-bar`](../src/app/components/info-mock-search-bar/info-mock-search-bar.component.ts) revealed by the header Search chip (`#info-mock-search-panel`), [`info-home-filter-preview-tabs`](../src/app/components/info-home-filter-preview-tabs/info-home-filter-preview-tabs.component.ts) (**Church** → **Group** → **Personal** → **Memorize**), [`info-home-filter-preview-groups-filters`](../src/app/components/info-home-filter-preview-groups-filters/info-home-filter-preview-groups-filters.component.ts) (+ / Current / Answered / Total / sample group chips), and [`info-home-filter-preview-panels`](../src/app/components/info-home-filter-preview-panels/info-home-filter-preview-panels.component.ts) (`@switch` for Current/Answered/Archived/Total/Prompts/Groups/Personal/Memorize; **Members** is Home-only when a Planning Center list is mapped). **Group** chips filter the mock only; the first **Group** tab visit and **+** open [`info-preview-groups-modal`](../src/app/components/info-preview-groups-modal/info-preview-groups-modal.component.ts). Explanation modals in [`info-preview-modals`](../src/app/components/info-preview-modals/info-preview-modals.component.ts) on shared [`modal-shell`](../src/app/components/modal-shell/modal-shell.component.ts). The host is a sibling of `.info-page-body` on [`info.component.html`](../src/app/pages/info/info.component.html) so the book-page `zoom` / overflow frame cannot clip the overlay. Memorize **Add Verses** / **Bible Books** / **Recommended** chips emit `memorizeAction` explanations via [`info-preview-memorize-action-modal`](../src/app/components/info-preview-memorize-action-modal/info-preview-memorize-action-modal.component.ts). Tapping the sample verse card emits `memorizePractice` and opens [`info-preview-memorize-practice-modal`](../src/app/components/info-preview-memorize-practice-modal/info-preview-memorize-practice-modal.component.ts), a five-slide carousel (Type, Initials, Word, Reorder, Recite) whose light and dark screenshots follow the Info page theme (`html.dark`) from [`public/info/memorize-practice/light/`](../public/info/memorize-practice/light/) and [`public/info/memorize-practice/dark/`](../public/info/memorize-practice/dark/). Slide copy, theme path helper (`memorizePracticeSlideSrc`), and navigation helpers live in [`info-memorize-practice-preview.ts`](../src/app/lib/info-memorize-practice-preview.ts). Preview types, `isPublicPreviewFilter()`, `isPublicAreaPreviewFilter()`, `isGroupsAreaPreviewFilter()`, and `isMemorizePreviewFilter()` in [`info-home-filter-preview.types.ts`](../src/app/lib/info-home-filter-preview.types.ts). Info preview TestBed specs auto-discover `info-*` component folders via [`info-preview-component-resources.spec-helper.ts`](../src/app/components/info-preview-component-resources.spec-helper.ts).
- **Page shell**: [`info.component.ts`](../src/app/pages/info/info.component.ts) — theme toggle, book/TV layout ([`info.component.css`](../src/app/pages/info/info.component.css)), branding subscription only.

### Memorize (ESV + API.Bible)

The **Memorize** tab on [`home.component.ts`](../src/app/pages/home/home.component.ts) is a personal scripture memorization module (ported from [Kelemek/Prayer_App](https://github.com/Kelemek/Prayer_App), adapted for single-tenant email scope). Passage text: **ESV** via Crossway API; **KJV, NASB, LSB, NIV, NLT, CSB** via API.Bible. **Listen** is ESV-only.

- **Data**: [`memorized_items`](../supabase/migrations/20260707120000_memorization_esv.sql) stores verse **references** per `user_email` (`text` is empty for `kind = 'verse'`; Bible-books lists keep book names in `text`). RLS: JWT ownership for `authenticated` sessions and **`anon`** access for MFA/localStorage logins (same pattern as `user_prayer_hour_reminders`). [`scripture_cache`](../supabase/migrations/20260707120000_memorization_esv.sql) stores passage text keyed by `(reference, translation)` — `reference` is USFM when parseable (`JHN.3.16`); cache reads fall back to legacy human-readable keys for older rows. `verse_count` per row, computed by [`cache-utils.ts`](../supabase/functions/scripture/cache-utils.ts) (imported from the scripture function; same counts as the previous inlined copy), and `prune_scripture_cache` (~**500**-verse LRU via `cached_at`, refreshed on cache hits; ESV TTL **7** days via `ESV_CACHE_TTL_DAYS`, API.Bible TTL **14** days via `API_BIBLE_CACHE_TTL_DAYS`; cap **`ESV_CACHE_MAX_VERSES`** default **500**). Practice and add-verse flows fetch text through the `scripture` Edge Function (cache hit or upstream API). Preferred translation persists in `localStorage` via [`MemorizationService`](../src/app/services/memorization.service.ts). Admin-curated suggestions live in [`memorization_recommendations`](../supabase/migrations/20260710200000_memorization_recommendations.sql) (`reference` + `translation`; all supported Bible codes after [`20260717120000_memorization_recommendations_multi_translation.sql`](../supabase/migrations/20260717120000_memorization_recommendations_multi_translation.sql)) with required `category_id` → [`memorization_recommendation_categories`](../supabase/migrations/20260710210000_memorization_recommendation_categories.sql) (ordered categories; verses ordered within each category). Fresh installs can apply [`20260711120000_seed_ibcd_memorization_recommendations.sql`](../supabase/migrations/20260711120000_seed_ibcd_memorization_recommendations.sql) to pre-populate counseling topics and ESV references from Jim Newheiser / IBCD (*Approximately 100 Go-to Texts for Biblical Counseling*). Managed under **Admin → Settings → Content → Memorize Recommendations**.
- **Services**: [`MemorizationService`](../src/app/services/memorization.service.ts) (CRUD, practice stats, in-progress sessions); [`MemorizationRecommendationsService`](../src/app/services/memorization-recommendations.service.ts) (cached categories + curated verses, category CRUD/reorder, invalidate on admin writes; home **Recommended** modal force-reloads on open; overlapping loads are generation-guarded; verse placements and category reorder persist via atomic RPCs `apply_memorization_recommendation_placements` / `reorder_memorization_recommendation_categories`); [`ScriptureService`](../src/app/services/scripture.service.ts) calls Edge Functions `scripture` and `scripture-audio`. **Recite mode** (when enabled in **Admin → Settings → Content → Memorization Recite Mode**): [`MemorizationReciteSettingsService`](../src/app/services/memorization-recite-settings.service.ts) reads `admin_settings.memorization_recite_enabled`; [`MemorizationReciteService`](../src/app/services/memorization-recite.service.ts) records audio and POSTs `reference` to Edge Function [`transcribe-audio`](../supabase/functions/transcribe-audio/index.ts) (xAI speech-to-text, model **grok-voice-transcribe-2.0**, secret **`XAI_API_KEY`**); alignment in [`memorizationReciteAlignment.ts`](../src/app/lib/memorization/memorizationReciteAlignment.ts) (re-export barrel; tokenize/match/display/align libs under [`memorization-recite-*.ts`](../src/app/lib/memorization/)). Available only for **single-verse** references (`isSingleVerseScriptureReference`). Usage logged in `memorization_recite_usage`. The function calls `auth.getUser()` only when the bearer JWT payload has a non-empty `sub` ([`auth-email.ts`](../supabase/functions/transcribe-audio/auth-email.ts)). MFA and email-code clients send the anon key, which has no `sub`, so those requests skip `getUser` and use the existing `user_email` subscriber check. [`get_memorization_recite_usage_summary`](../supabase/migrations/20261016170000_recite_usage_admin_session.sql) requires the signed-in admin session; an email argument is not enough. The admin panel no longer shows OpenAI spend; use the OpenAI usage dashboard.
- **UI**: `memorization-action-bar` (**Add Verses**, **Bible Books**, **Recommended**), `memorized-verse-card` and `memorization-recommendation-card` (reference cards; desktop hover / mobile long-press opens `scripture-hover-preview` for passage text without replacing tap-to-practice / tap-to-add; template in [`scripture-hover-preview.component.html`](../src/app/components/scripture-hover-preview/scripture-hover-preview.component.html); placement/cache helpers in [`scripture-hover-preview-layout.ts`](../src/app/lib/scripture-hover-preview-layout.ts) and [`scripture-hover-preview-cache.ts`](../src/app/lib/scripture-hover-preview-cache.ts); popover portals to `body` at `z-[220]` so it stacks above the Recommended modal; hover allows pointer into the popover to scroll; long-press cancels on move and stays open until backdrop/Escape (lift suppresses click only); only one preview open at a time; admin Memorize Recommendations rows preview on the reference text the same way), `memorization-recommendations-modal` (categories as collapsed-by-default accordions; expand to tap verses or see **Already added**; Capacitor scroll lock so only the modal scroller moves), `add-memorized-verse-modal`, `add-memorized-bible-books-modal`, `memorization-practice-session`, `bible-passage-picker-modal` (verse grid cells wrap `scripture-hover-preview` for single-verse passage text; same hover/long-press behavior as Memorize cards; Escape dismisses preview before closing the picker), `bible-translation-picker` (fixed menu in the verse-memorization translation bottom sheet so `.modal-panel-edge` overflow does not clip it; placement uses the CSS max-height so the list stays against the field on mobile), `scripture-attribution`, `memorization-recommendations-manager` (Content tab: categories + verses per category; drag verses between category lists to reassign). Mastery groups (`learning` / `practicing` / `mastered`) via [`memorization-mastery.ts`](../src/app/lib/memorization/memorization-mastery.ts): under 3 completed sessions, 3 through 9, and 10 or more. [`memorize-progress-stars`](../src/app/components/memorize-progress-stars/memorize-progress-stars.component.ts) draws ten stars from `countCompletedSessions` on cards, the table **Progress** column, and the practice finished screen. The newest star pops unless `prefers-reduced-motion` is set. **Mastered** overlays the row at 10. The table sorts that column by completed-session count. Saved sorts of `sessions` or `mastery` load as `progress`. **Admin → Settings → Analytics** shows site-wide mastery totals (same thresholds) via [`AnalyticsService.getStats()`](../src/app/services/analytics.service.ts) selecting `memorized_items.practice_sessions`. Visual palette matches [Prayer_App](https://github.com/Kelemek/Prayer_App): soft blue primary actions (`bg-blue-100` / `text-blue-800`), solid `blue-600` grid selections, `#0047AB` active Memorize filter ring. Passage picker keeps gospel_presentation scroll behavior (single inner scroller, inline verses, `scrollIntoView` on expand/chapter). Practice auto-scroll keeps the current blank on screen: word mode above the choice footer, type/initials above the keyboard (initials also below the sticky cue header) via [`memorizationScrollIntoPractice.ts`](../src/app/lib/memorization/memorizationScrollIntoPractice.ts). Type/initials hidden practice input uses `name="search"` inside an `autocomplete="off"` form (and hides WebKit contacts autofill buttons) to discourage iOS Safari’s **AutoFill Contact** accessory; it is a 1px near-invisible strip (not `opacity: 0` / `pointer-events: none`, which WebKit focuses without opening the keyboard). Home keeps a pre-mounted **keyboard bridge** input and, when resuming an in-progress type/initials round, focuses it on the verse-card tap *before* mounting the session ([`memorizationKeyboardPractice.ts`](../src/app/lib/memorization/memorizationKeyboardPractice.ts)); **`openMemorizationPractice`** then **`detectChanges()`** so the session mounts in the same turn and takes focus. Starting either mode from the mode picker still focuses the practice input in that button’s gesture. **Practice strict mode** (User Settings → **Memorization practice**): `email_subscribers.memorization_strict_mode` (default false) synced through [`UserSessionService`](../src/app/services/user-session.service.ts). Standard mode auto-reveals a blank after three consecutive wrong answers in Type, Initials, and Word modes; strict mode keeps the red error flash until the user answers correctly. In **Reorder** mode, [`memorization-reorder-panel`](../src/app/components/memorization-reorder-panel/memorization-reorder-panel.component.ts) emits `wrongSwap` when a drag swap does not place any part in its correct slot; the practice session counts that as an error only in strict mode (standard reorder still allows exploratory swaps). After a round, strict mode hides **Next round** until that round had zero wrong attempts (only **Repeat this round** until then). The practice header shows **Errors: N** for the current round only when N &gt; 0; the count stays on screen through the round-complete step and resets when the next round begins.
- **Filter layout**: Main row is **Church** → **Group** → **Personal** → **Memorize** (labels only; catalog counts stay on the sub-filter chips). Tabs use a full-width flex row (`flex w-full` with `flex-1` on each button) so four tabs span the content width equally on Home and the Info mock. The selected tab is a **folder tab** whose fill continues into a connected panel outlined with a 1px accent matching the old tab button (**Church** / **Memorize** `#0047AB`, **Personal** `#2F5F54`) (`homeFilterTabClass` / `HOME_*_SUB_FILTER_GROUP_CLASS` in [`home-sub-filter-chip-classes.ts`](../src/app/lib/home-sub-filter-chip-classes.ts); theme per tab in [`home-filter-tabs`](../src/app/components/home-filter-tabs/home-filter-tabs.component.html)). When **Church** is active (including **Prompts**), that panel is two rows at every width ([`home-public-status-filters`](../src/app/components/home-public-status-filters/home-public-status-filters.component.html), mirrored by [`info-home-filter-preview-tabs`](../src/app/components/info-home-filter-preview-tabs/info-home-filter-preview-tabs.component.html)). The outer shell stays `panelGroupClass` so an expanded Prompts row can square the bottom corners. Row 1 uses `HOME_SUB_FILTER_CHIP_ROW_CLASS`: a square **+** (`[stretch]="false"`), then **Current**, **Answered**, and **Total** (`[stretch]="true"`), matching Group and Personal. Row 2 is that same row class plus `mt-2` and holds **Archived**, **Prompts**, and, when a Planning Center list is mapped, **Members** (`activeFilter === 'planning_center_list'`). Those second-row chips use `HOME_WRAP_FILTER_CHIP_FLEX_CLASS` and `HOME_SUB_FILTER_CHIP_WRAP_STRETCH_CLASS` (equal split up to 2 per row / 3 on `sm+`). Both rows keep `flex w-full flex-wrap items-center gap-2` so the mobile font-size lock in [`src/styles.css`](../src/styles.css) still matches `.flex.w-full.flex-wrap.items-center.gap-2:has(.home-nav-chip-text-lock)`. **Archived** shows only community prayers with status `archived`, while **Total** includes every community prayer. Selecting **Prompts** keeps `activeFilter === 'prompts'` (deep links, badges, and presentation handoff unchanged) and attaches type chips under the Church panel (`attachedUnderPublic` on [`home-prompt-type-filters`](../src/app/components/home-prompt-type-filters/home-prompt-type-filters.component.ts)). **Personal** and **Memorize** show their own filter chips in the panel when selected. [`isPublicTabFilter`](../src/app/lib/home-community-filter.ts) treats community statuses and Members as the Church folder tab (not Prompts); [`isPublicAreaFilter`](../src/app/lib/home-community-filter.ts) also includes Prompts so the Church tab stays highlighted. [`HomeFilterCoordinator.selectPublicTab()`](../src/app/services/home-filter.coordinator.ts) defaults to **Current** when entering Church from Prompts or another main tab and preserves Members if already selected. Deep links accept `?filter=current|answered|archived|total`. **Help & Guidance** and guided tours describe this layout in [`help-content-catalog.ts`](../src/app/lib/help-content-catalog.ts) and [`help-driver-tour.service.ts`](../src/app/services/help-driver-tour.service.ts).
- **Personal category filters**: On the Personal tab, fixed filter chips **Current** → **Answered** → **Total** are always shown (`personalCategoryFilterMode` in [`home.component.ts`](../src/app/pages/home/home.component.ts)); user categories follow and exclude the reserved **Answered** string from the drag-reorder list. Default is **Current** (non-Answered). Named categories use the same wrapping chip layout as prompt type filters (`HOME_WRAP_FILTER_CHIP_FLEX_CLASS` + drag-handle chip button). Pray handoff maps these modes to presentation status filters via [`buildPresentationHomeHandoff`](../src/app/types/presentation.ts).
- **Home + chips**: The Personal **+** chip ([`home-personal-category-filters`](../src/app/components/home-personal-category-filters/home-personal-category-filters.component.ts)) and the church-member Groups **+** chip ([`home-groups-panel`](../src/app/components/home-groups-panel/home-groups-panel.component.ts)) open [`home-add-choice-modal`](../src/app/components/home-add-choice-modal/home-add-choice-modal.component.ts). **New category** and **New group** keep the existing create flows. **New prayer** calls `HomeModalController.openPrayerForm` with a [`PrayerFormLock`](../src/app/lib/prayer-form-lock.ts). [`PrayerFormComponent`](../src/app/components/prayer-form/prayer-form.component.ts) then hides the Church, Group, and Personal grid. A group lock still shows the group dropdown. The Church tab **+** on [`home-public-status-filters`](../src/app/components/home-public-status-filters/home-public-status-filters.component.ts) opens the form directly with `{ scope: "church" }` (no chooser). Header **Request** and the help-tour open path call `openPrayerForm()` with no lock, and closing the form clears it. With zero groups, Groups **New prayer** is disabled.
- **Deep links**: `?filter=`, `?prayerId=`, and `?promptId=` query params are orchestrated by [`home-deep-link.coordinator.ts`](../src/app/services/home-deep-link.coordinator.ts) (host adapter in [`home-deep-link-host.adapter.ts`](../src/app/services/home-deep-link-host.adapter.ts)): strip params from the URL, switch tabs/filters, refresh catalogs when needed, and scroll to the target card.
- **Help tours**: Per-section UI tours and the full guided tour queue are launched by [`home-help-tour.launcher.ts`](../src/app/services/home-help-tour.launcher.ts) (orchestration + presentation prelude) via section starters in [`home-help-tour-section-starts.ts`](../src/app/lib/home-help-tour-section-starts.ts) / [`home-help-tour-dispatch.ts`](../src/app/lib/home-help-tour-dispatch.ts) and [`home-help-tour-host.adapter.ts`](../src/app/services/home-help-tour-host.adapter.ts) (`HomeHelpTourHostBindings` from [`home-coordinator-wiring.ts`](../src/app/services/home-coordinator-wiring.ts)); the help modal calls `helpTour.startSectionTour` / `startFullGuidedTour` on Home.
- **Catalog and filters**: Derived prayer/prompt lists for the active tab are built by [`home-catalog.store.ts`](../src/app/services/home-catalog.store.ts) from pure filter helpers in [`home-catalog.ts`](../src/app/lib/home-catalog.ts). Tab and search filter changes go through [`home-filter.coordinator.ts`](../src/app/services/home-filter.coordinator.ts); the template reads `catalog.*` fields instead of calling getters on each change-detection pass. Prompt type-chip unread badges in [`home-prompt-type-filters`](../src/app/components/home-prompt-type-filters/home-prompt-type-filters.component.ts) refresh when `BadgeService.getUpdateBadgesChanged$()` emits so they stay in sync with the Prompts tab count after a card is marked read.
- **Personal category chips**: Filter mode, named-category selection, drag-reorder, and overflow-menu rename/delete are owned by [`home-personal-category.controller.ts`](../src/app/services/home-personal-category.controller.ts) (per-page provider on Home). Named chip order is **derived** from [`personal-category-order.ts`](../src/app/lib/personal-category-order.ts) via `PrayerService.getPersonalPrayersSnapshot()` (with short-lived optimistic order during drag). Category chips use the same static flex-wrap classes as prompt type filters in [`home-personal-category-filters`](../src/app/components/home-personal-category-filters/home-personal-category-filters.component.ts); only chips in an in-flight reorder show a spinner. Shared badge pill: [`home-filter-badge-button`](../src/app/components/home-filter-badge-button/home-filter-badge-button.component.ts). Fixed chips still map to presentation handoff via [`buildPresentationHomeHandoff`](../src/app/types/presentation.ts).
- **Memorize panel**: The Memorize tab’s list, modals, recommended-verse add flow, and practice session lifecycle are owned by [`home-memorization-panel.controller.ts`](../src/app/services/home-memorization-panel.controller.ts); the pre-mounted iOS keyboard bridge input remains on [`home.component.html`](../src/app/pages/home/home.component.html).
- **Practice session shell**: [`memorization-practice-session.component.ts`](../src/app/components/memorization-practice-session/memorization-practice-session.component.ts) extends [`memorization-practice-session-facade.ts`](../src/app/lib/memorization-practice-session-facade.ts) and implements [`MemorizationPracticeSessionPanelContext`](../src/app/lib/memorization-practice-session-panel-context.ts). Child panels bind `[ctx]`; practicing uses `[view]="practicePanelView"`. Shared state and view getters live in [`memorization-practice-session-facade-base.ts`](../src/app/lib/memorization-practice-session-facade-base.ts). Orchestration `run*` modules take `MemorizationPracticeSessionFacadeBase`. Unit tests: shared [`memorization-practice-session.spec-setup.ts`](../src/app/components/memorization-practice-session/memorization-practice-session.spec-setup.ts), component `core` / `hydrate-strict` / `coverage` / `recite` specs, and [`memorization-practice-session-scroll-run.spec.ts`](../src/app/lib/memorization-practice-session-scroll-run.spec.ts).
- **Presentation handoff**: Home → Pray and return-from-Presentation both route through [`presentation-home-handoff.coordinator.ts`](../src/app/services/presentation-home-handoff.coordinator.ts) (`buildHandoffFromHome`, `navigateToPresentation`, `consumeHomeReturnContext`, `applyHomeReturnContext`); Presentation exit still uses `navigateExit`. Community status filters use `PresentationStatusFilters` (`current`, `answered`, `archived`); all-false means every status. Home **Archived** maps to archived-only; **Total** maps to all statuses. New-tab query `homeStatus` accepts `current`, `answered`, `archived`, or `all` ([`presentation.ts`](../src/app/types/presentation.ts)).
- **Planning Center Members filter**: List/member sync, virtual member prayer cards, and targeted update reload are owned by [`home-planning-center.controller.ts`](../src/app/services/home-planning-center.controller.ts); personal prayer reorder stays in [`home-personal-category.controller.ts`](../src/app/services/home-personal-category.controller.ts). Members is a Church sub-filter, not a main tab.
- **Lifecycle bootstrap**: [`home-lifecycle.coordinator.ts`](../src/app/services/home-lifecycle.coordinator.ts) owns Home `ngOnInit` wiring (observable assignment, session-driven reload, badge/catalog refresh, deep-link and help-tour resume).
- **Modals**: Settings, prayer form, help, logout confirmation, and personal/member edit dialogs are owned by [`home-modal.controller.ts`](../src/app/services/home-modal.controller.ts).
- **Shell cleanup**: [`home.component.html`](../src/app/pages/home/home.component.html) reads modal/category/memorize/PC state through [`home-page-shell.ts`](../src/app/lib/home-page-shell.ts) (`shell.modals`, `shell.personalCategory`, `shell.handlers`) and page-scoped controllers for lifecycle-only paths. Coordinator `bindHost` wiring is centralized in [`home-coordinator-wiring.ts`](../src/app/services/home-coordinator-wiring.ts); catalog rebuild uses [`home-catalog-refresh.ts`](../src/app/lib/home-catalog-refresh.ts). Admin navigation, member card actions, and presentation handoff use [`home-admin-navigation.controller.ts`](../src/app/services/home-admin-navigation.controller.ts), [`home-prayer-card-actions.controller.ts`](../src/app/services/home-prayer-card-actions.controller.ts), and [`home-presentation-navigation.controller.ts`](../src/app/services/home-presentation-navigation.controller.ts).
- **Template child components**: Header ([`home-header`](../src/app/components/home-header/home-header.component.ts)) includes Help, **Search** (spyglass), Settings, Pray, and Request; search toggles a slide-down panel in [`home.component.html`](../src/app/pages/home/home.component.html) (`#home-search-panel`) backed by [`HomeModalController.showSearchPanel`](../src/app/services/home-modal.controller.ts) and [`prayer-filters`](../src/app/components/prayer-filters/prayer-filters.component.ts) (`embedded` mode). Modals ([`home-modals-host`](../src/app/components/home-modals-host/home-modals-host.component.ts)), main filter tabs ([`home-filter-tabs`](../src/app/components/home-filter-tabs/home-filter-tabs.component.ts)), public status chips ([`home-public-status-filters`](../src/app/components/home-public-status-filters/home-public-status-filters.component.ts)), prompt-type filters ([`home-prompt-type-filters`](../src/app/components/home-prompt-type-filters/home-prompt-type-filters.component.ts)), personal-category filters ([`home-personal-category-filters`](../src/app/components/home-personal-category-filters/home-personal-category-filters.component.ts)), and card/empty-state content ([`home-prayer-content`](../src/app/components/home-prayer-content/home-prayer-content.component.ts)) are standalone components. Shared sub-filter primitives: [`home-sub-filter-chip`](../src/app/components/home-sub-filter-chip/home-sub-filter-chip.component.ts), [`home-filter-badge-button`](../src/app/components/home-filter-badge-button/home-filter-badge-button.component.ts). Shell children receive state and [`HomePageShell`](../src/app/lib/home-page-shell.ts) handler objects via `@Input`; page coordinators stay on [`HomeComponent`](../src/app/pages/home/home.component.ts) for lifecycle wiring only. The memorize keyboard bridge remains on [`home.component.html`](../src/app/pages/home/home.component.html).
- **Ops**: Set Supabase secrets `ESV_API_TOKEN`, `API_BIBLE_KEY`, and `API_BIBLE_BIBLE_ID_*`; deploy `scripture` + `scripture-audio` — see [docs/SETUP.md](SETUP.md#esv-api-and-apibible-memorize-tab).
- **Copyright**: Per-translation notices via [`scripture-attributions.ts`](../src/app/lib/memorization/scripture-attributions.ts) and [`scripture-attribution`](../src/app/components/scripture-attribution/scripture-attribution.component.ts) (wording from [API.Bible Terms Appendix B](https://api.bible/terms-and-conditions) and publisher permission-to-quote pages). Full notices on [`/privacy`](../src/app/pages/privacy/privacy.component.ts) (**Scripture Copyright**).

### Admin portal: nested settings cards and change detection

The admin route (`src/app/pages/admin/admin.component.ts`) is a single lazy-loaded **`AdminComponent`** (`/admin` in [`app.routes.ts`](../src/app/app.routes.ts)) with **`ChangeDetectionStrategy.OnPush`**. The page shell is thin: external template/CSS, [`admin-nav-tiles`](../src/app/components/admin-nav-tiles/admin-nav-tiles.component.ts) for the four top tiles (counts from [`admin-nav-tiles.ts`](../src/app/lib/admin-nav-tiles.ts)), and tab bodies in [`admin-approvals-panel`](../src/app/components/admin-approvals-panel/admin-approvals-panel.component.ts), [`admin-deletions-panel`](../src/app/components/admin-deletions-panel/admin-deletions-panel.component.ts), [`admin-accounts-panel`](../src/app/components/admin-accounts-panel/admin-accounts-panel.component.ts), and [`admin-settings-panel`](../src/app/components/admin-settings-panel/admin-settings-panel.component.ts). Collapsible **Settings** subtabs embed many standalone components as siblings (Analytics, Email, Content, Tools, Security). Site Analytics metric cards are driven by [`admin-analytics-tiles.ts`](../src/app/lib/admin-analytics-tiles.ts) via [`admin-site-analytics-panel`](../src/app/components/admin-site-analytics-panel/admin-site-analytics-panel.component.ts). Card numbers come from one `admin_site_analytics_stats` call. See **Site Analytics** under Settings collapsibles. Approvals for prayers and updates share one **Approvals** tab (`activeTab === 'prayers'`) via [`consolidated-prayer-approval`](../src/app/components/consolidated-prayer-approval/consolidated-prayer-approval.component.ts). Which approval tab is active after load or after a review action comes from [`admin-pending-queues.ts`](../src/app/lib/admin-pending-queues.ts) (`firstPendingTab` / `nextPendingTab`); Settings is a sink. Guided-tour ViewChild refs (`emailSettings`, `prayerSearch`, prompt/types/memorize managers) live on **`AdminSettingsPanelComponent`**; [`AdminComponent`](../src/app/pages/admin/admin.component.ts) reads them through `#settingsPanelRef` when launching tours.

**Admin data (approvals queue)** — [`AdminDataService`](../src/app/services/admin-data.service.ts) exposes `data$` and review actions to the shell. Reads, Postgres mutations, and subscriber/requester notifications are split into [`admin-data-read.service.ts`](../src/app/services/admin-data-read.service.ts), [`admin-data-command.service.ts`](../src/app/services/admin-data-command.service.ts), and [`admin-data-notify.service.ts`](../src/app/services/admin-data-notify.service.ts). Row mapping and shared types: [`admin-data-map.ts`](../src/app/lib/admin-data-map.ts), [`types/admin-data.ts`](../src/app/types/admin-data.ts).

**Pending approval count outside `/admin`.** Admins see a numeric badge on the Home Settings gear and on the Settings Admin button while items are waiting. [`AdminPendingCountService`](../src/app/services/admin-pending-count.service.ts) owns `pendingApprovalItemCount$`. The number is the raw sum of five pending queues, from [`sumPendingApprovalItems`](../src/app/lib/admin-pending-item-count.ts). The queues are prayers, prayer updates, deletion requests, update-deletion requests, and account approval requests. Two pending updates on one prayer count as two. The Approvals tile uses a different total. [`adminNavTileCount`](../src/app/lib/admin-nav-tiles.ts) and [`buildConsolidatedApprovals`](../src/app/lib/admin-pending-queues.ts) group a prayer and its updates into one tile. [`BadgeService`](../src/app/services/badge.service.ts) tracks unread prayers and prompts for members. This badge does not use `BadgeService`. The count refreshes when admin eligibility resolves, when an admin data snapshot loads, when navigation leaves `/admin`, on app foreground, and, in the native app, when a push tagged `target: 'admin'` (every [`sendPushToAdmins`](../src/app/services/push-notification.service.ts) push) arrives in the foreground or is tapped, via `CapacitorService.notificationEvents$`. On native, the app icon adds this count to member unread for admins (see **Native app icon badge** under BadgeService).

Only an admin email runs the queries. The service subscribes to [`AdminAuthService.hasAdminEmail$`](../src/app/services/admin-auth.service.ts). Logout sets the count to 0 and drops a head-count that resolves afterward. [`fetchPendingCounts`](../src/app/services/admin-data-read.service.ts) runs five `head: true` counts filtered to `approval_status = pending`. Prayer updates and deletion requests use the same `prayers!inner` join as the pending snapshot, so orphan rows stay out of the badge. The count refreshes when Settings opens (the Settings modal mounts [`UserSettingsPanelComponent`](../src/app/components/user-settings-panel/user-settings-panel.component.ts) on each open, and its constructor calls `refresh()`), when navigation leaves a URL that starts with `/admin`, and when [`AdminDataService.data$`](../src/app/services/admin-data.service.ts) emits a loaded snapshot with no error. [`AdminPendingBadgeComponent`](../src/app/components/admin-pending-badge/admin-pending-badge.component.ts) renders the pill. It is hidden at 0 and shows `99+` above 99.

**Settings Tools subtab** — [`admin-settings-tools-panel.component.ts`](../src/app/components/admin-settings-tools-panel/admin-settings-tools-panel.component.ts) hosts Prayer Editor, booklet print, archive timeline, and backup status. [`AdminSettingsPanelComponent`](../src/app/components/admin-settings-panel/admin-settings-panel.component.ts) delegates `prayerSearchRef` through that panel for guided tours.

**Prayer Editor subscriber lookup** — Shared debounced `email_subscribers` search for create-prayer and add-update flows lives in [`admin-subscriber-pick.component.ts`](../src/app/components/admin-subscriber-pick/admin-subscriber-pick.component.ts) ([`admin-subscriber-pick.ts`](../src/app/lib/admin-subscriber-pick.ts)).

**Pattern that caused missed UI updates**: A **child** component uses **OnPush** (or sits under the OnPush admin tree), relies on **native `(submit)`** or **`type="submit"`** without also wiring **`type="button"` `(click)="..."`**, and updates state in **`async`** handlers without **`ChangeDetectorRef.detectChanges()`** / **`ApplicationRef.tick()`** before the first **`await`**. Symptoms: save runs but success/error/spinners do not show until something else triggers change detection.

**CD order for saves / spinners (Content tab + Email manual add)**: After mutating state, call **`markForCheck()`** first (marks this OnPush branch dirty for the next cycle), then **`detectChanges()`** on this component (runs CD immediately so the spinner row appears before the first **`await`**), then **`ApplicationRef.tick()`** so the **OnPush admin parent** picks up the update. Use the same **`markForCheck` → `detectChanges` → `tick`** order in **`finally`** after **`submitting = false`**. Synchronous flows that only flip flags (e.g. **`handleEdit` / `cancelEdit`** on prompts) still call **`markForCheck()`** after updating state.

**Aligned in code (Content tab)**:

- [`prompt-manager.component.ts`](../src/app/components/prompt-manager/prompt-manager.component.ts) — thin ViewChild host over [`admin-prompt-manager-facade.ts`](../src/app/lib/admin-prompt-manager-facade.ts) (lazy bootstrap, search debounce, CSV/add/edit cards). Host contracts: [`admin-prompt-manager-facade-host.ts`](../src/app/lib/admin-prompt-manager-facade-host.ts). Search/delete wiring: [`admin-prompt-manager-facade-run.ts`](../src/app/lib/admin-prompt-manager-facade-run.ts). Tour shell orchestration: [`admin-prompt-manager-facade-tour.ts`](../src/app/lib/admin-prompt-manager-facade-tour.ts). Section: [`admin-prompt-manager-section`](../src/app/components/admin-prompt-manager-section/admin-prompt-manager-section.component.ts). Panel: [`admin-prompt-manager-panel`](../src/app/components/admin-prompt-manager-panel/admin-prompt-manager-panel.component.ts) (`panelRef` for tour create/CSV reset). Libs: [`admin-prompt-manager-fetch.ts`](../src/app/lib/admin-prompt-manager-fetch.ts), search runner [`admin-prompt-manager-search-run.ts`](../src/app/lib/admin-prompt-manager-search-run.ts), [`admin-prompt-manager-commands.ts`](../src/app/lib/admin-prompt-manager-commands.ts), delete runner [`admin-prompt-manager-delete-runner.ts`](../src/app/lib/admin-prompt-manager-delete-runner.ts), confirmations, tour prep, search debounce. Dialogs: [`admin-prompt-manager-dialogs`](../src/app/components/admin-prompt-manager-dialogs/admin-prompt-manager-dialogs.component.ts). Children: CSV panel, create form, edit inline, card row. Child saves use `markForCheck` → `detectChanges` → `tick` with toasts.
- [`prayer-types-manager.component.ts`](../src/app/components/prayer-types-manager/prayer-types-manager.component.ts) — thin ViewChild host over [`admin-prayer-types-facade.ts`](../src/app/lib/admin-prayer-types-facade.ts) (fetch, drag reorder, toggle confirmations, delete). Host contracts: [`admin-prayer-types-facade-host.ts`](../src/app/lib/admin-prayer-types-facade-host.ts). Fetch/confirmation/reorder wiring: [`admin-prayer-types-facade-run.ts`](../src/app/lib/admin-prayer-types-facade-run.ts). Tour shell orchestration: [`admin-prayer-types-facade-tour.ts`](../src/app/lib/admin-prayer-types-facade-tour.ts). Tests: behavior in [`admin-prayer-types-facade.spec.ts`](../src/app/lib/admin-prayer-types-facade.spec.ts) and sibling run/tour libs; shell-only [`prayer-types-manager.component.spec.ts`](../src/app/components/prayer-types-manager/prayer-types-manager.component.spec.ts). Section: [`admin-prayer-types-section`](../src/app/components/admin-prayer-types-section/admin-prayer-types-section.component.ts). Panel: [`admin-prayer-types-panel`](../src/app/components/admin-prayer-types-panel/admin-prayer-types-panel.component.ts) (`panelRef` for type form reset). Libs: [`admin-prayer-types-fetch.ts`](../src/app/lib/admin-prayer-types-fetch.ts), fetch runner [`admin-prayer-types-fetch-run.ts`](../src/app/lib/admin-prayer-types-fetch-run.ts), [`admin-prayer-types-commands.ts`](../src/app/lib/admin-prayer-types-commands.ts), confirmation/mutation runner [`admin-prayer-types-confirmation-runner.ts`](../src/app/lib/admin-prayer-types-confirmation-runner.ts), shared error copy [`admin-error-message.ts`](../src/app/lib/admin-error-message.ts), confirmations, tour prep. Dialogs: [`admin-prayer-types-dialogs`](../src/app/components/admin-prayer-types-dialogs/admin-prayer-types-dialogs.component.ts). Add/edit form: [`admin-prayer-type-form`](../src/app/components/admin-prayer-type-form/admin-prayer-type-form.component.ts); rows: [`admin-prayer-type-row`](../src/app/components/admin-prayer-type-row/admin-prayer-type-row.component.ts).
- [`memorization-recommendations-manager.component.ts`](../src/app/components/memorization-recommendations-manager/memorization-recommendations-manager.component.ts) — Content tab curated Memorize verses; picker add + drag reorder; `markForCheck` → `detectChanges` → `tick` while validating/saving.
- [`verse-memorization-prayer-manager.component.ts`](../src/app/components/verse-memorization-prayer-manager/verse-memorization-prayer-manager.component.ts) — Content tab **Verse Memorization of the Week**: Bible passage picker → optional message → **Post**. [`VerseMemorizationPrayerService`](../src/app/services/verse-memorization-prayer.service.ts) inserts `content_kind = verse_memorization` prayers as **already approved** (never Pending Approvals), stores passage text in `prayers.description` with the reference appended via [`appendVerseReferenceToDescription`](../src/app/lib/verse-memorization-description.ts) so legacy clients that only render `description` still show the reference, then optionally broadcasts via [`broadcastVerseMemorizationPrayerNotifications`](../src/app/services/verse-memorization-prayer.service.ts) after [`send-notification-dialog`](../src/app/components/send-notification-dialog/send-notification-dialog.component.ts) confirmation. That dialog locks **Send Email & Push** (shows **Sending…**, ignores extra clicks and **Don't Send**) until the parent finishes the broadcast, so a slow queue cannot fire twice. The verse manager also ignores a second confirm while a broadcast is in flight. Then it refreshes the community catalog. Deep links: `buildMemorizeVerseAppLink` in [`email-notification-links.ts`](../src/app/lib/email-notification-links.ts) → `/?filter=memorize&verseRef=…` (optional `verseTranslation`); [`home-deep-link.coordinator.ts`](../src/app/services/home-deep-link.coordinator.ts) + [`home-memorization-panel.controller.ts`](../src/app/services/home-memorization-panel.controller.ts) [`beginVerseMemorizationFromCard`](../src/app/services/home-memorization-panel.controller.ts) (same as card **Memorize**). **Memorize** on Current-tab cards and email/push deep links both call `beginVerseMemorizationFromCard`: if the reference is already on the user's list, practice opens immediately (in-progress sessions resume first); otherwise [`verse-memorization-translation-modal`](../src/app/components/verse-memorization-translation-modal/verse-memorization-translation-modal.component.ts) (`promptVerseMemorizationTranslation`) asks for a translation before add + practice. Current-tab cards use **Memorize** ([`prayer-card-view-state.ts`](../src/app/lib/prayer-card-view-state.ts)). **Auto-archive**: daily [`send-prayer-reminders`](../supabase/functions/send-prayer-reminders/index.ts) archives `verse_memorization` rows on Current when `approved_at` is older than **30 days** (independent of `enable_auto_archive` / `days_before_archive`).

**Similar surface (watch if reports appear)**:

- [`email-subscribers.component.ts`](../src/app/components/email-subscribers/email-subscribers.component.ts) — OnPush shell extending [`EmailSubscribersFacade`](../src/app/lib/admin-email-subscribers-facade.ts) (search, pagination, toggles, tours; ViewChild refs for panel/dialogs/section). Host contracts: [`admin-email-subscribers-facade-host.ts`](../src/app/lib/admin-email-subscribers-facade-host.ts). Search/confirmation wiring: [`admin-email-subscribers-facade-run.ts`](../src/app/lib/admin-email-subscribers-facade-run.ts). Tour shell orchestration: [`admin-email-subscribers-facade-tour.ts`](../src/app/lib/admin-email-subscribers-facade-tour.ts). Tests: behavior in [`admin-email-subscribers-facade.spec.ts`](../src/app/lib/admin-email-subscribers-facade.spec.ts) and sibling run/tour/welcome-email libs; shell-only [`email-subscribers.component.spec.ts`](../src/app/components/email-subscribers/email-subscribers.component.spec.ts). List search runner [`admin-email-subscribers-search-run.ts`](../src/app/lib/admin-email-subscribers-search-run.ts); confirmation open [`admin-email-subscribers-confirmation-open.ts`](../src/app/lib/admin-email-subscribers-confirmation-open.ts) and apply runner [`admin-email-subscribers-confirmation-runner.ts`](../src/app/lib/admin-email-subscribers-confirmation-runner.ts) with prep/apply in [`admin-email-subscribers-confirmation-prep.ts`](../src/app/lib/admin-email-subscribers-confirmation-prep.ts) and [`admin-email-subscribers-confirmation-apply.ts`](../src/app/lib/admin-email-subscribers-confirmation-apply.ts); welcome email [`admin-email-subscribers-welcome-email.ts`](../src/app/lib/admin-email-subscribers-welcome-email.ts); orientation [`admin-email-subscribers-orientation.ts`](../src/app/lib/admin-email-subscribers-orientation.ts); tour UI in [`admin-email-subscribers-tour-actions.ts`](../src/app/lib/admin-email-subscribers-tour-actions.ts). Collapsible lazy-first-load helper: [`admin-section-lazy-load.ts`](../src/app/lib/admin-section-lazy-load.ts) (also used by Prayer Editor facade). Section: [`admin-email-subscribers-section`](../src/app/components/admin-email-subscribers-section/admin-email-subscribers-section.component.ts). Panel: [`admin-email-subscribers-panel`](../src/app/components/admin-email-subscribers-panel/admin-email-subscribers-panel.component.ts) (toolbar, banners, CSV/add forms, list search, sortable list, pagination, edit modal; `panelRef` for tour hooks). Dialogs: [`admin-email-subscribers-dialogs`](../src/app/components/admin-email-subscribers-dialogs/admin-email-subscribers-dialogs.component.ts). Libs under [`admin-email-subscribers-*.ts`](../src/app/lib/admin-email-subscribers.ts) (fetch, sort, pagination, debounce, confirmations, commands, patches, row dispatch). **Manual Entry** → **Add Subscriber**: [`admin-email-subscribers-add-form`](../src/app/components/admin-email-subscribers-add-form/admin-email-subscribers-add-form.component.ts). CSV: [`admin-email-subscribers-csv-panel`](../src/app/components/admin-email-subscribers-csv-panel/admin-email-subscribers-csv-panel.component.ts). Rows: [`admin-email-subscriber-row`](../src/app/components/admin-email-subscriber-row/admin-email-subscriber-row.component.ts).
- [`backup-status.component.ts`](../src/app/components/backup-status/backup-status.component.ts) — thin shell (lazy fetch on first expand, manual backup, restore). Section: [`admin-backup-status-section`](../src/app/components/admin-backup-status-section/admin-backup-status-section.component.ts). Panel: [`admin-backup-status-panel`](../src/app/components/admin-backup-status-panel/admin-backup-status-panel.component.ts) (toolbar, info banner, expandable list). Dialogs: [`admin-backup-status-dialogs`](../src/app/components/admin-backup-status-dialogs/admin-backup-status-dialogs.component.ts). Libs under [`admin-backup-status*.ts`](../src/app/lib/admin-backup-status.ts) (fetch, format, list helpers, manual backup, restore).
- [`admin-user-management.component.ts`](../src/app/components/admin-user-management/admin-user-management.component.ts) — thin OnPush shell (lazy fetch on first expand, add admin + invitation email, toggle email/push prefs, remove admin access). Section: [`admin-user-management-section`](../src/app/components/admin-user-management-section/admin-user-management-section.component.ts). Panel: [`admin-user-management-panel`](../src/app/components/admin-user-management-panel/admin-user-management-panel.component.ts) (add form, banners, admin list). Dialogs: [`admin-user-management-dialogs`](../src/app/components/admin-user-management-dialogs/admin-user-management-dialogs.component.ts) (typed confirmation actions). Libs: [`admin-user-management.ts`](../src/app/lib/admin-user-management.ts), fetch, commands, invitation, confirmations, format. Uses [`admin-section-lazy-load.ts`](../src/app/lib/admin-section-lazy-load.ts).
- [`email-settings.component.ts`](../src/app/components/email-settings/email-settings.component.ts) — Email tab composition shell (subscribers, broadcast, hourly template pickers, templates manager; tour hooks on `emailSubscribers`). Prayer Update Reminders: [`admin-email-prayer-reminders-section`](../src/app/components/admin-email-prayer-reminders-section/admin-email-prayer-reminders-section.component.ts) with libs [`admin-email-reminders*.ts`](../src/app/lib/admin-email-reminders.ts).
- [`email-templates-manager.component.ts`](../src/app/components/email-templates-manager/email-templates-manager.component.ts) — thin shell (lazy load on first expand, select/save/revert). Section: [`admin-email-templates-section`](../src/app/components/admin-email-templates-section/admin-email-templates-section.component.ts). Panel: [`admin-email-templates-panel`](../src/app/components/admin-email-templates-panel/admin-email-templates-panel.component.ts) (loading/error states, list + inline editor). List: [`admin-email-templates-list`](../src/app/components/admin-email-templates-list/admin-email-templates-list.component.ts); editor: [`admin-email-templates-editor`](../src/app/components/admin-email-templates-editor/admin-email-templates-editor.component.ts). Libs: [`admin-email-templates.ts`](../src/app/lib/admin-email-templates.ts), fetch, save.

**Lower concern**:

- **Prayer Editor** ([`prayer-search.component.ts`](../src/app/components/prayer-search/prayer-search.component.ts)): OnPush shell extending [`PrayerEditorFacade`](../src/app/lib/admin-prayer-editor-facade.ts) (search, pagination, bulk, save/delete; ViewChild refs for panel/dialogs/section). **Admin Help driver.js** tour entry points (`preparePrayerEditorTourInitialState`, `openCreatePrayerFormForTour`, manage-tour open/cancel/reset) live on the shell and delegate to [`admin-prayer-editor-facade-tour.ts`](../src/app/lib/admin-prayer-editor-facade-tour.ts). Toolbar bindings in [`prayer-search.component.html`](../src/app/components/prayer-search/prayer-search.component.html) set filter fields and call facade handlers directly (no `onToolbar*` aliases). Host contracts: [`admin-prayer-editor-facade-host.ts`](../src/app/lib/admin-prayer-editor-facade-host.ts). Search/confirmation/save/clear wiring: [`admin-prayer-editor-facade-run.ts`](../src/app/lib/admin-prayer-editor-facade-run.ts). Save outcome apply: [`admin-prayer-editor-save-facade-apply.ts`](../src/app/lib/admin-prayer-editor-save-facade-apply.ts). Tests: behavior in [`admin-prayer-editor-facade.spec.ts`](../src/app/lib/admin-prayer-editor-facade.spec.ts) and sibling run/tour/save libs; shell-only [`prayer-search.component.spec.ts`](../src/app/components/prayer-search/prayer-search.component.spec.ts). Collapsible shell: [`admin-prayer-editor-section`](../src/app/components/admin-prayer-editor-section/admin-prayer-editor-section.component.ts). List panel: [`admin-prayer-editor-panel`](../src/app/components/admin-prayer-editor-panel/admin-prayer-editor-panel.component.ts) (create bar, create form, toolbar, bulk, results, pagination, error banner, delete warning; owns create-form and card `ViewChildren` for flush/reset). Dialogs: [`admin-prayer-editor-dialogs`](../src/app/components/admin-prayer-editor-dialogs/admin-prayer-editor-dialogs.component.ts) (prayer/update notifications, bulk delete, bulk status, **update delete** confirmations). REST list: [`admin-prayer-editor-search.ts`](../src/app/lib/admin-prayer-editor-search.ts); timed fetch: [`admin-prayer-editor-search-run.ts`](../src/app/lib/admin-prayer-editor-search-run.ts) with orchestration [`admin-prayer-editor-search-orchestration.ts`](../src/app/lib/admin-prayer-editor-search-orchestration.ts). Supabase commands: [`admin-prayer-editor-commands.ts`](../src/app/lib/admin-prayer-editor-commands.ts); mutation orchestration: [`admin-prayer-editor-mutations.ts`](../src/app/lib/admin-prayer-editor-mutations.ts); save/update apply: [`admin-prayer-editor-save-apply.ts`](../src/app/lib/admin-prayer-editor-save-apply.ts) with save runner [`admin-prayer-editor-save-runner.ts`](../src/app/lib/admin-prayer-editor-save-runner.ts); mutation feedback [`admin-prayer-editor-mutation-feedback.ts`](../src/app/lib/admin-prayer-editor-mutation-feedback.ts); in-memory list patches: [`admin-prayer-editor-list-patches.ts`](../src/app/lib/admin-prayer-editor-list-patches.ts). Confirmation dispatch: [`admin-prayer-editor-confirmation-dispatch.ts`](../src/app/lib/admin-prayer-editor-confirmation-dispatch.ts); bulk/delete apply: [`admin-prayer-editor-confirmation-apply.ts`](../src/app/lib/admin-prayer-editor-confirmation-apply.ts); confirmation runner: [`admin-prayer-editor-confirmation-runner.ts`](../src/app/lib/admin-prayer-editor-confirmation-runner.ts); action types in [`admin-prayer-editor-confirmations.ts`](../src/app/lib/admin-prayer-editor-confirmations.ts). Tour prep: [`admin-prayer-editor-tour.ts`](../src/app/lib/admin-prayer-editor-tour.ts), shell actions [`admin-prayer-editor-tour-actions.ts`](../src/app/lib/admin-prayer-editor-tour-actions.ts). Pagination view: [`admin-prayer-editor-pagination-state.ts`](../src/app/lib/admin-prayer-editor-pagination-state.ts). UI state: [`admin-prayer-editor-ui-state.ts`](../src/app/lib/admin-prayer-editor-ui-state.ts). Card actions: [`admin-prayer-editor-card-dispatch.ts`](../src/app/lib/admin-prayer-editor-card-dispatch.ts). Card panel context: [`admin-prayer-editor-card-panel-context.ts`](../src/app/lib/admin-prayer-editor-card-panel-context.ts) (`[ctx]` on header/expanded/edit/view/updates/add-update). Search debounce: [`admin-prayer-editor-search-debounce.ts`](../src/app/lib/admin-prayer-editor-search-debounce.ts). Pagination scroll: [`admin-prayer-editor-scroll.ts`](../src/app/lib/admin-prayer-editor-scroll.ts). Shared errors: [`admin-error-message.ts`](../src/app/lib/admin-error-message.ts). Section lazy load: [`admin-section-lazy-load.ts`](../src/app/lib/admin-section-lazy-load.ts) (`applyAdminSectionToggle`).
- **Prayer Encouragement / Rich Text editors** ([`prayer-encouragement-settings`](../src/app/components/prayer-encouragement-settings/prayer-encouragement-settings.component.ts), [`rich-text-editors-settings`](../src/app/components/rich-text-editors-settings/rich-text-editors-settings.component.ts)): **default** change detection, **`(ngSubmit)`** — normal Angular template-driven pattern.
- [**`app-branding`**](../src/app/components/app-branding/app-branding.component.ts): OnPush but save is already **`(click)="save()"`** with **`markForCheck()`** in **`save()`**.
- [**`planning-center-list-mapper`**](../src/app/components/planning-center-list-mapper/planning-center-list-mapper.component.ts), [**`security-policy-settings`**](../src/app/components/security-policy-settings/security-policy-settings.component.ts), [**`test-account-settings`**](../src/app/components/test-account-settings/test-account-settings.component.ts), [**`email-verification-settings`**](../src/app/components/email-verification-settings/email-verification-settings.component.ts): OnPush; **no `<form>` submit** flows surfaced in template grep — toggles/controls rather than add-form submits.

### Core Services

#### SupabaseService
```typescript
// Wrapper around Supabase client
// Usage: Inject into any service
constructor(private supabase: SupabaseService) {}
this.supabase.client.from('table').select()
```

#### PrayerService

Core prayer data orchestration in [`prayer.service.ts`](../src/app/services/prayer.service.ts) (facade: session, realtime, resume). Community catalog and member mutations live in [`prayer-community.service.ts`](../src/app/services/prayer-community.service.ts) (Supabase adapters in [`prayer-community-db.ts`](../src/app/lib/prayer-community-db.ts), catalog load wire in [`prayer-community-load-wire.ts`](../src/app/lib/prayer-community-load-wire.ts)); Personal catalog and category orchestration live in [`prayer-personal.service.ts`](../src/app/services/prayer-personal.service.ts) (Supabase adapters in [`prayer-personal-db.ts`](../src/app/lib/prayer-personal-db.ts), catalog load wire in [`prayer-personal-load-wire.ts`](../src/app/lib/prayer-personal-load-wire.ts), category query/orchestration deps in [`prayer-personal-category-wire.ts`](../src/app/lib/prayer-personal-category-wire.ts)).. Inner services are composed inside `PrayerService` (not Angular injectables). Callers inject `PrayerService`. Personal category range/count queries are owned by `PrayerPersonalService`; the personal facade hook is session email only. **Phase 1** pure helpers live under [`src/app/lib/prayer-*`](../src/app/lib/): [`prayer-types.ts`](../src/app/lib/prayer-types.ts) (`PrayerRequest`, `PrayerUpdate`, `PrayerFilters`, `PrayerStatus` — also re-exported from the service), [`prayer-community-load.ts`](../src/app/lib/prayer-community-load.ts) (approved community row → `PrayerRequest` + activity sort; month archive query via `formatPrayersByMonthFromDb`; `COMMUNITY_PRAYERS_WITH_UPDATES_SELECT` + `prayersByMonthIsoRange` for month filters), [`prayer-filter.ts`](../src/app/lib/prayer-filter.ts) (`applyPrayerCatalogFilters`, `filterPrayerRequestsByStatusAndSearch` — used by `applyFilters` / `getFilteredPrayers`), [`prayer-personal-display.ts`](../src/app/lib/prayer-personal-display.ts) (personal DB row mapping, category sanitize/range constants, cache email normalization, local category swap/reorder, display-order-only realtime detection), [`prayer-service-constants.ts`](../src/app/lib/prayer-service-constants.ts) (resume debounce, load-error toast cooldown, inactivity threshold). **Phase 2**: [`prayer-service-realtime.ts`](../src/app/lib/prayer-service-realtime.ts) (`subscribePrayerCatalogRealtime`, reminder-drop + personal reload rules), [`prayer-member-pray-for.ts`](../src/app/lib/prayer-member-pray-for.ts) and [`prayer-member-updates.ts`](../src/app/lib/prayer-member-updates.ts) (Planning Center member Pray For counts and update cache keys/grouping), [`prayer-prayed-for-increment.ts`](../src/app/lib/prayer-prayed-for-increment.ts) (RPC count parse + in-memory list patch). **Phase 3**: [`prayer-service-resume.ts`](../src/app/lib/prayer-service-resume.ts) (debounced resume refresh, cache read on reconnect, inactivity/background timeout helpers, document visibility + `shouldSchedulePrayerResumeRefresh`). **Phase 4**: [`prayer-personal-category.ts`](../src/app/lib/prayer-personal-category.ts) (category range math, prayer/category reorder fallback payloads, swap steps, rename id matching, RPC success parsing, category limit helpers). **Phase 5**: [`prayer-community-mutations.ts`](../src/app/lib/prayer-community-mutations.ts) and [`prayer-community-deletion-requests.ts`](../src/app/lib/prayer-community-deletion-requests.ts) (community submit rows, local list patches, deletion-request payloads); [`prayer-personal-mutations.ts`](../src/app/lib/prayer-personal-mutations.ts) (personal prayer field updates, update append/patch/remove, Answered-category clearing). **Phase 6**: [`prayer-catalog-load.ts`](../src/app/lib/prayer-catalog-load.ts) (community/personal cache keys, silent-refresh skip rules, load error fallback plans), [`prayer-service-user-email.ts`](../src/app/lib/prayer-service-user-email.ts) (`resolvePrayerServiceUserEmail` for Supabase session + MFA localStorage), [`prayer-error-message.ts`](../src/app/lib/prayer-error-message.ts) (`extractSupabaseErrorMessage`); personal insert row + prepend helpers extended in [`prayer-personal-mutations.ts`](../src/app/lib/prayer-personal-mutations.ts). **Phase 7**: [`prayer-service-session-wire.ts`](../src/app/lib/prayer-service-session-wire.ts) (`userSessionEmailDistinctEqual`, `personalPrayerSessionAction` for login/logout personal catalog wiring); community status/delete/subscribe helpers extended in [`prayer-community-mutations.ts`](../src/app/lib/prayer-community-mutations.ts). **Phase 8**: [`prayer-service-realtime-handlers.ts`](../src/app/lib/prayer-service-realtime-handlers.ts) (`buildPrayerCatalogRealtimeHandlers`); personal category RPC interpret/validate/args in [`prayer-personal-category.ts`](../src/app/lib/prayer-personal-category.ts); `PERSONAL_PRAYERS_LIST_SELECT` in [`prayer-personal-display.ts`](../src/app/lib/prayer-personal-display.ts); admin notification payloads for community updates and deletion requests in [`prayer-community-mutations.ts`](../src/app/lib/prayer-community-mutations.ts) and [`prayer-community-deletion-requests.ts`](../src/app/lib/prayer-community-deletion-requests.ts). **Phase 9**: [`prayer-personal-load.ts`](../src/app/lib/prayer-personal-load.ts) (`arePrayerCatalogsReadyFromFlags`, `personalPrayersFromDbRows`, `answeredPersonalPrayerIds`); category range resolution, rename validation/payload, and prayer-order RPC args in [`prayer-personal-category.ts`](../src/app/lib/prayer-personal-category.ts); member update insert rows in [`prayer-member-updates.ts`](../src/app/lib/prayer-member-updates.ts). **Phase 10**: [`prayer-personal-update.ts`](../src/app/lib/prayer-personal-update.ts) (`findPersonalPrayerById`, `resolvePersonalPrayerCategoryEdit`, category limit messages, answered-flag clear payload, `displayOrderForPersonalCategoryChange`); [`prayer-personal-display-order.ts`](../src/app/lib/prayer-personal-display-order.ts) (batch display-order DB payload + `firstSupabaseBatchError`); `memberPrayerCacheKeysToInvalidate` in [`prayer-member-updates.ts`](../src/app/lib/prayer-member-updates.ts). **Phase 11**: [`prayer-personal-order-rpc.ts`](../src/app/lib/prayer-personal-order-rpc.ts) (`runPersonalPrayerOrderRpcPerCategory`); [`prayer-personal-order-fallback.ts`](../src/app/lib/prayer-personal-order-fallback.ts) (client-side prayer order, category reorder, and swap fallbacks); `wirePrayerResumeListeners` in [`prayer-service-resume.ts`](../src/app/lib/prayer-service-resume.ts); member update cache slice helpers and `communityPendingUpdateAdminNotification` in [`prayer-member-updates.ts`](../src/app/lib/prayer-member-updates.ts) / [`prayer-community-mutations.ts`](../src/app/lib/prayer-community-mutations.ts). **Phase 12**: [`prayer-personal-category-query.ts`](../src/app/lib/prayer-personal-category-query.ts) (category range/count from DB row state); [`prayer-personal-category-rpc.ts`](../src/app/lib/prayer-personal-category-rpc.ts) (`runPersonalCategoryMutationRpc` for reorder/swap); deletion-request admin notify helpers in [`prayer-community-deletion-requests.ts`](../src/app/lib/prayer-community-deletion-requests.ts); `unsubscribePrayerResumeListeners` for teardown. **Phase 13**: [`prayer-personal-insert.ts`](../src/app/lib/prayer-personal-insert.ts) (`planPersonalPrayerInsertDisplayOrder`); `runPersonalPrayerDisplayOrderBatchUpdates` in [`prayer-personal-display-order.ts`](../src/app/lib/prayer-personal-display-order.ts); prayed-for list patches in [`prayer-prayed-for-increment.ts`](../src/app/lib/prayer-prayed-for-increment.ts); member pray-for cache write helper in [`prayer-member-pray-for.ts`](../src/app/lib/prayer-member-pray-for.ts); `dispatchCommunityPendingUpdateAdminNotification` in [`prayer-community-mutations.ts`](../src/app/lib/prayer-community-mutations.ts). **Phase 14**: [`prayer-personal-update-plan.ts`](../src/app/lib/prayer-personal-update-plan.ts) (`startPersonalPrayerUpdatePlan`, category-change validation, answered/reminder flags); [`prayer-personal-rename.ts`](../src/app/lib/prayer-personal-rename.ts) (rename id matching + DB payload); `applyCommunityPrayersCacheSnapshot` / `applyPersonalPrayersCacheSnapshot` in [`prayer-catalog-load.ts`](../src/app/lib/prayer-catalog-load.ts). **Phases 15–17**: [`prayer-personal-category-query-db.ts`](../src/app/lib/prayer-personal-category-query-db.ts) (`resolvePersonalCategoryRangeWithDb`, `fetchPersonalCategoryPrayerCountWithDb`; uncategorized rows use PostgREST `.is("category", null)`); [`prayer-personal-add-plan.ts`](../src/app/lib/prayer-personal-add-plan.ts) (`planPersonalPrayerAdd` + shared max-order deps); [`prayer-personal-update-category-plan.ts`](../src/app/lib/prayer-personal-update-category-plan.ts) (`resolvePersonalPrayerCategoryChangeDisplayOrder`); `publishCommunityPrayersFromDb` / `applyCommunityLoadErrorPlan` in [`prayer-catalog-load.ts`](../src/app/lib/prayer-catalog-load.ts); `applyCommunityPrayerDeleteSnapshot` in [`prayer-community-mutations.ts`](../src/app/lib/prayer-community-mutations.ts); `personalPrayerListAfterInsert` in [`prayer-personal-mutations.ts`](../src/app/lib/prayer-personal-mutations.ts). **Phases 18–20**: [`prayer-personal-category-orchestrate.ts`](../src/app/lib/prayer-personal-category-orchestrate.ts) (category reorder/swap + prayer order RPC orchestration and fallbacks); personal load publish/error helpers in [`prayer-catalog-load.ts`](../src/app/lib/prayer-catalog-load.ts); `afterCommunityPendingUpdateInserted` in [`prayer-community-mutations.ts`](../src/app/lib/prayer-community-mutations.ts); deletion-request notify wire in [`prayer-community-deletion-requests.ts`](../src/app/lib/prayer-community-deletion-requests.ts); member mutation toast wire in [`prayer-member-mutation-wire.ts`](../src/app/lib/prayer-member-mutation-wire.ts). Catalog subjects and CRUD live on the inner community/personal services; the facade owns realtime, resume, and session wiring.
```typescript
// Business logic for prayers
- loadPrayers()              // Fetch with filters/sorting
- submitPrayer()             // Create new prayer
- updatePrayer()             // Add update to prayer
- approvePrayer()            // Admin approval
- denyPrayer()               // Admin denial
- searchPrayers()            // Full-text search
- Real-time subscriptions    // Listen for changes
```

#### AdminDataService
```typescript
// Admin operations
- fetchAdminData()           // Get all pending items
- approvePrayer()            // Approve prayer
- denyPrayer()               // Deny prayer
- updatePrayer()             // Edit prayer
- deletePrayer()             // Delete prayer
- updateAppSettings()        // Change app config
```

#### UserSessionService
```typescript
// Authentication & session
- loadUserSession()          // Load from localStorage
- saveToCache()              // Persist session
- logout()                   // Clear session
- isAdmin()                  // Check role
- getUserProfile()           // Get user data
```

#### PrayerEncouragementService
```typescript
// Prayer Encouragement (Pray For) feature
- isEnabled$                 // Observable: feature on/off from admin_settings
- getCooldownHours()         // Cooldown hours (1–168) from admin_settings, cached
- recordPrayedFor(prayerId)  // Record that current user prayed for a prayer (respects cooldown)
- getPrayedForCount(prayerId) // Fetches prayed_for_count for a prayer
// Settings: admin_settings.prayer_encouragement_enabled, prayer_encouragement_cooldown_hours
// UI: Admin → Prayer Encouragement (toggle + cooldown); prayer-card shows Pray For button and count
// Per-user: UserSessionService getShowPrayForButton$ / getShowPrayingCount$ + email_subscribers columns
```

#### PullToRefreshDirective
```typescript
// Gesture-based pull-to-refresh for scrollable containers (optimized for native apps)
- @Input() refreshing         // Bound to component loading state to avoid duplicate refreshes
- @Input() appPullToRefreshDisabled // Optional flag to disable on specific screens
- @Output() refresh          // Emits when user pulls down beyond threshold at top of list
// Usage: Wrap main scrollable content and handle (refresh) in the page component
```

#### BrandingService
```typescript
// App branding (logos, titles) with optimized caching
- initialize()               // Load from cache + check for DB updates
- getBranding()              // Get current branding data
- getImageUrl()              // Get correct logo URL (light/dark mode)
- getChurchWebsiteHref()     // Safe http(s) href for optional church site link (header logo/title)

// Architecture:
// 1. Synchronous cache load (localStorage) on app bootstrap
// 2. Lightweight metadata check (branding_last_modified timestamp)
// 3. Full fetch only if DB timestamp is newer than cache
// 4. Falls back to cache on network errors
// 5. Emits through Observable for reactive updates

// Observable:
branding$: Observable<BrandingData>  // Subscribable branding stream

// Data structure:
interface BrandingData {
  useLogo: boolean;
  lightLogo: string | null;      // Base64 data URL
  darkLogo: string | null;       // Base64 data URL
  appTitle: string;
  appSubtitle: string;
  churchWebsiteUrl: string | null; // From admin_settings.church_website_url; home header link when valid http(s)
  lastModified: Date | null;     // Cache validation timestamp
}

// Performance Optimization:
// - First visit: Caches logos in localStorage after fetch
// - Subsequent visits: Loads from cache (instant, no flash)
// - Smart updates: Only re-fetches if admin changed branding
// - Metadata-only queries: 3s timeout for lightweight timestamp check
// - Full fetches: 10s timeout only when needed
```

#### EmailNotificationService
[`email-notification.service.ts`](../src/app/services/email-notification.service.ts) queues and sends mail; callers still inject this service. Payload types are in [`email-notification-types.ts`](../src/app/lib/email-notification-types.ts) (re-exported). Fallback HTML bodies are in [`email-notification-html.ts`](../src/app/lib/email-notification-html.ts). Link/base-URL helpers: [`email-notification-links.ts`](../src/app/lib/email-notification-links.ts). Template `{{variable}}` apply: [`email-notification-template.ts`](../src/app/lib/email-notification-template.ts). Manual-broadcast recipient filtering: [`email-notification-broadcast.ts`](../src/app/lib/email-notification-broadcast.ts). Member approval notices are `notify_admins` on [`send-email`](../supabase/functions/send-email/index.ts). Login codes are composed in [`send-verification-code`](../supabase/functions/send-verification-code/index.ts), which calls `send-email` with the service role key. That function accepts the key itself or a JWT whose role is `service_role`. If the mail call fails, the login request fails instead of reporting success. Account-approval mail and push are [`notify-account-approval`](../supabase/functions/notify-account-approval/index.ts).
```typescript
// Email queue management
- sendApprovedPrayerNotification()   // Queue email
- sendDeniedPrayerNotification()     // Queue email
- queueAdminManualBroadcastToSubscribers() // Admin Email: manual broadcast to non-blocked subscribers (ignores is_active); excludes Security → Test Account email; template admin_subscriber_manual_broadcast; accepts `bodyHtml` (sanitizeEmailHtml pasted-broadcast allowlist, including tables) or `bodyMarkdown` (markdownToSafeHtml short allowlist)
- getManualBroadcastRecipientEmails() / getManualBroadcastRecipientCount() // Same recipient rules as the manual broadcast (for UI count)
- triggerEmailProcessor()            // Invoke GitHub Action
```

#### PrintService
```typescript
// Generate and download printable prayer lists
- downloadPrintablePrayerList()      // Download public prayers in time range
- downloadPrintableBookletPrayerList() // Admin: saddle-stitch booklet (BookletTimeRange: week, twoweeks, month, twomonths)
- downloadPrintablePromptList()      // Download prayer prompts by type
- downloadPrintablePersonalPrayerList() // Download user's personal prayers
- loadPublicPrayersForTimeRange()    // (private) shared fetch + filter for public list / booklet
- loadBookletPromptSectionsOrdered() // (private) active prayer_types with include_in_booklet + prayer_prompts for booklet
- sortPromptsAlphabeticalByTitle()     // (private) A→Z by title within a prompt type (print + booklet)
- splitPromptsIntoTwoColumnsRowMajor() // (private) alternate prompts left/right columns (reading order)
- generatePrintableHTML()            // Generate HTML for public prayers
- generateSaddleStitchBookletHTML()  // Booklet: padToMultipleOfFourWithBackCoverLast + impose + landscape 2-up
- getPrintablePromptBlockStyles()    // Shared CSS for Print Prompts + booklet prompt blocks (scoped under .booklet-prompt-print-root)
- generatePromptsPrintableHTML()     // Generate HTML for prompts
- generatePersonalPrayersPrintableHTML() // Generate HTML for personal prayers
```

#### ModalShellComponent
[`modal-shell.component.ts`](../src/app/components/modal-shell/modal-shell.component.ts) uses `:host { display: contents }` and defaults **`appendToBody`** to port the overlay to **`document.body`** (nested dialogs such as Settings → Print). Set **`appendToBody="false"`** only when the overlay must stay under the host. Background scroll lock is **refcounted** in [`modal-shell-scroll-lock.ts`](../src/app/components/modal-shell/modal-shell-scroll-lock.ts) so nested shells (e.g. Settings + Print options) unlock only after the last shell destroys. Optional top inset: **`reserveAppTopChrome`** / **`reserveTopChromePx`** via [`measure-app-top-chrome-inset.ts`](../src/app/lib/measure-app-top-chrome-inset.ts). Unit tests locate the overlay with [`modal-shell-test-dom.ts`](../src/app/components/modal-shell/modal-shell-test-dom.ts).

**Saddle-stitch booklet (admin)**: **Admin** → **Settings** → **Tools** → **Saddle-stitch prayer booklet**. **`booklet_insert_pages`** uses the same permissive RLS pattern as **`admin_settings`** (anon + authenticated grants) because the admin portal authenticates via MFA, not a Supabase Auth JWT. — HTML from [`padToMultipleOfFourWithBackCoverLast`](../src/app/lib/print-booklet-imposition.ts) + [`saddleStitchImpose`](../src/app/lib/print-booklet-imposition.ts). **Reader order**: front cover → **current** prayers → **answered** prayers → **custom insert pages** ([`booklet_insert_pages`](../supabase/migrations/20260521120000_booklet_insert_pages.sql), managed in [`prayer-list-booklet-print.component.ts`](../src/app/components/prayer-list-booklet-print/prayer-list-booklet-print.component.ts); PNG/JPEG only in v1; one image = one panel via **`packMode: 'onePerPage'`** in [`booklet-measure-inline.ts`](../src/app/lib/booklet-measure-inline.ts)) → **prayer prompts** (`prayer_types.include_in_booklet`) → Notes padding (if needed) → back cover. **Front / back**: as in [CHANGELOG](CHANGELOG.md) (**`/info` QR**, cover **PWA icon**, and optional **back-cover branding logo** fetched and inlined as **`data:`** when possible so printing does not depend on loading **`api.qrserver.com`**, same-origin **`/icons`**, or the CDN/logo URL first). **Prayer prompts**: after inserts, optional sections from **`prayer_types.include_in_booklet`** (active types only), ordered by **`display_order`**, **A→Z by title** within each type, with the same **`.type-section` / `.columns` / `.prompt-item`** structure as **Print Prompts** ([`getPrintablePromptBlockStyles`](../src/app/services/print.service.ts)); booklet category titles use **`booklet-h2`** (**{category name} Prompts (count)**), matching **Current**/**Answered** section headings (blue **`#1d4ed8`** text, **`#93c5fd`** border); two columns use **row-major** order (left column = items 1, 3, 5…; right = 2, 4, 6…). **Each type is one fragment** (no splitting a category into multiple server batches); units from all types are packed greedily for the fallback layout, with **`sections`** consumed by [`buildBookletMeasurePackScript`](../src/app/lib/booklet-measure-inline.ts) for **`scrollHeight`** reflow. **Inner pages**: **`.booklet-panel`** inset (edges + gutter) tuned for denser packing; **13px** scaled copy; `splitBookletMarkdownIntoPanelParts` (**~1750 chars** per segment), **`estimateBookletUnitWeight`**, and **`packBookletUnitsIntoPageChunks`** (**`BOOKLET_PANEL_BOTTOM_SLACK`**) give a heuristic first paint; in a real browser, [`booklet-measure-inline.ts`](../src/app/lib/booklet-measure-inline.ts) measures **`scrollHeight` vs `clientHeight`** with rounding + capped bottom-inset tolerance, then re-imposes — see [CHANGELOG](CHANGELOG.md). Answered-prayer card **“(continued)”** / **updates-on-last-segment** behavior is unchanged. Two **`booklet-panel`** columns per **`booklet-print-surface`** (**flex**, fixed height). **Padding** slots (only when imposition pads to a multiple of four) and the **outer back cover** use the same **Notes** header (pencil icon + bold **Notes:**) above ruled handwriting lines — see [CHANGELOG](CHANGELOG.md). Duplex **flip short edge**, fold, staple.

**Personal Prayers Functionality**:

The PrintService includes comprehensive support for personal prayers - prayers that users have submitted for their own spiritual growth or private prayer groups.

**Key Features**:

1. **Personal Prayer Download**
   - Generate printable list of user's personal prayers
   - Filter by time range: week, 2 weeks, month, year, or all
   - Include prayer updates (comments) chronologically

2. **Time Range Filtering**
   - **Week**: Last 7 days
   - **2 Weeks**: Last 14 days
   - **Month**: Last 30 days
   - **Year**: Last 365 days
   - **All**: Complete history

3. **Smart Filtering Logic**
   - Includes prayers created in the time range
   - Also includes older prayers with recent updates in the range
   - Excludes archived prayers (status = 'archived')

4. **HTML Generation Features**
   - Professional formatting with CSS styling
   - Print-optimized layout with page breaks
   - Color-coded sections by prayer type/status
   - Includes prayer metadata (requester, creation date, updates)
   - HTML entities escaped to prevent XSS

5. **Print/Download Options**
   - Opens in new window for direct printing
   - Falls back to file download if popup blocked
   - Includes current date and time range label
   - Filename format: `personal-prayers-{range}-{date}.html`

**Usage**:

```typescript
// In a component
constructor(private printService: PrintService) {}

// Download personal prayers
downloadPersonalPrayers(timeRange: 'week' | 'month' | 'year' | 'all') {
  // Open window first for Safari compatibility
  const newWindow = window.open('', '_blank');
  
  // Then trigger download
  this.printService.downloadPrintablePersonalPrayerList(timeRange, newWindow);
}
```

**Error Handling**:

- Alerts user if no personal prayers found
- Closes new window on error
- Logs detailed error messages to console
- Shows descriptive alert messages

#### Personal prayer answered status

Answered group prayers replace the group-name header with the same personal **Answered** category header (color, including a custom Answered color, and alignment). Unanswered group cards keep the group name; owners still open the shared group color picker from those cards ([`prayer-card-meta-header.component.ts`](../src/app/components/prayer-card-meta-header/prayer-card-meta-header.component.ts)).

Personal prayer cards expose **Mark as answered** in the card hamburger menu (same control as member update answered). Tapping it sets `category` to **Answered** (or clears it when already answered)—the same outcome as **Mark this prayer as answered** on edit / add-update forms—via [`PrayerService.updatePersonalPrayer`](../src/app/services/prayer.service.ts). Leaving **Answered** also clears `mark_as_answered` on that prayer’s updates (before the category write) so a later update edit cannot re-answer from a stale flag; the update-edit checkbox initializes from prayer category only. Unchecking that checkbox on edit clears reserved **Answered** (even if the category field still shows it); on update-edit, the category write runs before the update row save (and rolls back if the update save fails). Sharing a personal prayer to the public list was removed (including admin `is_shared_personal_prayer` handling and the DB column). Legacy presentation return contexts without a personal filter mode restore **Total** (former All Categories).

#### Card actions overflow menu

Home and presentation cards no longer show a tight 16px icon row in the meta header or update band. [`card-actions-overflow-menu`](../src/app/components/card-actions-overflow-menu/card-actions-overflow-menu.component.ts) is a hamburger trigger (same 16px glyph + 4px padding as the old icons so the band stays `min-h-[36px]`) that opens a **fixed** `z-50` panel of labeled rows (`min-h-[44px]`). The panel is **body-portaled** so it is not clipped under later cards (same pattern as scripture hover previews, and as card modals before [`prayer-card-modals-stack`](../src/app/components/prayer-card/prayer-card-modals-stack.component.ts) moved outside the shell). Flip-up and viewport bounds live in [`fixed-popover-placement.ts`](../src/app/lib/fixed-popover-placement.ts) (shared with the category color picker). Overflow-only right-align/clamp lives in [`card-actions-overflow-menu-placement.ts`](../src/app/components/card-actions-overflow-menu/card-actions-overflow-menu-placement.ts). Click-outside and Escape close the menu. `bg-shell-corner-seal` must not use `isolation: isolate` or `overflow-hidden` — both clip hanging unread badges ([`card-chrome.css`](../src/card-chrome.css)).

Modal headers and footers use the same band fill as card meta headers via `.modal-chrome-header` / `.modal-chrome-footer` (and `.settings-modal-header` / `.settings-modal-footer` for Settings). Colors are tokenized as `--color-card-meta-header-band` in [`styles.css`](../src/styles.css).

On **Blossom** and **Christmas Light**, Help, Admin Help, User Settings, shared modal shell, and presentation settings use **`.settings-modal-body`** (scroll well) with **`--surface-page`** / **`--theme-surface-page`** and **`.settings-modal-section-card`** with **`--theme-surface-card`**, so the well reads slightly darker than the cards. **Blossom Dark** (`html.dark.blossom-dark`) defines the same **`--theme-surface-*` / `--theme-border*`** split: **`.modal-panel-edge`** / **`.modal-shell-panel`** / **`.settings-modal-panel`** use the card fill; **`.modal-shell-body`** and **`.settings-modal-body`** (and presentation’s **`.modal-shell-body`**) use the page tint; memorize practice adds **`.memorize-practice-scroll-well`** on inner scroll strips so they match the tint under a **`.modal-panel-edge`** shell.

**Prayer update rows** (`app-prayer-update-row`): **`html.blossom`**, **`html.christmas-light`**, and **`html.christmas-dark`** set **`--prayer-update-row-shell-bg`** / **`--prayer-update-row-header-bg`** so the row’s **`prayer-update-row-shell`** fill and meta header band differ from the parent card. **Blossom Dark** adds the same host variables (page tint for the shell, **`--surface-raised`** for the band); without them the row utility fell back to **`--surface-inset`**, which matched **`--surface-card`** on the parent shell.

Parents build the item list from existing flags: reminder (`showReminder`), personal answered + edit (`isPersonal`), delete (`showDelete`); prompt cards contribute reminder + admin delete; update rows contribute personal edit, member check+edit, and delete. Each item carries `onSelect`; confirmation dialogs and reminder/edit modals stay on the parent. The Info personal mock uses the same menu. Memorize verse cards do not.

#### BadgeService

Pure helpers: [`badge-read-storage.ts`](../src/app/lib/badge-read-storage.ts), [`badge-cache.ts`](../src/app/lib/badge-cache.ts), [`badge-count.ts`](../src/app/lib/badge-count.ts), [`badge-read-merge.ts`](../src/app/lib/badge-read-merge.ts).

**Read state persistence:** [`BadgeReadStateService`](../src/app/services/badge-read-state.service.ts) is the sole owner of badge read-state sync. It hydrates `read_prayers_data` / `read_prompts_data` from the DB on session bootstrap, exposes `syncedEmail$` for downstream refresh, and debounces RPC upserts on writes via `setReadPrayersData` / `setReadPromptsData`. [`BadgeService`](../src/app/services/badge.service.ts) delegates all read/write to that service and gates `refreshBadgeCounts()` / `isPrayerUnread()` until `isReadyForReads()` is true. Logout calls `flushBeforeLogout()` before clearing local read keys.

**Own content never badges.** `calculateBadgeCount`, `checkIndividualBadgeForItem`, and `getBadgeUnreadIds` in [`badge-count.ts`](../src/app/lib/badge-count.ts) skip a prayer whose `email` matches the signed-in member and an update whose `author_email` matches (trimmed, case-insensitive). `BadgeService` keeps the viewer email from its session subscription. Card dots get the same rule because [`PrayerCardBadgeWire`](../src/app/lib/prayer-card-badge-wire.ts) passes `prayer.email` / `update.author_email` into `isPrayerUnread` / `isUpdateUnread`. [`formatApprovedCommunityPrayersFromDb`](../src/app/lib/prayer-community-load.ts) must keep `author_email` on updates for this to work.

**Native app icon badge.** [`AppIconBadgeService`](../src/app/services/app-icon-badge.service.ts) mirrors `BadgeService.getDisplayedBadgeTotal()` (Current + Answered + Prompts, the same as the Home pills) onto the iOS/Android icon via `@capawesome/capacitor-badge`. That total is 0 when badge functionality is off. For admins it adds [`AdminPendingCountService.iconPendingCount$`](../src/app/services/admin-pending-count.service.ts), the same number as the Settings gear. That stream is `null` until auth restore, the admin eligibility check, and the first pending count finish, and 0 for non-admins. The service writes only when the pending part is non-null and `isDisplayedTotalResolved()` is true (read state synced for the member, or a real logout), so a cold start does not zero the icon. The first resolved total is always written, and foreground resume or any push (`CapacitorService.notificationEvents$`) forces a rewrite of an unchanged total, because `Badge.get()` on iOS does not see numbers set by a push. Foreground resume calls `AdminPendingCountService.refresh()`. Admin approve and deny methods in `AdminDataService` call `AdminDataNotifyService.refreshAdminIconBadges()`, which coalesces a burst into one `PushNotificationService.sendAdminBadgeRefresh()` (`send-push-notification` with `{ badgeOnly: true }`) so other admins' icons drop too. Mark-read paths need no extra code: they already emit `getUpdateBadgesChanged$()`. Setup and platform caveats: [CAPACITOR_SETUP.md](Capacitor/CAPACITOR_SETUP.md#app-icon-badges).

Pushes carry that number while the app is closed. [`IconBadgeReportService`](../src/app/services/icon-badge-report.service.ts) starts from `AppComponent` on web and native. After `isDisplayedTotalResolved()` it reports `getDisplayedBadgeTotal()` and whether badges are on, about 2 seconds after the last change, and only when that triple changed for the signed-in email. Logout clears the last report so the same email reports again. The row is `user_badge_read_state` (`icon_unread`, `icon_badges_enabled`, `icon_reported_at`) via `report_icon_badge_unread` ([`20261028193000_icon_badge_push.sql`](../supabase/migrations/20261028193000_icon_badge_push.sql)). [`send-push-notification`](../supabase/functions/send-push-notification/index.ts) reads that row per recipient. `icon_badge_new_since` adds approved current and answered prayers, their approved updates, and prompts of an active type created after the report. It skips the recipient's own prayers and updates. Groups and personal prayers are separate tables and are not included. Admins also get `admin_pending_item_total`, the same five queues as [`fetchPendingCounts`](../src/app/services/admin-data-read.service.ts). A missing report omits the badge field. A lookup error omits it too, and the push still sends.

```typescript
// Track read/unread status for prayers and prompts
- getBadgeFunctionalityEnabled$()    // Observable of badge setting
- markPrayerAsRead()                 // Mark prayer as read
- markPromptAsRead()                 // Mark prompt as read
- isPromptUnread()                   // Check if prompt unread
- getBadgeCount$()                   // Observable of badge counts
- getUpdateBadgesChanged$()          // Observable of changes
- refreshBadgeCounts()               // Refresh badge data
```

**Usage in Components**:
```typescript
// Inject the service
constructor(private badgeService: BadgeService) {}

// Check if item unread
if (this.badgeService.isPromptUnread(promptId)) {
  // Show badge indicator
}

// Mark as read when user views
await this.badgeService.markPromptAsRead(promptId);

// Get badge counts
this.badgeService.getBadgeCount$().pipe(
  takeUntil(this.destroy$)
).subscribe(counts => {
  this.badgeCount = counts.prompts;
});
```

#### PrayerArchiveTimelineComponent

**Location**: `src/app/components/prayer-archive-timeline/`

**Status**: Production ready with full test coverage (21 unit tests)

The Prayer Archive Timeline component provides administrators with a visual timeline of prayer lifecycle events. It displays prayer creation dates, predicted reminder dates (based on creation or last update), when reminders were sent, predicted archive dates, and when prayers were archived.

**Key Features**:

1. **Automatic Timezone Detection**
   - Detects user's system timezone using `Intl.DateTimeFormat().resolvedOptions().timeZone`
   - No user configuration needed
   - Displays detected timezone in settings panel
   - All dates formatted in user's timezone

2. **Activity-Based Timer Logic**
   - Fetches prayer updates from database for each prayer
   - Calculates "last activity date" (most recent update or creation date)
   - **Timer Reset**: If a prayer is updated after a reminder is sent, the archive timer resets
   - Matches the backend `send-prayer-reminders` function behavior

3. **Database-Driven Settings**
   - Loads `reminder_interval_days` and `days_before_archive` from `admin_settings` table
   - Defaults: 30 days for both intervals
   - Falls back to defaults if database unavailable

4. **Month-Based Navigation**
   - Displays events organized by month
   - Previous/Next buttons to navigate timeline
   - Automatically calculates min/max months from events
   - Preserves scroll position on navigation
   - Buttons disable at timeline boundaries

5. **Refresh Functionality**
   - Manual refresh button with loading spinner
   - Reloads settings and prayers simultaneously
   - Proper change detection with OnPush strategy
   - Loading state visible during async operations

**Timeline Events**:

Each prayer generates timeline events based on status:

| Event Type | Condition | Display |
|------------|-----------|---------|
| `reminder-upcoming` | No reminder sent yet, future date | "Reminder Due" badge |
| `reminder-sent` | Reminder already sent | "Reminder Sent" badge |
| `archive-upcoming` | Archive date in future, no updates since reminder | "Archive Pending" badge |
| `archive-past` | Archive date passed, no updates since reminder | "Overdue Archive" badge |
| `archived` | Prayer status is "archived" | "Archived" badge |

**How It Works**:

1. **Initialization**: Detects timezone, loads settings from admin_settings table, fetches prayers
2. **Event Processing**: For each prayer, fetches updates to determine last activity, calculates reminder/archive dates
3. **Month Navigation**: Filters events by current month, enables/disables navigation buttons
4. **Scroll Preservation**: Stores scroll position before async navigation, restores after

**Database Tables Used**:

- `admin_settings`: `reminder_interval_days`, `days_before_archive`
- `prayers`: id, title, created_at, last_reminder_sent, updated_at, status
- `prayer_updates`: created_at (for determining last activity)

**Performance Optimizations**:
- ChangeDetectionStrategy.OnPush for manual change detection
- Scroll position stored as local variable (no DOM queries)
- Prayer updates fetched in parallel with `Promise.all()`
- Lazy loaded in Admin panel (lazy route)
- Minimal subscriptions with proper cleanup

**Main Methods**:
```typescript
// Load data
loadPrayers(force?: boolean): Promise<void>
loadSettings(): Promise<void>
refreshData(): void

// Processing
processPrayers(prayers: PrayerRequest[]): Promise<void>
filterCurrentMonth(): Promise<void>

// Navigation
previousMonth(): void
nextMonth(): void

// Utilities
getLocalDateString(date: Date): string
getLocalDate(dateString: string): Date
```

**Usage in Admin Panel**:
```typescript
import { PrayerArchiveTimelineComponent } from '../../components/prayer-archive-timeline/prayer-archive-timeline.component';

@Component({
  selector: 'app-admin',
  imports: [PrayerArchiveTimelineComponent, ...],
  template: `<app-prayer-archive-timeline></app-prayer-archive-timeline>`
})
export class AdminComponent {}
```

**Configuration**: Update values in Supabase admin_settings table:
```sql
UPDATE admin_settings 
SET reminder_interval_days = 45,
    days_before_archive = 30;
```

**Testing**: Full test coverage with 21 unit tests covering:
- Date formatting and timezone handling (2 tests)
- Reminder calculation (4 tests)
- Timer reset logic (3 tests)
- Month navigation (5 tests)
- Refresh functionality (2 tests)
- Database settings (2 tests)
- Event grouping (1 test)

Run tests: `npm test -- src/app/components/prayer-archive-timeline/prayer-archive-timeline.component.spec.ts`

**File Structure**:
```
src/app/components/prayer-archive-timeline/
├── prayer-archive-timeline.component.ts       # ~235 lines (orchestration)
├── prayer-archive-timeline.component.html     # Template
├── prayer-archive-timeline.component.css      # Styles
└── prayer-archive-timeline.component.spec.ts  # Integration + calendar/event tests

Pure helpers: [`prayer-archive-timeline-calendar.ts`](../src/app/lib/prayer-archive-timeline-calendar.ts), [`prayer-archive-timeline-events.ts`](../src/app/lib/prayer-archive-timeline-events.ts), [`prayer-archive-timeline-ui.ts`](../src/app/lib/prayer-archive-timeline-ui.ts).
```

**Troubleshooting**:
- **Timeline shows no events**: Check if prayers have `last_reminder_sent` set and `enable_auto_archive` is true
- **Events in wrong month**: Verify system timezone is correct, clear cache, check console
- **Refresh doesn't work**: Verify user is admin and Supabase connection is active
```

### State Management

The app uses **RxJS observables** for state, not Ngrx/Redux:

```typescript
// Example: Prayer service
private prayersSubject = new BehaviorSubject<Prayer[]>([]);
prayers$ = this.prayersSubject.asObservable();

// In template
@for (prayer of (prayers$ | async); track prayer.id) {
  <app-prayer-card [prayer]="prayer"></app-prayer-card>
}
```

### API Communication

- **Database**: Supabase client (REST API under the hood)
- **Email**: Microsoft Graph API via backend edge function
- **Planning Center**: REST API via Edge Functions (planning-center-lists, planning-center-lookup)
  - List fetching and member lookup
  - **Home / Presentation list cache**: [`planning-center-list.service.ts`](../src/app/services/planning-center-list.service.ts) stores each subscriber’s mapped list id and member roster in `localStorage` under `prayerapp_planning_center_list_<normalizedEmail>` (30‑minute TTL). `loadForUser` hydrates `listId$` / `members$` synchronously from cache, then refreshes from `email_subscribers.planning_center_list_id` and `fetchListMembers`. Invalidate on logout and when admins change mapping in [`planning-center-list-mapper.component.ts`](../src/app/components/planning-center-list-mapper/planning-center-list-mapper.component.ts). Legacy shared key `planningCenterListData_cache` is migrated once on read.
  - Members sorted by last name (handles suffixes)
- **Admin Auth**: check-admin-status Edge Function (verifies admin status using service role)
- **Rate Limiting**: Email processor respects Microsoft Graph limits

### Admin portal help (videos)

- **UI**: [`admin-help-modal.component.ts`](../src/app/components/admin-help-modal/admin-help-modal.component.ts) is opened from the Admin header **Help** control (left of **Main Site**). It mirrors the main app help modal layout (search, accordions, sticky close) but loads **admin-only** topics from the const catalog in [`admin-help-sections.ts`](../src/app/lib/admin-help-sections.ts). Tour rows emit a single `startSectionTour`; [`AdminHelpTourLauncher`](../src/app/services/admin-help-tour.launcher.ts) switches Settings tabs and starts the matching driver.js tour. ViewChild refs are read via getters after the existing delays so the target section exists in the DOM.
- **Videos**: Each section can set optional **`videoEmbedUrl`** on [`AdminHelpSection`](../src/app/types/admin-help-content.ts). Allowed embeds are validated/normalized in [`admin-help-video-url.ts`](../src/app/lib/admin-help-video-url.ts) (YouTube watch links are converted to `youtube-nocookie.com/embed/...` when possible).
- **Guided tours (driver.js)**: [`admin-help-driver-tour.service.ts`](../src/app/services/admin-help-driver-tour.service.ts) runs admin-only tours using step catalogs in [`lib/admin-help-tour-catalog/`](../src/app/lib/admin-help-tour-catalog/) and shared config in [`admin-help-tour-driver-config.ts`](../src/app/lib/admin-help-tour-driver-config.ts). Callback types live in [`types/admin-help-tour.ts`](../src/app/types/admin-help-tour.ts). [`AdminHelpTourLauncher`](../src/app/services/admin-help-tour.launcher.ts) switches Settings tabs and invokes the service after prepare delays. Launch-only tour rows in [`admin-help-modal.component.ts`](../src/app/components/admin-help-modal/admin-help-modal.component.ts) call [`HelpDriverTourService.interruptGuidedTours`](../src/app/services/help-driver-tour.service.ts) before starting so main-app tours do not overlap. **Email Subscribers — overview** (`admin_help_email_subscribers_overview`) uses **`prepareOverviewTourListState`** (search **`app-test`**) then **`startEmailSubscribersOverviewTour`**. **Email subscribers** (`admin_help_email_subscribers`), **Prayer Editor** create/manage, **Prayer Prompts & Types**, and **Memorize Recommendations** tours follow the same Settings-tab → prepare → driver pattern documented in [`admin-help-sections.ts`](../src/app/lib/admin-help-sections.ts).

### Admin portal (Settings collapsibles)

- **`src/app/pages/admin/admin.component.ts`** embeds settings subtabs (Analytics, Email, Content, Tools, Security). Each block is typically a standalone component (`prayer-encouragement-settings`, `app-branding`, `prompt-manager`, `prayer-types-manager`, `memorization-recommendations-manager`, `planning-center-list-mapper`, `email-settings` / subscribers / **admin-subscriber-email-broadcast** (queued broadcast to all subscribers) / templates / verification, `prayer-search`, `prayer-archive-timeline`, `backup-status`, `security-policy-settings`, `test-account-settings`, `admin-user-management`, etc.) with the same **card + collapsible header** pattern.
- **Loading**: Sections that fetch on first expand (and the **Site Analytics** activity chart) use [`admin-section-loading.component.ts`](../src/app/components/admin-section-loading/admin-section-loading.component.ts) for a consistent spinner + status line while data is in flight.
- **Site Analytics**: Metric cards come from the catalog in [`admin-analytics-tiles.ts`](../src/app/lib/admin-analytics-tiles.ts). The order is page views, church prayers, Subscribers, six group tiles, and four memorization tiles. [`AnalyticsService.getStats`](../src/app/services/analytics.service.ts) calls `admin_site_analytics_stats` once. The browser still computes the four window starts in [`analyticsWindowStarts`](../src/app/services/analytics.service.ts). Today is local midnight. The week starts at local Sunday midnight. The month starts on the local 1st. The year starts on local January 1. Group people are distinct emails that pass `is_prayer_group_member_row`, split by `is_church_member_row`. A person in two groups counts once. If one count fails, that card is 0 and the other cards keep their numbers. If the call fails, every card is 0. The activity chart still uses `analytics_page_view_buckets` and `analytics_approval_buckets`. The function was introduced in [`20261031180000_admin_site_analytics_stats.sql`](../supabase/migrations/20261031180000_admin_site_analytics_stats.sql). The live definition is [`20261216191153_memorize_mastered_at_ten_sessions.sql`](../supabase/migrations/20261216191153_memorize_mastered_at_ten_sessions.sql), which counts Mastered at 10 completed sessions.
- **Interaction**: When a section is **collapsed**, the outer card adds **`cursor-pointer`** and a shell **`(click)`** that runs the toggle only while collapsed, so the whole surface opens the panel; the visible header remains a **`<button type="button">`** (focusable, **`cursor-pointer`**) whose handler calls **`$event.stopPropagation()`** after toggling so the shell does not receive a second click. When **expanded**, only the header button collapses; clicks on forms and controls do not use the shell toggle.
- **Prayer Editor** (`app-prayer-search`): Search hints for admins live in the main search **placeholder** (minimum length and fields); body copy above the toolbar was removed as duplicate.

### Rich text for prayers and updates

- **Storage**: Markdown is stored in the existing `prayers.description` and `prayer_updates.content` `TEXT` columns. No migration required. Older native app builds that have not shipped the renderer display raw Markdown (e.g. `**bold**`, `- item`), which degrades gracefully.
- **Editor**: [`RichTextEditorComponent`](../src/app/components/rich-text-editor/rich-text-editor.component.ts) wraps Tiptap v2 (`@tiptap/core`, `@tiptap/starter-kit`, `tiptap-markdown`). Implements `ControlValueAccessor` so `[(ngModel)]="formData.description"` works like a `textarea`. Emits / accepts Markdown through `editor.storage['markdown'].getMarkdown()`. **Underline** must use [`UnderlineWithMarkdown`](../src/app/lib/tiptap-underline-markdown.extension.ts): `StarterKit`’s default underline mark has no `tiptap-markdown` serializer when `html: false`, so underline was lost on save until this extension adds `++`/`++` serialization.
- **Renderer**: [`RichTextViewComponent`](../src/app/components/rich-text-view/rich-text-view.component.ts) converts Markdown to HTML via `marked` and sanitizes with DOMPurify (allow-list of inline / list / link tags only). An `afterSanitizeAttributes` hook forces `target="_blank"` + `rel="noopener noreferrer"` on links and drops `javascript:` hrefs.
- **Utilities**: [`src/utils/markdown.ts`](../src/utils/markdown.ts). Use **`markdownToPlainText`** anywhere content is consumed outside an HTML renderer (push notification body, email subject / plain-text body, character counts); use **`markdownToSafeHtml`** for printable HTML and email HTML bodies. Pure TipTap/Markdown transforms live in [`markdown-core.ts`](../src/lib/markdown-core.ts). **Underline** from the editor is stored as TipTap’s `++text++` markers; `markdownToSafeHtml` expands those to `<u>` before `marked` parses, and the DOMPurify hook sets inline `text-decoration: underline` on `<u>` so HTML emails match in-app styling. **Print**: [`print.service.ts`](../src/app/services/print.service.ts) loads data and runs download/native flows; full HTML documents and booklet assembly live in [`src/app/lib/print-*-html.ts`](../src/app/lib/) (prayer/prompt/personal lists, saddle-stitch booklet, card fragments) with shared helpers (`print-time-range`, `print-native`, `print-prompt-layout`, `print-booklet-pack`, etc.). [`printablePrayerList.ts`](../src/utils/printablePrayerList.ts) includes matching rules for `u` / `strong` / `em` / `s` inside `.prayer-description` and `.update-item`.
- **Emails**: [`email-notification.service.ts`](../src/app/services/email-notification.service.ts) builds **two** variable maps per template call — one for `subject` / `text_body` (plain text) and one for `html_body` (safe HTML) via [`applyEmailTemplateVariables`](../src/app/lib/email-notification-template.ts). Fallback HTML when a DB template is missing lives in [`email-notification-html.ts`](../src/app/lib/email-notification-html.ts). Queued subscriber templates also receive new `{{prayerDescriptionHtml}}` / `{{prayerDescriptionText}}` / `{{updateContentHtml}}` / `{{updateContentText}}` variables alongside the legacy `{{prayerDescription}}` / `{{updateContent}}` (still raw Markdown) so admins can update email templates to render rich text without breaking older installs.
- **Edge Functions**: [`send-user-hourly-prayer-reminders`](../supabase/functions/send-user-hourly-prayer-reminders/index.ts), [`send-user-prayer-item-reminders`](../supabase/functions/send-user-prayer-item-reminders/index.ts), and [`notify-group-activity`](../supabase/functions/notify-group-activity/index.ts) render TipTap markdown through [`email-markdown.ts`](../supabase/functions/shared/email-markdown.ts) (`marked@15.0.12`, plus the same plain-text transforms as [`markdown-core.ts`](../src/lib/markdown-core.ts)). Hourly spotlight mail fills `{{spotlightPrayerDescription}}` (plain text) and `{{spotlightPrayerDescriptionHtml}}` from that module. The in-app and admin email preview renderer stays [`markdown.ts`](../src/utils/markdown.ts) (DOMPurify). Golden HTML and text for the three edge call sites live in [`email-markdown_test.ts`](../supabase/functions/shared/email-markdown_test.ts).
- **Admin inline edit in approval screens**: [`consolidated-prayer-approval`](../src/app/components/consolidated-prayer-approval/consolidated-prayer-approval.component.ts) exposes **Edit** controls that reveal a `RichTextEditorComponent` with Save / Cancel and call `AdminDataService.editPrayer` / `editUpdate`.

### Prayer Editor: Find subscriber (create prayer)

- **When**: Shown on the **Create New Prayer** form inside [`prayer-search.component.ts`](../src/app/components/prayer-search/prayer-search.component.ts) (Admin → Tools → Prayer Editor).
- **Data source**: **`email_subscribers`** via Supabase client—**`name`** and **`email`** only, ordered by name, **`limit`** `userSearchResultLimit` (**20**).
- **Query UX**: **`userSearchMinChars`** (**2**) before search runs; **350 ms** debounce on `ngModelChange`; **escaped** `ilike` wildcards; **in-flight sequence** counter so slower responses do not overwrite newer queries.
- **Selection**: Dropdown rows call **`selectSubscriberUser`** on **`mousedown`** (avoids blur closing the list before click); first token of `name` → **first name**, remainder → **last name**, `email` copied; lookup state reset after pick.
- **New subscriber**: Create saves a missing requester with [`AdminCreatedEmailSubscriberService.ensure`](../src/app/services/admin-created-email-subscriber.service.ts), then calls [`AdminDataService.sendSubscriberWelcomeEmail`](../src/app/services/admin-data.service.ts) for that address. There is no confirm dialog. An email that already exists is left alone. A welcome failure does not block the prayer. Email Subscribers still asks before sending.

### Prayer Editor search (admin Tools)

- **Location**: [`prayer-search.component.ts`](../src/app/components/prayer-search/prayer-search.component.ts) under Admin → **Settings** → **Tools** (collapsible **Prayer Editor**).
- **What is searched**: Prayer fields (title, description, requester, email, `prayer_for`, denial reasons on the prayer, etc.) plus **`prayer_updates.content`**—implemented with broad `select` embeddings and, for update-only matches, a filtered `prayer_updates` join / `ilike` pattern merged into the result ID set.
- **Performance / UX**: **`mainSearchMinChars`** (default 2) gates requests; the main query path is **debounced** (`mainSearchDebounceMs`, **350 ms**) to limit round-trips. Subscriber lookup for **Create New Prayer** uses the separate debounced/capped flow documented above (**Find subscriber**).
- **Parity with Home**: [`PrayerService`](../src/app/services/prayer.service.ts) **`applyFilters`** matches the same **search** string against each prayer’s **`updates`** array **`content`** so filtering on the main list behaves consistently with the editor’s mental model.

### Removed/Deprecated Features

- **Approval Codes System** (removed Jan 2026): One-time approval links via `approval_codes` table and `validate-approval-code` Edge Function
  - Replaced with direct `/admin` portal links requiring standard authentication
- **Account approval email links** (removed Oct 2026): `?code=account_approve_` / `account_deny_` no longer approve or deny. Those links open `/admin`. [`20261016190000_drop_account_approval_link_functions.sql`](../supabase/migrations/20261016190000_drop_account_approval_link_functions.sql) drops the logged-out functions.

---

## Testing

### Verify before merge or agent handoff

```bash
# Recommended before PR or agent handoff (lint + typecheck + unit tests + Edge Function Deno tests + checklist output)
npm run pre-handoff

# Typecheck (ng build, development) + full unit test run
npm run verify

# Typecheck only
npm run typecheck

# ESLint errors only (warnings ignored via --quiet)
npm run lint
```

Agents: see [AGENTS.md](../AGENTS.md) and [`.cursor/skills/pre-handoff/SKILL.md`](../.cursor/skills/pre-handoff/SKILL.md). Cursor **`stop` hook** ([`.cursor/hooks.json`](../.cursor/hooks.json)) auto-continues the agent until `npm run pre-handoff` has passed for the current diff under `src/app`, `src/lib`, or `supabase/migrations`. After `pre-handoff` passes, run **`ReadLints`** on touched files and complete the **logic review** in [`.cursor/rules/verify-before-done.mdc`](../.cursor/rules/verify-before-done.mdc). `npm run verify` alone does not catch session/cache/RxJS logic bugs.

### Quality gate

One check for the diff on the current branch (committed range versus the default base, plus uncommitted changes). The default base is the branch `origin/HEAD` points at, otherwise `origin/main`. Agents follow [`.cursor/skills/quality-gate/SKILL.md`](../.cursor/skills/quality-gate/SKILL.md).

```bash
npm run pre-handoff
npm run build
```

`npm run pre-handoff` is lint, typecheck, unit tests (`npm test -- --run` inside `verify`), and Edge Function Deno tests. It does not run production `npm run build`, so the gate runs that next. Do not use watch mode (`npm test` with no `--run`).

The skill then reviews that diff, tries Bugbot once, and records **Bugbot not available** when that subagent cannot launch. That is not a failure. When the diff changes UI, routes, auth, or admin screens, also run [`.cursor/skills/verify-prayerapp/SKILL.md`](../.cursor/skills/verify-prayerapp/SKILL.md) for the affected feature. Docs-only and pure-logic diffs skip the browser. The gate does not block on MFA admin login.

A loop installed outside this repo can read [`.cursor/skills/quality-gate-loop/overrides.md`](../.cursor/skills/quality-gate-loop/overrides.md) for the same two commands. The project skill stands alone.

### Agent verification in the running app (pstack)

For UI/auth/RLS proof in a live dev server, use [`.cursor/skills/verify-prayerapp/SKILL.md`](../.cursor/skills/verify-prayerapp/SKILL.md) and `scripts/verify-prayerapp/` (`launch.sh` → `doctor.sh` → `drive-*.sh` → `cleanup.sh`). Default URL `http://127.0.0.1:4321`. Signed-in admin/home journeys are documented in the skill’s feature map; MFA steps stay operator-driven.

CI ([`.github/workflows/test.yml`](../.github/workflows/test.yml)) runs on Ubuntu, Windows, and macOS. Ubuntu also runs typecheck, lint, and `npm run test:coverage`, then uploads the `coverage-report` artifact. GitHub Checks are the PR status signal; the workflow does not post a PR comment (that step required `issues:write` the default `GITHUB_TOKEN` does not have, which made Ubuntu look failed after tests had already passed).

Daily API backup ([`.github/workflows/backup-database-api.yml`](../.github/workflows/backup-database-api.yml)) and restore ([`.github/workflows/restore-database.yml`](../.github/workflows/restore-database.yml)) install only `@supabase/supabase-js` (and `ws` for backup) under `$RUNNER_TEMP`, not the full app tree. A repo-root `npm install` would pull `sharp` via `@capacitor/assets` and fail native compile on the Ubuntu runner.

### Running Tests

```bash
# Watch mode (recommended for dev)
npm test

# Run once
npm test -- --run

# With coverage report
npm test -- --run --coverage

# UI dashboard
npm run test:ui

# Run specific test file
npm test -- src/app/services/prayer.service.spec.ts

# Edge Function Deno tests (CI refreshes esm.sh integrity hashes; version pins stay frozen).
npm run test:deno

# Verify every Edge Function index.ts resolves against deno.lock version pins.
npm run check:deno-edge-lock

# Run tests matching pattern
npm test -- --grep "should load prayers"
```

### Test Structure

```typescript
// Example test file: prayer.service.spec.ts
import { PrayerService } from './prayer.service';
import { vi, describe, it, expect, beforeEach } from 'vitest';

describe('PrayerService', () => {
  let service: PrayerService;
  let mockSupabase: any;

  beforeEach(() => {
    mockSupabase = {
      client: {
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            data: [{ id: '1', title: 'Test' }],
            error: null
          })
        })
      }
    };

    service = new PrayerService(mockSupabase);
  });

  it('should load prayers', async () => {
    const prayers = await service.loadPrayers();
    expect(prayers).toHaveLength(1);
    expect(prayers[0].title).toBe('Test');
  });
});
```

### Mocking

Use `vi` (Vitest) for mocking:

```typescript
// Mock a function
const mockFn = vi.fn();
const mockFn = vi.fn().mockReturnValue('value');
const mockFn = vi.fn().mockResolvedValue(data);

// Spy on method
const spy = vi.spyOn(obj, 'method');
expect(spy).toHaveBeenCalled();
spy.mockRestore();

// Mock module
vi.mock('./supabase.service');
```

### Coverage Goals

Current coverage: **80%+ overall**, with specific targets per area:

- Services: 90%+ (business logic)
- Components: 70%+ (UI logic)
- Guards: 85%+ (critical)
- Types: 100% (no logic)

Check coverage:
```bash
npm test -- --run --coverage
open coverage/index.html
```

---

## Code Quality

### TypeScript

- Strict mode enabled (`tsconfig.json`)
- No `any` types (use specific types)
- All public methods documented
- Interfaces for all data models

### Linting

```bash
# Check TypeScript
npm run type-check

# ESLint (auto-fix)
npm run lint -- --fix
```

### Naming Conventions

- **Components**: PascalCase, `-component` suffix (`PrayerCard Component`)
- **Services**: PascalCase, `-service` suffix (`PrayerService`)
- **Variables**: camelCase (`prayerId`, `userEmail`)
- **Constants**: UPPER_SNAKE_CASE (`MAX_PRAYERS`, `API_TIMEOUT`)
- **Files**: kebab-case (`.service.ts`, `.component.ts`)

### Code Style

- Use standalone components (no NgModule)
- Prefer composition over inheritance
- Use `readonly` for immutable properties
- Extract magic strings to constants
- One component per file (except specs)

### User Interface Patterns

#### Logout Functionality

The application provides two ways for users to log out:

1. **Email Badge Logout** (Header)
   - Email badge displayed in top-right corner of header (both home and admin pages)
   - Clickable with hover state for discoverability
   - Shows confirmation modal before logging out
   - Modal displays "Log Out?" with "Log Out" and "Cancel" options
   - Implemented in: `home.component.ts`, `admin.component.ts`

2. **Settings Modal Logout**
   - Logout button in user settings modal footer
   - Logs out immediately without confirmation
   - Implemented in: `user-settings.component.ts`

#### Help & Guidance modal (guided tours)

- **Library**: [driver.js](https://driverjs.com/) — popover z-index above app modals.
- **Creating Prayers** (`help_prayers`): footer **Start guided tour** emits `startCreatingPrayersHelpSectionUiTour`; home calls [`startCreatingPrayersHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) (`openPrayerForm`, `closePrayerForm` only). Flow: community form → **Add Update** (when `#tour-prayer-add-update` exists; anonymous step per [`UpdatingPrayerTourOptions`](../src/app/services/help-driver-tour.service.ts)). Filter UI: **Filtering Prayers** section. [`PrayerFormComponent`](../src/app/components/prayer-form/prayer-form.component.ts) still uses `[defaultPersonalPrayer]="activeFilter === 'personal'"`. Standalone helpers: [`startNewPrayerRequestTour`](../src/app/services/help-driver-tour.service.ts), [`startPersonalPrayerTour`](../src/app/services/help-driver-tour.service.ts), [`startUpdatingPrayerTour`](../src/app/services/help-driver-tour.service.ts), [`startManagingPrayerViewsTour`](../src/app/services/help-driver-tour.service.ts).
- **Filtering Prayers** (`help_filtering`): footer **Start guided tour** emits `startFilteringHelpSectionUiTour` with the full [`HelpSection`](../src/app/types/help-content.ts) (blocks must stay ordered like [`HelpContentService`](../src/app/services/help-content.service.ts) defaults: Filter Options, Personal, Finding Archived, Search); home calls [`startFilteringHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) with [`FilteringHelpSectionTourHooks`](../src/app/services/help-driver-tour.service.ts). Popover copy comes from each block’s `subtitle` / `text` (help `**bold**` → `<strong>` via [`formatHelpContentHtml`](../src/app/lib/help-content-html.ts)); **Answered** and **Prompts** steps reuse the matching clause from the **Filter Options** paragraph when [`isDescriptiveFilterTourExcerpt`](../src/app/lib/help-filter-tour-excerpt.ts) passes. **Archived** uses the Finding Archived block; **Total** uses the Filter Options **Total** clause (or a fallback).
- **Using Prayer Prompts** (`help_prompts`): single **Start guided tour** in the expanded section footer emits `startPrayerPromptsUiTour` with the full [`HelpSection`](../src/app/types/help-content.ts); home calls [`startPrayerPromptsTour`](../src/app/services/help-driver-tour.service.ts). Prompts tile `tour-filter-prompts`, type row `tour-prompt-type-filters`, first visible prompt card via [`getSamplePromptCardEl`](../src/app/lib/help-tour-dom.ts) (`.prompt-card[id^="prompt-card-"]`), empty state `tour-prompt-empty-state`, Pray buttons `tour-btn-prayer-mode-mobile` / `tour-btn-prayer-mode-desktop`.
- **Prayer Encouragement (Pray For)** (`help_prayer_encouragement`): footer **Start guided tour** emits `startPrayerEncouragementUiTour`; home switches to **Current**, then [`startPrayerEncouragementTour`](../src/app/services/help-driver-tour.service.ts). First community card in the main list sets [`tourPrayForEncouragementAnchors`](../src/app/components/prayer-card/prayer-card.component.ts) → **`#tour-prayer-pray-for`** on **Pray For** or **Prayed For**. Final step is **popover-only** (driver.js, no element) for extra context.
- **Searching Prayers** (`help_search`): footer **Start guided tour** emits `startSearchPrayersUiTour`; home calls [`startSearchPrayersTour`](../src/app/services/help-driver-tour.service.ts). Search input **`#tour-prayer-search`** in [`PrayerFiltersComponent`](../src/app/components/prayer-filters/prayer-filters.component.ts); second step is **popover-only** tips.
- **Personal Prayers** (`help_personal_prayers`): footer **Start guided tour** emits `startPersonalPrayersHelpSectionUiTour`; home calls [`startPersonalPrayersHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) (17-step hands-on walkthrough: creates **Test Personal Prayer** / **Test Category**, opens the card hamburger before **Mark as answered** / **Edit prayer** / **Delete prayer**, tours the inline update form, `#tour-personal-category-filters`, drag date/time in meta header, then deletes the sample). [`PersonalPrayersHelpSectionTourHooks`](../src/app/services/help-driver-tour.service.ts) wires `#prayerFormComp` and `getWalkthroughPersonalPrayer()`. This is the dedicated private-prayer tour; **Creating Prayers** no longer duplicates it.
- **Prayer Groups** (`help_groups`): always in the Help list, search, and **Full guided tour** (rollout flag removed November 2026). The section tour starts from [`startGroupsTour`](../src/app/lib/home-help-tour-section-starts.ts) after `setFilter('groups')` and about 120ms so [`HomeGroupsPanelComponent`](../src/app/components/home-groups-panel/home-groups-panel.component.ts) exists. Church members (`isChurchMember !== false`) get `owner_walkthrough`: create **Help Tour Sample Group**, skip invites, open Settings without saving, submit **Test Group Prayer** locked to that group, then delete the group. Group-only accounts get `member_with_groups` or `member_no_groups` and only highlight existing UI. [`deleteWalkthroughSampleGroups`](../src/app/services/home-help-tour-host.adapter.ts) runs at tour start, on the last owner step, and in the driver `onDestroyed`. It reloads the catalog, then deletes every current group whose name is **Help Tour Sample Group**, role is owner, and `memberCount` is at most 1. A second run finds nothing to delete. Dispatch skips `help_groups` only when the signed-in session has no email yet.
- **Memorize Scripture** (`help_memorize`): footer **Start guided tour** emits `startMemorizeHelpSectionUiTour`; home calls [`startMemorizeHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) with `switchToMemorize`. Anchors: `tour-filter-memorize` on [`HomeComponent`](../src/app/pages/home/home.component.ts), `tour-memorize-action-bar` / `tour-memorize-add-verses` / `tour-memorize-recommended` on [`MemorizationActionBarComponent`](../src/app/components/memorization-action-bar/memorization-action-bar.component.ts), `tour-memorize-sample-card` via [`tourMemorizeAnchors`](../src/app/components/memorized-verse-card/memorized-verse-card.component.ts) on the first passage card, `tour-memorize-empty-state` when the list is empty; final step is popover-only practice-mode tips.
- **Prayer Presentation Mode** (`help_presentation`): footer **Start guided tour** emits `startPresentationModeHelpSectionUiTour`; home calls [`startPresentationModePrayButtonPreludeTour`](../src/app/services/help-driver-tour.service.ts) (highlight **Pray**), then on **Next** sets `sessionStorage` [`PRESENTATION_HELP_TOUR_SESSION_KEY`](../src/app/services/help-driver-tour.service.ts) and navigates to **`/presentation`**. [`PresentationComponent`](../src/app/pages/presentation/presentation.component.ts) consumes the key after [`loadContent()`](../src/app/pages/presentation/presentation.component.ts) and calls [`startPresentationModeTour`](../src/app/services/help-driver-tour.service.ts) with `openSettings` / `closeSettings` / `exitPresentation` (last step **Next** exits presentation). Toolbar ids on [`PresentationToolbarComponent`](../src/app/components/presentation-toolbar/presentation-toolbar.component.ts); settings panel ids on [`PresentationSettingsModalComponent`](../src/app/components/presentation-settings-modal/presentation-settings-modal.component.ts).
- **Printing** (`help_printing`): footer **Start guided tour** emits `startPrintingHelpSectionUiTour`; home calls [`startPrintingHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) with hooks to open/close [`UserSettingsComponent`](../src/app/components/user-settings/user-settings.component.ts). Print row and tiles: `tour-settings-print-buttons`, `tour-settings-print-prayers`, `tour-settings-print-memorization` (Verses); header gear: `tour-btn-settings-mobile` / `tour-btn-settings-desktop` on [`HomeComponent`](../src/app/pages/home/home.component.ts). Print wizards live in [`user-settings-print-section`](../src/app/components/user-settings-print-section/user-settings-print-section.component.ts).
- **Email Subscription** (`help_email_subscription`): footer **Start guided tour** emits `startEmailSubscriptionHelpSectionUiTour`; home calls [`startEmailSubscriptionHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) (same open/close Settings hooks as printing). Email block: `tour-settings-email-subscription` on [`UserSettingsComponent`](../src/app/components/user-settings/user-settings.component.ts).
- **Prayer reminders** (`help_prayer_reminders`): footer **Start guided tour** emits `startPrayerRemindersHelpSectionUiTour`; home calls [`startPrayerRemindersHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) (same Settings hooks). **Church** Next opens `[data-card-actions-trigger]` so the per-prayer reminder row (`#tour-prayer-reminder-bell`) is in the DOM. Reminders card: `tour-settings-prayer-reminders`; hour + **Add reminder** row: `tour-settings-prayer-reminder-controls` on [`UserSettingsComponent`](../src/app/components/user-settings/user-settings.component.ts).
- **Feedback** (`help_feedback`): footer **Start guided tour** emits `startFeedbackHelpSectionUiTour`; home calls [`startFeedbackHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) (same Settings hooks). When [`environment.inAppFeedbackEnabled`](../src/environments/environment.ts) is true, Settings includes `tour-settings-feedback-section` with [`GitHubFeedbackFormComponent`](../src/app/components/github-feedback-form/github-feedback-form.component.ts) (`tour-settings-feedback-type`, `tour-settings-feedback-details`), which invokes [`submit-feedback`](../supabase/functions/submit-feedback/index.ts) (Notion Site issues; MFA uses `verify_jwt: false` and `email_subscribers` validation like [`transcribe-audio`](../supabase/functions/transcribe-audio/index.ts)). When false, the feedback section and Feedback help tour are omitted ([`environment.prod.ts`](../src/environments/environment.prod.ts) until Notion is deployed on prod).
- **App Settings** (`help_settings`): footer **Start guided tour** emits `startAppSettingsHelpSectionUiTour`; home calls [`startAppSettingsHelpSectionTour`](../src/app/services/help-driver-tour.service.ts) (same Settings hooks). Anchors on [`UserSettingsComponent`](../src/app/components/user-settings/user-settings.component.ts): `tour-settings-theme` (theme card), `tour-settings-theme-high-contrast` (optional High Contrast row in the Family list), `tour-settings-text-size`, `tour-settings-push-notifications`, `tour-settings-badges`, `tour-settings-prayer-encouragement`, `tour-settings-default-view`; reuses print, email, reminders, and feedback ids above.
- **DOM**: Help blocks keep `id="help-block-{sectionId}-{index}"`. Accordion tour buttons call [`onStartSectionTour`](../src/app/components/help-modal/help-modal.component.ts), which routes by section id ([`help-section-ids.ts`](../src/app/lib/help-section-ids.ts)) to the same `@Output` emitters listed above (`startCreatingPrayersHelpSectionUiTour`, `startFilteringHelpSectionUiTour`, etc.).

#### Delete Account (Settings)

Users can delete their account from the main site settings modal:

- **Location**: Bottom of the settings panel (below the feedback section), "Delete your account" link.
- **Verification dialog**: Opens with a warning that the action cannot be undone. Two options:
  - **Delete account but keep my prayers** — Calls `delete_own_subscriber_account(false)`. That removes the `email_subscribers` row and the one matching Supabase auth user. Prayers and updates stay. Then calls `adminAuthService.logout()`.
  - **Delete my account and all my prayers** — Calls `delete_own_subscriber_account(true)`. The same transaction deletes `prayer_updates` (author email), `prayers` (email), and `personal_prayers` (user email; the database cascades to `personal_prayer_updates`), then the subscriber row and the auth user. Then calls `adminAuthService.logout()`.
- **Implementation**: [`user-settings-account-run.ts`](../src/app/lib/user-settings-account-run.ts) and [`20261017220000_delete_subscriber_account.sql`](../supabase/migrations/20261017220000_delete_subscriber_account.sql). On any delete failure, the error is shown and logout is not called. Admin removal of a non-admin subscriber calls `admin_delete_email_subscriber` from [`commandDeleteEmailSubscriber`](../src/app/lib/admin-email-subscribers-commands.ts). An admin subscriber in that list is unsubscribed and keeps the auth user. `delete_subscriber_account` does the shared delete and is not granted to callers. If `auth_user_id` and the auth user for that email differ, the function raises and changes nothing.
- **Help**: App Settings section in `help-content.service.ts` includes a "Delete your account" content item describing the two choices.

#### Settings footer (account, admin, web build)

- **Home header**: No signed-in email chip or **Admin** button ([`home-header.component.html`](../src/app/components/home-header/home-header.component.html)).
- **Settings footer**: **Logout** and **Admin** (when [`hasAdminEmail$`](../src/app/services/admin-auth.service.ts); [`navigateToAdmin()`](../src/app/lib/user-settings-facade.ts) / [`user-settings-admin-nav.ts`](../src/app/lib/user-settings-admin-nav.ts)) on the left; bottom right shows signed-in **name** and **email** (from [`getUserInfo()`](../src/utils/userInfoStorage.ts) via `getCurrentUserName()` / `getCurrentUserEmail()` — no new API call), then the web build string.
- **Format**: `{APP_BUNDLE_VERSION}.{git-short-sha}` (for example `3.0.847998b`) — identifies the **web** bundle (Vercel deploy or local `ng serve`), not the native store build number.
- **Implementation**: [`scripts/write-web-build-info.mjs`](../scripts/write-web-build-info.mjs) sets [`WEB_BUILD_REVISION`](../src/lib/web-build-info.ts) before `npm start` / `npm run build` (Vercel: `VERCEL_GIT_COMMIT_SHA`; locally: `git rev-parse --short=7 HEAD`). [`UserSettingsPanelComponent`](../src/app/components/user-settings-panel/user-settings-panel.component.ts) displays [`getWebBuildLabel()`](../src/lib/web-build-info.ts).
- **Stale-tab reload**: Production tabs and native live WebViews fetch same-origin [`/build-revision.txt`](../public/build-revision.txt) when they become active (resume, focus, or pageshow; this skips the 60-second poll throttle), on the next tap or keypress once that throttle has passed, and every two minutes while visible ([`web-revision-reload.ts`](../src/lib/web-revision-reload.ts)). A mismatch reloads once for that SHA, unless the user is editing a form or a memorize practice session is open (then the reload waits until they are idle). Native foreground uses the same helper via [`maybeReloadNativeLiveWebIfStale`](../src/lib/capacitor-live-boot.ts) with the throttle bypassed. Localhost / `WEB_BUILD_REVISION === 'local'` is skipped.

#### Text Size (Settings)

Users can change on-screen text size from the Settings modal:

- **Location**: Settings modal → "Text size" section (after Theme), with three options: Default, Larger, Largest.
- **Behavior**: Selection is stored in localStorage and applied globally via `--text-scale` on `document.documentElement`; `html { font-size: calc(16px * var(--text-scale, 1)) }` in `src/styles.css` scales base font size.
- **Implementation**: `TextSizeService` (`src/app/services/text-size.service.ts`) — `getTextSize()`, `setTextSize(size)`; persists and applies scale on init and when changed. `user-settings.component.ts` — text size UI, `handleTextSizeChange()`, sync from service in `ngOnInit` and when modal opens via `ngOnChanges`.
- **Help**: App Settings in `help-content.service.ts` includes a "Text size" entry (after Theme Options) describing the options and that the preference is saved automatically.
- **Home nav exception (phone only)**: Below Tailwind `sm` (`max-width: 639px`), main Home folder-tab labels ([`home-filter-tabs`](../src/app/components/home-filter-tabs/home-filter-tabs.component.ts) → `home-nav-tab-text-lock`) and Home sub-filter chips ([`home-sub-filter-chip`](../src/app/components/home-sub-filter-chip/home-sub-filter-chip.component.ts) host, plus draggable **group** and **personal category** peer chips in [`home-groups-panel`](../src/app/components/home-groups-panel/home-groups-panel.component.ts) / [`home-personal-category-filters`](../src/app/components/home-personal-category-filters/home-personal-category-filters.component.ts) → `home-nav-chip-text-lock`) use fixed pixel font sizes (16px tabs, 12px chips, including nested label buttons and badge text), fixed chip/tab box dimensions (36px chip height, 12px horizontal padding, 8px row gap, square 36px **+** chips), and `text-size-adjust: 100%` in [`src/styles.css`](../src/styles.css) so in-app `--text-scale` does not resize those controls (no truncation). On boot, [`os-text-zoom.ts`](../src/lib/os-text-zoom.ts) probes Android WebView text zoom, sets `--os-text-zoom` on `html` when &gt; 1, and locked fonts use `calc(Npx / var(--os-text-zoom, 1))` so OS font size does not enlarge tab/chip labels; the probe re-runs when the app becomes visible again. The Home header toolbar ([`home-header`](../src/app/components/home-header/home-header.component.ts) → `home-header-chip-size-lock`) pins Help, Search, Settings, Pray, and Request to the same 36px chip height and compensated 14px label / 20px icon sizes below `sm`. Prayer and prompt card action rows ([`prayer-card-actions-row`](../src/app/components/prayer-card/prayer-card-actions-row.component.ts), [`prompt-card-actions-row`](../src/app/components/prompt-card/prompt-card-actions-row.component.ts) → `prayer-card-action-row-mobile-lock`) pin Add Update / Pray For / count chips to 32px height with compensated 12px labels below `sm` (including presentation mode on a phone). Card title and body copy and Settings modal content still scale with text size; Memorize practice passage and choice UI still scale, but the practice modal header toolbar ([`memorization-practice-session-header`](../src/app/components/memorization-practice-session/memorization-practice-session-header.component.ts) → `memorize-practice-header-toolbar-lock`) pins Listen / Start over / Hint / close (and **Errors: N**) below `sm`; `sm+` keeps normal rem scaling on header chips too; there is no global `setTextZoom(100)`.

#### Prayer reminders (Settings)

Users can opt in to **personal** reminders at selected clock times in **15-minute** steps (not tied to community prayer-update cadence):

- **Location**: Settings modal → **Prayer reminders** section (above **Send Feedback**). Pick a time, **Add reminder**, or **Remove** on a slot. Times use the device IANA time zone when saving. Per-prayer once/daily/weekly reminders use **Add prayer reminder** in the card hamburger menu (see *Per-prayer item reminders* below).
- **Delivery**: **Email** when the user’s **Email subscription** is on (`is_active`). **Push** when `receive_push` is true and a device token exists. Both may fire in the same slot if both are enabled.
- **Email template**: `admin_settings.user_hourly_prayer_reminder_template_key` selects `email_templates.template_key` — default **`user_hourly_prayer_reminder`** (`{{appLink}}` = home only) or **`user_hourly_prayer_reminder_with_spotlight`**, which adds spotlight variables and sets **`{{appLink}}`** to **`APP_URL/?prayerId={id}`** for church or personal spotlights, or **`APP_URL/?filter=groups&prayerId={id}`** for group spotlights (push includes **`prayerId`** and **`prayerKind`** `group` or `personal` when needed for tap-to-open). Spotlight pool: **community** prayers (approved, **current**, app-wide, no date cutoff) for **church members only** (`is_church_member` not false), plus **all** **personal** prayers for that user that are not **Answered**, plus **current** **group** prayers in groups where the user is an active member. The previous pick is avoided when the pool has more than one (`email_subscribers.hourly_reminder_last_spotlight_key`, updated after a **successful** **push or email**). When the prayer has updates, **`{{updateContent}}`** is the latest **approved** community update (`prayer_updates`), **latest** personal update (`personal_prayer_updates`), or **latest** group update (`group_prayer_updates`); **`{{spotlightLatestUpdateHtml}}`** / **`{{spotlightUpdateTextSection}}`** provide optional formatted blocks. Helpers: [`hourly-prayer-reminder-spotlight.ts`](../src/app/lib/hourly-prayer-reminder-spotlight.ts), [`hourly-prayer-spotlight-deep-link.ts`](../src/app/lib/hourly-prayer-spotlight-deep-link.ts). Admins set the template under **Admin → Settings → Email** (`email-settings.component.ts`).
- **Implementation**: [`UserHourReminderService`](../src/app/services/user-hour-reminder.service.ts) (`kind: 'prayer'`) with session cache on `UserSessionData`; settings UI via [`HourReminderSettingsSectionComponent`](../src/app/components/hour-reminder-settings-section/hour-reminder-settings-section.component.ts) in the Settings modal. Backend: table `user_prayer_hour_reminders` (`local_hour` + `local_minute`), Edge Function `send-user-hourly-prayer-reminders`, **`pg_cron` every 15 minutes** (see § *User hourly prayer reminders* below). Migration `20260803160000_reminder_quarter_hour_and_prayer_item_reminders.sql` upgrades slots and crons.
- **Help**: `help-content.service.ts` — standalone section `help_prayer_reminders` (“Prayer reminders”) and **App Settings** item for prayer reminders (after Default Prayer View, before Feedback Form).

#### Per-prayer item reminders

- **UI**: **Add prayer reminder** in the card hamburger on [`prayer-card-meta-header`](../src/app/components/prayer-card-meta-header/prayer-card-meta-header.component.ts) (community, personal, and member cards) and [`prompt-card`](../src/app/components/prompt-card/prompt-card.component.ts) → [`prayer-item-reminder-modal`](../src/app/components/prayer-item-reminder-modal/prayer-item-reminder-modal.component.ts) (once / daily / weekly, 15-minute times; template in [`prayer-item-reminder-modal.component.html`](../src/app/components/prayer-item-reminder-modal/prayer-item-reminder-modal.component.html); date/dropdown/validation helpers in [`prayer-item-reminder-modal-ui.ts`](../src/app/lib/prayer-item-reminder-modal-ui.ts)). A filled bell in the menu means a reminder is already set.
- **Data**: `user_prayer_item_reminders` + RPC `get_user_prayer_item_reminders_due_now()`; `prayer_kind` is `community` | `personal` | `pc_member` | **`prompt`** | **`group`** (migrations `20260805120000_reminder_item_followups.sql`, `20261019193000_group_prayer_item_reminders.sql`). Title/prayer-for snapshots; for prompts, `prayer_for_snapshot` is the prompt category (`type`). Group reminders deep-link to `/?filter=groups&prayerId=…`.
- **Lifecycle**: Triggers purge reminders when a community prayer is deleted or moves to `archived`/`answered`, a personal prayer is deleted or category becomes `Answered`, or a **prayer prompt is deleted**. [`PrayerService`](../src/app/services/prayer.service.ts) and [`PromptService`](../src/app/services/prompt.service.ts) drop matching rows from the session cache on delete.
- **Edge**: `send-user-prayer-item-reminders` (push `type: prayer_item_reminder`); skips and deletes rows whose prayer/prompt is missing or inactive; Home `?prayerId=` scrolls to `#prayer-card-{id}` (personal answered prayers switch the Personal chip to **Answered** first so the card is in the DOM), `?promptId=` switches to Prompts and scrolls to `#prompt-card-{id}`.
- **App**: [`PrayerItemReminderService`](../src/app/services/prayer-item-reminder.service.ts); cache `UserSessionData.prayerItemReminders` (cleared on logout with session).

Both logout methods call `adminAuthService.logout()` which:
- Starts badge flush and push token removal in the background so a hung native call cannot delay the redirect
- Clears the local session (subjects, MFA email, shared caches) before the redirect, so a fast re-login cannot read the previous account
- Redirects to `/login` as soon as that local session is cleared. If the router does not leave home, logout loads `/login` with a document replace. `signOut()` and the native Preferences revoke run after the redirect so a hung iOS call cannot leave the user on home with empty lists
- Stops that tail if a code login wins first, so the older `signOut()` cannot revoke the new session. The native revoke is stamped only after Preferences loads, and that stamp is dropped if a login session key appears first. The same-origin revoke is skipped when a newer login marker appears while logout is still in flight. A verification code still open in the app is cleared, so logout stays on the email form instead of the code step. A reload while `signOut()` is still running stays signed out: the same-origin revoked flag clears a Supabase session that is still in storage. The access token from logout start is revoked on the server even if a code login wins first, and that token is removed from storage. `signOut()` does not run once the login has started. The login keeps ignoring session restore until its own Supabase user matches the code email, then drops a stored JWT for a different email. Startup re-reads the same-origin revoked flag after the native check. A logout during startup cancels the subscriber link instead of finishing it
- Ignores a later auth session event until the next successful code login, so restore cannot bounce the user off `/login`

**Implementation Example**:
```typescript
// In component
showLogoutConfirmation = false;

async handleLogout(): Promise<void> {
  this.showLogoutConfirmation = false;
  await this.adminAuthService.logout();
}

// In template
<button (click)="showLogoutConfirmation = true" class="...">
  {{ userEmail }}
</button>

@if (showLogoutConfirmation) {
  <app-confirmation-dialog
    title="Log Out?"
    message="Are you sure you want to log out?"
    confirmText="Log Out"
    cancelText="Cancel"
    (confirm)="handleLogout()"
    (cancel)="showLogoutConfirmation = false"
  ></app-confirmation-dialog>
}
```

---

## Performance

### Branding Service Caching

The BrandingService implements a multi-tier caching strategy to eliminate logo flash and reduce database queries:

**Cache Layers**:
1. **localStorage** - Persists logos across page refreshes
2. **Metadata queries** - Check if branding changed (lightweight timestamp query)
3. **Full data fetch** - Download logos only if admin changed them

**How It Works**:
- App bootstrap calls `BrandingService.initialize()` during `APP_INITIALIZER`
- Synchronously loads logos from localStorage (no async wait)
- Queries `admin_settings.branding_last_modified` timestamp (~3s timeout)
- Compares timestamp: if newer than cached version, fetches full data (~10s timeout)
- Falls back to cache if network fails
- Components render with logos available immediately (no flash)

**Performance Benefits**:
- **First visit**: Normal load from Supabase, then cache
- **Subsequent visits with no changes**: Only metadata query (3s, no logo download)
- **After admin updates logo**: Full fetch triggered by timestamp change
- **No logo flash**: Bootstrap ensures logos load before component tree renders

**Database**: Uses new `branding_last_modified` timestamp column with automatic trigger

### Database Optimization

- Indexes on frequently queried columns
- RLS policies instead of app-level checks
- Real-time subscriptions only for active section
- Pagination for large lists

### Frontend Optimization

- OnPush change detection strategy
- trackBy functions in loops
- Lazy-load admin routes
- Image optimization (PNG/WebP)
- Bundle analysis: `npm run build:analyze`
- **Production initial budget** ([`angular.json`](../angular.json)): warning **2.2 MB**, error **2.5 MB**. Builder **22.3** counts `main` as an initial chunk (about **1.89 MB** raw with styles and polyfills). Builder **22.0.4** kept a 46-byte initial `main` stub and put that script in a lazy chunk, so the old **1.2 MB / 1.5 MB** limits passed. Component style limits stay **5 kB / 6 kB**.
- **Home Prompts list**: CDK **autosize** virtual scroll in [`home-prayer-content`](../src/app/components/home-prayer-content/home-prayer-content.component.ts) when more than 15 prompts are shown (`shouldUseHomePromptVirtualScroll` in [`home-prompt-virtual-scroll.ts`](../src/app/lib/home-prompt-virtual-scroll.ts)); shorter/filtered lists use `@for` for stable scroll. Scroll stepping in the same module; row spacing via [`.home-prompt-virtual-scroll-item`](../src/app/components/home-prayer-content/home-prayer-content.component.css) padding matching `space-y-2 sm:space-y-3`. After long-list data changes, a one-shot [`reconcileHomeVirtualScrollTotalSizeAtTail`](../src/app/lib/home-prompt-virtual-scroll.ts) sets total scroll height from measured content (do **not** reconcile on every scroll — autosize will fight it and jitter). [`home-virtual-scroll-main`](../src/app/pages/home/home.component.css) prevents `main` from stretching on Prompts/Public. Prompt `?promptId=` deep links call [`HomeDeepLinkHost.scrollPromptIntoView`](../src/app/services/home-deep-link-host.adapter.ts) (`scrollToOffset` estimate, then DOM `scrollIntoView`).
- **Home Public community lists** (Current, Answered, Archived, Total): separate autosize virtual scroll viewport (same parent scroll and row-spacing rules as Prompts; [`home-prayer-virtual-scroll.ts`](../src/app/lib/home-prayer-virtual-scroll.ts); [`.home-prayer-virtual-scroll-item`](../src/app/components/home-prayer-content/home-prayer-content.component.css)). Community `?prayerId=` links use [`scrollPrayerIntoView`](../src/app/services/home-deep-link-host.adapter.ts). Cards call [`scheduleHomePrayerVirtualScrollRemeasure`](../src/app/lib/home-prayer-virtual-scroll.ts) when **Show all updates** expands in-card content. Open modals from virtual rows are body-portaled via [`prayer-card-modals-portal.ts`](../src/app/lib/prayer-card-modals-portal.ts) in [`prayer-card-modals-stack`](../src/app/components/prayer-card/prayer-card-modals-stack.component.ts), [`prompt-card`](../src/app/components/prompt-card/prompt-card.component.ts), and [`prayer-item-reminder-modal`](../src/app/components/prayer-item-reminder-modal/prayer-item-reminder-modal.component.ts) so fixed overlays and dropdown listboxes are not clipped inside `.cdk-virtual-scroll-content-wrapper`. **Do not** reintroduce a single shared viewport across tabs or scroll/resize `checkViewportSize` resync loops — that caused blank rows and bounce.
- **Home Help and Settings**: [`app-home-modals-host`](../src/app/components/home-modals-host/home-modals-host.component.ts) is a sibling of `.safe-area-viewport`. `cdkVirtualScrollingElement` sets `contain: strict` on that scroller, so `position: fixed` inside it scrolls with the list. Request still uses [`modal-shell`](../src/app/components/modal-shell/modal-shell.component.ts), which moves its overlay to `document.body`. Group dialogs (create, edit, members, prayer edit, update edit) and [`confirmation-dialog`](../src/app/components/confirmation-dialog/confirmation-dialog.component.ts) stay in that scroller. On the native app the scroller is the full screen, so `.native-home-dialog-overlay` pads by `env(safe-area-inset-*)`. Web already starts the scroller below the top inset, so that padding is native-only ([`styles.css`](../src/styles.css)).
- **Personal** and **Members** tabs still use normal `@for` lists (full DOM). Prayer cards hoists Pray For / encouragement visibility from Home like prompt cards ([`prayer-card-actions-row`](../src/app/components/prayer-card/prayer-card-actions-row.component.ts)).
- Logo preload hints in HTML head for browser priority

### Monitoring

- PostHog dashboard (live events, session replay, web vitals, error tracking) — [`src/lib/posthog.ts`](../src/lib/posthog.ts), [`PosthogService`](../src/app/services/posthog.service.ts); set `posthogKey`, `posthogHost` (ingestion via first-party proxy `https://t.cp-church.org`), and `posthogUiHost` (`https://us.posthog.com`). Events send whenever the key is set (including `ng serve`). Every event is tagged with `app_environment` (`development` vs `production`), `app_version` (JS bundle marketing version from [`APP_BUNDLE_VERSION`](../src/lib/app-analytics-context.ts)), and `app_platform` (`web`, `ios`, or `android` via Capacitor). The same values are set as **person properties** and passed to `setPersonPropertiesForFlags` so insights, persons, cohorts, and surveys can target a version. Treat `app_version` as an exact string (for example `2.18`); do not use lexicographic greater/less than on dotted versions. When shipping a store release, bump `APP_BUNDLE_VERSION` together with iOS `MARKETING_VERSION` (`ios/App/App.xcodeproj/project.pbxproj`) and Android `versionName` (`android/app/build.gradle`) — Cursor rule [`.cursor/rules/app-version-sync.mdc`](../.cursor/rules/app-version-sync.mdc). Native apps keep the version that was baked in at `cap sync`; a later web deploy does not change them. If Live events stay empty after a code change, clear site data / `posthog` keys in localStorage (a prior dev build may have opted out). Vercel Analytics / Speed Insights are not bundled. Memorization practice emits `memorization_practice_started` and `memorization_practice_completed` with `mode` (`type`, `firstLetters`, `word`, `reorder`, `recite`), `item_kind` (`verse` \| `bibleBooks`), and optional `bible_books_scope` — see [`memorizationPracticeAnalytics.ts`](../src/app/lib/memorization/memorizationPracticeAnalytics.ts). On the CP Prayer / Cross Pointe Prayer project, [Users by app version](https://us.posthog.com/project/438838/insights/BrnNssgz) lists production persons with email, current `app_version`, `app_platform`, and last seen (identified people who have `app_version` set). [Users by app version (mix)](https://us.posthog.com/project/438838/insights/nIM5Ysrd) is unique users of any event in the last 30 days by event `app_version`, production only.
- Monitor Core Web Vitals
- Check Vercel deployment logs
- Supabase query performance
- BrandingService logs: `[BrandingService]` prefix in console

---

## Timezone Implementation

The Prayer Archive Timeline component automatically detects and uses your local timezone for all date display and filtering operations. This ensures that prayer events, reminders, and archives are shown in YOUR local time, not UTC or any other timezone.

### Features

1. **Automatic Timezone Detection**
   - Detects user's system timezone using Web API: `Intl.DateTimeFormat().resolvedOptions().timeZone`
   - Works automatically without user configuration
   - Example: If in Pacific Time, detects `America/Los_Angeles`

2. **Timezone Display**
   - Timeline displays detected timezone in the settings panel
   - "Timezone:" field visible in the blue settings box at top of timeline

3. **Timezone-Aware Date Filtering**
   - Prayer events filtered based on local timezone, not UTC
   - Resolves issues where timezone offset could cause events to appear in wrong month
   - Uses ISO date string comparison (`YYYY-MM-DD` format) in local timezone
   - Example: January 31 at 11:59 PM UTC in PST stays as January 31, displays correctly

4. **Timezone-Aware Date Display**
   - Event dates formatted using timezone context
   - "Today", "Tomorrow", and date labels respect local timezone
   - Date comparison for "Today" vs "Tomorrow" is timezone-aware

### Technical Details

**New Methods**:
- `getLocalDateString(date: Date): string` - Converts UTC Date to local YYYY-MM-DD format
- `getLocalDate(dateString: string): Date` - Converts UTC date string to Date in user's timezone

**Updated Methods**:
- `filterCurrentMonth()` - Uses `getLocalDateString()` for month comparison
- `formatDate(date: Date)` - Includes `timeZone: this.userTimezone` in `toLocaleDateString()` calls

**Common Timezones**:
- `America/New_York` - Eastern Time
- `America/Chicago` - Central Time
- `America/Los_Angeles` - Pacific Time
- `Europe/London` - UK Time
- `Asia/Tokyo` - Japan Standard Time

### Testing

To verify timezone is working:
1. Navigate to Prayer Archive Timeline in Admin panel
2. Check "Timezone:" field in settings box shows correct timezone
3. Verify prayer events appear on correct calendar dates
4. Confirm "Today" and "Tomorrow" labels match local date

---

## Prayer Encouragement (Pray For)

The **Pray For** feature lets community members indicate they have prayed for a request. When enabled by an admin, approved community, personal, Planning Center **member**, and **prompt** cards show a “Pray For” button. Community cards show an anonymous shared count (e.g. “3 Praying”); personal, member, and prompt cards show **{n} Prayers** (member count is shared across list viewers; personal and prompt counts are private per user). The same user cannot click again on the same item until the **cooldown** has passed (church-wide hours for community; per-user personal/member/prompt cooldown otherwise).

- **Service:** `PrayerEncouragementService` (`src/app/services/prayer-encouragement.service.ts`) — reads `prayer_encouragement_enabled` and `prayer_encouragement_cooldown_hours` from `admin_settings`, caches them, and provides `recordPrayedFor()` and count lookups.
- **Admin UI:** `prayer-encouragement-settings` — toggle “Enable Prayer Encouragement” and cooldown (hours); cooldown control is shown only when the feature is enabled.
- **Prayer card:** [`prayer-card`](../src/app/components/prayer-card/prayer-card.component.ts) — shows Pray For button and count when enabled (community, personal, and member cards); optional explanation modal ([`prayer-card-pray-for-modal`](../src/app/components/prayer-card/prayer-card-pray-for-modal.component.ts)) with “Do not show again” (mirrored in localStorage; synced in **`email_subscribers.client_preferences`**; unscoped key cleared on logout, restored on next login). Title/body and modal stack: [`prayer-card-title-body`](../src/app/components/prayer-card/prayer-card-title-body.component.ts), [`prayer-card-modals-stack`](../src/app/components/prayer-card/prayer-card-modals-stack.component.ts) — the modals stack is a **sibling** of the card shell, not inside `bg-shell-corner-seal`, so fixed overlays are not trapped by a card stacking context. Action row and updates list: [`prayer-card-actions-row`](../src/app/components/prayer-card/prayer-card-actions-row.component.ts), [`prayer-card-updates-section`](../src/app/components/prayer-card/prayer-card-updates-section.component.ts). Display/permission state via [`prayer-card-view-state.ts`](../src/app/lib/prayer-card-view-state.ts); badge wire, delete UI patches, and mutation builders in [`prayer-card-badge-wire.ts`](../src/app/lib/prayer-card-badge-wire.ts), [`prayer-card-delete-ui.ts`](../src/app/lib/prayer-card-delete-ui.ts), [`prayer-card-mutations.ts`](../src/app/lib/prayer-card-mutations.ts). Policy/display/pray-for helpers: [`prayer-card-permissions.ts`](../src/app/lib/prayer-card-permissions.ts), [`prayer-card-display.ts`](../src/app/lib/prayer-card-display.ts), [`prayer-card-pray-for-run.ts`](../src/app/lib/prayer-card-pray-for-run.ts), [`prayer-card-delete-requests.ts`](../src/app/lib/prayer-card-delete-requests.ts), and related `prayer-card-*` libs beside [`prayer-card-layout.ts`](../src/app/lib/prayer-card-layout.ts). Also requires **`UserSessionService.getShowPrayForButton$()`** / **`getShowPrayingCount$()`** so each user can hide those elements via Settings. On **community** cards, **{n} Praying** is visible only to the requester and admins, and Pray For follows `updates_allowed`; on **member** cards the shared **{n} Prayers** count and Pray For / Add Update are available to everyone who can see the Members list (not gated by `updates_allowed`); on **personal** cards, the owner always sees their **{n} Prayers** count (personal lists are not visible to admins or other users). Members visibility is unchanged—only users with an applied Planning Center list see the Public **Members** filter and member cards.
- **Prompt card:** [`prompt-card`](../src/app/components/prompt-card/prompt-card.component.ts) — Pray For / Prayed For / private **{n} Prayers** for the current user; presentation prompt slides use **`variant="presentation"`** on the same component. Pray For actions and explanation modal: [`prompt-card-actions-row`](../src/app/components/prompt-card/prompt-card-actions-row.component.ts), [`prompt-card-pray-for-modal`](../src/app/components/prompt-card/prompt-card-pray-for-modal.component.ts); helpers in [`prompt-card-display.ts`](../src/app/lib/prompt-card-display.ts) and [`prompt-card-pray-for-run.ts`](../src/app/lib/prompt-card-pray-for-run.ts). Counts live in `prompt_prayed_for_counts` (per `prompt_id` + `user_email`); hydrate via RPC `get_prompt_prayed_for_counts`, increment via `increment_prompt_prayed_for_count` on `PromptService` (MFA/JWT auth same as personal Pray For). Counts follow `UserSession` email (cleared/rehydrated on logout / switch; load paths do not use a lingering Supabase session after logout).
- **Presentation cards:** [`presentation-slide-card`](../src/app/components/presentation-slide-card/presentation-slide-card.component.ts) hosts [`prayer-card`](../src/app/components/prayer-card/prayer-card.component.ts) / [`prompt-card`](../src/app/components/prompt-card/prompt-card.component.ts) with **`variant="presentation"`**, plus personal/member edit modals. Slide meta headers and update rows use the same card hamburger overflow menu as Home. Slide lists are owned by [`presentation-catalog.store.ts`](../src/app/services/presentation-catalog.store.ts) on the presentation page (`component.catalog`); `buildVisibleItems` / `shuffleVisibleItems` assemble the active deck. Content loads through [`presentation-content-loader.ts`](../src/app/services/presentation-content-loader.ts) (community/personal/member prayers + prompts from [`PrayerService`](../src/app/services/prayer.service.ts) / [`PromptService`](../src/app/services/prompt.service.ts) snapshots); fetch orchestration, serialized filter reloads, and post-edit slide patching (`patchSlideItemAfterMutation`) live in [`presentation-content.coordinator.ts`](../src/app/services/presentation-content.coordinator.ts). Shared filters: [`presentation-time-filter.ts`](../src/app/lib/presentation-time-filter.ts), [`presentation-content-filter.ts`](../src/app/lib/presentation-content-filter.ts). Loading/empty copy: [`presentation-content-messages.ts`](../src/app/lib/presentation-content-messages.ts). Slide item guards (`isPresentationPrayer`, `prayerFromSlideItem`, `promptFromSlideItem`): [`presentation-slide-item.ts`](../src/app/lib/presentation-slide-item.ts) — used by the page template and [`presentation-playback-host.adapter.ts`](../src/app/services/presentation-playback-host.adapter.ts). Controller host binding: [`presentation-coordinator-wiring.ts`](../src/app/services/presentation-coordinator-wiring.ts). Playback: [`presentation-playback.controller.ts`](../src/app/services/presentation-playback.controller.ts) with host adapter in [`presentation-playback-host.adapter.ts`](../src/app/services/presentation-playback-host.adapter.ts). Prayer timer: [`presentation-prayer-timer.controller.ts`](../src/app/services/presentation-prayer-timer.controller.ts). Keyboard/touch/mouse: [`presentation-controls-input.controller.ts`](../src/app/services/presentation-controls-input.controller.ts). Help tour launch: [`presentation-help-tour.launcher.ts`](../src/app/services/presentation-help-tour.launcher.ts). Home handoff + exit navigation: [`presentation-home-handoff.coordinator.ts`](../src/app/services/presentation-home-handoff.coordinator.ts). Persisted settings: [`presentation-settings.coordinator.ts`](../src/app/services/presentation-settings.coordinator.ts). Template: [`presentation.component.html`](../src/app/pages/presentation/presentation.component.html). Member slides use an empty description; mutations go through [`prayer-card-actions.facade.ts`](../src/app/services/prayer-card-actions.facade.ts) with allowance from [`prayer-allowance-policy.service.ts`](../src/app/services/prayer-allowance-policy.service.ts). Prompt tallies use per-prompt floors until `PromptService` emits (cleared on session change); community/member refetches use `applyLivePrayedForFloor`. **Tests:** page integration in [`presentation.component.spec.ts`](../src/app/pages/presentation/presentation.component.spec.ts); playback in [`presentation-playback.controller.spec.ts`](../src/app/services/presentation-playback.controller.spec.ts); loader filters in [`presentation-content-loader.spec.ts`](../src/app/services/presentation-content-loader.spec.ts); fetch orchestration and slide mutation in [`presentation-content.coordinator.spec.ts`](../src/app/services/presentation-content.coordinator.spec.ts); timer/input/help-tour in matching `*.spec.ts` beside each controller.
- **Presentation loop:** [`PresentationSettingsService`](../src/app/services/presentation-settings.service.ts) persists `loop` (default `true`). When `loop` is false, [`presentation-playback.controller.ts`](../src/app/services/presentation-playback.controller.ts) auto-play runs through all slides once, stops, and shows a completion overlay (same styling as the prayer timer end message). Closing with **X** calls `dismissPresentationComplete()`, which resets to the first slide **paused**; pressing **Play** dismisses the overlay (if open) and starts another single pass.
- **Presentation card slide:** Manual next and previous (toolbar, arrow keys, Space, and a horizontal swipe past 50px) slide the current card off and the neighbor in. Next exits left and enters from the right. Previous is the reverse. The view model is [`presentationCardMotionFrame`](../src/app/lib/presentation-card-motion.ts). [`PresentationPlaybackController`](../src/app/services/presentation-playback.controller.ts) asks that model to run, then applies `currentIndex` when the 320ms slide ends. A second manual move during the slide or the snap-back is dropped. A touch that begins during that motion is dropped too, including the move that arrives after the slide has already committed. A deck reset or a shrink that removes the current card cancels the slide. If autoplay was running, the timer starts again. A short or vertical swipe does not change the index. Vertical movement stays a scroll (`touch-action: pan-y` on `.presentation-card-stage`). The two layers share one grid cell, and `align-items: center` on `.presentation-card-stage` keeps each card centered at its own height during a slide, a finger drag, and a snap-back. The scroll area's `place-items-center` keeps that stage centered, so the card does not move vertically when the other card leaves. The incoming layer is `inert` and `aria-hidden` so focus stays on the outgoing card. `prefers-reduced-motion: reduce` does not slide. While paused the index changes immediately. While autoplay is already running, that same manual next keeps the existing opacity fade (`PRESENTATION_PLAY_SLIDE_FADE_MS`) instead of sliding. With motion allowed, a manual next or previous slides even during autoplay, then restarts the timer. Autoplay's own timer never uses the slide. It still fades, then advances, including wrap-around and the loop-off completion overlay.
- **Presentation settings modal:** [`PresentationSettingsModalComponent`](../src/app/components/presentation-settings-modal/presentation-settings-modal.component.ts) is a shell that composes shared [`modal-shell`](../src/app/components/modal-shell/modal-shell.component.ts) (`panelId` `tour-presentation-settings-modal`, `closeOnBackdrop` false), theme ([`presentation-settings-theme-section`](../src/app/components/presentation-settings-modal/presentation-settings-theme-section.component.ts) + [`presentation-settings-theme-picker`](../src/app/components/presentation-settings-modal/presentation-settings-theme-picker.component.ts)), filters ([`presentation-settings-filters-panel`](../src/app/components/presentation-settings-modal/presentation-settings-filters-panel.component.ts) — [`PresentationMultiSelectFilterField`](../src/app/lib/presentation-settings-multi-select-field.ts) for content type / category dropdowns; presentational rows via [`presentation-settings-multi-select-filter-row`](../src/app/components/presentation-settings-modal/presentation-settings-multi-select-filter-row.component.ts); prayer status + time in [`presentation-settings-prayer-status-time-filters`](../src/app/components/presentation-settings-modal/presentation-settings-prayer-status-time-filters.component.ts) with [`PresentationPrayerStatusFilterField`](../src/app/lib/presentation-settings-prayer-status-filter-field.ts) and [`presentation-settings-single-select-filter-row`](../src/app/components/presentation-settings-modal/presentation-settings-single-select-filter-row.component.ts); open/close helpers in [`presentation-settings-filters-dropdown.ts`](../src/app/lib/presentation-settings-filters-dropdown.ts); status helpers in [`presentation-settings-filters-state.ts`](../src/app/lib/presentation-settings-filters-state.ts); option labels in [`presentation-settings-filter-options.ts`](../src/app/lib/presentation-settings-filter-options.ts); presentational [`presentation-settings-multi-select-dropdown`](../src/app/components/presentation-settings-modal/presentation-settings-multi-select-dropdown.component.ts) and [`presentation-settings-single-select-dropdown`](../src/app/components/presentation-settings-modal/presentation-settings-single-select-dropdown.component.ts)), display/timing ([`presentation-settings-display-section`](../src/app/components/presentation-settings-modal/presentation-settings-display-section.component.ts) + [`presentation-settings-toggle-row`](../src/app/components/presentation-settings-modal/presentation-settings-toggle-row.component.ts), [`presentation-settings-duration-controls`](../src/app/components/presentation-settings-modal/presentation-settings-duration-controls.component.ts), [`presentation-settings-smart-mode-info`](../src/app/components/presentation-settings-modal/presentation-settings-smart-mode-info.component.ts), [`presentation-settings-range-field`](../src/app/components/presentation-settings-modal/presentation-settings-range-field.component.ts)), and prayer-timer ([`presentation-settings-timer-section`](../src/app/components/presentation-settings-modal/presentation-settings-timer-section.component.ts)) sections. Theme, filters, display, and timer share bordered panel chrome via [`presentation-settings-section-card`](../src/app/components/presentation-settings-modal/presentation-settings-section-card.component.ts). Tour anchor ids (`tour-presentation-setting-*`) remain on the child templates. Parent page still binds `@Input` / `@Output` on the modal selector unchanged.
- **Client preferences (theme, Pray page, memorization UI):** [`ClientPreferencesService`](../src/app/services/client-preferences.service.ts) mirrors **`email_subscribers.client_preferences`** into localStorage keys including `themeFamily`, `themeMode`, and `textSize`, plus `prayer_app_presentation_settings`, memorization keys, and Pray For modal skip. Values load with the same **`UserSessionService.loadUserSession`** select as `show_pray_for_button` (no second query). Theme, text size, and presentation saves are observed via service streams; memorization and Pray For modal writers call [`emitClientPreferencesLocalChange`](../src/app/lib/client-preferences-notify.ts). User edits update **`userSession`** in memory/localStorage, then debounce-persist via [`persistClientPreferencesByEmail`](../src/app/lib/client-preferences-persist.ts) (update by email; insert only when no row matched). First-time DB seed when the column was `null` runs in **`ClientPreferencesService`** (`clientPreferencesNeedsDbSeed` on session) from device local keys once per account ([`client-preferences-local.ts`](../src/app/lib/client-preferences-local.ts) legacy-claim guard). Open Pray page applies remote presentation settings via [`presentation-client-preferences-sync.ts`](../src/app/lib/presentation-client-preferences-sync.ts). Migration: `20261011120000_email_subscribers_client_preferences.sql`.
- **User preferences (Settings):** `user-settings` — section **Prayer encouragement on cards** (shown only when **`admin_settings.prayer_encouragement_enabled`** is true via `PrayerEncouragementService`); persists `show_pray_for_button`, `show_praying_count`, and **`personal_prayer_cooldown_hours`** (1–168 hours, default 4) on **`email_subscribers`** and calls **`updateUserSession`**. Personal, member, and prompt Pray For cooldown uses the user setting; community prayers use **`admin_settings.prayer_encouragement_cooldown_hours`**. Migrations: `20260327120000_email_subscribers_prayer_encouragement_ui.sql`, `20260726120000_personal_prayer_prayed_for_count.sql`.
- **Database:** `admin_settings`: `prayer_encouragement_enabled` (boolean), `prayer_encouragement_cooldown_hours` (integer, default 4). `prayers`: `prayed_for_count`. `personal_prayers`: `prayed_for_count` (RPC `increment_personal_prayed_for_count(uuid, p_user_email)`). `member_prayed_for_counts`: shared counts keyed by Planning Center `person_id` (RPC `increment_member_prayed_for_count(text)`). `prompt_prayed_for_counts`: per-user counts keyed by `(prompt_id, user_email)` (RPCs `get_prompt_prayed_for_counts(uuid[], text)` and `increment_prompt_prayed_for_count(uuid, text)`; MFA/JWT auth same as personal Pray For). `email_subscribers`: `show_pray_for_button`, `show_praying_count`, `personal_prayer_cooldown_hours`, **`client_preferences`** (`jsonb`, nullable). Migrations: `20260224_prayer_encouragement.sql`, `20260225_prayer_encouragement_cooldown_hours.sql`, `20260327120000_email_subscribers_prayer_encouragement_ui.sql`, `20260726120000_personal_prayer_prayed_for_count.sql`, `20260727160000_member_prayed_for_counts.sql`, `20260727170000_prompt_prayed_for_counts.sql`, `20261011120000_email_subscribers_client_preferences.sql`.
- **Help:** In-app Help & Guidance includes “Prayer Encouragement (Pray For)”, **Using Prayer Prompts**, and **App Settings** topics for encouragement toggles and cooldown (`help-content.service.ts`).
- **Prayer groups:** Owners configure per-group behavior from the group chip **Settings** menu ([`home-groups-panel`](../src/app/components/home-groups-panel/home-groups-panel.component.ts)). Flags on `prayer_groups` (`updates_requester_only`, `answered_requester_only`, `pray_for_disabled`) default false. UI gates live in [`prayer-card-permissions.ts`](../src/app/lib/prayer-card-permissions.ts); writes are enforced by migration [`20261023120000_prayer_group_settings.sql`](../supabase/migrations/20261023120000_prayer_group_settings.sql). Church `admin_settings.updates_allowed` does not apply to group cards.

---

## Prayer group owners

A prayer group has one or more owners. The fact lives on [`prayer_group_members.role`](../supabase/migrations/20261018200000_prayer_groups.sql) (`owner` or `member`). `prayer_groups.created_by_email` is the creator, and transfer rewrites it to the person who just received ownership. It is not the authorization check. [`is_prayer_group_owner`](../supabase/migrations/20261021310000_owner_any_member_caller_guard.sql) is true for every active owner, so edit, delete, invite, settings, and prayer deletion already apply to any owner.

[`20261104223000_prayer_group_multiple_owners.sql`](../supabase/migrations/20261104223000_prayer_group_multiple_owners.sql) keeps that model and removes the single-owner gates:

- **Add an owner.** Manage members, on the group chip menu. The controls are [`home-group-owner-controls`](../src/app/components/home-groups-panel/home-group-owner-controls.component.ts), hosted by [`home-groups-panel`](../src/app/components/home-groups-panel/home-groups-panel.component.ts). The email invite calls `invite_prayer_group_member(uuid, text)` and always adds a member. Selecting members and choosing **Make owner** calls `set_prayer_group_member_role`. [`20261105001000_prayer_group_invite_stays_member.sql`](../supabase/migrations/20261105001000_prayer_group_invite_stays_member.sql) drops the three-argument invite, so an email cannot create an owner. A repeat invite does not change an existing role.
- **Who can do it.** The caller must already be an owner. `set_prayer_group_member_role` and the invite function both raise before they write when `is_prayer_group_owner` is false. Authenticated clients cannot update `prayer_group_members` directly. Site admins are not given a separate path.
- **Last owner.** Remove, demote, and leave refuse when the caller would leave the group with no active owner. Leave says to make another member an owner first. [`20261105030000_prayer_group_no_transfer.sql`](../supabase/migrations/20261105030000_prayer_group_no_transfer.sql) replaces `transfer_prayer_group_ownership` so it raises and does not demote the caller or rewrite `created_by_email`. A deferred constraint trigger repeats the same floor after delete or role change, and it allows deleting the group because the group row is already gone. [`20261105020000_prayer_group_owner_trigger_definer.sql`](../supabase/migrations/20261105020000_prayer_group_owner_trigger_definer.sql) makes that trigger security definer. It calls `is_prayer_group_member_row`, which authenticated users cannot execute, and the check runs at commit rather than inside the role RPC. The later migration keeps that definer.
- **Co-owners.** Another owner can be removed or made a member. A co-owner can leave. The old leave function deleted the whole group when any owner left. It no longer does that.

Emails are `lower(trim(...))` and must look like `local@domain.tld`. The functions use those variables in static SQL. They do not concatenate them into a statement.

---

## Prayer journal

Each non-verse prayer card has a private scratchpad. The button sits on [`prayer-card-actions-row`](../src/app/components/prayer-card/prayer-card-actions-row.component.ts), between Add Update and Pray For, including the presentation card (it wraps the same prayer card). Prompt cards do not have it. Verse memorization cards keep the Memorize button and do not show Journal. [`showJournalButton`](../src/app/lib/prayer-card-view-state.ts) is separate from `showActionRow`, so a card that hides Pray For still shows Journal, and a card that previously hid the whole row does not suddenly show Pray For.

The modal is [`prayer-journal-modal`](../src/app/components/prayer-journal-modal/prayer-journal-modal.component.ts), hosted by [`prayer-card-modals-stack`](../src/app/components/prayer-card/prayer-card-modals-stack.component.ts). `showJournal` is part of the virtual-scroll portal check in [`prayer-card-modals-portal.ts`](../src/app/lib/prayer-card-modals-portal.ts). The editor is the existing rich text editor (12rem minimum). When rich text is turned off, the modal uses a textarea. Save flushes the editor to markdown, then [`PrayerJournalService`](../src/app/services/prayer-journal.service.ts) writes the row.

**Table.** [`20261104180000_prayer_journal_notes.sql`](../supabase/migrations/20261104180000_prayer_journal_notes.sql) creates `prayer_journal_notes`: `user_id` (auth user, cascade delete), `prayer_kind` (`community`, `group`, `personal`, or `member`), `prayer_id` (text, so Planning Center `pc-member-…` ids fit), `content`, `created_at`, `updated_at`. One row per `(user_id, prayer_kind, prayer_id)`. Policies are owner-only for `authenticated`: `user_id = auth.uid()` on select, insert, update, and delete. There is no admin or anon policy. A `BEFORE UPDATE` trigger sets `updated_at` and does not read `content`.

**How text reaches the database.** The service uses the Supabase query builder only: `.upsert` with a values object, `.select` / `.delete` / `.eq` / `.in` with bound arguments. It does not interpolate the note into a SQL string, and the migration has no dynamic `EXECUTE`. [`sanitizeJournalNoteContent`](../src/app/lib/prayer-journal-note.ts) runs on save and again when the note is loaded for the editor. It always calls `markdownToSafeHtml`. If the source has no HTML tag, the original trimmed text is what gets stored, so a string such as `'); drop table x;--` round-trips. If the source contains HTML, the sanitized HTML is stored. Empty content deletes the row. The column allows 1 to 20000 characters.

**Indicator.** [`prayer-journal-feed.ts`](../src/app/lib/prayer-journal-feed.ts) keeps the prayers currently on screen. Home personal, member, and community lists call it from [`home-prayer-content`](../src/app/components/home-prayer-content/home-prayer-content.component.ts). The Groups tab calls it from [`home-groups-panel`](../src/app/components/home-groups-panel/home-groups-panel.component.ts). The presentation page calls it when the deck loads or the visible set changes. Those callers are plain functions, so components built with `new` in tests do not take a new constructor argument. The service loads matching rows in chunks of 100 (`prayer_id` and `prayer_kind`) and sets a signal. The button uses `btn-chip-blue`, the same chip as Pray For. When that key is present the pencil outline stays and drops from `stroke-width: 2` to `1`, the body fills yellow-orange (`#f5b942`), and the eraser fills red (`#e03a3a`). With no note the stroke stays `2` and those fills stay off. Logout clears the set. An in-flight load is ignored when the account changes or when a save or delete lands while that load is still running. Leaving Home, Groups, or the presentation page drops that screen's ids from the next batch.

**Phone layout.** Under 640px, `.prayer-card-action-row-mobile-lock` in [`styles.css`](../src/styles.css) uses 8px side padding, a 4px gap, and 12px labels (`calc(12px / var(--os-text-zoom, 1))`). Those sizes do not follow the app text size. The Journal word is hidden there and the pencil stays, with the same side padding as the other buttons. From 640px up the pencil and the word Journal are both shown. The button uses `btn-chip-blue`, and `actionButtonClasses` from [`prayer-card-layout.ts`](../src/app/lib/prayer-card-layout.ts) scale with the app text size. Prompt rows share the phone lock.

---

## Prayer Archiving System

The prayer archiving system automatically archives prayers when specific criteria are met, preventing the prayer list from becoming too large while keeping active prayers visible.

### Archive Criteria

A prayer is archived when **all** of the following conditions are met:

1. A reminder email was sent (`last_reminder_sent` is not null)
2. The reminder was sent more than **30 days ago** (configurable in `admin_settings.days_before_archive`)
3. **No updates** have been made to the prayer since the reminder was sent (`updated_at` ≤ `last_reminder_sent`)

**Important**: If a prayer is updated after a reminder is sent, the archive counter resets. The prayer will only be eligible for archiving again after another reminder is sent and 30+ days pass without updates.

### Archive Configuration

**Location**: `admin_settings` table in Supabase

| Setting | Default | Purpose |
|---------|---------|---------|
| `enable_auto_archive` | `true` | Enable/disable archiving |
| `days_before_archive` | `30` | Days after reminder before archiving |

### Archiving Workflow

Executed by **Supabase `pg_cron`** (migration `20260317120000_schedule_send_prayer_reminders_cron.sql`, job `invoke-send-prayer-reminders`, **daily 10:00 UTC** — e.g. 4:00 AM CST / 5:00 AM CDT depending on DST). Replaces the former GitHub Actions workflow for this job.

1. **Daily execution** at that UTC time
2. For each prayer:
   - Check if eligible for reminder (30+ days since last reminder)
   - Send reminder email if needed
   - Check if any are eligible for archiving
   - Archive if all criteria met

### Checking Archive Status

#### Using Supabase REST API

**Get Archive Settings**:
```bash
curl -s "https://[project].supabase.co/rest/v1/admin_settings?select=days_before_archive,enable_auto_archive" \
  -H "apikey: YOUR_ANON_KEY" | jq '.[0]'
```

**Get Prayers with Reminders**:
```bash
curl -s "https://[project].supabase.co/rest/v1/prayers?select=id,title,last_reminder_sent,updated_at&order=last_reminder_sent.asc" \
  -H "apikey: YOUR_ANON_KEY" | jq '.[] | select(.last_reminder_sent != null)'
```

#### Predicting Next Archives

Use this Python script to analyze which prayers will be archived:

```python
from datetime import datetime, timedelta
import re

def parse_iso_datetime(s):
    """Parse ISO datetime with flexible microsecond format"""
    s = s.replace('+00:00', '').replace('Z', '')
    match = re.match(r'(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?', s)
    if match:
        year, month, day, hour, minute, second, micro = match.groups()
        if micro:
            micro = (micro + '000000')[:6]
        else:
            micro = '0'
        return datetime(int(year), int(month), int(day), int(hour), int(minute), int(second), int(micro))
    raise ValueError(f"Could not parse: {s}")

days_before_archive = 30
today = datetime.now()

for prayer in prayers_data:
    reminder_date = parse_iso_datetime(prayer['last_reminder_sent'])
    updated_date = parse_iso_datetime(prayer['updated_at'])
    archive_date = reminder_date + timedelta(days=days_before_archive)
    days_remaining = (archive_date - today).days
    updated_since = updated_date > reminder_date
    
    print(f"{prayer['title']}")
    print(f"  Archive date: {archive_date.strftime('%B %d, %Y')}")
    print(f"  Days remaining: {days_remaining}")
    print(f"  Updated since reminder: {updated_since}")
```

### Troubleshooting Archives

**Prayer not archiving as expected**:
1. Verify `enable_auto_archive` is set to `true`
2. Check if prayer has been updated since reminder was sent
3. Confirm it's actually 30+ days since the reminder
4. Check GitHub Actions logs for workflow errors

**How to manually archive a prayer**:
Update the prayer's `archived_at` timestamp in the Supabase dashboard (or use service key to update via API).

**Related Files**:
- Edge function: `supabase/functions/send-prayer-reminders/`
- Reminder service: `src/app/services/email-notification.service.ts`
- Settings: `admin_settings` table in Supabase

### User prayer reminders (self nudges)

Users can save one or more **local clock times** (IANA zone + hour + quarter-minute) in **Settings**. A process runs **every 15 minutes** and notifies matching users:

- **Table**: `user_prayer_hour_reminders` (base migration `20260315120000_user_prayer_hour_reminders.sql`; quarter-minutes + cron upgrade in `20260803160000_reminder_quarter_hour_and_prayer_item_reminders.sql`). Matching uses local `HOUR` and `MINUTE` against `local_hour` / `local_minute`. **DST**: Postgres IANA rules. **RLS**: JWT own-row + anon MFA permissive policy (same pattern as before).
- **Edge function**: `supabase/functions/send-user-hourly-prayer-reminders/` — same auth model as **`send-prayer-reminders`**. Sends **email** when `email_subscribers.is_active` is not false. Sends **push** when `receive_push` is true and a `device_tokens` row exists. **Both** when both apply. **Email** uses `email_templates` from **`user_hourly_prayer_reminder_template_key`**; **`{{appLink}}`** is home-only for the simple template, or a spotlight deep link when one exists (group spotlights use `filter=groups`). Push spotlight sends include **`prayerId`** and **`prayerKind`** when needed for tap navigation ([`app.component.ts`](../src/app/app.component.ts)). Retries transient PostgREST errors on settings, templates, due-now RPC, and batch reads. A failed `admin_settings` or primary `email_templates` read after retries is HTTP 500 (no send); `DEFAULT_*` is used only when that read succeeds and the key/row is empty or missing.
- **Scheduling (Supabase)**: pg_cron job **`invoke-dispatch-user-reminders`** (`*/15 * * * *` UTC) POSTs to [`dispatch-user-reminders`](../supabase/functions/dispatch-user-reminders/index.ts), which loads **`admin_settings` hourly template keys once**, pauses between phase invokes, retries a failed phase once, then runs this function **first**, then memorization hourly, then per-item reminders (sequential; avoids PostgREST stampede). When invoked from the dispatcher with `userHourlyPrayerReminderTemplateKey` in the body, this function skips its own `admin_settings` read. Migration [`20260914183000_dispatch_user_reminders.sql`](../supabase/migrations/20260914183000_dispatch_user_reminders.sql). See [SETUP.md](SETUP.md).
- **PostgREST retry**: those four functions share [`postgrest-retry.ts`](../supabase/functions/shared/postgrest-retry.ts). Dispatcher `admin_settings` bootstrap uses `DISPATCH_BOOTSTRAP_RETRY` (5 attempts, 500ms exponential base, response status is not copied onto the error). Hourly prayer, hourly memorization, and per-item reads use `REMINDER_QUERY_RETRY` (4 attempts, 400ms exponential base, a truthy response `status` is copied when `error.status` is nullish). The same transient check covers HTTP 500/502/503/504, those codes, and the previous message substrings (`timeout`, `fetch failed`, `failed to get project config`, and the rest of the predicate). Phase **invoke** retry is separate: 2 attempts, fixed 3500ms, any invoke error, then `PHASE_PAUSE_MS` 2500 between phases.
- **App**: [`UserHourReminderService`](../src/app/services/user-hour-reminder.service.ts) + cache on `UserSessionData`; [`HourReminderSettingsSectionComponent`](../src/app/components/hour-reminder-settings-section/hour-reminder-settings-section.component.ts) saves device IANA timezone.

### Per-prayer item reminders

- **Table / RPC / template / cron / purge triggers**: `user_prayer_item_reminders`, `get_user_prayer_item_reminders_due_now()`, template `user_prayer_item_reminder` (includes latest-update block), job `invoke-user-prayer-item-reminders` (`*/15`), and delete/archive/answered purge triggers — all in `20260803160000_reminder_quarter_hour_and_prayer_item_reminders.sql` (idempotent / re-runnable).
- **Edge**: `supabase/functions/send-user-prayer-item-reminders/` — deletes `once` rows after send; stamps `last_sent_at` for daily/weekly; skips + deletes inactive community/personal targets; injects latest update via `{{updateBlockHtml}}` (same CSS as spotlight). Invoked **third** by [`dispatch-user-reminders`](../supabase/functions/dispatch-user-reminders/index.ts). Retries transient PostgREST errors on the template, due-now RPC, subscribers, device tokens, and early status batches. A failed template load after retries is HTTP 500; the inline fallback is used only when the template row is missing with no error.
- **App**: [`PrayerItemReminderService`](../src/app/services/prayer-item-reminder.service.ts); push tap → `/?prayerId=`.

### User memorization reminders (self nudges)

Same delivery model as prayer Settings reminders, but for scripture memory practice:

- **Table**: `user_memorization_hour_reminders` (base `20260714120000_user_memorization_hour_reminders.sql`; `local_minute` + `*/15` cron in `20260803160000_reminder_quarter_hour_and_prayer_item_reminders.sql`).
- **Edge function**: `supabase/functions/send-user-hourly-memorization-reminders/` — **email** when `is_active`; **push** when `receive_push` + `device_tokens`; template from `admin_settings.user_hourly_memorization_reminder_template_key` (or **`userHourlyMemorizationReminderTemplateKey`** in the POST body when invoked by [`dispatch-user-reminders`](../supabase/functions/dispatch-user-reminders/index.ts)). **`{{appLink}}`** = `APP_URL/?filter=memorize`. Invoked **second** by the dispatcher. Retries transient PostgREST errors (including **`memorized_items`** for spotlight). Spotlight-template **email is skipped** when `memorized_items` load fails after retries ([`memorization-spotlight-reminder-email.ts`](../src/app/lib/memorization/memorization-spotlight-reminder-email.ts)). Same fail-closed template rules as the prayer hourly job (no `DEFAULT_*` fallback on a 504).
- **Scheduling**: Same **`invoke-dispatch-user-reminders`** cron as prayer item reminders (see above); no separate memorization cron.
- **App**: Same [`UserHourReminderService`](../src/app/services/user-hour-reminder.service.ts) (`kind: 'memorization'`) + `UserSessionData.memorizationHourReminders`; settings UI **Memorization reminders**.
- **Admin**: Email settings → **Hourly user memorization reminder email** ([`HourlyReminderTemplateSectionComponent`](../src/app/components/hourly-reminder-template-section/hourly-reminder-template-section.component.ts)).
- **Help**: `help_memorization_reminders` + App Settings bullet in `help-content.service.ts`.

---

## Contributing

### Pull Request Process

1. Create feature branch: `git checkout -b feature/my-feature`
2. Make changes with tests
3. Run tests: `npm test -- --run`
4. Commit with clear message: `git commit -m "Add feature X"`
5. Push: `git push origin feature/my-feature`
6. Open PR with description
7. Wait for CI to pass + review
8. Merge to main

### Commit Messages

```
feat: Add new prayer filter
fix: Fix email sending error
docs: Update README
test: Add tests for prayer service
refactor: Extract prayer list component
chore: Update dependencies
```

### Code Review Checklist

- [ ] Tests pass
- [ ] No TypeScript errors
- [ ] No console errors/warnings
- [ ] No hardcoded values
- [ ] Follows naming conventions
- [ ] Code is documented
- [ ] No breaking changes

---

## Useful Commands

```bash
# Development
npm run dev              # Start dev server
npm test                 # Run tests in watch mode
npm run type-check       # Check TypeScript

# Build & Deploy
npm run build            # Build for production
npm run build:analyze    # Analyze bundle size
npm run preview          # Preview production build locally

# Code Quality
npm run lint             # Run ESLint
npm run format           # Format with Prettier
npm test -- --run        # Run tests once
npm test -- --run --coverage  # With coverage

# Deployment
npm run deploy           # Deploy to Vercel
npm run deploy:preview   # Deploy to preview URL
```

---

## Resources

- [Angular Docs](https://angular.io)
- [Supabase Docs](https://supabase.io/docs)
- [Vitest Docs](https://vitest.dev)
- [TailwindCSS Docs](https://tailwindcss.com)
- [TypeScript Handbook](https://www.typescriptlang.org/docs)
