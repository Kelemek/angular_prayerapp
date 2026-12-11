import { describe, expect, it } from 'vitest';
import {
  BLOCKED_CHECK_INTERVAL_MS,
  adminCheckEmailFromSources,
  approvalSessionEmailToRecheck,
  blockedCheckEmail,
  blockedCheckIsDue,
  isAdminFromEdgePayload,
  normalizedAdminEmail,
  requireSiteLoginEnabled,
  shouldPublishAdminEligibility,
  subscriberRowIsBlocked,
} from './admin-auth-eligibility';

const publishable = {
  epoch: 2,
  currentEpoch: 2,
  ignoreSessionRestore: false,
  logoutBlocksSessionRestore: false,
  isAuthenticated: true,
  hasUser: true,
};

describe('admin-auth-eligibility', () => {
  it('prefers user email, then MFA, then the cached login email', () => {
    expect(
      adminCheckEmailFromSources({
        userEmail: ' User@Example.com ',
        mfaEmail: 'mfa@example.com',
        cachedLoginEmail: 'cached@example.com',
      })
    ).toBe('User@Example.com');
    expect(
      adminCheckEmailFromSources({
        userEmail: '   ',
        mfaEmail: ' mfa@example.com ',
        cachedLoginEmail: 'cached@example.com',
      })
    ).toBe('mfa@example.com');
    expect(
      adminCheckEmailFromSources({
        userEmail: null,
        mfaEmail: null,
        cachedLoginEmail: ' cached@example.com ',
      })
    ).toBe('cached@example.com');
    expect(adminCheckEmailFromSources({})).toBe('');
  });

  it('lowercases after trim for admin and blocked emails', () => {
    expect(normalizedAdminEmail('  A@B.COM ')).toBe('a@b.com');
    expect(blockedCheckEmail(undefined)).toBe('');
    expect(blockedCheckEmail('  A@B.COM ')).toBe('a@b.com');
  });

  it('allows the first blocked check and then waits out the interval', () => {
    expect(blockedCheckIsDue(BLOCKED_CHECK_INTERVAL_MS, 0)).toBe(true);
    expect(blockedCheckIsDue(BLOCKED_CHECK_INTERVAL_MS - 1, 0)).toBe(false);
    expect(blockedCheckIsDue(10_000 + BLOCKED_CHECK_INTERVAL_MS, 10_000)).toBe(true);
  });

  it('treats only a truthy is_blocked on the first row as blocked', () => {
    expect(subscriberRowIsBlocked(null)).toBe(false);
    expect(subscriberRowIsBlocked([])).toBe(false);
    expect(subscriberRowIsBlocked([{ is_blocked: false }])).toBe(false);
    expect(subscriberRowIsBlocked([{ is_blocked: true }])).toBe(true);
    expect(subscriberRowIsBlocked([{ is_blocked: 1 }])).toBe(true);
    expect(subscriberRowIsBlocked([null, { is_blocked: true }])).toBe(false);
  });

  it('accepts only boolean true from the admin edge payload', () => {
    expect(isAdminFromEdgePayload(null)).toBe(false);
    expect(isAdminFromEdgePayload({ is_admin: true })).toBe(true);
    expect(isAdminFromEdgePayload({ is_admin: 'true' })).toBe(false);
    expect(isAdminFromEdgePayload({ is_admin: false })).toBe(false);
  });

  it('keeps site login required when the setting is missing', () => {
    expect(requireSiteLoginEnabled(null)).toBe(true);
    expect(requireSiteLoginEnabled({})).toBe(true);
    expect(requireSiteLoginEnabled({ require_site_login: null })).toBe(true);
    expect(requireSiteLoginEnabled({ require_site_login: false })).toBe(false);
  });

  it('drops stale, logged-out, and signed-out admin publishes', () => {
    expect(shouldPublishAdminEligibility(publishable)).toBe(true);
    expect(shouldPublishAdminEligibility({ ...publishable, epoch: 1 })).toBe(false);
    expect(shouldPublishAdminEligibility({ ...publishable, ignoreSessionRestore: true })).toBe(
      false
    );
    expect(
      shouldPublishAdminEligibility({ ...publishable, logoutBlocksSessionRestore: true })
    ).toBe(false);
    expect(
      shouldPublishAdminEligibility({
        ...publishable,
        isAuthenticated: false,
        hasUser: false,
      })
    ).toBe(false);
    expect(
      shouldPublishAdminEligibility({
        ...publishable,
        isAuthenticated: false,
        hasUser: true,
      })
    ).toBe(true);
  });

  it('rechecks an approval session only when the validated flag is the string true', () => {
    expect(approvalSessionEmailToRecheck('admin@example.com', 'true')).toBe('admin@example.com');
    expect(approvalSessionEmailToRecheck('admin@example.com', 'false')).toBeNull();
    expect(approvalSessionEmailToRecheck('', 'true')).toBeNull();
    expect(approvalSessionEmailToRecheck(null, 'true')).toBeNull();
  });
});
