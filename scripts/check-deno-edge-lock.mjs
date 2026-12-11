#!/usr/bin/env node
/**
 * Ensure every Edge Function entry resolves against supabase/functions/deno.lock
 * without drift (same constraint as Supabase GitHub Integration bundling).
 */
import { execFileSync } from 'child_process';
import { existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const functionsRoot = join(process.cwd(), 'supabase/functions');
const config = join(process.cwd(), 'supabase/functions/deno.json');
const lock = join(process.cwd(), 'supabase/functions/deno.lock');

function resolveDeno() {
  const homeBin = join(process.env.HOME ?? '', '.deno', 'bin', 'deno');
  if (existsSync(homeBin)) return homeBin;
  return 'deno';
}

const deno = resolveDeno();
const indexFiles = readdirSync(functionsRoot)
  .map((name) => join(functionsRoot, name, 'index.ts'))
  .filter((path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  })
  .sort();

if (indexFiles.length === 0) {
  console.error('No supabase/functions/*/index.ts entry points found.');
  process.exit(1);
}

console.log(`Checking ${indexFiles.length} Edge Functions with frozen deno.lock\n`);

for (const entry of indexFiles) {
  const rel = entry.replace(`${process.cwd()}/`, '');
  console.log(`▶ deno cache --frozen ${rel}`);
  execFileSync(
    deno,
    ['cache', `--config=${config}`, `--lock=${lock}`, '--frozen', entry],
    { stdio: 'inherit', env: process.env },
  );
}

console.log('\n✓ All Edge Function entry points match the frozen lockfile.');