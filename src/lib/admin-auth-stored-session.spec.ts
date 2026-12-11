import { describe, expect, it } from 'vitest';
import {
  accessTokenFromStoredSession,
  readStoredAccessTokenFromEntries,
  supabaseAuthTokenKeysToRemove,
} from './admin-auth-stored-session';

describe('admin-auth-stored-session', () => {
  it('removes direct and chunked supabase auth keys only', () => {
    expect(
      supabaseAuthTokenKeysToRemove([
        'sb-test-auth-token',
        'sb-test-auth-token.0',
        'sb-test-auth-token.12',
        'mfa_authenticated_email',
        'sb-auth-token',
      ])
    ).toEqual(['sb-test-auth-token', 'sb-test-auth-token.0', 'sb-test-auth-token.12']);
  });

  it('reads access_token and ignores an empty string before currentSession', () => {
    expect(accessTokenFromStoredSession(null)).toBeNull();
    expect(accessTokenFromStoredSession('{"access_token":"abc"}')).toBe('abc');
    expect(
      accessTokenFromStoredSession('{"access_token":"","currentSession":{"access_token":"nested"}}')
    ).toBeNull();
    expect(accessTokenFromStoredSession('{"currentSession":{"access_token":"nested"}}')).toBe(
      'nested'
    );
  });

  it('throws on invalid JSON instead of skipping to the next key', () => {
    expect(() => accessTokenFromStoredSession('{')).toThrow();
    expect(() =>
      readStoredAccessTokenFromEntries([
        ['sb-first-auth-token', '{'],
        ['sb-second-auth-token', '{"access_token":"second"}'],
      ])
    ).toThrow();
  });

  it('prefers a direct token and does not fall through an empty direct value', () => {
    expect(
      readStoredAccessTokenFromEntries([
        ['sb-ref-auth-token', ''],
        ['sb-ref-auth-token.0', '{"access_token":"chunk"}'],
      ])
    ).toBeNull();
    expect(
      readStoredAccessTokenFromEntries([
        ['sb-ref-auth-token.0', '{"access_token":"chunk"}'],
        ['other', 'x'],
      ])
    ).toBe('chunk');
  });

  it('joins at most eight chunks and stops at the first missing part', () => {
    const raw = '{"access_token":"tok"}';
    const size = Math.ceil(raw.length / 8);
    const chunks: [string, string][] = [];
    for (let i = 0; i < 8; i += 1) {
      chunks.push([`sb-ok-auth-token.${i}`, raw.slice(i * size, (i + 1) * size)]);
    }
    chunks.push(['sb-ok-auth-token.8', 'TAIL']);
    expect(readStoredAccessTokenFromEntries(chunks)).toBe('tok');

    expect(
      readStoredAccessTokenFromEntries([
        ['sb-gap-auth-token.1', '{"access_token":"skipped"}'],
      ])
    ).toBeNull();
  });

  it('returns the first base that yields a token, in entry order', () => {
    expect(
      readStoredAccessTokenFromEntries([
        ['sb-a-auth-token', '{"access_token":""}'],
        ['sb-b-auth-token', '{"access_token":"second"}'],
      ])
    ).toBe('second');
  });
});
