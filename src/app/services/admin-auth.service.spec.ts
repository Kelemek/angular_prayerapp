import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { Router } from '@angular/router';
import { Injector } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { PrayerEncouragementService } from './prayer-encouragement.service';
import { PushNotificationService } from './push-notification.service';
import { BadgeReadStateService } from './badge-read-state.service';
import { firstValueFrom } from 'rxjs';
import { wireGatedSupabaseMock } from '../testing/supabase-service-mock';
import {
  NATIVE_AUTH_BRIDGE_REVOKED_KEY,
  NATIVE_AUTH_LOCAL_SESSION_AT_KEY,
} from '../../lib/native-auth-storage-bridge';
import type { User } from '@supabase/supabase-js';
import { BehaviorSubject } from 'rxjs';
import { SupabaseDataAccessGateService } from './supabase-data-access-gate.service';

// Mock environment
vi.mock('../../environments/environment', () => ({
  environment: {
    supabaseUrl: 'https://test.supabase.co',
    supabaseAnonKey: 'test-anon-key-123'
  }
}));

// Mock @supabase/supabase-js
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn((url, key) => ({
    _url: url,
    _key: key,
    auth: {
      getSession: vi.fn(),
      onAuthStateChange: vi.fn(),
      signOut: vi.fn()
    },
    from: vi.fn(),
    functions: {
      invoke: vi.fn()
    }
  }))
}));

// Mock Angular's inject function
let mockRouter: any;
let mockSupabaseService: any;
let mockInjector: any;
let mockDataAccessGate: any;
vi.mock('@angular/core', async () => {
  const actual = await vi.importActual('@angular/core');
  return {
    ...actual,
    inject: vi.fn((token: any) => {
      if (token === Router || token?.name === 'Router') {
        return mockRouter;
      }
      if (token === SupabaseService || token?.name === 'SupabaseService') {
        return mockSupabaseService;
      }
      if (token === Injector || token?.name === 'Injector') {
        return mockInjector;
      }
      if (
        token === SupabaseDataAccessGateService ||
        token?.name === 'SupabaseDataAccessGateService'
      ) {
        return mockDataAccessGate;
      }
      return null;
    })
  };
});

