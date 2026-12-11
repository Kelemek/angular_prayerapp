import { describe, expect, it, vi } from 'vitest';
import {
  confirmPersonalAnsweredPlan,
  confirmPersonalUnansweredPlan,
  nextPersonalAnsweredCategory,
  personalAnsweredClickPlan,
  personalAnsweredUpdateBlocked,
  prayerCardActsAsPersonal,
  prayerCardPrayForUsesPersonalRow,
  prayerCardUpdateDeleteAction,
  promoteGroupPrayerUpdateDelete,
} from './prayer-card-decisions';

describe('prayer card personal and group path decisions', () => {
  it('treats a group name as the personal update path and keeps pray-for on the personal row only without one', () => {
    expect(prayerCardActsAsPersonal(false, null)).toBe(false);
    expect(prayerCardActsAsPersonal(false, '')).toBe(false);
    expect(prayerCardActsAsPersonal(true, null)).toBe(true);
    expect(prayerCardActsAsPersonal(false, 'Family')).toBe(true);
    expect(prayerCardActsAsPersonal(false, ' ')).toBe(true);

    expect(prayerCardPrayForUsesPersonalRow(true, null)).toBe(true);
    expect(prayerCardPrayForUsesPersonalRow(true, '')).toBe(true);
    expect(prayerCardPrayForUsesPersonalRow(true, 'Family')).toBe(false);
    expect(prayerCardPrayForUsesPersonalRow(true, ' ')).toBe(false);
    expect(prayerCardPrayForUsesPersonalRow(false, null)).toBe(false);
  });

  it('promotes a group update deletion request to confirm for an admin or owner', () => {
    expect(promoteGroupPrayerUpdateDelete('Family', true, false, 'request')).toBe('confirm');
    expect(promoteGroupPrayerUpdateDelete('Family', false, true, 'request')).toBe('confirm');
    expect(promoteGroupPrayerUpdateDelete(' ', false, true, 'request')).toBe('confirm');
    expect(promoteGroupPrayerUpdateDelete('Family', false, false, 'request')).toBe('request');
    expect(promoteGroupPrayerUpdateDelete('Family', true, true, 'none')).toBe('none');
    expect(promoteGroupPrayerUpdateDelete('Family', true, true, 'confirm')).toBe('confirm');
    expect(promoteGroupPrayerUpdateDelete(null, true, true, 'request')).toBe('request');
    expect(promoteGroupPrayerUpdateDelete('', true, true, 'request')).toBe('request');
  });

  it('resolves update delete from member authorship, the personal path, then the group override', () => {
    expect(
      prayerCardUpdateDeleteAction({
        isMember: false,
        isAdmin: false,
        isPersonal: false,
        groupName: null,
        allowGroupOwnerDelete: false,
        currentUserEmail: 'viewer@example.com',
        authorEmail: 'author@example.com',
      }),
    ).toBe('request');

    expect(
      prayerCardUpdateDeleteAction({
        isMember: false,
        isAdmin: true,
        isPersonal: false,
        groupName: null,
        allowGroupOwnerDelete: false,
        currentUserEmail: 'admin@example.com',
        authorEmail: 'author@example.com',
      }),
    ).toBe('confirm');

    expect(
      prayerCardUpdateDeleteAction({
        isMember: false,
        isAdmin: false,
        isPersonal: false,
        groupName: 'Family',
        allowGroupOwnerDelete: false,
        currentUserEmail: 'viewer@example.com',
        authorEmail: 'author@example.com',
      }),
    ).toBe('confirm');

    expect(
      prayerCardUpdateDeleteAction({
        isMember: true,
        isAdmin: false,
        isPersonal: false,
        groupName: 'Family',
        allowGroupOwnerDelete: true,
        currentUserEmail: 'owner@example.com',
        authorEmail: 'author@example.com',
      }),
    ).toBe('none');

    expect(
      prayerCardUpdateDeleteAction({
        isMember: true,
        isAdmin: false,
        isPersonal: false,
        groupName: null,
        allowGroupOwnerDelete: false,
        currentUserEmail: ' Author@Example.com ',
        authorEmail: 'author@example.com',
      }),
    ).toBe('confirm');

    expect(
      prayerCardUpdateDeleteAction({
        isMember: true,
        isAdmin: false,
        isPersonal: false,
        groupName: null,
        allowGroupOwnerDelete: false,
        currentUserEmail: '',
        authorEmail: undefined,
      }),
    ).toBe('none');
  });

});

