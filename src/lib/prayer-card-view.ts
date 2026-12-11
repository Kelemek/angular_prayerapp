import type { PrayerCardActiveFilter } from '../app/lib/prayer-card-display';
import type { PrayerCardVariant } from '../app/lib/prayer-card-layout';
import {
  showPrayerCardGroupMarkAnsweredButton,
  type PrayerCardPermissionContext,
} from '../app/lib/prayer-card-permissions';
import { isCurrentUserPrayerRequester } from '../app/lib/prayer-card-user-context';
import type { PrayerCardViewStateInput } from '../app/lib/prayer-card-view-state';
import type { PrayerRequest } from '../app/lib/prayer-types';

type PrayerCardPolicy = PrayerCardPermissionContext['deletionsAllowed'];

export interface PrayerCardInputSnapshot {
  prayer: Pick<PrayerRequest, 'id' | 'email'>;
  isAdmin: boolean;
  isPersonal: boolean;
  deletionsAllowed: PrayerCardPolicy;
  updatesAllowed: PrayerCardPolicy;
  allowGroupOwnerDelete: boolean;
  groupName: string | null;
  groupUpdatesRequesterOnly: boolean;
  groupAnsweredRequesterOnly: boolean;
  groupPrayForDisabled: boolean;
}

export function prayerCardPermissionContext(
  card: PrayerCardInputSnapshot,
  currentUserEmail: string,
): PrayerCardPermissionContext {
  return {
    prayerId: card.prayer.id,
    prayerEmail: card.prayer.email,
    isAdmin: card.isAdmin,
    isPersonal: card.isPersonal,
    deletionsAllowed: card.deletionsAllowed,
    updatesAllowed: card.updatesAllowed,
    currentUserEmail,
    allowGroupOwnerDelete: card.allowGroupOwnerDelete,
    isGroupPrayer: !!card.groupName,
    groupUpdatesRequesterOnly: card.groupUpdatesRequesterOnly,
    groupAnsweredRequesterOnly: card.groupAnsweredRequesterOnly,
    groupPrayForDisabled: card.groupPrayForDisabled,
  };
}

export function prayerCardViewStateInput(
  card: PrayerCardInputSnapshot & {
    variant: PrayerCardVariant;
    prayer: PrayerRequest;
    activeFilter: PrayerCardActiveFilter;
  },
  reminderSessionEmail: string,
  currentUserEmail: string,
): PrayerCardViewStateInput {
  return {
    variant: card.variant,
    prayer: card.prayer,
    isAdmin: card.isAdmin,
    isPersonal: card.isPersonal,
    activeFilter: card.activeFilter,
    deletionsAllowed: card.deletionsAllowed,
    updatesAllowed: card.updatesAllowed,
    reminderSessionEmail,
    currentUserEmail,
    allowGroupOwnerDelete: card.allowGroupOwnerDelete,
    isGroupPrayer: !!card.groupName,
    groupUpdatesRequesterOnly: card.groupUpdatesRequesterOnly,
    groupAnsweredRequesterOnly: card.groupAnsweredRequesterOnly,
    groupPrayForDisabled: card.groupPrayForDisabled,
  };
}

export function prayerCardReminderEmail(email: string | null | undefined): string {
  return email?.trim() ?? '';
}

export function canEditGroupPrayer(
  groupName: string | null,
  readSessionEmail: () => string,
  prayerEmail: string | null | undefined,
): boolean {
  if (!groupName) return false;
  return isCurrentUserPrayerRequester(readSessionEmail(), prayerEmail);
}

export function canMarkGroupPrayerAnswered(
  groupName: string | null,
  readPermission: () => PrayerCardPermissionContext,
): boolean {
  if (!groupName) return false;
  return showPrayerCardGroupMarkAnsweredButton(readPermission());
}

export function showMarkAsAnsweredOnUpdate(
  groupName: string | null,
  readCanMark: () => boolean,
): boolean {
  if (!groupName) return true;
  return readCanMark();
}

export function showPrayForOnCard(
  showActionRow: boolean,
  showPrayForButton: boolean,
  groupPrayForDisabled: boolean,
): boolean {
  return showActionRow && showPrayForButton && !groupPrayForDisabled;
}

export function showPrayingCountOnCard(
  showActionRow: boolean,
  showPrayingCount: boolean,
): boolean {
  return showActionRow && showPrayingCount;
}

export function showPrayedForBadgeOnCard(
  showPrayedForBadge: boolean,
  groupPrayForDisabled: boolean,
): boolean {
  return showPrayedForBadge && !groupPrayForDisabled;
}
