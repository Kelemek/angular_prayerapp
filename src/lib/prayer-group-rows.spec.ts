import { describe, expect, it } from 'vitest';
import {
  indexActiveGroupMembers,
  normalizePrayerGroupSummary,
  prayerGroupSettingsFromRow,
  prayerGroupSummariesForViewer,
  viewerEmailFromAuthSession,
} from './prayer-group-rows';

describe('prayer group row mapping', () => {
  it('turns settings columns on only for boolean true', () => {
    expect(prayerGroupSettingsFromRow(null)).toEqual({
      updatesRequesterOnly: false,
      answeredRequesterOnly: false,
      prayForDisabled: false,
    });
    expect(
      prayerGroupSettingsFromRow({
        updates_requester_only: true,
        answered_requester_only: false,
        pray_for_disabled: true,
      }),
    ).toEqual({
      updatesRequesterOnly: true,
      answeredRequesterOnly: false,
      prayForDisabled: true,
    });
    expect(
      prayerGroupSettingsFromRow({
        updates_requester_only: 1 as unknown as boolean,
      }),
    ).toEqual({
      updatesRequesterOnly: false,
      answeredRequesterOnly: false,
      prayForDisabled: false,
    });
  });

  it('copies a summary and forces the three flags through boolean true', () => {
    const group = {
      id: 'g1',
      name: 'Family',
      updatesRequesterOnly: 1 as unknown as boolean,
      answeredRequesterOnly: true,
      prayForDisabled: false,
    };
    expect(normalizePrayerGroupSummary(group)).toEqual({
      id: 'g1',
      name: 'Family',
      updatesRequesterOnly: false,
      answeredRequesterOnly: true,
      prayForDisabled: false,
    });
    expect(group.updatesRequesterOnly).toBe(1);
  });

  it('reads a signed-in email and treats a blank session as signed out', () => {
    expect(viewerEmailFromAuthSession(null)).toBe('');
    expect(viewerEmailFromAuthSession({ user: null })).toBe('');
    expect(viewerEmailFromAuthSession({ user: { email: '  ' } })).toBe('');
    expect(viewerEmailFromAuthSession({ user: { email: ' Mark@Example.com ' } })).toBe(
      'mark@example.com',
    );
  });
});

describe('prayerGroupSummariesForViewer', () => {
  const family = {
    id: 'g1',
    name: 'Family',
    color: '#dc2626',
    updates_requester_only: true,
    answered_requester_only: null,
    pray_for_disabled: false,
  };

  it('keeps the viewer row, the first duplicate, and the embedded group', () => {
    expect(
      prayerGroupSummariesForViewer(
        [
          { user_email: 'other@example.com', role: 'owner', prayer_groups: family },
          { user_email: ' Owner@Example.com ', role: 'owner', prayer_groups: [family, family] },
          {
            user_email: 'owner@example.com',
            role: 'member',
            prayer_groups: { ...family, name: 'Later' },
          },
          { user_email: 'owner@example.com', role: 'owner', prayer_groups: null },
          { user_email: 'owner@example.com', role: 'admin', prayer_groups: [] },
          {
            user_email: 'owner@example.com',
            role: 'moderator',
            prayer_groups: { id: 'g2', name: 'Work', color: null },
          },
        ],
        'owner@example.com',
      ),
    ).toEqual([
      {
        id: 'g1',
        name: 'Family',
        color: '#DC2626',
        role: 'owner',
        updatesRequesterOnly: true,
        answeredRequesterOnly: false,
        prayForDisabled: false,
      },
      {
        id: 'g2',
        name: 'Work',
        color: '#2563EB',
        role: 'member',
        updatesRequesterOnly: false,
        answeredRequesterOnly: false,
        prayForDisabled: false,
      },
    ]);
  });
});

describe('indexActiveGroupMembers', () => {
  it('seeds every requested group and appends rows in read order', () => {
    const indexed = indexActiveGroupMembers(
      ['g1', 'g1', 'g2'],
      [
        { group_id: 'g1', user_email: 'a@b.co', role: 'owner', name: 'Ada' },
        { group_id: 'g2', user_email: 'c@d.co', role: 'member', name: null },
        { group_id: 'g1', user_email: 'e@f.co', role: 'member', name: '' },
        { group_id: 'g9', user_email: 'z@z.co', role: 'member', name: 'Zoe' },
      ],
    );

    expect(indexed.memberCountByGroupId).toEqual(
      new Map([
        ['g1', 2],
        ['g2', 1],
        ['g9', 1],
      ]),
    );
    expect(indexed.membersByGroupId.get('g1')).toEqual([
      { user_email: 'a@b.co', role: 'owner', name: 'Ada' },
      { user_email: 'e@f.co', role: 'member', name: '' },
    ]);
    expect(indexed.membersByGroupId.get('g2')).toEqual([
      { user_email: 'c@d.co', role: 'member', name: null },
    ]);
    expect(indexed.membersByGroupId.get('g9')).toEqual([
      { user_email: 'z@z.co', role: 'member', name: 'Zoe' },
    ]);
  });
});
