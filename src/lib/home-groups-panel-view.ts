import { isGroupsWalkthroughGroup } from '../app/lib/groups-walkthrough-cleanup';
import {
  GROUPS_WALKTHROUGH_PRAYER_FOR,
  TOUR_GROUP_CHIP_FIRST_ID,
  TOUR_GROUPS_ADD_CHOICE_GROUP_ID,
  TOUR_GROUPS_ADD_CHOICE_PRAYER_ID,
  TOUR_GROUPS_FIRST_CARD_ID,
  TOUR_GROUPS_WALKTHROUGH_CARD_ID,
  TOUR_GROUPS_WALKTHROUGH_CHIP_ID,
} from '../app/lib/help-tour-ids';
import type { PrayerGroupRole } from '../app/lib/prayer-group-owners';
import { PERSONAL_CATEGORY_COLOR_PRESETS } from '../utils/personalCategoryColor';

export interface GroupSettingsFlags {
  updatesRequesterOnly: boolean;
  answeredRequesterOnly: boolean;
  prayForDisabled: boolean;
}

export interface GroupOverflowAction {
  id: GroupOverflowActionId;
  label: string;
  icon: 'grip' | 'users' | 'settings' | 'edit' | 'trash';
  tone: 'blue' | 'red';
  ariaLabel: string;
}

export type GroupOverflowActionId = 'reorder' | 'members' | 'settings' | 'edit' | 'delete';

export interface GroupsAddChoiceView {
  id: 'prayer' | 'group';
  label: string;
  description: string;
  tourId: string;
  disabled?: boolean;
  hint?: string;
}

export interface CreatedGroupPlaceholder extends GroupSettingsFlags {
  id: string;
  name: string;
  color: string;
  role: 'owner';
  memberCount: 1;
}

interface NamedGroup {
  id: string;
  name: string;
}

interface TourGroup {
  id: string;
  name: string;
  role: PrayerGroupRole;
  memberCount: number;
}

export function groupDeleteConfirmMessage(name: string | null | undefined): string {
  const label = name ?? 'this group';
  return `Delete "${label}" and all of its prayers? This cannot be undone.`;
}

export function groupLeaveConfirmMessage(name: string | null | undefined): string {
  const label = name ?? 'this group';
  return `Leave "${label}"? You will no longer see its prayers or receive group notifications.`;
}

export function groupDisplayName(groups: readonly NamedGroup[], groupId: string): string {
  return groups.find((group) => group.id === groupId)?.name ?? 'Group';
}

export function groupSettingsSnapshot(
  groups: readonly (NamedGroup & GroupSettingsFlags)[],
  groupId: string,
): GroupSettingsFlags {
  const group = groups.find((row) => row.id === groupId);
  if (!group) {
    return {
      updatesRequesterOnly: false,
      answeredRequesterOnly: false,
      prayForDisabled: false,
    };
  }
  return {
    updatesRequesterOnly: group.updatesRequesterOnly,
    answeredRequesterOnly: group.answeredRequesterOnly,
    prayForDisabled: group.prayForDisabled,
  };
}

export function groupOverflowActions(input: {
  groupName: string;
  groupCount: number;
  role: PrayerGroupRole;
  reorderHandlesVisible: boolean;
}): GroupOverflowAction[] {
  const items: GroupOverflowAction[] = [];
  if (input.groupCount > 1) {
    items.push({
      id: 'reorder',
      label: input.reorderHandlesVisible ? 'Done reordering' : 'Reorder',
      icon: 'grip',
      tone: 'blue',
      ariaLabel: input.reorderHandlesVisible
        ? 'Hide drag handles'
        : 'Show drag handles to reorder',
    });
  }
  items.push({
    id: 'members',
    label: 'Manage members',
    icon: 'users',
    tone: 'blue',
    ariaLabel: `Manage members of ${input.groupName}`,
  });
  if (input.role !== 'owner') return items;
  return [
    ...items,
    {
      id: 'settings',
      label: 'Settings',
      icon: 'settings',
      tone: 'blue',
      ariaLabel: `Settings for ${input.groupName}`,
    },
    {
      id: 'edit',
      label: 'Rename group',
      icon: 'edit',
      tone: 'blue',
      ariaLabel: `Rename ${input.groupName}`,
    },
    {
      id: 'delete',
      label: 'Delete group',
      icon: 'trash',
      tone: 'red',
      ariaLabel: `Delete ${input.groupName}`,
    },
  ];
}

export function groupsAddChoices(input: {
  groupCount: number;
  loading: boolean;
}): readonly GroupsAddChoiceView[] {
  const noGroups = input.groupCount === 0;
  return [
    {
      id: 'prayer',
      label: 'New prayer',
      description: 'Share with a group',
      tourId: TOUR_GROUPS_ADD_CHOICE_PRAYER_ID,
      disabled: noGroups,
      hint: noGroups ? (input.loading ? 'Loading groups…' : 'Create a group first') : undefined,
    },
    {
      id: 'group',
      label: 'New group',
      description: 'Invite people to pray together',
      tourId: TOUR_GROUPS_ADD_CHOICE_GROUP_ID,
    },
  ];
}

export function groupChipTourAnchor(group: TourGroup, isFirst: boolean): string | null {
  if (isGroupsWalkthroughGroup(group)) {
    return TOUR_GROUPS_WALKTHROUGH_CHIP_ID;
  }
  if (isFirst) {
    return TOUR_GROUP_CHIP_FIRST_ID;
  }
  return null;
}

export function groupPrayerCardTourAnchor(input: {
  prayerFor: string;
  groups: readonly TourGroup[];
  groupId: string;
  isFirst: boolean;
}): string | null {
  const group = input.groups.find((item) => item.id === input.groupId);
  if (
    input.prayerFor === GROUPS_WALKTHROUGH_PRAYER_FOR &&
    group &&
    isGroupsWalkthroughGroup(group)
  ) {
    return TOUR_GROUPS_WALKTHROUGH_CARD_ID;
  }
  if (input.isFirst) {
    return TOUR_GROUPS_FIRST_CARD_ID;
  }
  return null;
}

export function fallbackViewerMember(input: {
  viewerEmail: string;
  viewerName: string;
  role: PrayerGroupRole;
}): { user_email: string; role: PrayerGroupRole; name: string | null }[] {
  const email = input.viewerEmail.trim().toLowerCase();
  if (!email) return [];
  return [
    {
      user_email: email,
      role: input.role,
      name: input.viewerName.trim() || null,
    },
  ];
}

export function defaultNewGroupColor(existingGroupCount: number): string {
  return PERSONAL_CATEGORY_COLOR_PRESETS[
    existingGroupCount % PERSONAL_CATEGORY_COLOR_PRESETS.length
  ];
}

export function createdGroupPlaceholder(input: {
  id: string;
  name: string;
  color: string;
}): CreatedGroupPlaceholder {
  return {
    id: input.id,
    name: input.name,
    color: input.color,
    role: 'owner',
    memberCount: 1,
    updatesRequesterOnly: false,
    answeredRequesterOnly: false,
    prayForDisabled: false,
  };
}
