import { describe, expect, it, vi } from 'vitest';
import type { PrayerCardPermissionContext } from '../app/lib/prayer-card-permissions';
import type { PrayerRequest } from '../app/lib/prayer-types';
import {
  canEditGroupPrayer,
  canMarkGroupPrayerAnswered,
  prayerCardPermissionContext,
  prayerCardReminderEmail,
  prayerCardViewStateInput,
  showMarkAsAnsweredOnUpdate,
  showPrayForOnCard,
  showPrayedForBadgeOnCard,
  showPrayingCountOnCard,
} from './prayer-card-view';

function permission(
  overrides: Partial<PrayerCardPermissionContext> = {},
): PrayerCardPermissionContext {
  return {
    prayerId: 'p1',
    prayerEmail: 'author@example.com',
    isAdmin: false,
    isPersonal: false,
    deletionsAllowed: 'everyone',
    updatesAllowed: 'everyone',
    currentUserEmail: 'author@example.com',
    allowGroupOwnerDelete: false,
    isGroupPrayer: true,
    groupUpdatesRequesterOnly: false,
    groupAnsweredRequesterOnly: false,
    groupPrayForDisabled: false,
    ...overrides,
  };
}

const card = {
  prayer: { id: 'p1', email: 'Author@Example.com' },
  isAdmin: false,
  isPersonal: true,
  deletionsAllowed: 'original-requestor' as const,
  updatesAllowed: 'admin-only' as const,
  allowGroupOwnerDelete: true,
  groupName: 'Family',
  groupUpdatesRequesterOnly: true,
  groupAnsweredRequesterOnly: false,
  groupPrayForDisabled: true,
};

describe('prayer card view flags', () => {
  it('copies card inputs into the permission context and sets the group flag from the name', () => {
    expect(prayerCardPermissionContext(card, 'viewer@example.com')).toEqual({
      prayerId: 'p1',
      prayerEmail: 'Author@Example.com',
      isAdmin: false,
      isPersonal: true,
      deletionsAllowed: 'original-requestor',
      updatesAllowed: 'admin-only',
      currentUserEmail: 'viewer@example.com',
      allowGroupOwnerDelete: true,
      isGroupPrayer: true,
      groupUpdatesRequesterOnly: true,
      groupAnsweredRequesterOnly: false,
      groupPrayForDisabled: true,
    });
    expect(prayerCardPermissionContext({ ...card, groupName: '' }, 'v').isGroupPrayer).toBe(
      false,
    );
    expect(prayerCardPermissionContext({ ...card, groupName: null }, 'v').isGroupPrayer).toBe(
      false,
    );
    expect(prayerCardPermissionContext({ ...card, groupName: ' ' }, 'v').isGroupPrayer).toBe(
      true,
    );
  });

  it('passes reminder and session emails through without trimming and keeps the prayer object', () => {
    const prayer: PrayerRequest = {
      id: 'p1',
      email: 'Author@Example.com',
      title: 't',
      description: 'd',
      status: 'current',
      requester: 'A',
      prayer_for: 'B',
      date_requested: '2026-01-01',
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
      updates: [],
    };
    const input = prayerCardViewStateInput(
      { ...card, prayer, variant: 'presentation', activeFilter: 'answered' },
      '  user@example.com  ',
      'session@example.com',
    );
    expect(input.prayer).toBe(prayer);
    expect(input.variant).toBe('presentation');
    expect(input.activeFilter).toBe('answered');
    expect(input.reminderSessionEmail).toBe('  user@example.com  ');
    expect(input.currentUserEmail).toBe('session@example.com');
    expect(input.isGroupPrayer).toBe(true);
    expect(input.deletionsAllowed).toBe('original-requestor');
    expect(input.groupPrayForDisabled).toBe(true);
    expect(
      prayerCardViewStateInput(
        { ...card, prayer, variant: 'home', activeFilter: 'total', groupName: '' },
        '',
        '',
      ).isGroupPrayer,
    ).toBe(false);
  });

  it('trims the reminder email and turns a missing email into an empty string', () => {
    expect(prayerCardReminderEmail('  user@example.com  ')).toBe('user@example.com');
    expect(prayerCardReminderEmail('user@example.com')).toBe('user@example.com');
    expect(prayerCardReminderEmail('   ')).toBe('');
    expect(prayerCardReminderEmail('')).toBe('');
    expect(prayerCardReminderEmail(null)).toBe('');
    expect(prayerCardReminderEmail(undefined)).toBe('');
  });

  it('edits a group prayer only for the requester and skips the session read otherwise', () => {
    const readSessionEmail = vi.fn(() => 'Author@Example.com');
    expect(canEditGroupPrayer(null, readSessionEmail, 'author@example.com')).toBe(false);
    expect(canEditGroupPrayer('', readSessionEmail, 'author@example.com')).toBe(false);
    expect(readSessionEmail).not.toHaveBeenCalled();

    expect(canEditGroupPrayer('Family', readSessionEmail, 'author@example.com')).toBe(true);
    expect(canEditGroupPrayer(' ', readSessionEmail, 'other@example.com')).toBe(false);
    expect(canEditGroupPrayer('Family', () => '', '')).toBe(true);
    expect(canEditGroupPrayer('Family', () => '', null)).toBe(true);
    expect(canEditGroupPrayer('Family', () => ' ', '')).toBe(false);
  });

  it('marks a group prayer answered from the permission context and skips that read otherwise', () => {
    const readPermission = vi.fn(() => permission());
    expect(canMarkGroupPrayerAnswered(null, readPermission)).toBe(false);
    expect(canMarkGroupPrayerAnswered('', readPermission)).toBe(false);
    expect(readPermission).not.toHaveBeenCalled();

    expect(canMarkGroupPrayerAnswered('Family', readPermission)).toBe(true);
    expect(
      canMarkGroupPrayerAnswered('Family', () =>
        permission({
          groupAnsweredRequesterOnly: true,
          currentUserEmail: 'other@example.com',
        }),
      ),
    ).toBe(false);
    expect(
      canMarkGroupPrayerAnswered('Family', () => permission({ isGroupPrayer: false })),
    ).toBe(false);
  });

  it('shows mark-as-answered on every non-group card and follows the group permission otherwise', () => {
    const readCanMark = vi.fn(() => false);
    expect(showMarkAsAnsweredOnUpdate(null, readCanMark)).toBe(true);
    expect(showMarkAsAnsweredOnUpdate('', readCanMark)).toBe(true);
    expect(readCanMark).not.toHaveBeenCalled();

    expect(showMarkAsAnsweredOnUpdate('Family', () => false)).toBe(false);
    expect(showMarkAsAnsweredOnUpdate('Family', () => true)).toBe(true);
    expect(showMarkAsAnsweredOnUpdate(' ', () => true)).toBe(true);
  });

  it('shows pray-for, the count, and the badge only from the action row and the group switch', () => {
    expect(showPrayForOnCard(true, true, false)).toBe(true);
    expect(showPrayForOnCard(true, true, true)).toBe(false);
    expect(showPrayForOnCard(true, false, false)).toBe(false);
    expect(showPrayForOnCard(false, true, false)).toBe(false);

    expect(showPrayingCountOnCard(true, true)).toBe(true);
    expect(showPrayingCountOnCard(true, false)).toBe(false);
    expect(showPrayingCountOnCard(false, true)).toBe(false);

    expect(showPrayedForBadgeOnCard(true, false)).toBe(true);
    expect(showPrayedForBadgeOnCard(true, true)).toBe(false);
    expect(showPrayedForBadgeOnCard(false, false)).toBe(false);
  });
});
