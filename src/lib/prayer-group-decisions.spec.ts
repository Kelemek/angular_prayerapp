import { describe, expect, it } from 'vitest';
import {
  GROUP_PRAYER_AUTHOR_ONLY_ANSWERED_MESSAGE,
  catalogHasLoadedSnapshot,
  catalogLoadErrorMessage,
  catalogOwnerEmailFromGateKey,
  isGroupPrayerAnsweredUpdateDenied,
  leavePrayerGroupSucceeded,
  shouldNotifyPrayerAnswered,
  signedOutSessionError,
} from './prayer-group-decisions';

describe('prayer group permission decisions', () => {
  it('treats RLS, raise, and authorization copy as an author-only denial', () => {
    expect(GROUP_PRAYER_AUTHOR_ONLY_ANSWERED_MESSAGE).toBe(
      'Only the author can mark the prayer answered.',
    );
    expect(isGroupPrayerAnsweredUpdateDenied(null)).toBe(false);
    expect(isGroupPrayerAnsweredUpdateDenied('42501')).toBe(false);
    expect(isGroupPrayerAnsweredUpdateDenied({ code: '42501' })).toBe(true);
    expect(isGroupPrayerAnsweredUpdateDenied({ code: 'P0001', message: 'ok' })).toBe(true);
    expect(
      isGroupPrayerAnsweredUpdateDenied({ message: 'new row violates row-level security policy' }),
    ).toBe(true);
    expect(isGroupPrayerAnsweredUpdateDenied({ message: 'Permission Denied for table' })).toBe(
      true,
    );
    expect(isGroupPrayerAnsweredUpdateDenied({ message: 'NOT AUTHORIZED to update' })).toBe(true);
    expect(isGroupPrayerAnsweredUpdateDenied({ code: 'ECONNRESET', message: 'fetch failed' })).toBe(
      false,
    );
  });

  it('notifies prayer answered only when marking a current prayer', () => {
    expect(shouldNotifyPrayerAnswered(true, 'current')).toBe(true);
    expect(shouldNotifyPrayerAnswered(true, 'answered')).toBe(false);
    expect(shouldNotifyPrayerAnswered(true, null)).toBe(false);
    expect(shouldNotifyPrayerAnswered(false, 'current')).toBe(false);
  });

  it('treats leave success as boolean true only', () => {
    expect(leavePrayerGroupSucceeded(true)).toBe(true);
    expect(leavePrayerGroupSucceeded(false)).toBe(false);
    expect(leavePrayerGroupSucceeded(1)).toBe(false);
    expect(leavePrayerGroupSucceeded('true')).toBe(false);
    expect(leavePrayerGroupSucceeded(null)).toBe(false);
  });
});

describe('prayer group catalog decisions', () => {
  it('uses an Error message and a fixed fallback for everything else', () => {
    expect(catalogLoadErrorMessage(new Error('boom'))).toBe('boom');
    expect(catalogLoadErrorMessage({ message: 'boom' })).toBe('Could not load groups');
    expect(catalogLoadErrorMessage('boom')).toBe('Could not load groups');
    expect(catalogLoadErrorMessage(null)).toBe('Could not load groups');
  });

  it('passes a session error through and fills Not signed in when it is missing', () => {
    const sessionError = { message: 'expired' };
    expect(signedOutSessionError(sessionError)).toBe(sessionError);
    expect(signedOutSessionError(null)).toEqual(new Error('Not signed in'));
    expect(signedOutSessionError(undefined)).toEqual(new Error('Not signed in'));
    expect(signedOutSessionError('')).toBe('');
  });

  it('slices the gate key at the last colon', () => {
    expect(catalogOwnerEmailFromGateKey('user@example.com')).toBe('user@example.co');
    expect(catalogOwnerEmailFromGateKey('user@example.com:1')).toBe('user@example.com');
    expect(catalogOwnerEmailFromGateKey('a:b:c')).toBe('a:b');
  });

  it('counts a finished fetch or any loaded row as a snapshot', () => {
    expect(
      catalogHasLoadedSnapshot({ dbFetchComplete: false, groupCount: 0, prayerCount: 0 }),
    ).toBe(false);
    expect(
      catalogHasLoadedSnapshot({ dbFetchComplete: true, groupCount: 0, prayerCount: 0 }),
    ).toBe(true);
    expect(
      catalogHasLoadedSnapshot({ dbFetchComplete: false, groupCount: 1, prayerCount: 0 }),
    ).toBe(true);
    expect(
      catalogHasLoadedSnapshot({ dbFetchComplete: false, groupCount: 0, prayerCount: 2 }),
    ).toBe(true);
  });
});
