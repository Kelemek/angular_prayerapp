import { describe, expect, it } from 'vitest';
import {
  TOUR_GROUP_CHIP_FIRST_ID,
  TOUR_GROUPS_ADD_CHOICE_GROUP_ID,
  TOUR_GROUPS_ADD_CHOICE_PRAYER_ID,
  TOUR_GROUPS_FIRST_CARD_ID,
  TOUR_GROUPS_WALKTHROUGH_CARD_ID,
  TOUR_GROUPS_WALKTHROUGH_CHIP_ID,
} from '../app/lib/help-tour-ids';
import {
  createdGroupPlaceholder,
  defaultNewGroupColor,
  fallbackViewerMember,
  groupChipTourAnchor,
  groupDeleteConfirmMessage,
  groupDisplayName,
  groupLeaveConfirmMessage,
  groupOverflowActions,
  groupPrayerCardTourAnchor,
  groupSettingsSnapshot,
  groupsAddChoices,
} from './home-groups-panel-view';

const family = {
  id: 'g1',
  name: 'Family',
  role: 'owner' as const,
  memberCount: 2,
  updatesRequesterOnly: true,
  answeredRequesterOnly: false,
  prayForDisabled: true,
};

const walkthrough = {
  id: 'walk',
  name: 'Help Tour Sample Group',
  role: 'owner' as const,
  memberCount: 1,
};

describe('home groups panel labels', () => {
  it('names the group in delete and leave confirms', () => {
    expect(groupDeleteConfirmMessage('Family')).toBe(
      'Delete "Family" and all of its prayers? This cannot be undone.',
    );
    expect(groupLeaveConfirmMessage('Family')).toBe(
      'Leave "Family"? You will no longer see its prayers or receive group notifications.',
    );
  });

  it('uses this group when the name is missing and keeps a blank name', () => {
    expect(groupDeleteConfirmMessage(null)).toBe(
      'Delete "this group" and all of its prayers? This cannot be undone.',
    );
    expect(groupDeleteConfirmMessage(undefined)).toContain('"this group"');
    expect(groupLeaveConfirmMessage('')).toBe(
      'Leave ""? You will no longer see its prayers or receive group notifications.',
    );
  });

  it('falls back to Group when the id is not in the list', () => {
    expect(groupDisplayName([family], 'g1')).toBe('Family');
    expect(groupDisplayName([family], 'missing')).toBe('Group');
  });
});

describe('home groups panel settings and members', () => {
  it('copies settings flags and uses false when the group is missing', () => {
    expect(groupSettingsSnapshot([family], 'g1')).toEqual({
      updatesRequesterOnly: true,
      answeredRequesterOnly: false,
      prayForDisabled: true,
    });
    expect(groupSettingsSnapshot([family], 'missing')).toEqual({
      updatesRequesterOnly: false,
      answeredRequesterOnly: false,
      prayForDisabled: false,
    });
  });

  it('builds one viewer row or none', () => {
    expect(
      fallbackViewerMember({
        viewerEmail: '  Owner@Example.com ',
        viewerName: ' Ada ',
        role: 'owner',
      }),
    ).toEqual([{ user_email: 'owner@example.com', role: 'owner', name: 'Ada' }]);
    expect(
      fallbackViewerMember({ viewerEmail: '   ', viewerName: 'Ada', role: 'member' }),
    ).toEqual([]);
    expect(
      fallbackViewerMember({ viewerEmail: 'a@b.co', viewerName: '  ', role: 'member' }),
    ).toEqual([{ user_email: 'a@b.co', role: 'member', name: null }]);
  });

  it('pins the placeholder used before the created group is in the catalog', () => {
    expect(createdGroupPlaceholder({ id: 'new', name: 'Family', color: '#DC2626' })).toEqual({
      id: 'new',
      name: 'Family',
      color: '#DC2626',
      role: 'owner',
      memberCount: 1,
      updatesRequesterOnly: false,
      answeredRequesterOnly: false,
      prayForDisabled: false,
    });
  });
});

