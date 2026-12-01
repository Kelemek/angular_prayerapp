# Troubleshooting Guide

Solutions to common issues in the Prayer App.

## Table of Contents

- [Build & Development](#build--development)
- [Database Issues](#database-issues)
- [Email Problems](#email-problems)
- [Authentication](#authentication)
- [UI/Display Issues](#uidisplay-issues)
- [Edge Functions](#edge-functions)
- [Performance](#performance)
- [Deployment](#deployment) (includes [Daily database backup fails on `sharp` / `vips/vips8`](#daily-database-backup-fails-on-sharp--vipsvips8))

## Build & Development

### Module Not Found Errors

**Error**: `Cannot find module 'xyz'`

**Solution**:
```bash
rm -rf node_modules package-lock.json
npm install
```

### Vite Dev Server Won't Start

**Error**: `Port 5173 already in use`

**Solution**:
```bash
# Find and kill process
lsof -ti:5173 | xargs kill -9

# Or use different port
npm run dev -- --port 3000
```

### TypeScript Errors

**Error**: Type errors during build

**Solution**:
```bash
# Check types
npm run type-check

# Common fixes:
# 1. Update imports
# 2. Check null/undefined handling
# 3. Verify interface definitions
```

### Hot Reload Not Working

**Symptoms**: Changes not reflecting in browser

**Solutions**:
1. Hard refresh: `Cmd+Shift+R` (Mac) or `Ctrl+Shift+R` (Windows)
2. Clear browser cache
3. Restart dev server
4. Check file watcher limits (Linux):
```bash
echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf
sudo sysctl -p
```

### Windows CI: `SyntaxError: Invalid or unexpected token` in a spec that imports a script

**Symptoms**: Only the `windows-latest` test job fails, with a whole suite (for example `src/lib/supabase-deploy-gaps.spec.ts`) reporting `SyntaxError: Invalid or unexpected token` and no tests run.

**Cause**: Windows checks files out with CRLF line endings. Vitest cannot load a `#!/usr/bin/env node` script whose shebang line ends in CRLF.

**Solution**: [`.gitattributes`](../.gitattributes) forces LF for `*.mjs` and `.githooks/*`. Keep new shebang scripts under those patterns (or add a pattern), and reproduce locally with `perl -pi -e 's/\n/\r\n/' <script>` followed by the spec run.

### Windows CI: Vitest `toContain` fails on multiline CSS snippets from `src/styles.css`

**Symptoms**: Only `windows-latest` fails specs such as [`prayer-card-layout.spec.ts`](../src/app/lib/prayer-card-layout.spec.ts) or [`prayer-card-actions-row.component.spec.ts`](../src/app/components/prayer-card/prayer-card-actions-row.component.spec.ts), with `expected … to contain` strings that embed `\n`.

**Cause**: Windows checks out `src/styles.css` with CRLF. Assertions that compare against LF-only multiline literals do not match.

**Solution**: After `readFileSync`, normalize line endings with `.replace(/\r\n/g, '\n')` before multiline `toContain` checks (or assert with regex / single-line snippets). Optionally force LF checkout via [`.gitattributes`](../.gitattributes) (`src/styles.css text eol=lf`), same idea as the `*.mjs` fix in [CHANGELOG](CHANGELOG.md#tooling--windows-ci-line-endings-october-26-2026).

## Database Issues

### Memorize tab: "Failed to load memorization list"

**Error**: Toast on Home → **Memorize**; console shows `permission denied for table memorized_items` or `relation "memorized_items" does not exist`.

**Causes**:

1. **Migration not applied** — run `supabase db push` (or apply [`20260707120000_memorization_esv.sql`](../supabase/migrations/20260707120000_memorization_esv.sql) in the SQL editor). That migration includes **`anon`** grants/policies for MFA logins.

**Verify**:

```sql
SELECT tablename FROM pg_tables WHERE tablename = 'memorized_items';
SELECT policyname, roles FROM pg_policies WHERE tablename = 'memorized_items';
```

You should see `anon_memorized_items_mfa_access` on role `{anon}`.

### Can't Read Table Data

**Error**: Empty array when querying

**Cause**: Row Level Security (RLS) blocking access

**Solution**: Apply RLS fix migrations:

```bash
# In Supabase SQL Editor:
# 1. Run fix_email_subscribers_rls.sql
# 2. Run fix_pending_preference_changes_rls.sql
```

**Verify**:
```sql
SELECT * FROM pg_policies WHERE tablename = 'email_subscribers';
```

### Status Change Request Failing

**Error**: `new row violates check constraint`

**Cause**: Constraint uses 'active' instead of 'current'

**Solution**: Run migration:

```sql
-- supabase/migrations/fix_status_change_constraint.sql
ALTER TABLE status_change_requests 
DROP CONSTRAINT IF EXISTS status_change_requests_requested_status_check;

ALTER TABLE status_change_requests 
ADD CONSTRAINT status_change_requests_requested_status_check 
CHECK (requested_status IN ('current', 'answered', 'ongoing', 'closed'));
```

### Connection Errors

**Error**: `Failed to connect to database`

**Solutions**:
1. Check Supabase project status
2. Verify environment variables:
```bash
echo $VITE_SUPABASE_URL
echo $VITE_SUPABASE_ANON_KEY
```
3. Check internet connection
4. Verify project isn't paused (free tier)

### Slow Queries

**Symptoms**: Long loading times

**Solutions**:
1. Check indexes exist (see DATABASE.md)
2. Add LIMIT to queries:
```typescript
const { data } = await supabase
  .from('prayers')
  .select('*')
  .limit(50); // Add limit
```
3. Use specific columns:
```typescript
.select('id, title, status') // Instead of '*'
```

### Migration Errors

**Error**: Migration fails to apply

**Solutions**:
1. Check migration order (see DATABASE.md)
2. Verify table doesn't already exist
3. Check for data conflicts
4. Run migrations one at a time

## Email Problems

### Email queue processor — missing template

**Symptoms**: GitHub Action `process-email-queue` (or `npx tsx scripts/process-email-queue.ts` locally) logs a **fatal** error such as:

`Database query returned no templates for keys: …` or `Missing email templates in database. Not found: …`

**Cause**: Rows were inserted into `email_queue` with a `template_key` that does not exist in `email_templates` for the **same** Supabase project the workflow uses (`SUPABASE_URL` / `SUPABASE_SERVICE_KEY` secrets).

**Common case**: After shipping **Send email to all subscribers**, the app queues `admin_subscriber_manual_broadcast` but the database was never migrated.

**Fix**:

1. Apply pending migrations to that project, for example:

```bash
supabase link   # if not already linked
supabase db push
```

2. Or run the SQL from the repo migration in the **Supabase Dashboard → SQL Editor** (idempotent `INSERT … ON CONFLICT`):

[`supabase/migrations/20260509120000_admin_subscriber_manual_broadcast_template.sql`](supabase/migrations/20260509120000_admin_subscriber_manual_broadcast_template.sql)

3. Confirm:

```sql
SELECT template_key, name FROM public.email_templates
WHERE template_key = 'admin_subscriber_manual_broadcast';
```

4. Re-run the workflow or wait for the next scheduled run; pending queue rows should process once the template exists.

### Emails Not Sending

**Error**: `403 Forbidden` from Resend

**Causes & Solutions**:

#### 1. Test Mode Restrictions

**Symptoms**: Can only send to one email

**Solution**: Verify domain at resend.com/domains

**Temporary**: Add recipient filtering in Edge Function:
```typescript
const allowedEmail = 'your@email.com';
const filteredRecipients = recipients.filter(r => r === allowedEmail);
```

#### 2. Invalid API Key

**Solution**: Update secret:
```bash
supabase secrets set RESEND_API_KEY=your_key_here
```

#### 3. Unverified Sender Domain

**Solution**: See EMAIL.md → Domain Verification

#### 4. Rate Limiting

**Symptoms**: Some emails send, others fail

**Solution**: 
- Free tier: 100 emails/day
- Add delay between sends
- Upgrade Resend plan

### No Approval Emails Received

**Checklist**:
1. ✅ Check spam folder
2. ✅ Verify admin email in `admin_settings`:
```sql
SELECT notification_emails FROM admin_settings;
```
3. ✅ Check Edge Function logs:
```bash
supabase functions logs send-notification
```
4. ✅ Test email manually (see TEST_EMAIL.md in archive)

### User Not Receiving Notifications

**Checklist**:
1. ✅ Check user is in `email_subscribers`:
```sql
SELECT * FROM email_subscribers WHERE email = 'user@example.com';
```
2. ✅ Verify `is_active = true`
3. ✅ Check for pending preference changes:
```sql
SELECT * FROM pending_preference_changes 
WHERE email = 'user@example.com' 
  AND approval_status = 'pending';
```
4. ✅ Admin must approve preference changes

### Email Formatting Issues

**Problem**: HTML not rendering correctly

**Solutions**:
1. Check email client (Gmail, Outlook, etc.)
2. Use inline CSS (not external stylesheets)
3. Test in multiple clients
4. Use email-safe HTML (tables for layout)

**Problem**: Outlook **desktop** looks broken (missing header color, unstyled buttons) while Outlook **web** / Gmail look fine

**Cause**: Desktop Outlook uses the Word HTML engine — it ignores CSS gradients and often strips `<style>` / class-based CSS.

**Solutions**:
1. Prefer solid `bgcolor` / `background-color` with optional `background-image: linear-gradient(...)` for modern clients
2. Use nested `table role="presentation"` layout and inline styles only
3. Apply migration [`20260710120000_email_templates_outlook_desktop_safe.sql`](../supabase/migrations/20260710120000_email_templates_outlook_desktop_safe.sql) to a **test** DB first, then production (see [SETUP.md](SETUP.md#email-templates))

## Authentication

### Can't Access Admin Portal

**Error**: "Invalid password"

**Solutions**:
1. Check default password: `prayer2024`
2. Verify no typos (case-sensitive)
3. Reset password:
```sql
UPDATE admin_settings SET admin_password = 'new_password';
```
4. Check you're on `/admin` page

### Admin Password Not Saving

**Cause**: RLS policy or missing admin_settings record

**Solution**:
```sql
-- Verify record exists
SELECT * FROM admin_settings;

-- If empty, insert default
INSERT INTO admin_settings (admin_password, notification_emails)
VALUES ('prayer2024', 'admin@example.com');
```

## UI/Display Issues

### Android: Home tabs or filter chips grow when OS font size is large

**Symptoms**: On phone width, Church / Group / Personal / Memorize tabs or sub-filter chips (+ / Current / Answered / etc.) look larger after raising **Settings → Display → Font size** on Android. Header, Pray, Request, and prayer body text are expected to scale; only the Home nav chrome should stay fixed.

**Expected**: [`os-text-zoom.ts`](../src/lib/os-text-zoom.ts) runs at boot and when the app returns to the foreground, sets `--os-text-zoom` on `html` when WebView text zoom is above 1, and locked labels use `calc(16px|12px / var(--os-text-zoom, 1))` under `max-width: 639px` ([`src/styles.css`](../src/styles.css)). Force-quit and reopen after changing OS font size so the probe runs again.

**If labels still grow**: In remote WebView debugging, check `getComputedStyle(document.documentElement).getPropertyValue('--os-text-zoom')`. If it is empty while text is visibly zoomed, the px probe may not reflect your WebView build — report device/Android version; the fallback is reading preferred zoom via `@capacitor/text-zoom` (native plugin + store release), not global `setTextZoom(100)`.

### Native app shows old UI but Safari shows the latest deploy

The iOS/Android shell often boots from **bundled** web (`https://localhost` inside the app), not Vercel. It should redirect to `https://cpprayer.cp-church.org` when online; if that fails once, you can stay on an old bundle until a foreground retry or reload runs ([`capacitor-live-boot.ts`](../src/lib/capacitor-live-boot.ts)).

**Check**: In Safari, open Settings and note the footer build string (`3.0.<sha>`). Compare to [`https://cpprayer.cp-church.org/build-revision.txt`](https://cpprayer.cp-church.org/build-revision.txt) after deploy.

**Try**: Force-quit the app, reopen on Wi‑Fi, wait a few seconds, then **switch away and back** once (foreground retry). If you are already on the live host but stale, the app reloads when `/build-revision.txt` no longer matches the running bundle.

**Still stuck**: Ship a new native build (`npm run cap:prod`) so the embedded bundle matches, or use Safari until redirect succeeds.

### Browser tab breaks after a deploy (MIME type / failed to fetch chunk)

If a tab stayed open while Vercel shipped a new hashed bundle, lazy routes can fail with **Failed to fetch dynamically imported module** or Safari’s **not a valid JavaScript MIME type for module script** (missing `chunk-*.js` was served as HTML).

**Expected**: Coming back to the tab (or waiting up to two minutes while it stays open) fetches [`/build-revision.txt`](https://cpprayer.cp-church.org/build-revision.txt). If that SHA does not match the running bundle, the page reloads once and should pick up the new JS, unless you are in the middle of a form or a memorize session — then it waits until you leave that work. Stale-chunk MIME / dynamic-import errors also reload once. Confirm the new bundle in Settings footer (`3.0.<sha>`).

**If `main-*.js` never loads** (stale tab right after a deploy, or HTML served for a missing hash): [`boot-recovery.js`](../public/boot-recovery.js) runs before Angular. You should see one automatic reload, then a **Having trouble loading** panel with **Reload** instead of an empty cream page.

**If it loops or stays broken**: Hard-refresh once, or close the tab and reopen the site.

**Production Vercel** ([cp-church `angular-prayerapp`](https://vercel.com/cp-churchs-projects/angular-prayerapp)): the repo’s [`vercel.json`](../vercel.json) already skips extension paths in SPA rewrites. If live still returns `200 text/html` for a missing `.js`, that is usually the Vercel Angular preset or project settings on the cp-church team — fix there or accept boot-recovery as the client-side mitigation until hosting is tightened.

### Name Disappearing in Settings

**Cause**: Race condition between localStorage and database

**Solution**: Already fixed with `isInitialLoad` flag

**Verify** in `UserSettings.tsx`:
```typescript
const [isInitialLoad, setIsInitialLoad] = useState(true);
```

### Checkbox Not Reflecting Database

**Cause**: Initial state set before query completes

**Solution**: Don't set initial `receiveNotifications` state

**Verify** in `UserSettings.tsx`:
```typescript
// Should NOT have:
const [receiveNotifications, setReceiveNotifications] = useState(true);

// Should be:
const [receiveNotifications, setReceiveNotifications] = useState<boolean>();
```

### Dark Mode Not Working

**Symptoms**: Theme not changing or persisting

**Solutions**:
1. Check localStorage (family + mode; legacy `theme` may still be present until migrated):
```javascript
localStorage.getItem('themeFamily')
localStorage.getItem('themeMode')
localStorage.getItem('theme') // legacy
```
2. Clear and reload:
```javascript
localStorage.removeItem('themeFamily');
localStorage.removeItem('themeMode');
localStorage.removeItem('theme');
location.reload();
```
3. Verify Tailwind dark mode config:
```typescript
// tailwind.config.ts
darkMode: 'class'
```

### Realtime Updates Not Working

**Symptoms**: Need to refresh to see new prayers

**Solutions**:
1. Check Supabase realtime enabled:
   - Dashboard → Database → Replication → Enable for table
2. Verify subscription in `usePrayerManager.ts`
3. Check browser console for errors
4. Test with multiple browser windows

### Dropdown Arrow Not Visible

**Solution**: Already fixed with larger, colored arrow

**Verify** in `PrayerCard.tsx`:
```typescript
<ChevronDown 
  size={20} 
  className="text-blue-600 dark:text-blue-400" 
/>
```

## Edge Functions

### 403 Forbidden Error

**Cause**: JWT verification enabled

**Solution**: Deploy with flag:
```bash
supabase functions deploy send-notification --no-verify-jwt
```

**Verify** in `deno.json`:
```json
{
  "verify_jwt": false
}
```

### Recite Auth log `403 bad_jwt: missing sub claim`

**Cause**: `transcribe-audio` called `auth.getUser()` on every request. MFA and email-code clients send the anon key as `Authorization: Bearer`, and that JWT has no `sub`.

**Current behavior**: The function decodes the payload without verifying it and calls `getUser()` only when `sub` is a non-empty string ([`auth-email.ts`](../supabase/functions/transcribe-audio/auth-email.ts)). Other requests use the `user_email` subscriber check. A user access token still goes through `getUser()`.

### Function Not Found (404)

**Cause**: Function not deployed or wrong URL

**Solutions**:
1. Deploy function:
```bash
./deploy-functions.sh send-notification
```
2. Verify URL in code matches deployed name
3. Check Supabase project reference

### Function Timeout

**Cause**: Long-running operation

**Solutions**:
1. Optimize database queries
2. Add pagination
3. Increase timeout (max 60s on free tier)
4. Split into multiple functions

### Reminder jobs return 504 / empty memorization spotlight / wrong template

**Cause**: PostgREST can return **504 Gateway Timeout** when many reminder Edge calls hit the API at once. Older deployments used three parallel `*/15` crons; memorization spotlight also failed when a single **`memorized_items`** read timed out (email sent with an empty spotlight block).

**What production should use now** (migration [`20260914183000_dispatch_user_reminders.sql`](../supabase/migrations/20260914183000_dispatch_user_reminders.sql) + redeploy):

1. One pg_cron job **`invoke-dispatch-user-reminders`** → Edge **`dispatch-user-reminders`**, which loads **`admin_settings` template keys once** (with retry), pauses between phases, retries failed phase invokes once, and runs **prayer hourly → memorization hourly → per-item reminders** sequentially.
2. Phase functions retry transient PostgREST **502/503/504/500** (including **`Failed to get project config`**) on settings, templates, due-now RPCs, batch reads, and **`memorized_items`** (memorization). Prayer/memorization skip their own `admin_settings` read when the dispatcher passes template keys in the invoke body.
3. Memorization **spotlight-template email is skipped** if `memorized_items` still fails after retries (push may still use the generic body).
4. Failed `admin_settings` or primary `email_templates` read after retries → HTTP 500 for that phase (no send).

**Deploy**:

```bash
supabase functions deploy dispatch-user-reminders
supabase functions deploy send-user-hourly-prayer-reminders
supabase functions deploy send-user-hourly-memorization-reminders
supabase functions deploy send-user-prayer-item-reminders
```

Verify cron: `select jobname, schedule from cron.job where jobname like 'invoke-%reminder%';` — expect **`invoke-dispatch-user-reminders`** at `*/15 * * * *`, not three separate `invoke-user-hourly-*` jobs.

### Environment Variables Not Available

**Error**: `undefined` when accessing `Deno.env.get()`

**Solution**: Set secrets:
```bash
supabase secrets set RESEND_API_KEY=your_key
supabase secrets list # Verify
```

## Performance

### Slow Page Load

**Solutions**:
1. Add indexes (see DATABASE.md)
2. Limit query results:
```typescript
.limit(50)
```
3. Use pagination
4. Enable caching headers
5. Optimize images (use WebP)

### High Database Usage

**Causes**:
- Too many queries
- Missing indexes
- Large result sets

**Solutions**:
1. Batch queries
2. Add appropriate indexes
3. Use `select()` to limit columns
4. Implement pagination

### Memory Issues

**Symptoms**: Browser tab crashes

**Solutions**:
1. Limit realtime subscriptions
2. Clean up event listeners
3. Use pagination
4. Check for memory leaks in useEffect

## Deployment

### iOS TestFlight crashes on launch

**Symptoms**: App closes immediately after tapping the icon (no UI).

**Common causes after hybrid boot / auth bridge changes**:

1. **Native binary out of date** — JS calls `@capacitor/preferences` but the TestFlight build was archived before `npm run cap:prod` (or `npx cap sync`). `ios/App/CapApp-SPM/Package.swift` must list `CapacitorPreferences`.
2. **Fix**: On a Mac with Xcode, from repo root:
   ```bash
   npm ci
   npm run cap:prod
   ```
   Open `ios/App/App.xcworkspace`, bump build number, **Product → Archive**, upload a new build to TestFlight.
3. **Confirm in Xcode**: **File → Packages → Resolve Package Versions** succeeds (needs `node_modules/@capacitor/preferences` on disk).
4. **Device logs**: Mac **Console.app** → select the iPhone → filter `Prayer` or `Capacitor`; or Xcode **Window → Devices and Simulators** → Open Console while launching the app.

Bundled startup should fall back to the local Angular app if Preferences or live redirect fails; a hard instant quit usually means a **native** crash or a build missing the plugin — not a normal JS error.

### Offline cold start still has church keys in Preferences

**Symptoms**: After a group-only downgrade, DevTools or a native inspector still shows church keys in Capacitor Preferences (`prayers_cache`, `prayed_for_*` other than `prayed_for_personal_*`, planning-center list keys). localStorage on the live site is already clear. Auth keys (`prayerapp_native_auth_bridge`, `prayerapp_native_auth_revoked`, `prayerapp_native_auth_local_session_at`) are still there, and Personal, Memorize, and Groups still open.

**Cause**: Online cold start loads the live website. Offline cold start runs the JavaScript bundled inside the installed app. That bundle does not include this web change until the phone is online and loads the updated site, or until a new native build is installed. [`clearChurchContentStorage`](../src/app/lib/church-content-cache.ts) is what clears Preferences, and the installed bundle has to be running that function.

**Fix**: Open the app once while online so it loads the current site, then downgrade again or sign in so the clear runs. Do not delete native auth keys by hand. Personal, Memorize, and Groups keys should remain.

### iOS simulator: blank cream screen after `WebView loaded`

**Symptoms**: Capacitor logs `Loading app at capacitor://localhost`, `WebView loaded`, branding, `[AppInitialization] AdminAuthService initialization timed out after 5s`, then prayers and push. The screen stays the cream page background. There is no `[SiteAuthGuard]` line.

**Cause**: [`siteAuthGuard`](../src/app/guards/site-auth.guard.ts) will not activate home until auth `loading$` becomes false. `getSession()` can hang in the iOS WebView, so loading stays true after the 5s initializer gives up. Prayer and push logs still run because those services do not wait on the guard. If a saved session clears `loading$` before that initializer subscribes, unsubscribing in the same turn throws `Cannot access 'subscription' before initialization` and Angular never creates `app-root` (still an empty dark or cream page). Keyboard, `UIKBDynamicRenderFactory`, `RTIInputSystemClient`, and `Could not resolve UID for user "mobile"` lines are simulator noise.

**Fix**: Current [`admin-auth.service.ts`](../src/app/services/admin-auth.service.ts) marks a saved MFA email signed in before `getSession()`, and opens the shell within 2.5s if restore is still hung, so the guard can show home or login. A restore that finishes after login was opened navigates back into the app. Rebuild so the simulator is not running an older `ios/App/App/public` bundle:

```bash
npm run cap:prod
```

Then in Xcode: **Product → Clean Build Folder**, then Run. You should get the login screen (no session) or home, then a redirect to production when online.

An older bug skipped Angular bootstrap entirely when a live redirect was attempted. That path is also fixed in `main.ts`.

### iOS: Log out clears the lists but stays on home

**Symptoms**: Tap **Logged In**, confirm log out. Personal and church lists go empty, and the app stays on home instead of the login page. On iOS the verification-code step can also appear and then return to that empty home.

**Cause**: [`logout()`](../src/app/services/admin-auth.service.ts) used to clear the session (that empties the lists) and only then navigate to `/login`. On iOS, `auth.signOut()` or the Preferences revoke write can hang, so the navigation never ran. The home guard does not re-run on an already open page. A verification code left in the app session was also restored on `/login`, and iOS could autofill it and sign the user back in.

**Fix**: Logout opens `/login` as soon as the local session is cleared, without waiting on push or badge native I/O, and it drops any verification code that is still open so the email form stays up. If the router does not leave home, logout loads `/login` with a document replace. A reload before `signOut()` finishes stays on login, because the same-origin revoked flag clears a Supabase session that is still in storage. Rebuild the simulator bundle (`npm run cap:prod`, then Run in Xcode). The production site inside the WebView only gets this after that web build is deployed.

### Safari: tab is blank until you refresh

**Symptoms**: You leave the site open in Safari, come back later, and the page is a blank cream or dark screen. Refresh shows the app again.

**Cause**: WebKit can freeze the tab and drop composited layers (`content-visibility: auto` cards included). `pageshow` without bfcache used to skip recovery. If iOS killed the tab, JavaScript is not running at all.

**Fix**: Coming back to the tab runs change detection, a reflow, and `app-became-visible`. `pageshow` recovers whenever the document is visible. A one-shot reload runs only if a routed page had already painted and the Angular shell (`router-outlet`) is gone — not while login, a lazy route, or a form/memorize session is still working. If the tab process was killed, only a user refresh can bring it back.

### iOS: `⚡️ [error] - {"code":"UNIMPLEMENTED"}`

**Symptoms**: Xcode console shows Capacitor `UNIMPLEMENTED` after `WebView loaded`; Preferences or push may not work; UI can stay blank if startup depends on a plugin call.

**Cause**: With **Swift Package Manager**, `NSClassFromString` does not see plugin classes, so native returns `UNIMPLEMENTED`. The JS promise for that call often **never settles** (WKWebView reports `JS Eval error` / `A JavaScript exception occurred` and drops the callback). Startup used to `await` that call before `bootstrapApplication`, so `app-root` stayed empty on the cream page background.

**Fix** (in repo): [`AppBridgeViewController`](../ios/App/App/AppDelegate.swift) registers Preferences, Push, and Printer in `capacitorDidLoad`. JS also stops waiting after a short timeout ([`native-auth-storage-bridge.ts`](../src/lib/native-auth-storage-bridge.ts), [`main.ts`](../src/main.ts)).

`Could not resolve UID for user "mobile"` is a simulator WebKit message and is not the blank screen.

**Fix** (in repo): [`CapApp-SPM.swift`](../ios/App/CapApp-SPM/Sources/CapApp-SPM/CapApp-SPM.swift) imports `PreferencesPlugin`, `PushNotificationsPlugin`, and `PrinterPlugin`, and [`AppDelegate.swift`](../ios/App/App/AppDelegate.swift) calls `CapacitorAppPlugins.ensureLinked()` at launch.

**On your Mac**:

```bash
npm run cap:prod
```

In Xcode: **Product → Clean Build Folder**, **File → Packages → Reset Package Caches**, then Run.

**Noise you can ignore** in the simulator: `UIKBDynamicRenderFactory`, keyboard constraint warnings, `RTIInputSystemClient`, `WebContent` missing Accessibility plist — they are iOS 27 simulator quirks, not app bugs.

**If you also see** `⚡️ JS Eval error`: open Safari **Develop → Simulator → [your WebView]** and check the **Console** for the real JavaScript stack (Capacitor only prints a generic message in Xcode).

### iOS: “UIScene life cycle is required” (Xcode 16+ / iOS 26 SDK)

**Symptoms**: App fails to launch on simulator or device; runtime issue about scene lifecycle adoption.

**Fix**: The project includes [`SceneDelegate.swift`](../ios/App/App/SceneDelegate.swift) and `UIApplicationSceneManifest` in [`Info.plist`](../ios/App/App/Info.plist). Rebuild after pulling; do not remove `UIMainStoryboardFile` without the scene manifest (storyboard is referenced as `UISceneStoryboardFile` = `Main`).

### Build Fails in Production

**Error**: Build succeeds locally but fails on hosting

**Solutions**:
1. Match Node versions. Local, CI, and Vercel all use **24.x** ([`.nvmrc`](../.nvmrc), workflow `node-version`, `engines.node`). Angular 22 needs **≥ 24.15.0** on that line. Do **not** use `engines.node: "22.x"` on Vercel: their `22.x` was **22.22.2**, which fails `ng build`. Use:
```json
"engines": {
  "node": "24.x"
}
```
2. **`ng build` / Node version**: If the log shows `Node.js version v22.22.2 detected`, bump Vercel to **`24.x`** (project Settings → Node.js Version, or `engines` in `package.json`).
3. **`npm install` ERESOLVE (lucide-angular)**: Upstream peers cap at Angular 21. Repo [`.npmrc`](../.npmrc) sets `legacy-peer-deps=true` for Vercel and fresh installs.
4. Check environment variables set in hosting dashboard
5. Clear build cache
6. Check for dev dependencies in production code

### Daily database backup fails on `sharp` / `vips/vips8`

**Error**: GitHub Action **Daily Database Backup (API Method)** fails during `npm install` with `sharp: … No prebuilt binaries found` and `fatal error: vips/vips8: No such file or directory`. On the old Node 22 runner this also showed `EBADENGINE` because `prayerapp` wants Node `24.x`.

**Cause**: `npm install @supabase/supabase-js ws` in the repo root also installs the full app, including `sharp` 0.32.6 from `@capacitor/assets`. That native module has no prebuild for current Node on the runner, so the compile step fails.

**Solution**: Backup and restore workflows install those two packages in `$RUNNER_TEMP` and symlink `node_modules` into the workspace ([`.github/workflows/backup-database-api.yml`](../.github/workflows/backup-database-api.yml), [`.github/workflows/restore-database.yml`](../.github/workflows/restore-database.yml)). Do not run a full `npm install` / `npm ci` in those jobs.

### 404 on Routes

**Cause**: SPA routing not configured

**Solutions**:

**Vercel** (`vercel.json`):
```json
{
  "rewrites": [
    {
      "source": "/((?!.*\\.[a-zA-Z0-9]+$).*)",
      "destination": "/index.html"
    }
  ]
}
```

Extensionless routes (for example `/login`) still serve the SPA. Paths with a file extension (for example `chunk-*.js`, `main-*.js`, `build-revision.txt`) are not rewritten to `index.html`, so a missing hashed file returns 404 instead of HTML with a 200 status.

**Netlify** (`netlify.toml`):
```toml
[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

### Environment Variables Not Loading

**Solutions**:
1. Verify in hosting dashboard
2. Must start with `VITE_` for client-side
3. Restart/redeploy after adding
4. Check for typos

### Database Connection Fails in Production

**Solutions**:
1. Verify production Supabase URL/key
2. Check project isn't paused
3. Verify RLS policies allow access
4. Check API rate limits

## Common Error Messages

### "Failed to fetch"

**Causes**:
- Network issue
- CORS error
- Server down

**Solutions**:
1. Check network connection
2. Verify Supabase project status
3. Check browser console for CORS errors
4. Verify API endpoint URL

### "Invalid API key"

**Solutions**:
1. Check environment variable:
```bash
echo $VITE_SUPABASE_ANON_KEY
```
2. Verify key in Supabase dashboard → Settings → API
3. Re-deploy with correct key

### "This function has been paused"

**Cause**: Supabase project paused (free tier inactivity)

**Solution**:
1. Restore project in dashboard
2. Consider upgrading plan

## Debug Tools

### Browser Console

Essential for debugging:
```javascript
// Check environment
console.log(import.meta.env);

// Check localStorage
console.log(localStorage);

// Check Supabase client
console.log(supabase);
```

### Supabase Dashboard

Check:
- **Table Editor**: View data
- **Logs**: API requests
- **Reports**: Usage stats
- **SQL Editor**: Run queries

### Edge Function Logs

```bash
# Real-time
supabase functions logs send-notification --follow

# Last hour
supabase functions logs send-notification --since 1h

# Specific time
supabase functions logs send-notification --since "2024-01-01 12:00:00"
```

### Network Tab

Check in browser DevTools:
- Request/response headers
- Status codes
- Response bodies
- Timing

## Getting Help

### Before Asking

1. ✅ Check this guide
2. ✅ Search error message
3. ✅ Check browser console
4. ✅ Review recent changes
5. ✅ Try in incognito mode

### Information to Provide

- **Error message**: Full text
- **Browser**: Name and version
- **Console errors**: Screenshot
- **Steps to reproduce**: Detailed
- **Environment**: Dev or production
- **Recent changes**: What you modified

### Resources

- **Supabase**: [supabase.com/support](https://supabase.com/support)
- **Resend**: [resend.com/support](https://resend.com/support)
- **GitHub Issues**: Create issue with details
- **Stack Overflow**: Tag with relevant technologies

## Preventive Measures

### Best Practices

- ✅ Test locally before deploying
- ✅ Use environment variables for config
- ✅ Keep dependencies updated
- ✅ Monitor error logs regularly
- ✅ Have rollback plan
- ✅ Document custom changes

### Regular Maintenance

- Weekly: Check error logs
- Monthly: Update dependencies
- Quarterly: Review database performance
- Yearly: Audit RLS policies

---

**Still having issues?** Check the other documentation files or create a GitHub issue with details.
