export const GROUP_PRAYER_AUTHOR_ONLY_ANSWERED_MESSAGE =
  'Only the author can mark the prayer answered.';

export function isGroupPrayerAnsweredUpdateDenied(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const denied = error as { code?: string; message?: string };
  const msg = (denied.message ?? '').toLowerCase();
  return (
    denied.code === '42501' ||
    denied.code === 'P0001' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('not authorized')
  );
}

export function shouldNotifyPrayerAnswered(
  answered: boolean,
  priorStatus: string | null,
): boolean {
  return answered && priorStatus === 'current';
}

export function leavePrayerGroupSucceeded(data: unknown): boolean {
  return data === true;
}

export function signedOutSessionError(sessionError: unknown): unknown {
  return sessionError ?? new Error('Not signed in');
}

export function catalogLoadErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Could not load groups';
}

export function catalogOwnerEmailFromGateKey(gateKey: string): string {
  return gateKey.slice(0, gateKey.lastIndexOf(':'));
}

export function catalogHasLoadedSnapshot(input: {
  dbFetchComplete: boolean;
  groupCount: number;
  prayerCount: number;
}): boolean {
  return input.dbFetchComplete || input.groupCount > 0 || input.prayerCount > 0;
}
