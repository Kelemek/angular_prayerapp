import { describe, expect, it } from 'vitest';
import {
  parsePersistedSessionStart,
  restoredLoginDestination,
  shouldOpenShellBeforeSubscriberLink,
  USER_ACTIVITY_DOM_EVENTS,
} from './admin-auth-session-shell';

describe('admin-auth-session-shell', () => {
  it('opens the shell when already signed in or when nothing can be restored', () => {
    expect(
      shouldOpenShellBeforeSubscriberLink({
        isAuthenticated: true,
        hasSessionUser: false,
        hasMfaEmail: true,
      })
    ).toBe(true);
    expect(
      shouldOpenShellBeforeSubscriberLink({
        isAuthenticated: false,
        hasSessionUser: false,
        hasMfaEmail: false,
      })
    ).toBe(true);
    expect(
      shouldOpenShellBeforeSubscriberLink({
        isAuthenticated: false,
        hasSessionUser: false,
        hasMfaEmail: true,
      })
    ).toBe(false);
    expect(
      shouldOpenShellBeforeSubscriberLink({
        isAuthenticated: false,
        hasSessionUser: true,
        hasMfaEmail: false,
      })
    ).toBe(false);
  });

  it('leaves /login for a safe return URL and stays for expiry or a blocked flag', () => {
    expect(restoredLoginDestination('/login')).toBe('/');
    expect(restoredLoginDestination('/login?returnUrl=/prayers')).toBe('/prayers');
    expect(restoredLoginDestination('/login?returnUrl=https://evil.example')).toBe('/');
    expect(restoredLoginDestination('/login?sessionExpired=true&returnUrl=/prayers')).toBeNull();
    expect(restoredLoginDestination('/login?blocked=true')).toBeNull();
    expect(restoredLoginDestination('/')).toBeNull();
    expect(restoredLoginDestination(null)).toBeNull();
  });

  it('parses a stored session start with parseInt rules', () => {
    expect(parsePersistedSessionStart(null)).toBeNull();
    expect(parsePersistedSessionStart('')).toBeNull();
    expect(parsePersistedSessionStart('1700000000000')).toBe(1700000000000);
    expect(parsePersistedSessionStart('12px')).toBe(12);
    expect(parsePersistedSessionStart('nope')).toBeNull();
    expect(parsePersistedSessionStart('0')).toBe(0);
  });

  it('keeps the same activity events', () => {
    expect([...USER_ACTIVITY_DOM_EVENTS]).toEqual([
      'mousedown',
      'keydown',
      'scroll',
      'touchstart',
    ]);
  });
});
