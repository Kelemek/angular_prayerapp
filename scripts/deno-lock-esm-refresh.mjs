/**
 * esm.sh can rebuild the same @version with different bytes. Re-resolve esm.sh
 * integrity via Deno (Node fetch does not match Deno’s bytes) while keeping
 * redirects, specifiers, and non-esm remotes pinned.
 */
import { execFileSync } from 'child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createHash } from 'crypto';

const ESM_PREFIX = 'https://esm.sh/';

/** @param {unknown} value */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

/**
 * Frozen pins that must not drift (esm.sh URL keys are checked separately).
 * @param {Record<string, unknown>} lock
 */
export function frozenLockPinSnapshot(lock) {
  const remote = lock.remote ?? {};
  const nonEsmRemote = Object.fromEntries(
    Object.entries(remote).filter(([url]) => !url.startsWith(ESM_PREFIX)),
  );

  return {
    specifiers: lock.specifiers ?? {},
    redirects: lock.redirects ?? {},
    jsr: lock.jsr ?? {},
    npm: lock.npm ?? {},
    nonEsmRemote,
  };
}

/**
 * @param {Record<string, unknown>} baseline
 * @param {Record<string, unknown>} effective
 */
export function assertNoEsmVersionDrift(baseline, effective) {
  const baseSnapshot = stableStringify(frozenLockPinSnapshot(baseline));
  const effectiveSnapshot = stableStringify(frozenLockPinSnapshot(effective));
  if (baseSnapshot !== effectiveSnapshot) {
    console.error('deno.lock redirects, specifiers, jsr, npm, or non-esm remotes drifted.');
    process.exit(1);
  }

  const baselineRemote = baseline.remote ?? {};
  const effectiveRemote = effective.remote ?? {};
  const newEsmUrls = Object.keys(effectiveRemote)
    .filter((url) => url.startsWith(ESM_PREFIX))
    .filter((url) => baselineRemote[url] === undefined);
  if (newEsmUrls.length > 0) {
    console.error('Resolved new esm.sh module URLs not present in committed deno.lock:');
    for (const url of newEsmUrls.sort()) {
      console.error(`  • ${url}`);
    }
    console.error('Update supabase/functions/deno.lock locally after changing Edge Function imports.');
    process.exit(1);
  }
}

/** @param {Record<string, unknown>} lock */
function stripEsmShRemote(lock) {
  const stripped = structuredClone(lock);
  const remote = stripped.remote ?? {};
  for (const url of Object.keys(remote)) {
    if (url.startsWith(ESM_PREFIX)) {
      delete remote[url];
    }
  }
  stripped.remote = remote;
  return stripped;
}

export function resolveDeno() {
  const homeBin = join(process.env.HOME ?? '', '.deno', 'bin', 'deno');
  if (existsSync(homeBin)) return homeBin;
  return 'deno';
}

export function listEdgeFunctionIndexFiles(functionsRoot = join(process.cwd(), 'supabase/functions')) {
  return readdirSync(functionsRoot)
    .map((name) => join(functionsRoot, name, 'index.ts'))
    .filter((path) => {
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

/**
 * @param {{
 *   lockPath: string;
 *   configPath: string;
 *   deno?: string;
 *   entryFiles?: string[];
 * }} options
 */
export function writeEffectiveDenoLock({ lockPath, configPath, deno = resolveDeno(), entryFiles }) {
  const baseline = JSON.parse(readFileSync(lockPath, 'utf8'));
  const indexes = entryFiles ?? listEdgeFunctionIndexFiles();

  const effectiveLockPath = join(
    tmpdir(),
    `prayerapp-deno-lock-${createHash('sha256').update(lockPath).digest('hex').slice(0, 12)}.json`,
  );
  writeFileSync(effectiveLockPath, `${JSON.stringify(stripEsmShRemote(baseline), null, 2)}\n`);

  for (const entry of indexes) {
    execFileSync(
      deno,
      ['cache', `--config=${configPath}`, `--lock=${effectiveLockPath}`, entry],
      { stdio: 'inherit', env: process.env },
    );
  }

  const effective = JSON.parse(readFileSync(effectiveLockPath, 'utf8'));
  assertNoEsmVersionDrift(baseline, effective);

  const baselineRemote = baseline.remote ?? {};
  const effectiveRemote = effective.remote ?? {};
  const refreshedUrls = Object.keys(effectiveRemote)
    .filter((url) => url.startsWith(ESM_PREFIX))
    .filter((url) => baselineRemote[url] !== effectiveRemote[url])
    .sort();

  return { effectiveLockPath, refreshedUrls };
}