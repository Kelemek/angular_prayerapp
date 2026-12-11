import { personalAnsweredStatusModalMode } from '../app/lib/prayer-card-mutations';
import {
  prayerUpdateDeleteAction,
  type PrayerUpdateDeleteAction,
} from '../app/lib/prayer-card-permissions';

export function prayerCardActsAsPersonal(
  isPersonal: boolean,
  groupName: string | null,
): boolean {
  return isPersonal || !!groupName;
}

export function prayerCardPrayForUsesPersonalRow(
  isPersonal: boolean,
  groupName: string | null,
): boolean {
  return isPersonal && !groupName;
}

export function promoteGroupPrayerUpdateDelete(
  groupName: string | null,
  isAdmin: boolean,
  allowGroupOwnerDelete: boolean,
  action: PrayerUpdateDeleteAction,
): PrayerUpdateDeleteAction {
  if (groupName && (isAdmin || allowGroupOwnerDelete) && action === 'request') {
    return 'confirm';
  }
  return action;
}

export function prayerCardUpdateDeleteAction(input: {
  isMember: boolean;
  isAdmin: boolean;
  isPersonal: boolean;
  groupName: string | null;
  allowGroupOwnerDelete: boolean;
  currentUserEmail: string | null | undefined;
  authorEmail: string | null | undefined;
}): PrayerUpdateDeleteAction {
  const action = prayerUpdateDeleteAction({
    isMember: input.isMember,
    isAdmin: input.isAdmin,
    isPersonal: prayerCardActsAsPersonal(input.isPersonal, input.groupName),
    currentUserEmail: input.currentUserEmail,
    authorEmail: input.authorEmail,
  });
  return promoteGroupPrayerUpdateDelete(
    input.groupName,
    input.isAdmin,
    input.allowGroupOwnerDelete,
    action,
  );
}

export function personalAnsweredUpdateBlocked(
  isPersonal: boolean,
  isToggling: boolean,
): boolean {
  return !isPersonal || isToggling;
}

export function nextPersonalAnsweredCategory(
  category: string | null | undefined,
): string | null {
  return category !== 'Answered' ? 'Answered' : null;
}

export type PersonalAnsweredClickPlan =
  | { kind: 'ignore' }
  | { kind: 'open'; mode: 'mark' | 'unmark' };

export function personalAnsweredClickPlan(input: {
  groupName: string | null;
  isPersonal: boolean;
  isToggling: boolean;
  readStatus: () => string | null | undefined;
  readCategory: () => string | null | undefined;
}): PersonalAnsweredClickPlan {
  if (input.groupName) {
    return {
      kind: 'open',
      mode: input.readStatus() === 'answered' ? 'unmark' : 'mark',
    };
  }
  if (personalAnsweredUpdateBlocked(input.isPersonal, input.isToggling)) {
    return { kind: 'ignore' };
  }
  return {
    kind: 'open',
    mode: personalAnsweredStatusModalMode(input.readCategory()),
  };
}

export type PersonalAnsweredConfirmPlan =
  | { kind: 'group'; answered: boolean }
  | { kind: 'personal'; category: string | null };

export function confirmPersonalAnsweredPlan(
  groupName: string | null,
): PersonalAnsweredConfirmPlan {
  if (groupName) return { kind: 'group', answered: true };
  return { kind: 'personal', category: 'Answered' };
}

export function confirmPersonalUnansweredPlan(
  groupName: string | null,
  category: string | null,
): PersonalAnsweredConfirmPlan {
  if (groupName) return { kind: 'group', answered: false };
  return { kind: 'personal', category };
}