describe('home groups panel menus', () => {
  it('hides reorder when there is only one group and hides owner actions for a member', () => {
    expect(
      groupOverflowActions({
        groupName: 'Family',
        groupCount: 1,
        role: 'owner',
        reorderHandlesVisible: false,
      }).map((item) => item.id),
    ).toEqual(['members', 'settings', 'edit', 'delete']);
    expect(
      groupOverflowActions({
        groupName: 'Family',
        groupCount: 2,
        role: 'member',
        reorderHandlesVisible: true,
      }),
    ).toEqual([
      {
        id: 'reorder',
        label: 'Done reordering',
        icon: 'grip',
        tone: 'blue',
        ariaLabel: 'Hide drag handles',
      },
      {
        id: 'members',
        label: 'Manage members',
        icon: 'users',
        tone: 'blue',
        ariaLabel: 'Manage members of Family',
      },
    ]);
  });

  it('pins the owner menu when several groups can be reordered', () => {
    expect(
      groupOverflowActions({
        groupName: 'Family',
        groupCount: 2,
        role: 'owner',
        reorderHandlesVisible: false,
      }),
    ).toEqual([
      {
        id: 'reorder',
        label: 'Reorder',
        icon: 'grip',
        tone: 'blue',
        ariaLabel: 'Show drag handles to reorder',
      },
      {
        id: 'members',
        label: 'Manage members',
        icon: 'users',
        tone: 'blue',
        ariaLabel: 'Manage members of Family',
      },
      {
        id: 'settings',
        label: 'Settings',
        icon: 'settings',
        tone: 'blue',
        ariaLabel: 'Settings for Family',
      },
      {
        id: 'edit',
        label: 'Rename group',
        icon: 'edit',
        tone: 'blue',
        ariaLabel: 'Rename Family',
      },
      {
        id: 'delete',
        label: 'Delete group',
        icon: 'trash',
        tone: 'red',
        ariaLabel: 'Delete Family',
      },
    ]);
  });

  it('disables new prayer until a group exists and changes the hint while loading', () => {
    expect(groupsAddChoices({ groupCount: 2, loading: false })).toEqual([
      {
        id: 'prayer',
        label: 'New prayer',
        description: 'Share with a group',
        tourId: TOUR_GROUPS_ADD_CHOICE_PRAYER_ID,
        disabled: false,
        hint: undefined,
      },
      {
        id: 'group',
        label: 'New group',
        description: 'Invite people to pray together',
        tourId: TOUR_GROUPS_ADD_CHOICE_GROUP_ID,
      },
    ]);
    expect(groupsAddChoices({ groupCount: 0, loading: false })[0]).toMatchObject({
      disabled: true,
      hint: 'Create a group first',
    });
    expect(groupsAddChoices({ groupCount: 0, loading: true })[0]).toMatchObject({
      disabled: true,
      hint: 'Loading groups…',
    });
  });
});

describe('home groups panel tour anchors', () => {
  it('prefers the walkthrough chip over the first-chip anchor', () => {
    expect(groupChipTourAnchor(walkthrough, true)).toBe(TOUR_GROUPS_WALKTHROUGH_CHIP_ID);
    expect(groupChipTourAnchor(walkthrough, false)).toBe(TOUR_GROUPS_WALKTHROUGH_CHIP_ID);
    expect(groupChipTourAnchor(family, true)).toBe(TOUR_GROUP_CHIP_FIRST_ID);
    expect(groupChipTourAnchor({ ...walkthrough, memberCount: 2 }, false)).toBeNull();
  });

  it('anchors the walkthrough card only for that prayer on that group', () => {
    expect(
      groupPrayerCardTourAnchor({
        prayerFor: 'Test Group Prayer',
        groups: [walkthrough, family],
        groupId: 'walk',
        isFirst: false,
      }),
    ).toBe(TOUR_GROUPS_WALKTHROUGH_CARD_ID);
    expect(
      groupPrayerCardTourAnchor({
        prayerFor: 'Test Group Prayer',
        groups: [family],
        groupId: 'g1',
        isFirst: true,
      }),
    ).toBe(TOUR_GROUPS_FIRST_CARD_ID);
    expect(
      groupPrayerCardTourAnchor({
        prayerFor: 'Someone else',
        groups: [family],
        groupId: 'missing',
        isFirst: false,
      }),
    ).toBeNull();
  });
});

describe('default new group color', () => {
  it('walks the preset list and wraps', () => {
    expect(defaultNewGroupColor(0)).toBe('#DC2626');
    expect(defaultNewGroupColor(1)).toBe('#2563EB');
    expect(defaultNewGroupColor(6)).toBe('#DC2626');
  });
});
