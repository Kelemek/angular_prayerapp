import { describe, expect, it } from 'vitest';
import {
  createPrayerGroupRpcArgs,
  groupPrayerEditFields,
  groupPrayerInsertRow,
  groupPrayerUpdateInsertRow,
  inviteGroupNotifyBody,
  memberProfileFullName,
  prayerAddedNotifyBody,
  prayerAnsweredNotifyBody,
  prayerUpdateNotifyBody,
  renamePrayerGroupRpcArgs,
  updatePrayerGroupColorRpcArgs,
  updatePrayerGroupSettingsRpcArgs,
} from './prayer-group-writes';

describe('prayer group write payloads', () => {
  it('normalizes create and color args and leaves the name untrimmed', () => {
    expect(createPrayerGroupRpcArgs('  Family  ', '#dc2626')).toEqual({
      p_name: '  Family  ',
      p_color: '#DC2626',
    });
    expect(createPrayerGroupRpcArgs('Family')).toEqual({
      p_name: 'Family',
      p_color: '#2563EB',
    });
    expect(createPrayerGroupRpcArgs('Family', '059669')).toEqual({
      p_name: 'Family',
      p_color: '#059669',
    });
    expect(updatePrayerGroupColorRpcArgs('g1', 'nope')).toEqual({
      p_group_id: 'g1',
      p_color: '#2563EB',
    });
  });

  it('omits p_color on rename unless a color was passed', () => {
    expect(renamePrayerGroupRpcArgs('g1', 'Work')).toEqual({
      p_group_id: 'g1',
      p_name: 'Work',
    });
    expect(renamePrayerGroupRpcArgs('g1', 'Work')).not.toHaveProperty('p_color');
    expect(renamePrayerGroupRpcArgs('g1', 'Work', 'nope')).toEqual({
      p_group_id: 'g1',
      p_name: 'Work',
      p_color: '#2563EB',
    });
  });

  it('maps settings flags onto the rpc argument names', () => {
    expect(
      updatePrayerGroupSettingsRpcArgs('g1', {
        updatesRequesterOnly: true,
        answeredRequesterOnly: false,
        prayForDisabled: true,
      }),
    ).toEqual({
      p_group_id: 'g1',
      p_updates_requester_only: true,
      p_answered_requester_only: false,
      p_pray_for_disabled: true,
    });
  });

  it('shapes prayer insert, edit, and update rows', () => {
    expect(
      groupPrayerInsertRow({
        groupId: 'g1',
        title: 'T',
        prayerFor: 'Jane',
        description: 'd',
        requester: 'Bob',
        email: 'bob@test.com',
      }),
    ).toEqual({
      group_id: 'g1',
      title: 'T',
      prayer_for: 'Jane',
      description: 'd',
      requester: 'Bob',
      email: 'bob@test.com',
    });
    expect(groupPrayerEditFields(' Jane ', 'd')).toEqual({
      prayer_for: ' Jane ',
      title: 'Prayer for  Jane ',
      description: 'd',
    });
    expect(
      groupPrayerUpdateInsertRow({
        prayerId: 'p1',
        content: 'c',
        author: 'a',
        authorEmail: 'a@test.com',
        markAsAnswered: true,
      }),
    ).toEqual({
      group_prayer_id: 'p1',
      content: 'c',
      author: 'a',
      author_email: 'a@test.com',
      mark_as_answered: true,
    });
  });

  it('trims a profile name and rejects a blank half', () => {
    expect(memberProfileFullName(' Ada ', ' Lovelace ')).toEqual({
      ok: true,
      fullName: 'Ada Lovelace',
    });
    expect(memberProfileFullName('A  B', 'C')).toEqual({ ok: true, fullName: 'A  B C' });
    expect(memberProfileFullName('  ', 'Lovelace')).toEqual({
      ok: false,
      message: 'Please enter your first and last name',
    });
    expect(memberProfileFullName('Ada', '   ')).toEqual({
      ok: false,
      message: 'Please enter your first and last name',
    });
  });

  it('builds notify bodies, including an unanswered update id', () => {
    expect(inviteGroupNotifyBody('g1', 'new@example.com')).toEqual({
      kind: 'invite',
      groupId: 'g1',
      email: 'new@example.com',
    });
    expect(prayerAddedNotifyBody('g1', 'p1')).toEqual({
      kind: 'prayer_added',
      groupId: 'g1',
      prayerId: 'p1',
    });
    expect(prayerUpdateNotifyBody('p1', 'u1')).toEqual({
      kind: 'prayer_update',
      prayerId: 'p1',
      updateId: 'u1',
    });
    expect(prayerAnsweredNotifyBody('p1', 'u9')).toEqual({
      kind: 'prayer_answered',
      prayerId: 'p1',
      updateId: 'u9',
    });
    expect(prayerAnsweredNotifyBody('p1')).toEqual({
      kind: 'prayer_answered',
      prayerId: 'p1',
      updateId: undefined,
    });
  });
});
