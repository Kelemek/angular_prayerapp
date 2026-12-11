import { describe, expect, it } from 'vitest';
import {
  AUTH_STATE_SIGNED_OUT_CACHE_CATEGORIES,
  LOGOUT_CACHE_CATEGORIES,
  logoutUserEmail,
  planAfterAccessTokenRevoke,
} from './admin-auth-logout-plan';

describe('admin-auth-logout-plan', () => {
  it('removes the stored session only when it is still the revoked token', () => {
    expect(
      planAfterAccessTokenRevoke({
        epoch: 1,
        currentEpoch: 2,
        revokedToken: 'old',
        currentStoredToken: 'old',
      })
    ).toEqual({ removeStoredSession: true, signOut: false });

    expect(
      planAfterAccessTokenRevoke({
        epoch: 1,
        currentEpoch: 1,
        revokedToken: 'old',
        currentStoredToken: 'new',
      })
    ).toEqual({ removeStoredSession: false, signOut: false });

    expect(
      planAfterAccessTokenRevoke({
        epoch: 1,
        currentEpoch: 1,
        revokedToken: 'old',
        currentStoredToken: null,
      })
    ).toEqual({ removeStoredSession: false, signOut: true });

    expect(
      planAfterAccessTokenRevoke({
        epoch: 1,
        currentEpoch: 1,
        revokedToken: '',
        currentStoredToken: '',
      })
    ).toEqual({ removeStoredSession: false, signOut: true });
  });

  it('keeps a blank stored MFA email when the subject email is blank', () => {
    expect(logoutUserEmail('user@example.com', 'other@example.com')).toBe('user@example.com');
    expect(logoutUserEmail('', 'stored@example.com')).toBe('stored@example.com');
    expect(logoutUserEmail(undefined, '')).toBe('');
    expect(logoutUserEmail(null, null)).toBeNull();
  });

  it('does not give the auth-state sign-out the extra logout caches', () => {
    expect(AUTH_STATE_SIGNED_OUT_CACHE_CATEGORIES).not.toContain('planningCenterListData');
    expect(LOGOUT_CACHE_CATEGORIES).toContain('planningCenterListData');
    expect(LOGOUT_CACHE_CATEGORIES).toContain('memberPrayerUpdates');
  });
});
