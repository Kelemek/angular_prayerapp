import { normalizePrayerGroupColor } from '../app/lib/prayer-group-color';
import {
  normalizeGroupEmail,
  type PrayerGroupRole,
} from '../app/lib/prayer-group-owners';

export interface PrayerGroupSettingsFlags {
  updatesRequesterOnly: boolean;
  answeredRequesterOnly: boolean;
  prayForDisabled: boolean;
}

export interface PrayerGroupSummaryCore extends PrayerGroupSettingsFlags {
  id: string;
  name: string;
  color: string;
  role: PrayerGroupRole;
}

type PrayerGroupRowSettings = {
  updates_requester_only?: boolean | null;
  answered_requester_only?: boolean | null;
  pray_for_disabled?: boolean | null;
};

export type GroupMembershipListRow = {
  user_email?: string | null;
  role?: string | null;
  prayer_groups:
    | ({ id: string; name: string; color?: string | null } & PrayerGroupRowSettings)
    | ({ id: string; name: string; color?: string | null } & PrayerGroupRowSettings)[]
    | null;
};

export interface PrayerGroupMemberListEntry {
  user_email: string;
  role: PrayerGroupRole;
  name: string | null;
}

export type ActiveGroupMemberRow = PrayerGroupMemberListEntry & { group_id: string };

export interface IndexedGroupMembers {
  membersByGroupId: Map<string, PrayerGroupMemberListEntry[]>;
  memberCountByGroupId: Map<string, number>;
}

export function prayerGroupSettingsFromRow(
  row: PrayerGroupRowSettings | null | undefined,
): PrayerGroupSettingsFlags {
  return {
    updatesRequesterOnly: row?.updates_requester_only === true,
    answeredRequesterOnly: row?.answered_requester_only === true,
    prayForDisabled: row?.pray_for_disabled === true,
  };
}

export function normalizePrayerGroupSummary<T extends PrayerGroupSettingsFlags>(group: T): T {
  const next = { ...group };
  next.updatesRequesterOnly = group.updatesRequesterOnly === true;
  next.answeredRequesterOnly = group.answeredRequesterOnly === true;
  next.prayForDisabled = group.prayForDisabled === true;
  return next;
}

export function viewerEmailFromAuthSession(
  session: { user?: { email?: string | null } | null } | null | undefined,
): string {
  const email = session?.user?.email;
  if (!email) return '';
  return normalizeGroupEmail(email);
}

export function prayerGroupSummariesForViewer(
  rows: GroupMembershipListRow[],
  viewerEmail: string,
): PrayerGroupSummaryCore[] {
  const want = normalizeGroupEmail(viewerEmail);
  const byId = new Map<string, PrayerGroupSummaryCore>();
  for (const row of rows) {
    if (normalizeGroupEmail(row.user_email ?? '') !== want) continue;
    const group = Array.isArray(row.prayer_groups) ? row.prayer_groups[0] : row.prayer_groups;
    if (!group || byId.has(group.id)) continue;
    byId.set(group.id, {
      id: group.id,
      name: group.name,
      color: normalizePrayerGroupColor(group.color),
      role: row.role === 'owner' ? 'owner' : 'member',
      ...prayerGroupSettingsFromRow(group),
    });
  }
  return [...byId.values()];
}

export function indexActiveGroupMembers(
  groupIds: readonly string[],
  rows: readonly ActiveGroupMemberRow[],
): IndexedGroupMembers {
  const membersByGroupId = new Map<string, PrayerGroupMemberListEntry[]>();
  const memberCountByGroupId = new Map<string, number>();
  for (const groupId of groupIds) {
    membersByGroupId.set(groupId, []);
    memberCountByGroupId.set(groupId, 0);
  }
  for (const row of rows) {
    const list = membersByGroupId.get(row.group_id) ?? [];
    list.push({
      user_email: row.user_email,
      role: row.role,
      name: row.name,
    });
    membersByGroupId.set(row.group_id, list);
    memberCountByGroupId.set(row.group_id, (memberCountByGroupId.get(row.group_id) ?? 0) + 1);
  }
  return { membersByGroupId, memberCountByGroupId };
}
