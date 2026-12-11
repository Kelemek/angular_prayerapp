export const AUTH_STATE_SIGNED_OUT_CACHE_CATEGORIES = [
  'personalPrayers',
  'prayers',
  'prompts',
  'badgeReadState',
] as const;

export const LOGOUT_CACHE_CATEGORIES = [
  'personalPrayers',
  'prayers',
  'prompts',
  'planningCenterListData',
  'memberPrayerUpdates',
  'badgeReadState',
] as const;

export type AfterAccessTokenRevokePlan = {
  removeStoredSession: boolean;
  signOut: boolean;
};

export function planAfterAccessTokenRevoke(input: {
  epoch: number;
  currentEpoch: number;
  revokedToken: string | null;
  currentStoredToken: string | null;
}): AfterAccessTokenRevokePlan {
  const token = input.revokedToken;
  const current = input.currentStoredToken;
  const removeStoredSession = Boolean(token) && current === token;
  if (input.currentEpoch !== input.epoch) {
    return { removeStoredSession, signOut: false };
  }
  if (token && current && current !== token) {
    return { removeStoredSession, signOut: false };
  }
  return { removeStoredSession, signOut: true };
}

export function logoutUserEmail(
  subjectEmail: string | null | undefined,
  storedMfaEmail: string | null
): string | null {
  if (subjectEmail) {
    return subjectEmail;
  }
  return storedMfaEmail;
}
