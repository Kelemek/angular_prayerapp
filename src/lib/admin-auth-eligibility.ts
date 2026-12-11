export const ADMIN_CHECK_RETRY_MS = 1500;
export const BLOCKED_CHECK_INTERVAL_MS = 60_000;

export const APPROVAL_ADMIN_EMAIL_STORAGE_KEY = 'approvalAdminEmail';
export const APPROVAL_SESSION_VALIDATED_STORAGE_KEY = 'approvalSessionValidated';

export function adminCheckEmailFromSources(input: {
  userEmail?: string | null;
  mfaEmail?: string | null;
  cachedLoginEmail?: string | null;
}): string {
  const fromUser = input.userEmail?.trim();
  if (fromUser) {
    return fromUser;
  }
  const mfaEmail = input.mfaEmail?.trim();
  if (mfaEmail) {
    return mfaEmail;
  }
  return input.cachedLoginEmail?.trim() ?? '';
}

export function normalizedAdminEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function blockedCheckEmail(userEmail: string | null | undefined): string {
  if (!userEmail) {
    return '';
  }
  return normalizedAdminEmail(userEmail);
}

export function blockedCheckIsDue(now: number, lastBlockedCheck: number): boolean {
  return now - lastBlockedCheck >= BLOCKED_CHECK_INTERVAL_MS;
}

export function subscriberRowIsBlocked(data: unknown): boolean {
  if (!Array.isArray(data) || data.length === 0) {
    return false;
  }
  const row: unknown = data[0];
  if (typeof row !== 'object' || row === null) {
    return false;
  }
  return Boolean((row as { is_blocked?: unknown }).is_blocked);
}

export function isAdminFromEdgePayload(data: unknown): boolean {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  return (data as { is_admin?: unknown }).is_admin === true;
}

export function requireSiteLoginEnabled(
  settings: { require_site_login?: boolean | null } | null | undefined
): boolean {
  return settings?.require_site_login ?? true;
}

export function shouldPublishAdminEligibility(input: {
  epoch: number;
  currentEpoch: number;
  ignoreSessionRestore: boolean;
  logoutBlocksSessionRestore: boolean;
  isAuthenticated: boolean;
  hasUser: boolean;
}): boolean {
  if (input.epoch !== input.currentEpoch || input.ignoreSessionRestore) {
    return false;
  }
  if (input.logoutBlocksSessionRestore) {
    return false;
  }
  if (!input.isAuthenticated && !input.hasUser) {
    return false;
  }
  return true;
}

export function approvalSessionEmailToRecheck(
  approvalEmail: string | null,
  sessionValidated: string | null
): string | null {
  if (approvalEmail && sessionValidated === 'true') {
    return approvalEmail;
  }
  return null;
}
