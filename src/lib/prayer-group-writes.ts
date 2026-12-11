import { normalizePrayerGroupColor } from '../app/lib/prayer-group-color';
import type { PrayerGroupSettingsFlags } from './prayer-group-rows';

export function createPrayerGroupRpcArgs(
  name: string,
  color?: string,
): { p_name: string; p_color: string } {
  return {
    p_name: name,
    p_color: normalizePrayerGroupColor(color),
  };
}

export function updatePrayerGroupColorRpcArgs(
  groupId: string,
  color: string,
): { p_group_id: string; p_color: string } {
  return {
    p_group_id: groupId,
    p_color: normalizePrayerGroupColor(color),
  };
}

export function updatePrayerGroupSettingsRpcArgs(
  groupId: string,
  settings: PrayerGroupSettingsFlags,
): {
  p_group_id: string;
  p_updates_requester_only: boolean;
  p_answered_requester_only: boolean;
  p_pray_for_disabled: boolean;
} {
  return {
    p_group_id: groupId,
    p_updates_requester_only: settings.updatesRequesterOnly,
    p_answered_requester_only: settings.answeredRequesterOnly,
    p_pray_for_disabled: settings.prayForDisabled,
  };
}

export function renamePrayerGroupRpcArgs(
  groupId: string,
  name: string,
  color?: string,
): { p_group_id: string; p_name: string; p_color?: string } {
  const payload: { p_group_id: string; p_name: string; p_color?: string } = {
    p_group_id: groupId,
    p_name: name,
  };
  if (color !== undefined) {
    payload.p_color = normalizePrayerGroupColor(color);
  }
  return payload;
}

export function groupPrayerInsertRow(input: {
  groupId: string;
  title: string;
  prayerFor: string;
  description: string;
  requester: string;
  email: string;
}): {
  group_id: string;
  title: string;
  prayer_for: string;
  description: string;
  requester: string;
  email: string;
} {
  return {
    group_id: input.groupId,
    title: input.title,
    prayer_for: input.prayerFor,
    description: input.description,
    requester: input.requester,
    email: input.email,
  };
}

export function groupPrayerEditFields(
  prayerFor: string,
  description: string,
): { prayer_for: string; title: string; description: string } {
  return {
    prayer_for: prayerFor,
    title: `Prayer for ${prayerFor}`,
    description,
  };
}

export function groupPrayerUpdateInsertRow(input: {
  prayerId: string;
  content: string;
  author: string;
  authorEmail: string;
  markAsAnswered: boolean;
}): {
  group_prayer_id: string;
  content: string;
  author: string;
  author_email: string;
  mark_as_answered: boolean;
} {
  return {
    group_prayer_id: input.prayerId,
    content: input.content,
    author: input.author,
    author_email: input.authorEmail,
    mark_as_answered: input.markAsAnswered,
  };
}

export function memberProfileFullName(
  firstName: string,
  lastName: string,
): { ok: true; fullName: string } | { ok: false; message: string } {
  const first = firstName.trim();
  const last = lastName.trim();
  if (!first || !last) {
    return { ok: false, message: 'Please enter your first and last name' };
  }
  return { ok: true, fullName: `${first} ${last}` };
}

export function inviteGroupNotifyBody(
  groupId: string,
  email: string,
): { kind: 'invite'; groupId: string; email: string } {
  return { kind: 'invite', groupId, email };
}

export function prayerAddedNotifyBody(
  groupId: string,
  prayerId: string,
): { kind: 'prayer_added'; groupId: string; prayerId: string } {
  return { kind: 'prayer_added', groupId, prayerId };
}

export function prayerUpdateNotifyBody(
  prayerId: string,
  updateId: string,
): { kind: 'prayer_update'; prayerId: string; updateId: string } {
  return { kind: 'prayer_update', prayerId, updateId };
}

export function prayerAnsweredNotifyBody(
  prayerId: string,
  updateId?: string,
): { kind: 'prayer_answered'; prayerId: string; updateId?: string } {
  return { kind: 'prayer_answered', prayerId, updateId };
}
