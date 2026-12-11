# Removing Memorization Recite (beta)

Verse Recite is isolated so you can delete it without untangling the core memorization flow. Search the repo for **`@removal-recite`** to find every integration point.

## 1. Delete feature files

```bash
rm -rf src/app/memorization-recite
rm -rf src/app/components/memorization-recite-settings
rm -f src/app/services/memorization-recite.service.ts
rm -f src/app/services/memorization-recite.service.spec.ts
rm -f src/app/services/memorization-recite-settings.service.ts
rm -f src/app/services/memorization-recite-settings.service.spec.ts
rm -f src/app/lib/memorization/memorizationReciteAlignment.ts
rm -f src/app/lib/memorization/memorizationReciteAlignment.spec.ts
rm -f src/app/lib/memorization/isReciteRecordingSupported.ts
rm -rf supabase/functions/transcribe-audio
rm -f supabase/functions/shared/recite-stt-keyterms.ts
rm -f supabase/functions/shared/recite-stt-keyterms_test.ts
```

## 2. Revert migrations (production)

If migrations were applied, add a new migration that drops Recite objects (adjust names if your schema differs):

- `admin_settings.memorization_recite_enabled` column
- `memorization_recite_usage` table
- `get_memorization_recite_usage_summary` RPC (and MFA variant)

Or restore from backup if Recite never shipped.

## 3. Frontend integration (grep `@removal-recite`)

| File | What to remove |
|------|----------------|
| `memorization-practice-session.component.ts` | Recite imports, settings state, `ViewChild` practice component, `beginRecitePractice`, close/start-over hooks, `displayPracticeErrors` branch |
| `memorization-practice-session.component.html` | `<app-memorization-recite-practice>`, mode-picker Recite button/copy, hint condition for recite |
| `memorization-practice-session.component.spec.ts` | `describe('recite mode')` block and recite mocks |
| `admin.component.ts` | `MemorizationReciteSettingsComponent` import + template |
| `types/memorization.ts` | `'recite'` from `MemorizationPracticeMode` and Recite-related types |
| `parse-scripture-reference.ts` | `isSingleVerseScriptureReference` if unused elsewhere |
| `android/app/src/main/AndroidManifest.xml` | `RECORD_AUDIO` if not needed elsewhere |
| `ios/App/App/Info.plist` | Microphone usage string if not needed elsewhere |
| `scripts/deploy-functions.sh` | `transcribe-audio` entries |
| `supabase/config.toml` | `[functions.transcribe-audio]` block |
| `package.json` | `test:deno` entries for `transcribe-audio/*_test.ts` and `recite-stt-keyterms_test.ts` |
| `supabase/functions/shared/reject-group-only-caller.ts` | remove `transcribe-audio` from the comment list if no other caller |

## 4. Docs and changelog

Remove Recite sections from `docs/CHANGELOG.md`, `docs/DEVELOPMENT.md`, and `docs/SETUP.md`.

## 5. Verify

```bash
npm run pre-handoff
rg -i recite src/ supabase/   # should return nothing (or only unrelated matches)
```

## 6. Supabase secrets (optional)

Unset `XAI_API_KEY` if no other feature uses it. `OPENAI_API_KEY` was the previous Recite secret and can be removed once nothing else reads it.
