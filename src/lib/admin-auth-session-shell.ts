import { safeInternalReturnUrl } from './safe-internal-return-url';

export const USER_ACTIVITY_DOM_EVENTS = [
  'mousedown',
  'keydown',
  'scroll',
  'touchstart',
] as const;

export function shouldOpenShellBeforeSubscriberLink(input: {
  isAuthenticated: boolean;
  hasSessionUser: boolean;
  hasMfaEmail: boolean;
}): boolean {
  return input.isAuthenticated || (!input.hasSessionUser && !input.hasMfaEmail);
}

export function restoredLoginDestination(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith('/login')) {
    return null;
  }
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  if (params.get('sessionExpired') === 'true' || params.get('blocked') === 'true') {
    return null;
  }
  const returnUrl = params.get('returnUrl') ?? '/';
  return safeInternalReturnUrl(returnUrl);
}

export function parsePersistedSessionStart(stored: string | null): number | null {
  if (!stored) {
    return null;
  }
  const timestamp = parseInt(stored, 10);
  if (isNaN(timestamp)) {
    return null;
  }
  return timestamp;
}