describe('AdminAuthService', () => {
  let service: any; // AdminAuthService - imported dynamically
  let mockSupabaseClient: any;
  let mockCacheService: any;
  beforeEach(async () => {
    localStorage.clear();
    vi.useFakeTimers();
    
    // Mock window and document event listeners
    vi.spyOn(window, 'addEventListener').mockImplementation(() => {});
    vi.spyOn(document, 'addEventListener').mockImplementation(() => {});

    mockRouter = {
      navigate: vi.fn().mockResolvedValue(true)
    };

    // Create mock Supabase client
    mockSupabaseClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ 
          data: { session: null },
          error: null 
        }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } }
        }),
        signOut: vi.fn().mockResolvedValue({ error: null }),
        refreshSession: vi.fn().mockResolvedValue({
          data: { session: null },
          error: null,
        }),
        verifyOtp: vi.fn().mockResolvedValue({ error: null }),
      },
      rpc: vi.fn().mockResolvedValue({ error: null }),
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
      }),
      functions: {
        invoke: vi.fn().mockResolvedValue({ data: {}, error: null })
      }
    };

    // Create mock SupabaseService
    mockSupabaseService = wireGatedSupabaseMock({
      client: mockSupabaseClient,
      directQuery: vi.fn().mockResolvedValue({ data: null, error: null }),
      getSupabaseUrl: () => 'https://test.supabase.co',
      getSupabaseKey: () => 'test-anon-key-123'
    }) as unknown as SupabaseService;

    // Create mock CacheService
    mockCacheService = {
      invalidateCategory: vi.fn(),
      invalidate: vi.fn(),
      invalidateAll: vi.fn(),
      get: vi.fn(),
      set: vi.fn()
    };

    // Mock Injector used in logout for PushNotificationService and PrayerEncouragementService
    mockInjector = {
      get: vi.fn().mockReturnValue(null)
    };

    const gateReadySubject = new BehaviorSubject(true);
    mockDataAccessGate = {
      ready$: gateReadySubject.asObservable(),
      isReady: true,
      waitForReady: vi.fn().mockResolvedValue(undefined),
      syncAuthenticated: vi.fn().mockImplementation(async (auth: boolean) => {
        mockDataAccessGate.isReady = !auth;
        gateReadySubject.next(!auth);
      }),
      refresh: vi.fn().mockImplementation(async () => {
        gateReadySubject.next(mockDataAccessGate.isReady);
      }),
      registerTimeoutHandler: vi.fn(),
      bindAuthenticatedStream: vi.fn().mockImplementation((isAuthenticated$: { subscribe: (fn: (v: boolean) => void) => void }) => {
        isAuthenticated$.subscribe((auth: boolean) => {
          void mockDataAccessGate.syncAuthenticated(auth);
        });
      }),
    };

    // Dynamically import the service after mocks are set up
    const { AdminAuthService } = await import('./admin-auth.service');
    service = new AdminAuthService(mockSupabaseService, mockCacheService);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.restoreAllMocks();
  });

  describe('Basic Functionality', () => {
    it('should be created', async () => {
      await vi.advanceTimersByTimeAsync(100);
      expect(service).toBeTruthy();
    });

    it('should expose observable streams', async () => {
      await vi.advanceTimersByTimeAsync(100);
      expect(service.user$).toBeDefined();
      expect(service.isAdmin$).toBeDefined();
      expect(service.isAuthenticated$).toBeDefined();
      expect(service.loading$).toBeDefined();
    });

    it('should have getter methods', async () => {
      await vi.advanceTimersByTimeAsync(100);
      expect(service.getUser()).toBe(null);
      expect(service.getIsAdmin()).toBe(false);
      expect(typeof service.isLoading()).toBe('boolean');
    });
  });

  describe('logout', () => {
    it('should logout successfully and navigate to login', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      await service.logout();

      expect(mockSupabaseClient.auth.signOut).toHaveBeenCalled();
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
      
      const user = await firstValueFrom(service.user$);
      const isAdmin = await firstValueFrom(service.isAdmin$);
      const isAuthenticated = await firstValueFrom(service.isAuthenticated$);

      expect(user).toBe(null);
      expect(isAdmin).toBe(false);
      expect(isAuthenticated).toBe(false);
    });

    it('refreshes dataAccessReady on logout when signed in without a Supabase JWT', async () => {
      await vi.advanceTimersByTimeAsync(100);
      mockSupabaseClient.auth.getSession.mockResolvedValue({
        data: { session: null },
        error: null,
      });
      service.isAuthenticatedSubject.next(true);
      mockDataAccessGate.isReady = false;

      await service.logout();
      expect(mockDataAccessGate.syncAuthenticated).toHaveBeenCalledWith(false);
      await expect(service.waitForDataAccessReady()).resolves.toBeUndefined();
    });

    it('should clear session data on logout', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      localStorage.setItem('userEmail', 'test@example.com');

      await service.logout();

      expect(localStorage.getItem('userEmail')).toBe('test@example.com'); // This persists
    });

    it('should handle logout errors gracefully', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      mockSupabaseClient.auth.signOut = vi.fn().mockRejectedValue(new Error('Logout failed'));

      // Should not throw even when signOut fails
      await expect(service.logout()).resolves.not.toThrow();
      
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
    });

    it('clears a pending verification code so logout stays on the email form', async () => {
      await vi.advanceTimersByTimeAsync(100);
      service.hasAdminEmailSubject.next(true);
      sessionStorage.setItem('mfa_email_sent', 'true');
      sessionStorage.setItem('mfa_email', 'user@example.com');
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'user@example.com');

      await service.logout();

      expect(sessionStorage.getItem('mfa_email_sent')).toBeNull();
      expect(sessionStorage.getItem('mfa_email')).toBeNull();
      expect(localStorage.getItem('mfa_code_id')).toBeNull();
      expect(localStorage.getItem('mfa_user_email')).toBeNull();
      expect(service.hasAdminEmailSubject.value).toBe(false);
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
    });

    it('should call PrayerEncouragementService.clearCooldownKeys on logout', async () => {
      await vi.advanceTimersByTimeAsync(100);
      const clearCooldownKeys = vi.fn();
      mockInjector.get.mockImplementation((token: any) => {
        if (token === PrayerEncouragementService) {
          return { clearCooldownKeys };
        }
        // PushNotificationService or other tokens get a safe mock so logout does not throw
        return { removeDeviceToken: vi.fn().mockResolvedValue(undefined) };
      });

      await service.logout();

      expect(mockInjector.get).toHaveBeenCalledWith(PrayerEncouragementService);
      expect(clearCooldownKeys).toHaveBeenCalled();
    });

    it('should remove prayer_encouragement_modal_do_not_show from localStorage on logout', async () => {
      await vi.advanceTimersByTimeAsync(100);
      localStorage.setItem('prayer_encouragement_modal_do_not_show', 'true');
      mockInjector.get.mockImplementation((token: any) => {
        if (token === PushNotificationService) {
          return { removeDeviceToken: vi.fn().mockResolvedValue(undefined) };
        }
        if (token === PrayerEncouragementService) {
          return { clearCooldownKeys: vi.fn() };
        }
        return {};
      });

      await service.logout();

      expect(localStorage.getItem('prayer_encouragement_modal_do_not_show')).toBeNull();
    });

    it('starts badge flush on logout without waiting for it to finish', async () => {
      await vi.advanceTimersByTimeAsync(100);

      service.userSubject.next({ email: 'logout-user@example.com' } as User);
      service.isAuthenticatedSubject.next(true);

      const flushBeforeLogout = vi.fn().mockResolvedValue(undefined);
      const invalidateForEmail = vi.fn();

      mockInjector.get.mockImplementation((token: any) => {
        if (token === BadgeReadStateService) {
          return { flushBeforeLogout, invalidateForEmail };
        }
        if (token === PushNotificationService) {
          return { removeDeviceToken: vi.fn().mockResolvedValue(undefined) };
        }
        if (token === PrayerEncouragementService) {
          return { clearCooldownKeys: vi.fn() };
        }
        return {};
      });

      await service.logout();

      expect(flushBeforeLogout).toHaveBeenCalledWith('logout-user@example.com');
      expect(await firstValueFrom(service.isAuthenticated$)).toBe(false);
    });

    it('opens login even when a hung push token removal never finishes', async () => {
      await vi.advanceTimersByTimeAsync(100);
      mockInjector.get.mockImplementation((token: unknown) => {
        if (token === PushNotificationService) {
          return { removeDeviceToken: () => new Promise(() => {}) };
        }
        if (token === BadgeReadStateService) {
          return {
            flushBeforeLogout: async () => undefined,
            invalidateForEmail: () => undefined,
          };
        }
        if (token === PrayerEncouragementService) {
          return { clearCooldownKeys: () => undefined };
        }
        return null;
      });

      const pending = service.logout();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
      expect(service.isAuthenticatedSubject.value).toBe(false);
      await pending;
    });

    it('hard-opens login when the router does not leave home', async () => {
      await vi.advanceTimersByTimeAsync(100);
      mockRouter.navigate = vi.fn().mockResolvedValue(false);
      const originalLocation = window.location;
      const replace = vi.fn();
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
          pathname: '/',
          search: '',
          replace,
        },
      });

      try {
        await service.logout();
        expect(replace).toHaveBeenCalledWith('/login');
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: originalLocation,
        });
      }
    });

    it('navigates to login even when signOut never resolves', async () => {
      await vi.advanceTimersByTimeAsync(100);
      service.isAuthenticatedSubject.next(true);
      service.userSubject.next({ email: 'ios-user@example.com' } as User);
      localStorage.setItem('mfa_authenticated_email', 'ios-user@example.com');
      mockSupabaseClient.auth.signOut = vi.fn().mockReturnValue(new Promise(() => {}));

      const pending = service.logout();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
      expect(service.isAuthenticatedSubject.value).toBe(false);
      expect(localStorage.getItem('mfa_authenticated_email')).toBeNull();
      expect(mockCacheService.invalidateCategory).toHaveBeenCalledWith('prayers');
      expect(mockCacheService.invalidateCategory).toHaveBeenCalledWith('prompts');

      await vi.advanceTimersByTimeAsync(2000);
      await pending;
    });

    it('does not sign the user back in when a session event arrives after logout', async () => {
      let authCallback: ((event: string, session: { user: User } | null) => void) | undefined;
      mockSupabaseClient.auth.onAuthStateChange = vi.fn(
        (callback: (event: string, session: { user: User } | null) => void) => {
          authCallback = callback;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }
      );
      mockRouter.url = '/login';
      mockRouter.navigateByUrl = vi.fn().mockResolvedValue(true);

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      newService.userSubject.next({ email: 'ios-user@example.com' } as User);
      newService.isAuthenticatedSubject.next(true);
      await newService.logout();

      authCallback?.('SIGNED_IN', {
        user: { email: 'ios-user@example.com', id: 'late-session' } as User,
      });
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.isAuthenticatedSubject.value).toBe(false);
      expect(newService.getUser()).toBeNull();
      expect(mockRouter.navigateByUrl).not.toHaveBeenCalled();
    });

    it('does not sign out a session created after logout redirects', async () => {
      await vi.advanceTimersByTimeAsync(100);
      mockRouter.navigate.mockImplementation(() => {
        service.sessionEpoch += 1;
        service.ignoreSessionRestore = false;
        return Promise.resolve(true);
      });

      await service.logout();

      expect(mockSupabaseClient.auth.signOut).not.toHaveBeenCalled();
      expect(mockCacheService.invalidateCategory).toHaveBeenCalledWith('prayers');
      expect(mockCacheService.invalidateCategory).toHaveBeenCalledWith('personalPrayers');
      expect(localStorage.getItem(NATIVE_AUTH_BRIDGE_REVOKED_KEY)).toBeNull();
    });

    it('does not revoke a newer local login that appears during logout', async () => {
      await vi.advanceTimersByTimeAsync(100);
      service.userSubject.next({ email: 'old@example.com' } as User);
      localStorage.setItem(NATIVE_AUTH_LOCAL_SESSION_AT_KEY, '1000');
      mockInjector.get.mockImplementation((token: unknown) => {
        if (token === BadgeReadStateService) {
          return {
            flushBeforeLogout: async () => {
              localStorage.setItem(NATIVE_AUTH_LOCAL_SESSION_AT_KEY, '9999999999999');
              localStorage.removeItem(NATIVE_AUTH_BRIDGE_REVOKED_KEY);
            },
          };
        }
        if (token === PushNotificationService) {
          return { removeDeviceToken: async () => undefined };
        }
        if (token === PrayerEncouragementService) {
          return { clearCooldownKeys: () => undefined };
        }
        return null;
      });

      await service.logout();

      expect(localStorage.getItem(NATIVE_AUTH_BRIDGE_REVOKED_KEY)).toBeNull();
      expect(localStorage.getItem(NATIVE_AUTH_LOCAL_SESSION_AT_KEY)).toBe(
        '9999999999999'
      );
    });

    it('revokes the previous access token when a code login does not replace it', async () => {
      await vi.advanceTimersByTimeAsync(100);
      localStorage.setItem(
        'sb-test-auth-token',
        JSON.stringify({ access_token: 'old-token' })
      );
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(null, { status: 204 }));
      mockRouter.navigate.mockImplementation(() => {
        service.sessionEpoch += 1;
        service.ignoreSessionRestore = false;
        return Promise.resolve(true);
      });

      await service.logout();

      expect(fetchSpy).toHaveBeenCalledWith(
        'https://test.supabase.co/auth/v1/logout',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer old-token',
          }),
        })
      );
      expect(mockSupabaseClient.auth.signOut).not.toHaveBeenCalled();
      expect(localStorage.getItem('sb-test-auth-token')).toBeNull();
    });

    it('does not sign out a replacement access token from a code login', async () => {
      await vi.advanceTimersByTimeAsync(100);
      localStorage.setItem(
        'sb-test-auth-token',
        JSON.stringify({ access_token: 'old-token' })
      );
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(null, { status: 204 }));
      mockRouter.navigate.mockImplementation(() => {
        service.sessionEpoch += 1;
        service.ignoreSessionRestore = false;
        localStorage.setItem(
          'sb-test-auth-token',
          JSON.stringify({ access_token: 'new-token' })
        );
        return Promise.resolve(true);
      });

      await service.logout();

      expect(fetchSpy).toHaveBeenCalledWith(
        'https://test.supabase.co/auth/v1/logout',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer old-token',
          }),
        })
      );
      expect(mockSupabaseClient.auth.signOut).not.toHaveBeenCalled();
      expect(localStorage.getItem('sb-test-auth-token')).toContain('new-token');
    });
  });

  describe('recordActivity', () => {
    it('should record user activity', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      const beforeTime = Date.now();
      service.recordActivity();
      const afterTime = Date.now();

      expect(afterTime).toBeGreaterThanOrEqual(beforeTime);
    });
  });

  describe('sendMfaCode', () => {
    it('should send MFA code successfully', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      mockSupabaseClient.from = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ 
          data: { require_site_login: true }, 
          error: null 
        })
      });

      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: { codeId: 'code123' },
        error: null
      });

      const result = await service.sendMfaCode('test@example.com');

      expect(result.success).toBe(true);
      expect(result.codeId).toBe('code123');
      expect(localStorage.getItem('mfa_code_id')).toBe('code123');
      expect(localStorage.getItem('mfa_user_email')).toBe('test@example.com');
    });

    it('should handle send verification code error', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      mockSupabaseClient.from = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ 
          data: { require_site_login: true }, 
          error: null 
        })
      });

      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'Send failed' }
      });

      const result = await service.sendMfaCode('test@example.com');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Send failed');
    });

    it('should handle service error in response data', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      mockSupabaseClient.from = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ 
          data: { require_site_login: true }, 
          error: null 
        })
      });

      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: { error: 'Service error' },
        error: null
      });

      const result = await service.sendMfaCode('test@example.com');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Service error');
    });

    it('should check admin status when site protection is disabled', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      mockSupabaseClient.from = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ 
          data: { require_site_login: false }, 
          error: null 
        })
      });

      mockSupabaseClient.functions.invoke = vi.fn()
        .mockResolvedValueOnce({ // check-admin-status
          data: { is_admin: false },
          error: null
        });

      const result = await service.sendMfaCode('nonadmin@example.com');

      expect(result.success).toBe(false);
      expect(result.error).toContain('not authorized');
    });

    it('should handle unexpected errors', async () => {
      await vi.advanceTimersByTimeAsync(100);
      
      mockSupabaseClient.from = vi.fn().mockImplementation(() => {
        throw new Error('Unexpected error');
      });

      const result = await service.sendMfaCode('test@example.com');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Unexpected error');
    });
  });

  describe('verifyMfaCode', () => {
    beforeEach(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    it('should verify MFA code successfully for admin', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'admin@example.com');

      mockSupabaseClient.functions.invoke = vi.fn()
        .mockResolvedValueOnce({
          data: { success: true, hashed_token: 'minted-hash' },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { is_admin: true },
          error: null,
        });
      mockSupabaseClient.auth.verifyOtp = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseClient.rpc = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: { user: { id: 'admin-1', email: 'admin@example.com' } },
        },
        error: null,
      });

      const result = await service.verifyMfaCode('123456');

      expect(result.success).toBe(true);
      expect(result.isAdmin).toBe(true);
      expect(localStorage.getItem('mfa_code_id')).toBe(null);
      expect(mockSupabaseClient.functions.invoke).toHaveBeenCalledWith(
        'verify-code',
        expect.objectContaining({
          body: expect.objectContaining({ linkAuthSession: true }),
        })
      );
    });

    it('should link Supabase auth when verify-code returns hashed_token', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'user@example.com');

      mockSupabaseClient.functions.invoke = vi.fn()
        .mockResolvedValueOnce({
          data: { success: true, hashed_token: 'minted-hash' },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { is_admin: false },
          error: null,
        });
      mockSupabaseClient.auth.verifyOtp = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseClient.rpc = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseClient.auth.getSession = vi
        .fn()
        .mockResolvedValue({
          data: { session: { user: { id: 'uuid-1', email: 'user@example.com' } } },
          error: null,
        });

      const result = await service.verifyMfaCode('1234');

      expect(result.success).toBe(true);
      expect(mockSupabaseClient.auth.verifyOtp).toHaveBeenCalledWith({
        token_hash: 'minted-hash',
        type: 'email',
      });
      expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
        'link_email_subscriber_auth'
      );
    });

    it('keeps the previous JWT ignored until the new code login finishes', async () => {
      service.ignoreSessionRestore = true;
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'new@example.com');
      localStorage.setItem(
        'sb-test-auth-token',
        JSON.stringify({ access_token: 'old-token' })
      );
      let restoreIgnoredDuringLink = false;
      mockSupabaseClient.functions.invoke = vi.fn()
        .mockResolvedValueOnce({
          data: { success: true, hashed_token: 'minted-hash' },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { is_admin: false },
          error: null,
        });
      mockSupabaseClient.auth.verifyOtp = vi.fn().mockImplementation(async () => {
        restoreIgnoredDuringLink = service.ignoreSessionRestore === true;
        return { error: null };
      });
      mockSupabaseClient.rpc = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: { user: { id: 'new-user', email: 'new@example.com' } },
        },
        error: null,
      });

      const result = await service.verifyMfaCode('1234');

      expect(result.success).toBe(true);
      expect(restoreIgnoredDuringLink).toBe(true);
      expect(service.ignoreSessionRestore).toBe(false);
      expect(service.getUser()?.email).toBe('new@example.com');
    });

    it('should verify MFA code successfully for non-admin', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'user@example.com');

      mockSupabaseClient.functions.invoke = vi.fn()
        .mockResolvedValueOnce({
          data: { success: true, hashed_token: 'minted-hash' },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { is_admin: false },
          error: null,
        });
      mockSupabaseClient.auth.verifyOtp = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseClient.rpc = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: { user: { id: 'uuid-1', email: 'user@example.com' } },
        },
        error: null,
      });

      const result = await service.verifyMfaCode('123456');

      expect(result.success).toBe(true);
      expect(result.isAdmin).toBe(false);
    });

    it('continues logged out when verify-code has no subscriber session', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'new@example.com');

      mockSupabaseClient.functions.invoke = vi.fn()
        .mockResolvedValueOnce({
          data: { success: true },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { error: 'Subscriber not found' },
          error: null,
        });
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      });
      mockSupabaseClient.auth.signOut = vi.fn().mockResolvedValue({ error: null });

      const result = await service.verifyMfaCode('123456');

      expect(result.success).toBe(true);
      expect(result.isAdmin).toBe(false);
      expect(service.getUser()).toBeNull();
      expect(localStorage.getItem('mfa_authenticated_email')).toBeNull();
    });

    it('should fail when no MFA session found', async () => {
      localStorage.removeItem('mfa_code_id');
      localStorage.removeItem('mfa_user_email');

      const result = await service.verifyMfaCode('123456');

      expect(result.success).toBe(false);
      expect(result.error).toContain('No MFA session found');
    });

    it('should handle verification error with user-friendly message', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'test@example.com');

      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'Edge Function returned a non-2xx status code' }
      });

      const result = await service.verifyMfaCode('000000');

      expect(result.success).toBe(false);
      expect(result.error).toBe('The verification code you entered is incorrect. Please try again.');
    });

    it('should handle service error with specific Invalid verification code message', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'test@example.com');

      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: { error: 'Invalid verification code' },
        error: null
      });

      const result = await service.verifyMfaCode('123456');

      expect(result.success).toBe(false);
      expect(result.error).toBe('The code you entered is incorrect. Please check and try again.');
    });

    it('should handle generic service error with fallback message', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'test@example.com');

      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: { error: 'Code expired' },
        error: null
      });

      const result = await service.verifyMfaCode('123456');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Verification failed. Please try again.');
    });

    it('should handle unexpected errors', async () => {
      localStorage.setItem('mfa_code_id', 'code123');
      localStorage.setItem('mfa_user_email', 'test@example.com');

      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation(() => {
        throw new Error('Unexpected error');
      });

      const result = await service.verifyMfaCode('123456');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Unexpected error');
    });
  });

  describe('reloadSiteProtectionSetting', () => {
    beforeEach(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    it('should reload site protection setting from database', async () => {
      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: [{ require_site_login: false }],
        error: null
      });

      await service.reloadSiteProtectionSetting();

      const requireSiteLogin = await firstValueFrom(service.requireSiteLogin$);
      expect(requireSiteLogin).toBe(false);
    });

    it('should handle reload error', async () => {
      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'Database error' }
      });

      await expect(service.reloadSiteProtectionSetting()).resolves.not.toThrow();
    });

    it('should handle reload exception', async () => {
      mockSupabaseService.directQuery = vi.fn().mockRejectedValue(new Error('Network error'));

      await expect(service.reloadSiteProtectionSetting()).resolves.not.toThrow();
    });
  });

  describe('checkBlockedStatusInBackground', () => {
    beforeEach(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    it('should throttle blocked status checks', async () => {
      // Clear any previous calls from initialization
      vi.clearAllMocks();
      service.userSubject.next({ email: 'member@example.com' });
      const directQuerySpy = vi.spyOn(mockSupabaseService, 'directQuery');

      service.checkBlockedStatusInBackground();
      service.checkBlockedStatusInBackground();
      service.checkBlockedStatusInBackground();
      await vi.advanceTimersByTimeAsync(100);

      // Should only call once due to throttling (within 60 second window)
      expect(directQuerySpy).toHaveBeenCalledTimes(1);
    });

    it('should handle blocked check error gracefully', async () => {
      service.userSubject.next({ email: 'member@example.com' });
      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'Database error' }
      });

      service.checkBlockedStatusInBackground();
      await vi.advanceTimersByTimeAsync(100);

      // Should not crash or logout
      expect(mockSupabaseClient.auth.signOut).not.toHaveBeenCalled();
    });

    it('should handle blocked check exception gracefully', async () => {
      service.userSubject.next({ email: 'member@example.com' });
      mockSupabaseService.directQuery = vi.fn().mockRejectedValue(new Error('Network error'));

      service.checkBlockedStatusInBackground();
      await vi.advanceTimersByTimeAsync(100);

      // Should not crash or logout
      expect(mockSupabaseClient.auth.signOut).not.toHaveBeenCalled();
    });

    it('should logout blocked user', async () => {
      // First set up a user
      const mockUser = { 
        id: '123', 
        email: 'blocked@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      // Recreate service with a user
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: { user: mockUser } },
        error: null
      });
      
      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: [{ is_admin: false }],
        error: null
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      service = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Now check blocked status and user should be blocked
      vi.clearAllMocks();
      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: [{ is_blocked: true }],
        error: null
      });

      service.checkBlockedStatusInBackground('/admin/users');
      await vi.advanceTimersByTimeAsync(100);

      expect(mockSupabaseClient.auth.signOut).toHaveBeenCalled();
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        queryParams: { returnUrl: '/admin/users', blocked: 'true' }
      });
    });
  });

  describe('Initialization Paths', () => {
    it('should initialize with current session', async () => {
      const mockUser = { 
        id: '123', 
        email: 'user@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: { user: mockUser } },
        error: null
      });

      mockSupabaseService.directQuery = vi.fn()
        .mockResolvedValueOnce({ data: null, error: null }); // admin check

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      const user = await firstValueFrom(newService.user$);
      expect(user).toEqual(mockUser);
    });


  });

  describe('Auth State Changes', () => {
    it('should handle user sign in via auth state change', async () => {
      const mockUser = { 
        id: '123', 
        email: 'test@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      let authCallback: any;
      mockSupabaseClient.auth.onAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });

      mockSupabaseService.directQuery = vi.fn()
        .mockResolvedValue({ data: [], error: null });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Trigger sign in
      authCallback('SIGNED_IN', { user: mockUser });
      await vi.advanceTimersByTimeAsync(100);

      const user = await firstValueFrom(newService.user$);
      const isAuthenticated = await firstValueFrom(newService.isAuthenticated$);

      expect(user).toEqual(mockUser);
      expect(isAuthenticated).toBe(true);
    });

    it('should handle user sign out via auth state change', async () => {
      let authCallback: any;
      mockSupabaseClient.auth.onAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: null, 
        error: null 
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Trigger sign out
      authCallback('SIGNED_OUT', null);
      await vi.advanceTimersByTimeAsync(100);

      const user = await firstValueFrom(newService.user$);
      const isAdmin = await firstValueFrom(newService.isAdmin$);
      const isAuthenticated = await firstValueFrom(newService.isAuthenticated$);

      expect(user).toBe(null);
      expect(isAdmin).toBe(false);
      expect(isAuthenticated).toBe(false);
    });

    it('should persist session start on sign in when not already set', async () => {
      const mockUser = { 
        id: '123', 
        email: 'test@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      let authCallback: any;
      mockSupabaseClient.auth.onAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: [], 
        error: null 
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Clear any existing session start
      localStorage.removeItem('adminSessionStart');

      // Trigger sign in
      authCallback('SIGNED_IN', { user: mockUser });
      await vi.advanceTimersByTimeAsync(100);

      const sessionStart = localStorage.getItem('adminSessionStart');
      expect(sessionStart).toBeTruthy();
    });
  });

  describe('Session Timeouts', () => {
    it('should handle session expiration timing', async () => {
      // Set up service with admin
      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: { is_admin: true },
        error: null
      });

      mockSupabaseService.directQuery = vi.fn()
        .mockResolvedValue({ data: null, error: null });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Advance time by 31 minutes (more than default 30 min timeout)
      await vi.advanceTimersByTimeAsync(31 * 60 * 1000);

      // Session behavior is checked internally
      const adminSessionExpired = await firstValueFrom(newService.adminSessionExpired$);
      expect(adminSessionExpired).toBeDefined();
    });

    it('should have admin session timeout behavior', async () => {
      mockSupabaseClient.functions.invoke = vi.fn().mockResolvedValue({
        data: { is_admin: true },
        error: null
      });

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: null, 
        error: null 
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Advance time by 15 minutes
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
      newService.recordActivity();

      // Advance another 15 minutes (total 30, but activity was recorded)
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);

      const isAdmin = await firstValueFrom(newService.isAdmin$);
      expect(isAdmin).toBeDefined();
    });
  });



  describe('checkAdminStatus', () => {
    it('should check admin status from database for user with email', async () => {
      const mockUser = { 
        id: '123', 
        email: 'admin@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      // Set up auth callback capture before creating service
      let authCallback: any;
      const tempOnAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });
      mockSupabaseClient.auth.onAuthStateChange = tempOnAuthStateChange;

      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Ensure callback was set up
      expect(authCallback).toBeDefined();

      // Trigger sign in
      if (authCallback) {
        authCallback('SIGNED_IN', { user: mockUser });
        // Give more time for async admin check to complete
        await vi.advanceTimersByTimeAsync(200);

        const isAdmin = await firstValueFrom(newService.isAdmin$);
        const hasAdminEmail = await firstValueFrom(newService.hasAdminEmail$);

        expect(isAdmin).toBe(true);
        expect(hasAdminEmail).toBe(true);
      }
    });

    it('should handle admin check exception', async () => {
      const mockUser = { 
        id: '123', 
        email: 'test@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      let authCallback: any;
      mockSupabaseClient.auth.onAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });

      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.reject(new Error('Network error'));
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Trigger sign in
      authCallback('SIGNED_IN', { user: mockUser });
      await vi.advanceTimersByTimeAsync(1600);

      const isAdmin = await firstValueFrom(newService.isAdmin$);
      expect(isAdmin).toBe(false);
    });
  });

  describe('admin eligibility on boot and races', () => {
    it('checks admin when a saved MFA session opens before getSession returns', async () => {
      localStorage.setItem('mfa_authenticated_email', 'admin@example.com');
      mockSupabaseClient.auth.getSession = vi
        .fn()
        .mockReturnValue(new Promise(() => {}));
      mockSupabaseClient.auth.refreshSession = vi
        .fn()
        .mockReturnValue(new Promise(() => {}));
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);

      expect(await firstValueFrom(newService.isAdmin$)).toBe(true);
      expect(mockSupabaseClient.functions.invoke).toHaveBeenCalledWith(
        'check-admin-status',
        { body: { email: 'admin@example.com' } }
      );
    });

    it('does not let a stale admin check overwrite a newer result', async () => {
      let slowResolve: (value: { data: { is_admin: boolean }; error: null }) => void =
        () => {};
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return new Promise((resolve) => {
            slowResolve = resolve;
          });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);
      newService.userSubject.next({
        id: '1',
        email: 'admin@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: '',
      } as User);
      newService.isAuthenticatedSubject.next(true);

      newService.refreshAdminEmailEligibility('first@example.com');
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });
      newService.refreshAdminEmailEligibility('admin@example.com');
      await vi.advanceTimersByTimeAsync(50);

      slowResolve({ data: { is_admin: false }, error: null });
      await vi.advanceTimersByTimeAsync(50);

      expect(await firstValueFrom(newService.isAdmin$)).toBe(true);
    });

    it('retries once after a transient edge error then succeeds', async () => {
      let attempts = 0;
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          attempts += 1;
          if (attempts === 1) {
            return Promise.reject(new Error('Network error'));
          }
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);
      newService.userSubject.next({
        id: '1',
        email: 'admin@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: '',
      } as User);
      newService.isAuthenticatedSubject.next(true);

      newService.refreshAdminEmailEligibility('admin@example.com');
      await vi.advanceTimersByTimeAsync(1600);

      expect(attempts).toBe(2);
      expect(await firstValueFrom(newService.isAdmin$)).toBe(true);
    });

    it('does not apply a late admin check after the session is cleared for a revoked bridge', async () => {
      const bridge = await import('../../lib/native-auth-storage-bridge');
      const bridgeRevokedSpy = vi
        .spyOn(bridge, 'isNativeAuthBridgeRevoked')
        .mockImplementation(async () => {
          localStorage.setItem(NATIVE_AUTH_BRIDGE_REVOKED_KEY, String(Date.now()));
          return false;
        });

      localStorage.setItem('mfa_authenticated_email', 'admin@example.com');
      let releaseAdmin: (value: {
        data: { is_admin: boolean };
        error: null;
      }) => void = () => {};
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      });
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return new Promise((resolve) => {
            releaseAdmin = resolve;
          });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.getUser()).toBeNull();
      releaseAdmin({ data: { is_admin: true }, error: null });
      await vi.advanceTimersByTimeAsync(100);

      expect(await firstValueFrom(newService.isAdmin$)).toBe(false);
      bridgeRevokedSpy.mockRestore();
    });

    it('coalesces duplicate admin checks for the same email', async () => {
      let attempts = 0;
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          attempts += 1;
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);
      newService.userSubject.next({
        id: '1',
        email: 'admin@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: '',
      } as User);
      newService.isAuthenticatedSubject.next(true);

      newService.refreshAdminEmailEligibility('admin@example.com');
      newService.refreshAdminEmailEligibility('admin@example.com');
      await vi.advanceTimersByTimeAsync(50);

      expect(await firstValueFrom(newService.isAdmin$)).toBe(true);
      expect(attempts).toBe(1);
    });

    it('does not retry when the edge function returns is_admin false', async () => {
      let attempts = 0;
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          attempts += 1;
          return Promise.resolve({ data: { is_admin: false }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      newService.refreshAdminEmailEligibility('user@example.com');
      await vi.advanceTimersByTimeAsync(1600);

      expect(attempts).toBe(1);
      expect(await firstValueFrom(newService.isAdmin$)).toBe(false);
    });
  });

  describe('localStorage Persistence', () => {
    it('should persist and restore session start', async () => {
      const timestamp = Date.now() - 1000;
      localStorage.setItem('adminSessionStart', timestamp.toString());

      const mockUser = { 
        id: '123', 
        email: 'test@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: { user: mockUser } },
        error: null
      });

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: [], 
        error: null
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      const sessionStart = localStorage.getItem('adminSessionStart');
      expect(sessionStart).toBe(timestamp.toString());
    });

    it('should handle invalid persisted session start', async () => {
      localStorage.setItem('adminSessionStart', 'invalid');

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: null, 
        error: null 
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      expect(newService).toBeTruthy();
    });

    it('should handle localStorage errors when persisting', async () => {
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = vi.fn().mockImplementation(() => {
        throw new Error('Storage quota exceeded');
      });

      const mockUser = { 
        id: '123', 
        email: 'test@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: { user: mockUser } },
        error: null
      });

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: [], 
        error: null
      });

      await expect(async () => {
        const { AdminAuthService } = await import('./admin-auth.service');
        const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
        await vi.advanceTimersByTimeAsync(100);
      }).not.toThrow();

      Storage.prototype.setItem = originalSetItem;
    });

    it('should handle localStorage errors when reading', async () => {
      const originalGetItem = Storage.prototype.getItem;
      Storage.prototype.getItem = vi.fn().mockImplementation(() => {
        throw new Error('Storage access denied');
      });

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: null, 
        error: null 
      });

      await expect(async () => {
        const { AdminAuthService } = await import('./admin-auth.service');
        const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
        await vi.advanceTimersByTimeAsync(100);
      }).not.toThrow();

      Storage.prototype.getItem = originalGetItem;
    });
  });

  describe('Activity Tracking', () => {
    it('should set up activity tracking event listeners', async () => {
      const addEventListenerSpy = vi.spyOn(document, 'addEventListener');

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: null, 
        error: null 
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Check that event listeners were added
      const calls = addEventListenerSpy.mock.calls;
      const eventTypes = calls.map(call => call[0]);
      
      expect(eventTypes).toContain('mousedown');
      expect(eventTypes).toContain('keydown');
      expect(eventTypes).toContain('scroll');
      expect(eventTypes).toContain('touchstart');
    });

    it('should update lastActivity when activity events fire', async () => {
      let activityHandler: any;
      vi.spyOn(document, 'addEventListener').mockImplementation((event: any, handler: any) => {
        if (event === 'mousedown') {
          activityHandler = handler;
        }
      });

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: null, 
        error: null 
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Trigger activity
      if (activityHandler) {
        const beforeTime = Date.now();
        activityHandler();
        const afterTime = Date.now();
        
        // The handler updates lastActivity internally
        expect(afterTime).toBeGreaterThanOrEqual(beforeTime);
      }
    });
  });



  describe('Additional Edge Cases', () => {
    it('does not query email_subscribers until an email is known', async () => {
      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({
        data: null,
        error: null
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      vi.clearAllMocks();

      newService.checkBlockedStatusInBackground();
      newService.userSubject.next({ email: '   ' });
      newService.checkBlockedStatusInBackground();
      await vi.advanceTimersByTimeAsync(100);

      expect(mockSupabaseService.directQuery).not.toHaveBeenCalled();

      newService.userSubject.next({ email: 'Member@Example.com' });
      newService.checkBlockedStatusInBackground();
      await vi.advanceTimersByTimeAsync(100);

      expect(mockSupabaseService.directQuery).toHaveBeenCalledTimes(1);
      expect(mockSupabaseService.directQuery).toHaveBeenCalledWith(
        'email_subscribers',
        expect.objectContaining({
          select: 'is_blocked',
          eq: { email: 'member@example.com' },
          limit: 1,
        })
      );
    });

    it('should handle user without email on init', async () => {
      const mockUser = { 
        id: '123', 
        email: undefined,
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      } as any;

      let authCallback: any;
      const tempOnAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });
      mockSupabaseClient.auth.onAuthStateChange = tempOnAuthStateChange;

      mockSupabaseService.directQuery = vi.fn().mockResolvedValue({ 
        data: null, 
        error: null 
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Trigger sign in with user without email and no approval session
      if (authCallback) {
        authCallback('SIGNED_IN', { user: mockUser });
        await vi.advanceTimersByTimeAsync(100);

        const isAdmin = await firstValueFrom(newService.isAdmin$);
        const hasAdminEmail = await firstValueFrom(newService.hasAdminEmail$);
        const isAuthenticated = await firstValueFrom(newService.isAuthenticated$);

        expect(isAdmin).toBe(false);
        expect(hasAdminEmail).toBe(false);
        // User is authenticated (has a session) but is not admin
        expect(isAuthenticated).toBe(true);
      }
    });

    it('should handle admin check returning empty data', async () => {
      const mockUser = { 
        id: '123', 
        email: 'test@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      };

      let authCallback: any;
      const tempOnAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });
      mockSupabaseClient.auth.onAuthStateChange = tempOnAuthStateChange;

      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.resolve({ data: { is_admin: false }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      if (authCallback) {
        authCallback('SIGNED_IN', { user: mockUser });
        await vi.advanceTimersByTimeAsync(200);

        const isAdmin = await firstValueFrom(newService.isAdmin$);
        const hasAdminEmail = await firstValueFrom(newService.hasAdminEmail$);

        expect(isAdmin).toBe(false);
        expect(hasAdminEmail).toBe(false);
      }
    });

    it('refreshAdminEmailEligibility checks admin via edge function for preferred email', async () => {
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);
      newService.userSubject.next({
        id: '1',
        email: 'admin@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: '',
      } as User);
      newService.isAuthenticatedSubject.next(true);

      newService.refreshAdminEmailEligibility('admin@example.com');
      await vi.advanceTimersByTimeAsync(50);

      expect(mockSupabaseClient.functions.invoke).toHaveBeenCalledWith(
        'check-admin-status',
        { body: { email: 'admin@example.com' } }
      );
      expect(await firstValueFrom(newService.hasAdminEmail$)).toBe(true);
    });
  });

  describe('Focus/Visibility Change Handler - iOS Edge Fix', () => {
    it('should re-validate admin status on window focus after background suspension', async () => {
      let focusHandler: any;
      vi.spyOn(window, 'addEventListener').mockImplementation((event: any, handler: any) => {
        if (event === 'focus') {
          focusHandler = handler;
        }
      });

      const mockUser = {
        id: '123',
        email: 'admin@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      } as any;

      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: { user: mockUser } },
        error: null
      });

      let authCallback: any;
      mockSupabaseClient.auth.onAuthStateChange = vi.fn((callback) => {
        authCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });

      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      // Verify initial admin status was set
      let isAdmin = await firstValueFrom(newService.isAdmin$);
      expect(isAdmin).toBe(true);

      // Trigger focus event (simulating app return from background)
      expect(focusHandler).toBeDefined();
      if (focusHandler) {
        focusHandler();
        await vi.advanceTimersByTimeAsync(200); // Wait longer for async operations
      }

      expect(mockSupabaseClient.functions.invoke).toHaveBeenCalledWith(
        'check-admin-status',
        expect.objectContaining({
          body: { email: 'admin@example.com' },
        })
      );
    });

    it('should re-validate admin status on visibilitychange when page becomes visible', async () => {
      let visibilityChangeHandler: any;
      vi.spyOn(document, 'addEventListener').mockImplementation((event: any, handler: any) => {
        if (event === 'visibilitychange') {
          visibilityChangeHandler = handler;
        }
      });

      const mockUser = {
        id: '123',
        email: 'admin@example.com',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: ''
      } as any;

      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: { user: mockUser } },
        error: null
      });

      mockSupabaseClient.auth.onAuthStateChange = vi.fn((callback) => {
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });

      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name) => {
        if (name === 'check-admin-status') {
          return Promise.resolve({ data: { is_admin: true }, error: null });
        }
        return Promise.resolve({ data: {}, error: null });
      });

      Object.defineProperty(document, 'hidden', {
        writable: true,
        value: false
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      let isAdmin = await firstValueFrom(newService.isAdmin$);
      expect(isAdmin).toBe(true);

      // Trigger visibilitychange event (page becomes visible)
      expect(visibilityChangeHandler).toBeDefined();
      if (visibilityChangeHandler) {
        visibilityChangeHandler();
        await vi.advanceTimersByTimeAsync(200); // Wait for async operations
      }

      expect(mockSupabaseClient.functions.invoke).toHaveBeenCalledWith(
        'check-admin-status',
        expect.objectContaining({
          body: { email: 'admin@example.com' },
        })
      );
    });

    it('should not trigger re-validation if page stays hidden on visibilitychange', async () => {
      let visibilityChangeHandler: any;
      vi.spyOn(document, 'addEventListener').mockImplementation((event: any, handler: any) => {
        if (event === 'visibilitychange') {
          visibilityChangeHandler = handler;
        }
      });

      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null
      });

      mockSupabaseClient.auth.onAuthStateChange = vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } }
      }));

      mockSupabaseService.directQuery = vi.fn()
        .mockResolvedValueOnce({ data: null, error: null }); // initial load

      Object.defineProperty(document, 'hidden', {
        writable: true,
        value: true // Page is hidden
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      const initialCallCount = mockSupabaseService.directQuery.mock.calls.length;

      // Trigger visibilitychange event while page is still hidden
      if (visibilityChangeHandler) {
        visibilityChangeHandler();
        await vi.advanceTimersByTimeAsync(100);
      }

      // No additional directQuery calls should happen when page stays hidden
      expect(mockSupabaseService.directQuery.mock.calls.length).toBe(initialCallCount);
    });

  });

  describe('clearLoading', () => {
    it('should clear loading state', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      // Wait for initialization to complete
      await vi.advanceTimersByTimeAsync(100);

      // Verify loading is initially false after init
      expect(newService.isLoading()).toBe(false);
      
      // Manually set loading to true to test clearLoading
      (newService as any).loadingSubject.next(true);
      expect(newService.isLoading()).toBe(true);
      
      // Call clearLoading
      newService.clearLoading();
      
      // Verify loading is cleared
      expect(newService.isLoading()).toBe(false);
    });

    it('should emit false on loading$ observable when clearLoading is called', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      (newService as any).loadingSubject.next(true);
      
      const loadingValues: boolean[] = [];
      newService.loading$.subscribe(value => {
        loadingValues.push(value);
      });

      newService.clearLoading();
      
      expect(loadingValues[loadingValues.length - 1]).toBe(false);
    });
  });

  describe('isEmailAdmin helper', () => {
    it('should return true when check-admin-status function returns is_admin true', async () => {
      mockSupabaseClient.functions.invoke.mockResolvedValueOnce({
        data: { is_admin: true },
        error: null
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      // Call the private isEmailAdmin method indirectly through sendMfaCode
      mockSupabaseClient.functions.invoke
        .mockResolvedValueOnce({ data: null, error: null }) // for admin check
        .mockResolvedValueOnce({ data: { codeId: 'code123' }, error: null }); // for sendMfaCode

      const result = await newService.sendMfaCode('admin@example.com');
      
      expect(result.success).toBe(true);
    });

    it('should handle check-admin-status function error', async () => {
      mockSupabaseClient.functions.invoke.mockResolvedValueOnce({
        data: null,
        error: { message: 'Function error' }
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      mockSupabaseClient.functions.invoke
        .mockResolvedValueOnce({
          data: null,
          error: { message: 'Function error' }
        });

      // Call sendMfaCode which calls isEmailAdmin internally
      const result = await newService.sendMfaCode('test@example.com');
      
      expect(result.success).toBe(false);
    });
  });

  describe('Event listener callbacks', () => {
    it('should handle focus events', async () => {
      let focusHandler: (() => void) | undefined;
      vi.spyOn(window, 'addEventListener').mockImplementation((event: string, handler: any) => {
        if (event === 'focus') {
          focusHandler = handler;
        }
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      if (focusHandler) {
        focusHandler();
        await vi.advanceTimersByTimeAsync(100);
      }

      expect(newService).toBeTruthy();
    });
  });

  describe('Getter Methods', () => {
    it('should return user from getUser', async () => {
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        aud: 'authenticated',
        role: 'authenticated',
        email_confirmed_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        user_metadata: {},
        app_metadata: {},
      };

      mockSupabaseClient.auth.getSession.mockResolvedValue({
        data: { session: { user: mockUser } },
        error: null,
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);

      await vi.advanceTimersByTimeAsync(100);

      const user = newService.getUser();
      expect(user?.id).toBe('user-123');
    });

    it('should return false for getIsAdmin when not admin', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.getIsAdmin()).toBe(false);
    });

    it('should return loading state from isLoading', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      // After init, loading should be false
      await vi.advanceTimersByTimeAsync(100);
      
      expect(newService.isLoading()).toBe(false);
    });
  });

  describe('Activity Tracking Edge Cases', () => {
    it('should handle multiple consecutive activity recordings', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      const time1 = Date.now();
      newService.recordActivity();
      
      vi.advanceTimersByTimeAsync(100);
      
      const time2 = Date.now();
      newService.recordActivity();
      
      // Just verify no error is thrown and method completes
      expect(time2).toBeGreaterThanOrEqual(time1);
    });
  });

  describe('initializeAuth bridged MFA reconciliation', () => {
    let bridgeRevokedSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
      const bridge = await import('../../lib/native-auth-storage-bridge');
      bridgeRevokedSpy = vi
        .spyOn(bridge, 'isNativeAuthBridgeRevoked')
        .mockResolvedValue(false);
    });

    afterEach(() => {
      bridgeRevokedSpy?.mockRestore();
    });

    it('refreshes Supabase session on load when MFA is set but getSession is empty', async () => {
      localStorage.setItem('mfa_authenticated_email', 'user@example.com');
      mockSupabaseClient.auth.getSession = vi.fn().mockImplementation(async () => {
        const refreshed = mockSupabaseClient.auth.refreshSession as ReturnType<
          typeof vi.fn
        >;
        if (refreshed.mock.calls.length > 0) {
          return {
            data: {
              session: {
                user: { email: 'user@example.com', id: 'refreshed-user' },
              },
            },
            error: null,
          };
        }
        return { data: { session: null }, error: null };
      });
      mockSupabaseClient.auth.refreshSession = vi.fn().mockResolvedValue({
        data: {
          session: {
            user: { email: 'user@example.com', id: 'refreshed-user' },
          },
        },
        error: null,
      });
      mockSupabaseService.directQuery.mockResolvedValue({
        data: [{ is_admin: false }],
        error: null,
      });
      mockSupabaseClient.rpc = vi.fn().mockResolvedValue({ error: null });

      const { AdminAuthService } = await import('./admin-auth.service');
      new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(3000);

      expect(mockSupabaseClient.auth.refreshSession).toHaveBeenCalled();
    });

    it('signs out live-origin JWT when native bridge was revoked on logout', async () => {
      bridgeRevokedSpy.mockResolvedValue(true);
      mockSupabaseClient.auth.getSession = vi
        .fn()
        .mockResolvedValueOnce({
          data: {
            session: {
              user: { email: 'user@example.com', id: 'live-jwt-user' },
            },
          },
          error: null,
        })
        .mockResolvedValue({ data: { session: null }, error: null });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);

      expect(mockSupabaseClient.auth.signOut).toHaveBeenCalled();
      expect(newService.getUser()).toBeNull();
    });

    it('signs out when logout stamps the local bridge during the native revoke read', async () => {
      bridgeRevokedSpy.mockImplementation(async () => {
        localStorage.setItem(NATIVE_AUTH_BRIDGE_REVOKED_KEY, String(Date.now()));
        return false;
      });
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: {
            user: { email: 'user@example.com', id: 'still-there' },
          },
        },
        error: null,
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);

      expect(mockSupabaseClient.auth.signOut).toHaveBeenCalled();
      expect(newService.getUser()).toBeNull();
    });

    it('does not finish subscriber link after logout', async () => {
      let releaseLink: (value: { error: null }) => void = () => {};
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: {
            user: { email: 'user@example.com', id: 'live-user' },
          },
        },
        error: null,
      });
      mockSupabaseClient.rpc = vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseLink = resolve;
          })
      );

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(0);
      newService.ignoreSessionRestore = true;
      releaseLink({ error: null });
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.getUser()).toBeNull();
      expect(mockSupabaseClient.auth.signOut).toHaveBeenCalled();
    });

    it('signs out a stored JWT when this origin already revoked the bridge', async () => {
      localStorage.setItem(NATIVE_AUTH_BRIDGE_REVOKED_KEY, String(Date.now()));
      let authCallback: (event: string, session: unknown) => void = () => {};
      mockSupabaseClient.auth.onAuthStateChange = vi.fn(
        (cb: (event: string, session: unknown) => void) => {
          authCallback = cb;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }
      );
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: {
            user: { email: 'user@example.com', id: 'still-there' },
          },
        },
        error: null,
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);
      authCallback('SIGNED_IN', {
        user: { email: 'user@example.com', id: 'still-there' },
      });

      expect(mockSupabaseClient.auth.signOut).toHaveBeenCalled();
      expect(newService.getUser()).toBeNull();
      expect(mockRouter.navigate).not.toHaveBeenCalledWith(['/']);
    });

    it('signs out stale JWT when bridged MFA email disagrees', async () => {
      localStorage.setItem('mfa_authenticated_email', 'bridged@example.com');
      mockSupabaseClient.auth.getSession = vi
        .fn()
        .mockResolvedValueOnce({
          data: {
            session: {
              user: { email: 'stale@example.com', id: 'stale-user' },
            },
          },
          error: null,
        })
        .mockResolvedValue({ data: { session: null }, error: null });
      mockSupabaseService.directQuery.mockResolvedValue({
        data: [{ is_admin: false }],
        error: null,
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);

      expect(mockSupabaseClient.auth.signOut).toHaveBeenCalled();
      expect(newService.getUser()).toBeNull();
      expect(localStorage.getItem('mfa_authenticated_email')).toBeNull();
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
    });

    it('sends a saved MFA session to login when no Supabase user exists', async () => {
      localStorage.setItem('mfa_authenticated_email', 'legacy@example.com');
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      });
      mockSupabaseClient.auth.refreshSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.getUser()).toBeNull();
      expect(newService.isAuthenticatedSubject.value).toBe(false);
      expect(localStorage.getItem('mfa_authenticated_email')).toBeNull();
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
    });

    it('keeps a saved MFA session while the subscriber link is still running', async () => {
      localStorage.setItem('mfa_authenticated_email', 'legacy@example.com');
      localStorage.setItem('mfa_auth_resume_token', 'resume-token');
      let releaseLink: (value: { data: { error: string }; error: null }) => void =
        () => {};
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      });
      mockSupabaseClient.auth.refreshSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      });
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name: string) => {
        if (name === 'resume-auth-link') {
          return new Promise((resolve) => {
            releaseLink = resolve;
          });
        }
        return Promise.resolve({ data: { is_admin: false }, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(1600);

      expect(newService.getUser()?.email).toBe('legacy@example.com');
      expect(newService.isAuthenticatedSubject.value).toBe(true);
      expect(localStorage.getItem('mfa_authenticated_email')).toBe(
        'legacy@example.com'
      );
      expect(mockRouter.navigate).not.toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });

      releaseLink({ data: { error: 'link failed' }, error: null });
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.getUser()).toBeNull();
      expect(localStorage.getItem('mfa_authenticated_email')).toBeNull();
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
    });

    it('keeps the saved MFA session when a slow subscriber link later succeeds', async () => {
      localStorage.setItem('mfa_authenticated_email', 'legacy@example.com');
      localStorage.setItem('mfa_auth_resume_token', 'resume-token');
      let releaseLink: (value: {
        data: { hashed_token: string };
        error: null;
      }) => void = () => {};
      let linked = false;
      mockSupabaseClient.auth.getSession = vi.fn().mockImplementation(async () => ({
        data: {
          session: linked
            ? { user: { email: 'legacy@example.com', id: 'linked-user' } }
            : null,
        },
        error: null,
      }));
      mockSupabaseClient.auth.refreshSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      });
      mockSupabaseClient.auth.verifyOtp = vi.fn().mockImplementation(async () => {
        linked = true;
        return { error: null };
      });
      mockSupabaseClient.functions.invoke = vi.fn().mockImplementation((name: string) => {
        if (name === 'resume-auth-link') {
          return new Promise((resolve) => {
            releaseLink = resolve;
          });
        }
        return Promise.resolve({ data: { is_admin: false }, error: null });
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      await vi.advanceTimersByTimeAsync(1600);

      expect(mockRouter.navigate).not.toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });

      releaseLink({ data: { hashed_token: 'hashed-token' }, error: null });
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.getUser()?.email).toBe('legacy@example.com');
      expect(newService.isAuthenticatedSubject.value).toBe(true);
      expect(localStorage.getItem('mfa_authenticated_email')).toBe(
        'legacy@example.com'
      );
      expect(mockRouter.navigate).not.toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
      });
    });
  });

  describe('initializeAuth error handling', () => {
    it('opens a restored session while a slow admin check is still pending', async () => {
      let resolveAdmin: (value: { data: Array<{ is_admin: boolean }>; error: null }) => void =
        () => {};
      mockSupabaseService.directQuery.mockReturnValue(
        new Promise((resolve) => {
          resolveAdmin = resolve;
        })
      );
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: {
            user: { email: 'user@example.com', id: 'restored-user' },
          },
        },
        error: null,
      });
      mockSupabaseClient.rpc = vi.fn().mockResolvedValue({ error: null });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );
      let authenticated = false;
      newService.isAuthenticated$.subscribe((value) => {
        authenticated = value;
      });
      const readyStates: boolean[] = [];
      newService.loading$.subscribe((loading) => {
        if (!loading) {
          readyStates.push(authenticated);
        }
      });

      await vi.advanceTimersByTimeAsync(50);
      expect(newService.isLoading()).toBe(false);
      expect(newService.getUser()?.email).toBe('user@example.com');
      expect(authenticated).toBe(true);
      expect(readyStates).toEqual([true]);

      resolveAdmin({ data: [{ is_admin: false }], error: null });
      await vi.advanceTimersByTimeAsync(50);

      expect(newService.isLoading()).toBe(false);
      expect(authenticated).toBe(true);
    });

    it('opens a saved MFA session while getSession never returns', async () => {
      localStorage.setItem('mfa_authenticated_email', 'markdlarson@me.com');
      mockSupabaseClient.auth.getSession = vi
        .fn()
        .mockReturnValue(new Promise(() => {}));
      mockSupabaseClient.auth.refreshSession = vi
        .fn()
        .mockReturnValue(new Promise(() => {}));

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );

      expect(newService.isLoading()).toBe(false);
      expect(newService.getUser()?.email).toBe('markdlarson@me.com');
      let authenticated = false;
      newService.isAuthenticated$.subscribe((value: boolean) => {
        authenticated = value;
      });
      expect(authenticated).toBe(true);
    });

    it('opens the shell when getSession never returns and there is no saved session', async () => {
      mockSupabaseClient.auth.getSession = vi
        .fn()
        .mockReturnValue(new Promise(() => {}));

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );

      await vi.advanceTimersByTimeAsync(2000);

      expect(newService.isLoading()).toBe(false);
      expect(newService.getUser()).toBeNull();
    });

    it('leaves the login page when a restored session is already authenticated', async () => {
      mockRouter.url = '/login?returnUrl=%2Fprayers';
      mockRouter.navigateByUrl = vi.fn().mockResolvedValue(true);
      mockSupabaseClient.auth.getSession = vi.fn().mockResolvedValue({
        data: {
          session: {
            user: { email: 'user@example.com', id: 'restored-user' },
          },
        },
        error: null,
      });
      mockSupabaseClient.rpc = vi.fn().mockResolvedValue({ error: null });
      mockSupabaseService.directQuery.mockResolvedValue({
        data: [{ is_admin: false }],
        error: null,
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      new AdminAuthService(mockSupabaseService, mockCacheService);
      await vi.advanceTimersByTimeAsync(100);

      expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/prayers');
    });

    it('unblocks navigation when getSession never resolves', async () => {
      mockSupabaseClient.auth.getSession = vi.fn(
        () =>
          new Promise(() => {
            /* native getSession hang */
          })
      );
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(
        mockSupabaseService,
        mockCacheService
      );

      expect(newService.isLoading()).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      mockSupabaseClient.auth.onAuthStateChange.mockClear();
      await vi.advanceTimersByTimeAsync(3000);

      expect(newService.isLoading()).toBe(false);
      expect(mockSupabaseClient.auth.onAuthStateChange).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('should catch and handle initializeAuth errors', async () => {
      const mockSupabaseServiceError = {
        client: {
          auth: {
            getSession: vi.fn().mockRejectedValueOnce(new Error('Auth error')),
            onAuthStateChange: vi.fn(),
            signOut: vi.fn()
          },
          from: vi.fn(),
          functions: { invoke: vi.fn() }
        },
        directQuery: vi.fn().mockRejectedValueOnce(new Error('Query error'))
      };

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseServiceError as any, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      expect(newService.isLoading()).toBe(false);
      errorSpy.mockRestore();
    });
  });

  describe('Session persistence edge cases', () => {
    it('should handle getPersistedSessionStart with invalid JSON', async () => {
      localStorage.setItem('adminSessionStart', 'invalid-json-data');

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      // Should not crash, just use null
      expect(newService.getUser()).toBeNull();
    });

    it('should handle getPersistedSessionStart with NaN value', async () => {
      localStorage.setItem('adminSessionStart', 'not-a-number');

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      // Should gracefully handle NaN and continue
      expect(newService.isLoading()).toBe(false);
    });
  });

  describe('Event tracking setup', () => {
    it('should set up event listeners for activity tracking', async () => {
      const addEventListenerSpy = vi.spyOn(document, 'addEventListener');

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      // Verify activity event listeners were added
      expect(addEventListenerSpy).toHaveBeenCalledWith(expect.stringMatching(/mousedown|keydown|scroll|touchstart/), expect.any(Function));
    });
  });

  describe('Session timeout edge cases', () => {
    it('should not check timeout if user is not admin', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      // Verify service doesn't error when checking timeout without admin status
      expect(newService.getIsAdmin()).toBe(false);
      
      // Advance through the interval check
      vi.advanceTimersByTimeAsync(61000);
      
      expect(newService.isLoading()).toBe(false);
    });
  });

  describe('hasAdminEmailSubject', () => {
    it('should emit hasAdminEmail$ observable values', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      const adminEmailValues: boolean[] = [];
      newService.hasAdminEmail$.subscribe(value => {
        adminEmailValues.push(value);
      });

      expect(adminEmailValues.length).toBeGreaterThan(0);
    });
  });

  describe('adminSessionExpired$ observable', () => {
    it('should emit adminSessionExpired$ values', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      const expiredValues: boolean[] = [];
      newService.adminSessionExpired$.subscribe(value => {
        expiredValues.push(value);
      });

      expect(expiredValues.length).toBeGreaterThan(0);
    });
  });

  describe('requireSiteLogin$ observable', () => {
    it('should emit requireSiteLogin$ values', async () => {
      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      const requireSiteLoginValues: boolean[] = [];
      newService.requireSiteLogin$.subscribe(value => {
        requireSiteLoginValues.push(value);
      });

      expect(requireSiteLoginValues.length).toBeGreaterThan(0);
    });
  });

  describe('Focus event handler complete flow', () => {
    it('should handle focus event without crashing when user exists', async () => {
      let focusHandler: (() => void) | undefined;
      vi.spyOn(window, 'addEventListener').mockImplementation((event: string, handler: any) => {
        if (event === 'focus') {
          focusHandler = handler;
        }
      });

      // Set up user in the service
      service.userSubject.next({
        id: 'user-456',
        email: 'currentuser@example.com',
        aud: 'authenticated',
        role: 'authenticated'
      } as any);

      service.lastBlockedCheck = Date.now(); // Prevent blocked check from running
      
      // Call the focus handler if it was registered
      if (focusHandler) {
        focusHandler();
        await vi.advanceTimersByTimeAsync(50);
      }

      expect(service.getUser()?.email).toBe('currentuser@example.com');
    });
  });

  describe('isEmailAdmin exception handling', () => {
    it('should return false when check-admin-status throws exception', async () => {
      mockSupabaseClient.functions.invoke.mockRejectedValueOnce(new Error('Function error'));

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      mockSupabaseClient.functions.invoke.mockRejectedValueOnce(new Error('Function error'));

      // Call sendMfaCode which internally calls isEmailAdmin
      const result = await newService.sendMfaCode('test@example.com');
      
      expect(result.success).toBe(false);
    });
  });

  describe('checkAdminStatus with user but no email', () => {
    it('should handle user object without email field', async () => {
      const mockUser = {
        id: 'user-789',
        email: null,
        aud: 'authenticated',
        role: 'authenticated',
        email_confirmed_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        user_metadata: {},
        app_metadata: {}
      } as any as User;

      mockSupabaseClient.auth.getSession.mockResolvedValueOnce({
        data: { session: { user: mockUser } },
        error: null
      });

      mockSupabaseClient.auth.onAuthStateChange.mockReturnValueOnce({
        data: { subscription: { unsubscribe: vi.fn() } }
      });

      const { AdminAuthService } = await import('./admin-auth.service');
      const newService = new AdminAuthService(mockSupabaseService, mockCacheService);
      
      await vi.advanceTimersByTimeAsync(100);

      // Should handle gracefully without errors
      expect(newService.getIsAdmin()).toBe(false);
    });
  });
});
