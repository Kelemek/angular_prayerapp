#!/usr/bin/env node
/**
 * Ensure every Edge Function entry resolves against supabase/functions/deno.lock
 * version pins without drift. esm.sh may rebuild the same @version with new bytes;
 * refresh esm.sh integrity via Deno at check time (Supabase Integration bundles
 * without a frozen lock in production).
 */
import { execFileSync } from 'child_process';
import { join } from 'path';
import {
  listEdgeFunctionIndexFiles,
  resolveDeno,
  writeEffectiveDenoLock,
} from './deno-lock-esm-refresh.mjs';

const config = join(process.cwd(), 'supabase/functions/deno.json');
const lock = join(process.cwd(), 'supabase/functions/deno.lock');
const deno = resolveDeno();
const indexFiles = listEdgeFunctionIndexFiles();

if (indexFiles.length === 0) {
  console.error('No supabase/functions/*/index.ts entry points found.');
  process.exit(1);
}

const { effectiveLockPath, refreshedUrls } = writeEffectiveDenoLock({
  lockPath: lock,
  configPath: config,
  deno,
  entryFiles: indexFiles,
});

if (refreshedUrls.length > 0) {
  console.log(
    `Refreshed ${refreshedUrls.length} esm.sh integrity hash(es) for lock check (byte drift tolerated).`,
  );
  if (refreshedUrls.length <= 5) {
    for (const url of refreshedUrls) {
      console.log(`  • ${url}`);
    }
  }
  console.log('');
}

console.log(
  `Checking ${indexFiles.length} Edge Functions with frozen version pins (effective lock)\n`,
);

for (const entry of indexFiles) {
  const rel = entry.replace(`${process.cwd()}/`, '');
  console.log(`▶ deno cache --frozen-lockfile ${rel}`);
  execFileSync(
    deno,
    ['cache', `--config=${config}`, `--lock=${effectiveLockPath}`, '--frozen-lockfile', entry],
    { stdio: 'inherit', env: process.env },
  );
}

console.log('\n✓ All Edge Function entry points match committed version pins.');