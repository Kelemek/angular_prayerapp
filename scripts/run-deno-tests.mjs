#!/usr/bin/env node
import { execFileSync } from 'child_process';
import { join } from 'path';
import { resolveDeno, writeEffectiveDenoLock } from './deno-lock-esm-refresh.mjs';

const root = process.cwd();
const config = join(root, 'supabase/functions/deno.json');
const lock = join(root, 'supabase/functions/deno.lock');
const deno = resolveDeno();

const { effectiveLockPath, refreshedUrls } = writeEffectiveDenoLock({
  lockPath: lock,
  configPath: config,
  deno,
});

if (refreshedUrls.length > 0) {
  console.log(
    `Refreshed ${refreshedUrls.length} esm.sh integrity hash(es) for Deno tests (byte drift tolerated).\n`,
  );
}

const testFiles = [
  'supabase/functions/planning-center-lookup/login-lookup-gate_test.ts',
  'supabase/functions/shared/reject-group-only-caller_test.ts',
  'supabase/functions/shared/safe-subscriber-email_test.ts',
  'supabase/functions/shared/postgrest-retry_test.ts',
  'supabase/functions/shared/email-markdown_test.ts',
  'supabase/functions/shared/planning-center-email-match_test.ts',
  'supabase/functions/scripture/cache-utils_test.ts',
  'supabase/functions/notify-group-activity/gates_test.ts',
  'supabase/functions/send-push-notification/badge_test.ts',
  'supabase/functions/send-push-notification/payload_test.ts',
  'supabase/functions/shared/recite-stt-keyterms_test.ts',
  'supabase/functions/transcribe-audio/stt_test.ts',
  'supabase/functions/transcribe-audio/auth-email_test.ts',
];

execFileSync(
  deno,
  [
    'test',
    `--config=${config}`,
    `--lock=${effectiveLockPath}`,
    '--frozen-lockfile',
    '--allow-env',
    ...testFiles,
  ],
  { stdio: 'inherit', env: process.env },
);