describe('prayer card answered decisions', () => {
  it('blocks a personal category write while another write is in flight or the card is not personal', () => {
    expect(personalAnsweredUpdateBlocked(false, false)).toBe(true);
    expect(personalAnsweredUpdateBlocked(true, true)).toBe(true);
    expect(personalAnsweredUpdateBlocked(true, false)).toBe(false);
  });

  it('marks any category other than Answered and clears that exact category', () => {
    expect(nextPersonalAnsweredCategory('Health')).toBe('Answered');
    expect(nextPersonalAnsweredCategory(null)).toBe('Answered');
    expect(nextPersonalAnsweredCategory(undefined)).toBe('Answered');
    expect(nextPersonalAnsweredCategory('answered')).toBe('Answered');
    expect(nextPersonalAnsweredCategory('Answered')).toBeNull();
  });

  it('opens the group modal from status and the personal modal from category', () => {
    const readStatus = vi.fn(() => 'answered');
    const readCategory = vi.fn(() => 'Health');
    expect(
      personalAnsweredClickPlan({
        groupName: 'Family',
        isPersonal: false,
        isToggling: true,
        readStatus,
        readCategory,
      }),
    ).toEqual({ kind: 'open', mode: 'unmark' });
    expect(readStatus).toHaveBeenCalledOnce();
    expect(readCategory).not.toHaveBeenCalled();

    expect(
      personalAnsweredClickPlan({
        groupName: 'Family',
        isPersonal: true,
        isToggling: false,
        readStatus: () => 'current',
        readCategory,
      }),
    ).toEqual({ kind: 'open', mode: 'mark' });
    expect(
      personalAnsweredClickPlan({
        groupName: ' ',
        isPersonal: true,
        isToggling: false,
        readStatus: () => 'Answered',
        readCategory,
      }),
    ).toEqual({ kind: 'open', mode: 'mark' });
    expect(readCategory).not.toHaveBeenCalled();

    expect(
      personalAnsweredClickPlan({
        groupName: null,
        isPersonal: false,
        isToggling: false,
        readStatus,
        readCategory,
      }),
    ).toEqual({ kind: 'ignore' });
    expect(
      personalAnsweredClickPlan({
        groupName: '',
        isPersonal: true,
        isToggling: true,
        readStatus,
        readCategory,
      }),
    ).toEqual({ kind: 'ignore' });

    expect(
      personalAnsweredClickPlan({
        groupName: null,
        isPersonal: true,
        isToggling: false,
        readStatus,
        readCategory: () => 'Answered',
      }),
    ).toEqual({ kind: 'open', mode: 'unmark' });
    expect(
      personalAnsweredClickPlan({
        groupName: null,
        isPersonal: true,
        isToggling: false,
        readStatus,
        readCategory: () => 'answered',
      }),
    ).toEqual({ kind: 'open', mode: 'mark' });
  });

  it('confirms group answered state from the group name and personal category otherwise', () => {
    expect(confirmPersonalAnsweredPlan('Family')).toEqual({ kind: 'group', answered: true });
    expect(confirmPersonalAnsweredPlan(' ')).toEqual({ kind: 'group', answered: true });
    expect(confirmPersonalAnsweredPlan(null)).toEqual({
      kind: 'personal',
      category: 'Answered',
    });
    expect(confirmPersonalAnsweredPlan('')).toEqual({
      kind: 'personal',
      category: 'Answered',
    });

    expect(confirmPersonalUnansweredPlan('Family', 'Health')).toEqual({
      kind: 'group',
      answered: false,
    });
    expect(confirmPersonalUnansweredPlan(null, 'Health')).toEqual({
      kind: 'personal',
      category: 'Health',
    });
    expect(confirmPersonalUnansweredPlan('', null)).toEqual({
      kind: 'personal',
      category: null,
    });
  });
});
