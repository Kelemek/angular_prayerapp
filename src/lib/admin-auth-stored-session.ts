const SUPABASE_AUTH_TOKEN_KEY = /^(sb-.+-auth-token)(?:\.\d+)?$/;

const STORED_SESSION_CHUNK_LIMIT = 8;

export function supabaseAuthTokenKeysToRemove(keys: readonly string[]): string[] {
  return keys.filter((key) => SUPABASE_AUTH_TOKEN_KEY.test(key));
}

export function accessTokenFromStoredSession(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  const parsed = JSON.parse(raw) as {
    access_token?: unknown;
    currentSession?: { access_token?: unknown };
  };
  const token = parsed.access_token ?? parsed.currentSession?.access_token;
  return typeof token === 'string' && token.length > 0 ? token : null;
}

function joinChunkedSession(base: string, values: ReadonlyMap<string, string | null>): string | null {
  let joined = '';
  for (let i = 0; i < STORED_SESSION_CHUNK_LIMIT; i += 1) {
    const key = `${base}.${i}`;
    if (!values.has(key)) {
      break;
    }
    const part = values.get(key);
    if (part == null) {
      break;
    }
    joined += part;
  }
  return joined || null;
}

export function readStoredAccessTokenFromEntries(
  entries: readonly (readonly [string, string | null])[]
): string | null {
  const values = new Map<string, string | null>();
  const bases: string[] = [];
  const seen = new Set<string>();
  for (const [key, value] of entries) {
    values.set(key, value);
    const match = key.match(SUPABASE_AUTH_TOKEN_KEY);
    if (match?.[1] && !seen.has(match[1])) {
      seen.add(match[1]);
      bases.push(match[1]);
    }
  }

  for (const base of bases) {
    const storedDirect = values.has(base) ? values.get(base) ?? null : null;
    const raw = storedDirect != null ? storedDirect : joinChunkedSession(base, values);
    const token = accessTokenFromStoredSession(raw);
    if (token) {
      return token;
    }
  }
  return null;
}
