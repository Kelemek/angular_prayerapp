import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.110.0';

/**
 * Decode a JWT payload (base64url) without checking the signature.
 * The result is not an auth decision: it only tells us whether `auth.getUser()`
 * can succeed. Email still comes from `getUser()` or the `user_email` fallback.
 */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
    const payload: unknown = JSON.parse(json);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Supabase user access tokens carry a non-empty `sub`. The anon key does not. */
export function jwtHasUserSubject(token: string): boolean {
  const sub = decodeJwtPayload(token)?.sub;
  return typeof sub === 'string' && sub.trim().length > 0;
}

async function isKnownSubscriber(
  adminClient: SupabaseClient,
  email: string,
): Promise<boolean> {
  const { data: subscriber, error } = await adminClient
    .from('email_subscribers')
    .select('email')
    .eq('email', email)
    .maybeSingle();

  if (error) {
    console.error('email_subscribers lookup failed:', error);
    return false;
  }

  return !!subscriber;
}

export async function resolveAuthenticatedEmail(
  userClient: SupabaseClient,
  adminClient: SupabaseClient,
  formUserEmail: FormDataEntryValue | null,
  bearerToken: string,
): Promise<string | null> {
  // MFA / email-code clients send the anon key as Bearer. Calling getUser()
  // with that key logs `403 bad_jwt: missing sub claim` and never returns a user.
  if (jwtHasUserSubject(bearerToken)) {
    const { data: userData } = await userClient.auth.getUser();
    const jwtEmail = userData?.user?.email?.toLowerCase().trim();
    if (jwtEmail) {
      if (!(await isKnownSubscriber(adminClient, jwtEmail))) return null;
      return jwtEmail;
    }
  }

  const email = String(formUserEmail ?? '').trim().toLowerCase();
  if (!email || !email.includes('@')) return null;

  if (!(await isKnownSubscriber(adminClient, email))) return null;

  return email;
}
