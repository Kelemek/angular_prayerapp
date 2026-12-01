import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { decodeJwtPayload, jwtHasUserSubject, resolveAuthenticatedEmail } from './auth-email.ts';

type UserClient = Parameters<typeof resolveAuthenticatedEmail>[0];
type AdminClient = Parameters<typeof resolveAuthenticatedEmail>[1];

function unsignedJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`;
}

function userClient(email: string | null, calls: { n: number }): UserClient {
  return {
    auth: {
      getUser() {
        calls.n += 1;
        return Promise.resolve({
          data: { user: email === null ? null : { email } },
        });
      },
    },
  } as unknown as UserClient;
}

function adminClient(known: string[], seen: string[] = []): AdminClient {
  const allowed = new Set(known);
  return {
    from() {
      return {
        select() {
          return {
            eq(_column: string, email: string) {
              seen.push(email);
              return {
                maybeSingle() {
                  return Promise.resolve({
                    data: allowed.has(email) ? { email } : null,
                    error: null,
                  });
                },
              };
            },
          };
        },
      };
    },
  } as unknown as AdminClient;
}

const anonBearer = unsignedJwt({
  iss: 'supabase',
  ref: 'project',
  role: 'anon',
  iat: 1700000000,
  exp: 2000000000,
});

Deno.test('anon bearer skips getUser and uses the user_email subscriber fallback', async () => {
  const calls = { n: 0 };
  const seen: string[] = [];
  const email = await resolveAuthenticatedEmail(
    userClient('should-not-be-read@church.org', calls),
    adminClient(['member@church.org'], seen),
    '  Member@Church.org  ',
    anonBearer,
  );
  assertEquals(email, 'member@church.org');
  assertEquals(calls.n, 0);
  assertEquals(seen, ['member@church.org']);
  assertEquals(jwtHasUserSubject(anonBearer), false);
});

Deno.test('anon bearer with an unknown user_email is rejected without getUser', async () => {
  const calls = { n: 0 };
  const email = await resolveAuthenticatedEmail(
    userClient('member@church.org', calls),
    adminClient(['member@church.org']),
    'stranger@church.org',
    anonBearer,
  );
  assertEquals(email, null);
  assertEquals(calls.n, 0);
});

Deno.test('user JWT still uses getUser and prefers that email over user_email', async () => {
  const calls = { n: 0 };
  const seen: string[] = [];
  const token = unsignedJwt({
    sub: '11111111-1111-1111-1111-111111111111',
    email: 'forged@evil.test',
    role: 'authenticated',
  });
  const email = await resolveAuthenticatedEmail(
    userClient('  Real@Church.org  ', calls),
    adminClient(['real@church.org', 'other@church.org'], seen),
    'other@church.org',
    token,
  );
  assertEquals(email, 'real@church.org');
  assertEquals(calls.n, 1);
  assertEquals(seen, ['real@church.org']);
  assert(jwtHasUserSubject(token));
});

Deno.test('user JWT email that is not a subscriber does not fall through to user_email', async () => {
  const calls = { n: 0 };
  const token = unsignedJwt({ sub: 'user-1', role: 'authenticated' });
  const email = await resolveAuthenticatedEmail(
    userClient('stranger@church.org', calls),
    adminClient(['member@church.org']),
    'member@church.org',
    token,
  );
  assertEquals(email, null);
  assertEquals(calls.n, 1);
});

Deno.test('user JWT with no Auth email still falls back to user_email', async () => {
  const calls = { n: 0 };
  const token = unsignedJwt({ sub: 'user-1', role: 'authenticated' });
  const email = await resolveAuthenticatedEmail(
    userClient(null, calls),
    adminClient(['member@church.org']),
    'member@church.org',
    token,
  );
  assertEquals(email, 'member@church.org');
  assertEquals(calls.n, 1);
});

Deno.test('missing, empty, or unreadable sub skips getUser', async () => {
  const tokens = [
    unsignedJwt({ role: 'anon', sub: '' }),
    unsignedJwt({ role: 'anon', sub: '   ' }),
    unsignedJwt({ role: 'anon', sub: 42 }),
    'not-a-jwt',
    '',
  ];
  for (const token of tokens) {
    const calls = { n: 0 };
    const email = await resolveAuthenticatedEmail(
      userClient('member@church.org', calls),
      adminClient(['member@church.org']),
      'member@church.org',
      token,
    );
    assertEquals(email, 'member@church.org');
    assertEquals(calls.n, 0);
    assertEquals(jwtHasUserSubject(token), false);
  }
});

Deno.test('decodeJwtPayload reads base64url and does not verify the signature', () => {
  const payload = { sub: '???~', role: 'authenticated' };
  const token = unsignedJwt(payload);
  const body = token.split('.')[1];
  const standard = btoa(JSON.stringify(payload));
  assert(standard.includes('+'));
  assert(standard.includes('/'));
  assert(!body.includes('+'));
  assert(!body.includes('/'));
  assert(!body.includes('='));
  const tampered = `${token.slice(0, -1)}x`;
  assertEquals(decodeJwtPayload(tampered), payload);
  assertEquals(decodeJwtPayload('e30'), null);
  const arrayPayload = btoa('[]').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  assertEquals(decodeJwtPayload(`e30.${arrayPayload}.sig`), null);
});
