import { Injectable, inject, Injector, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable } from 'rxjs';
import { hasSupabaseJwtSession } from '../../lib/supabase-jwt-readiness';
import { SupabaseService } from './supabase.service';
import { SupabaseDataAccessGateService } from './supabase-data-access-gate.service';
import { CacheService } from './cache.service';
import { PlanningCenterListService } from './planning-center-list.service';
import { PushNotificationService } from './push-notification.service';
import { PrayerEncouragementService } from './prayer-encouragement.service';
import { PrayerGroupService } from './prayer-group.service';
import { BadgeReadStateService } from './badge-read-state.service';
import {
  BADGE_READ_PRAYERS_DATA_KEY,
  BADGE_READ_PROMPTS_DATA_KEY } from '../lib/badge-cache';
import { clearUserScopedLocalStorageOnLogout } from '../lib/user-local-storage-logout';
import { resetAppearanceForLoggedOutView } from '../lib/logged-out-appearance';
import type { Session, User } from '@supabase/supabase-js';
import { completeMfaVerifySupabaseLink } from '../../lib/admin-auth-mfa-verify';
import { relinkMfaAfterSupabaseSessionCleared } from '../../lib/admin-auth-on-auth-state-change';
import {
  finishSubscriberLinkRestore as finishSubscriberLinkRestoreFlow,
  runDedupedSubscriberAuthLinkOnLoad } from '../../lib/admin-auth-subscriber-restore';
import {
  VERIFY_CODE_LINK_AUTH_SESSION,
  
  persistAuthResumeTokenFromVerifyResponse } from '../../lib/auth-session-link';
import {
  ADMIN_SESSION_START_STORAGE_KEY,
  LOGIN_PATH,
  MFA_AUTHENTICATED_EMAIL_STORAGE_KEY,
  MFA_LOGIN_CODE_ID_KEY,
  MFA_LOGIN_CODE_USER_EMAIL_KEY,
  
  openLoginPageNow } from '../../lib/auth-storage-keys';
import {
  buildMfaMockUser,
  completeRestoredAuthSession as completeRestoredAuthSessionFlow } from '../../lib/admin-auth-session-restore';
import {
  ADMIN_CHECK_RETRY_MS,
  APPROVAL_ADMIN_EMAIL_STORAGE_KEY,
  APPROVAL_SESSION_VALIDATED_STORAGE_KEY,
  adminCheckEmailFromSources,
  approvalSessionEmailToRecheck,
  blockedCheckEmail,
  blockedCheckIsDue,
  isAdminFromEdgePayload,
  normalizedAdminEmail,
  requireSiteLoginEnabled,
  shouldPublishAdminEligibility as shouldPublishAdminEligibilityFromState,
  subscriberRowIsBlocked } from '../../lib/admin-auth-eligibility';
import {
  AUTH_STATE_SIGNED_OUT_CACHE_CATEGORIES,
  LOGOUT_CACHE_CATEGORIES,
  logoutUserEmail,
  planAfterAccessTokenRevoke } from '../../lib/admin-auth-logout-plan';
import {
  authErrorMessage,
  mfaVerifyDataErrorMessage,
  mfaHashedTokenWasMinted,
  mfaVerifyTransportErrorMessage,
  missingMfaSessionResult } from '../../lib/admin-auth-mfa-result';
import {
  parsePersistedSessionStart,
  restoredLoginDestination,
  shouldOpenShellBeforeSubscriberLink,
  USER_ACTIVITY_DOM_EVENTS } from '../../lib/admin-auth-session-shell';
import {
  readStoredAccessTokenFromEntries,
  supabaseAuthTokenKeysToRemove } from '../../lib/admin-auth-stored-session';
import {
  clearMfaAuthLocalStorage,
  clearNativeAuthBridge,
  isLocalAuthBridgeRevoked,
  isNativeAuthBridgeRevoked,
  markLocalAuthSessionActive,
  mfaEmailConflictsWithSession,
  persistNativeAuthBridgeFromLocalStorage,
  readLocalAuthSessionAt,
  revokeLocalAuthBridge } from '../../lib/native-auth-storage-bridge';

/** getSession on the iOS WebView can hang; the site guard will not render until loading$ is false. */
const AUTH_INIT_STEP_MS = 1500;

/**
 * siteAuthGuard paints nothing while loading$ stays true. Restore may still be
 * in flight (hung signOut, Preferences, subscriber link). Open the shell anyway.
 */
const AUTH_RESTORE_BUDGET_MS = 2500;

function withAuthStepDeadline<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(`[AdminAuth] ${label} timed out after ${AUTH_INIT_STEP_MS}ms`)
      );
    }, AUTH_INIT_STEP_MS);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

@Injectable({
  providedIn: 'root'
})
export class AdminAuthService {
  private userSubject = new BehaviorSubject<User | null>(null);
  private isAdminSubject = new BehaviorSubject<boolean>(false);
  private hasAdminEmailSubject = new BehaviorSubject<boolean>(false);
  private isAuthenticatedSubject = new BehaviorSubject<boolean>(false);
  private loadingSubject = new BehaviorSubject<boolean>(true);
  /** False while a signed-in user's admin edge check is still in flight. */
  private adminEligibilityResolvedSubject = new BehaviorSubject<boolean>(true);
  private requireSiteLoginSubject = new BehaviorSubject<boolean>(false);
  private adminSessionExpiredSubject = new BehaviorSubject<boolean>(false);
  private lastActivity = Date.now();
  private sessionStart: number | null = null;
  private adminSessionStart: number | null = null;
  private lastBlockedCheck = 0;
  /**
   * User tapped log out. Hung getSession/signOut must not sign them back in
   * or bounce them off /login via leaveLoginAfterRestoredSession.
   */
  private ignoreSessionRestore = false;
  /** Bumped on logout and on a successful code login so an older logout tail stops. */
  private sessionEpoch = 0;
  /** Latest admin eligibility check; stale in-flight results must not overwrite newer ones. */
  private adminEligibilityEpoch = 0;
  private readonly subscriberAuthLinkByEmail = new Map<string, Promise<boolean>>();
  private readonly inFlightAdminEligibility = new Map<string, Promise<boolean>>();
  private restoreBudgetTimer: ReturnType<typeof setTimeout> | undefined;

  public user$ = this.userSubject.asObservable();
  public isAdmin$ = this.isAdminSubject.asObservable();
  public hasAdminEmail$ = this.hasAdminEmailSubject.asObservable();
  public isAuthenticated$ = this.isAuthenticatedSubject.asObservable();

  isUserAuthenticated(): boolean {
    return this.isAuthenticatedSubject.value;
  }
  public loading$ = this.loadingSubject.asObservable();
  public adminEligibilityResolved$ =
    this.adminEligibilityResolvedSubject.asObservable();
  public requireSiteLogin$ = this.requireSiteLoginSubject.asObservable();

  get dataAccessReady$(): Observable<boolean> {
    return this.dataAccessGate.ready$;
  }
  public adminSessionExpired$ = this.adminSessionExpiredSubject.asObservable();

  private router = inject(Router);
  private injector = inject(Injector);
  private ngZone = inject(NgZone, { optional: true });
  private readonly dataAccessGate = inject(SupabaseDataAccessGateService);

  constructor(
    private supabase: SupabaseService,
    private cacheService: CacheService
  ) {
    this.dataAccessGate.registerTimeoutHandler(async () => {
      console.warn(
        '[AdminAuth] Timed out waiting for Supabase JWT; signing out'
      );
      await this.logout();
    });
    this.dataAccessGate.bindAuthenticatedStream(this.isAuthenticated$);
    this.initializeAuth().catch(error => {
      console.error('[AdminAuth] initializeAuth failed:', error);
      this.releaseAuthShell();
    });
  }

  private armRestoreBudget(): void {
    this.restoreBudgetTimer = setTimeout(() => {
      if (!this.loadingSubject.value) {
        return;
      }
      console.warn(
        '[AdminAuth] Session restore budget elapsed; opening the shell'
      );
      this.loadingSubject.next(false);
    }, AUTH_RESTORE_BUDGET_MS);
  }

  private disarmRestoreBudget(): void {
    if (this.restoreBudgetTimer !== undefined) {
      clearTimeout(this.restoreBudgetTimer);
      this.restoreBudgetTimer = undefined;
    }
  }

  /**
   * The home route stays blank until loading$ is false. Call this as soon as
   * the signed-in bit is known, and again from the restore finally.
   */
  private releaseAuthShell(): void {
    this.disarmRestoreBudget();
    if (this.loadingSubject.value) {
      this.loadingSubject.next(false);
    }
    this.leaveLoginAfterRestoredSession();
  }

  /** Resolve when signed-in users have a Supabase JWT for PostgREST (or user is logged out). */
  async waitForDataAccessReady(): Promise<void> {
    await this.dataAccessGate.waitForReady();
  }

  /** After MFA verify: link Supabase JWT before login flows hit RLS-gated tables. */
  async prepareLoginDataAccess(email: string): Promise<void> {
    const normalized = email.toLowerCase().trim();
    if (!normalized) {
      return;
    }
    await this.ensureSubscriberAuthOnLoad(normalized);
    await this.dataAccessGate.refresh();
    if (this.dataAccessGate.isReady) {
      return;
    }
    if (this.isAuthenticatedSubject.value) {
      await this.logout({ skipNavigation: false });
      throw new Error(
        'Could not establish a secure session. Please try signing in again.'
      );
    }
  }

  private async refreshDataAccessReady(): Promise<void> {
    await this.dataAccessGate.refresh();
  }

  /** Logout won, including a same-origin revoke stamped while init was awaiting native I/O. */
  private logoutBlocksSessionRestore(): boolean {
    return this.ignoreSessionRestore || isLocalAuthBridgeRevoked();
  }

  /** A logout must stick even if restore or onAuthStateChange still has a session. */
  private acceptRestoredUser(user: User): void {
    if (this.ignoreSessionRestore) {
      return;
    }
    this.userSubject.next(user);
  }

  private acceptAuthenticated(value: boolean): void {
    if (value && this.ignoreSessionRestore) {
      return;
    }
    this.isAuthenticatedSubject.next(value);
  }

  /** Returning native sessions often have MFA email before getSession answers. */
  private applyLocalMfaSessionIfPresent(): void {
    if (this.ignoreSessionRestore || isLocalAuthBridgeRevoked()) {
      return;
    }
    const mfaEmail =
      localStorage.getItem(MFA_AUTHENTICATED_EMAIL_STORAGE_KEY)?.trim() ?? '';
    if (!mfaEmail) {
      return;
    }
    this.acceptRestoredUser(buildMfaMockUser(mfaEmail));
    this.acceptAuthenticated(true);
    if (!this.sessionStart) {
      this.sessionStart = this.getPersistedSessionStart() || Date.now();
      this.persistSessionStart(this.sessionStart);
    }
    this.refreshAdminEmailEligibility(mfaEmail);
  }

  private invalidateAdminEligibilityChecks(): void {
    this.adminEligibilityEpoch += 1;
    this.inFlightAdminEligibility.clear();
    if (this.isAuthenticatedSubject.value) {
      this.adminEligibilityResolvedSubject.next(false);
    }
  }

  private clearRestoredSessionSubjects(): void {
    const shellAlreadyOpen = !this.loadingSubject.value;
    this.invalidateAdminEligibilityChecks();
    this.userSubject.next(null);
    this.isAdminSubject.next(false);
    this.hasAdminEmailSubject.next(false);
    this.adminEligibilityResolvedSubject.next(true);
    this.acceptAuthenticated(false);
    this.sessionStart = null;
    this.persistSessionStart(null);
    if (shellAlreadyOpen) {
      void this.router.navigate(['/login']);
    }
  }

  private async signOutBounded(label: string): Promise<void> {
    try {
      await withAuthStepDeadline(this.supabase.client.auth.signOut(), label);
    } catch (error) {
      console.warn(`[AdminAuth] ${label} failed:`, error);
    }
  }

  private async initializeAuth(): Promise<void> {
    // siteAuthGuard reads the first loading$ false. A local MFA session is
    // marked signed in before that, so the shell opens on home. A later
    // restore still calls leaveLoginAfterRestoredSession if the guard
    // already sent the user to /login.
    this.armRestoreBudget();
    try {
    this.applyLocalMfaSessionIfPresent();
    if (this.isAuthenticatedSubject.value) {
      this.releaseAuthShell();
    }
    let session: Session | null = null;
    try {
      const sessionResult = await withAuthStepDeadline(
        this.supabase.client.auth.getSession(),
        'getSession'
      );
      session = sessionResult.data.session;
    } catch (error) {
      console.warn(
        '[AdminAuth] getSession failed; continuing signed out:',
        error
      );
    }

    const nativeBridgeRevoked = await isNativeAuthBridgeRevoked();
    const authBridgeRevoked =
      isLocalAuthBridgeRevoked() || nativeBridgeRevoked;
    if (authBridgeRevoked) {
      clearMfaAuthLocalStorage();
      this.clearRestoredSessionSubjects();
      if (session) {
        console.warn(
          '[AdminAuth] Auth bridge revoked; clearing Supabase session'
        );
        await this.signOutBounded('signOut after revoke');
        session = null;
      }
    }

    const bridgedMfaEmail = localStorage.getItem(
      MFA_AUTHENTICATED_EMAIL_STORAGE_KEY
    );
    if (
      !authBridgeRevoked &&
      session?.user &&
      mfaEmailConflictsWithSession(bridgedMfaEmail, session.user.email)
    ) {
      console.warn(
        '[AdminAuth] Supabase session does not match bridged MFA email; clearing stale JWT'
      );
      await this.signOutBounded('signOut stale JWT');
      session = null;
    }

    const mfaEmail = bridgedMfaEmail?.trim() ?? '';
    if (!session && mfaEmail && !authBridgeRevoked) {
      let refreshed: { session: Session | null } = { session: null };
      let refreshError: { message: string } | null = null;
      try {
        const refreshResult = await withAuthStepDeadline(
          this.supabase.client.auth.refreshSession(),
          'refreshSession'
        );
        refreshed = refreshResult.data;
        refreshError = refreshResult.error;
      } catch (error) {
        console.warn('[AdminAuth] refreshSession failed:', error);
        refreshError = {
          message: authErrorMessage(error, 'refreshSession failed') };
      }
      if (refreshError) {
        console.debug(
          '[AdminAuth] No Supabase session to refresh for MFA user:',
          refreshError.message
        );
      } else if (refreshed.session) {
        const refreshedEmail = refreshed.session.user.email?.toLowerCase().trim();
        if (refreshedEmail === mfaEmail.toLowerCase()) {
          session = refreshed.session;
        } else {
          console.warn(
            '[AdminAuth] Refreshed JWT email does not match MFA; clearing session'
          );
          await this.signOutBounded('signOut mismatched refresh');
          session = null;
        }
      }
    }

    if (
      shouldOpenShellBeforeSubscriberLink({
        isAuthenticated: this.isAuthenticatedSubject.value,
        hasSessionUser: Boolean(session?.user),
        hasMfaEmail: Boolean(mfaEmail) })
    ) {
      this.releaseAuthShell();
    }

    const linkTargetEmail = session?.user?.email?.trim() || mfaEmail;

    if (linkTargetEmail && !this.logoutBlocksSessionRestore()) {
      if (mfaEmail) {
        console.log(
          '[AdminAuth] Restoring MFA authenticated session for:',
          mfaEmail
        );
      }
      const restoreEpoch = this.sessionEpoch;
      let subscriberLinkSettled = false;
      let linkSucceeded = false;
      const subscriberLink = this.ensureSubscriberAuthOnLoad(linkTargetEmail)
        .then((ok) => {
          linkSucceeded = ok;
          return ok;
        })
        .finally(() => {
          subscriberLinkSettled = true;
        });
      try {
        await withAuthStepDeadline(subscriberLink, 'subscriber link');
      } catch (error) {
        console.warn('[AdminAuth] Subscriber link skipped:', error);
      }

      if (subscriberLinkSettled) {
        await this.finishSubscriberLinkRestore(
          session,
          mfaEmail,
          restoreEpoch,
          linkSucceeded
        );
      } else if (this.logoutBlocksSessionRestore()) {
        await this.signOutBounded('signOut after logout during restore');
      } else {
        // The link is still running. A missing session is not proof yet.
        if (session?.user) {
          await this.completeRestoredAuthSession(session.user);
        }
        void subscriberLink.then(
          (ok) =>
            this.finishSubscriberLinkRestore(session, mfaEmail, restoreEpoch, ok),
          () =>
            this.finishSubscriberLinkRestore(
              session,
              mfaEmail,
              restoreEpoch,
              false
            )
        );
      }
    }

    // Listen for auth state changes. Do not await Supabase inside this callback:
    // it runs under the auth lock, and a nested call deadlocks signOut().
    this.supabase.client.auth.onAuthStateChange((_event, session) => {
      
      if (session?.user) {
        if (this.ignoreSessionRestore || isLocalAuthBridgeRevoked()) {
          return;
        }
        this.acceptRestoredUser(session.user);
        // Check admin status but don't block on failure
        this.checkAdminStatus(session.user).catch(error => {
          console.error('[AdminAuth] Error checking admin status on state change:', error);
        });
        this.acceptAuthenticated(true);

        if (!this.sessionStart) {
          this.sessionStart = Date.now();
          this.persistSessionStart(this.sessionStart);
        }
      } else {
        if (this.ignoreSessionRestore) {
          return;
        }
        const mfaEmail =
          localStorage.getItem(MFA_AUTHENTICATED_EMAIL_STORAGE_KEY)?.trim() ??
          '';
        if (mfaEmail) {
          void relinkMfaAfterSupabaseSessionCleared({
            mfaEmail,
            ensureSubscriberAuthOnLoad: (email) =>
              this.ensureSubscriberAuthOnLoad(email),
            refreshDataAccessReady: () => this.refreshDataAccessReady(),
            hasSupabaseJwt: () => hasSupabaseJwtSession(this.supabase.client),
            isUserAuthenticated: () => this.isAuthenticatedSubject.value,
            logout: () => this.logout() });
          return;
        }

        const userEmail = this.userSubject.value?.email;

        this.userSubject.next(null);
        this.isAdminSubject.next(false);
        this.acceptAuthenticated(false);
        this.sessionStart = null;
        this.persistSessionStart(null);

        for (const category of AUTH_STATE_SIGNED_OUT_CACHE_CATEGORIES) {
          this.cacheService.invalidateCategory(category);
        }

        if (userEmail) {
          localStorage.removeItem(`last_activity_update_${userEmail}`);
        }

        setTimeout(() => {
          void this.clearBadgeReadStateForLogout(userEmail);
        }, 0);
      }
    });

    // Track user activity
    this.trackUserActivity();

    // Refresh lightweight checks when the window regains focus so we don't block rendering
    window.addEventListener('focus', () => {
      this.checkBlockedStatusInBackground();
      
      // Re-validate admin status on focus after background suspension (iOS Edge issue)
      const currentUser = this.userSubject.value;
      if (currentUser) {
        this.checkAdminStatus(currentUser).catch(error => {
          console.error('Error re-validating admin status on focus:', error);
        });
      }
    });

    // Also handle visibilitychange event for iOS app background/foreground transitions
    // This fires before focus on some iOS browsers
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        console.log('[AdminAuth] App became visible, re-validating admin state');
        // Re-validate admin status when app returns from background
        const currentUser = this.userSubject.value;
        if (currentUser) {
          this.checkAdminStatus(currentUser).catch(error => {
            console.error('Error re-validating admin status on visibility change:', error);
          });
        }
        
        // Check approval session
        const approvalEmail = approvalSessionEmailToRecheck(
          localStorage.getItem(APPROVAL_ADMIN_EMAIL_STORAGE_KEY),
          localStorage.getItem(APPROVAL_SESSION_VALIDATED_STORAGE_KEY)
        );
        if (approvalEmail) {
          this.isEmailAdmin(approvalEmail).then(isAdmin => {
            this.isAdminSubject.next(isAdmin);
            this.hasAdminEmailSubject.next(isAdmin);
          }).catch(error => {
            console.error('Error re-validating approval session on visibility change:', error);
          });
        }
      }
    });

    // Set up session timeout checks
    this.setupSessionTimeouts();
    } finally {
      // Ensure loading is cleared on all code paths (success/error)
      this.releaseAuthShell();
      console.log('[AdminAuth] Session restore finished');
    }
  }

  /**
   * A restored session must not sit on the login page. The guard may already
   * have opened /login if loading$ was cleared early.
   */
  private leaveLoginAfterRestoredSession(): void {
    if (this.ignoreSessionRestore || !this.isAuthenticatedSubject.value) {
      return;
    }
    const destination = restoredLoginDestination(this.router.url);
    if (destination === null) {
      return;
    }
    void this.router.navigateByUrl(destination);
  }

  /**
   * Safety API to clear loading state when external flows need a fallback
   */
  public clearLoading(): void {
    this.loadingSubject.next(false);
  }

  /**
   * Dual-run: create/link Supabase Auth for MFA-only sessions without forcing re-login.
   */
  private async completeRestoredAuthSession(user: User): Promise<void> {
    await completeRestoredAuthSessionFlow(user, {
      setUser: (next) => this.acceptRestoredUser(next),
      checkAdminStatus: (next) => this.checkAdminStatus(next),
      onAdminCheckFailed: () => {
        const epoch = ++this.adminEligibilityEpoch;
        this.publishAdminEligibility(false, epoch);
      },
      setAuthenticated: (value) => this.acceptAuthenticated(value),
      getPersistedSessionStart: () => this.getPersistedSessionStart(),
      persistSessionStart: (timestamp) => {
        this.sessionStart = timestamp;
        this.persistSessionStart(timestamp);
      } });
  }

  /**
   * Decide church-code login only after the subscriber link has settled.
   * A newer login or logout owns the session and this restore must not replace it.
   */
  private async finishSubscriberLinkRestore(
    session: Session | null,
    mfaEmail: string,
    restoreEpoch: number,
    linkSucceeded: boolean
  ): Promise<void> {
    await finishSubscriberLinkRestoreFlow(
      session,
      mfaEmail,
      restoreEpoch,
      linkSucceeded,
      {
        getSessionEpoch: () => this.sessionEpoch,
        logoutBlocksSessionRestore: () => this.logoutBlocksSessionRestore(),
        signOutBounded: (label) => this.signOutBounded(label),
        getSession: async () => {
          const afterResult = await withAuthStepDeadline(
            this.supabase.client.auth.getSession(),
            'getSession after link'
          );
          return afterResult.data.session;
        },
        logout: () => this.logout(),
        completeRestoredAuthSession: (user) =>
          this.completeRestoredAuthSession(user) }
    );
  }

  private async ensureSubscriberAuthOnLoad(email: string): Promise<boolean> {
    return runDedupedSubscriberAuthLinkOnLoad(
      email,
      this.subscriberAuthLinkByEmail,
      this.supabase.client
    );
  }

  private resolveAdminCheckEmail(user?: User | null): string {
    return adminCheckEmailFromSources({
      userEmail: user?.email,
      mfaEmail: localStorage.getItem(MFA_AUTHENTICATED_EMAIL_STORAGE_KEY),
      cachedLoginEmail: localStorage.getItem('prayerapp_user_email') });
  }

  /**
   * Re-check whether the signed-in email is an admin (edge function; works from Capacitor origins).
   * Optional `preferredEmail` matches Settings footer resolution when auth user email is stale.
   */
  public refreshAdminEmailEligibility(preferredEmail?: string): void {
    const email =
      preferredEmail?.trim() ||
      this.resolveAdminCheckEmail(this.userSubject.value);
    if (!email || this.ignoreSessionRestore) {
      return;
    }
    void this.applyAdminEmailEligibility(email);
  }

  private shouldPublishAdminEligibility(epoch: number): boolean {
    return shouldPublishAdminEligibilityFromState({
      epoch,
      currentEpoch: this.adminEligibilityEpoch,
      ignoreSessionRestore: this.ignoreSessionRestore,
      logoutBlocksSessionRestore: this.logoutBlocksSessionRestore(),
      isAuthenticated: this.isAuthenticatedSubject.value,
      hasUser: Boolean(this.userSubject.value) });
  }

  private publishAdminEligibility(isAdmin: boolean, epoch: number): void {
    if (!this.shouldPublishAdminEligibility(epoch)) {
      return;
    }
    const emit = (): void => {
      this.isAdminSubject.next(isAdmin);
      this.hasAdminEmailSubject.next(isAdmin);
      this.adminEligibilityResolvedSubject.next(true);
      if (isAdmin) {
        this.leaveLoginAfterRestoredSession();
      }
    };
    if (this.ngZone) {
      this.ngZone.run(emit);
    } else {
      emit();
    }
  }

  private async fetchAdminStatusFromEdge(email: string): Promise<boolean> {
    const { data, error } = await this.supabase.client.functions.invoke(
      'check-admin-status',
      { body: { email } }
    );

    if (error) {
      console.error('[AdminAuth] Error checking admin status:', error);
      throw error;
    }

    console.log('[AdminAuth] Admin check result:', data);
    return isAdminFromEdgePayload(data);
  }

  private async applyAdminEmailEligibility(email: string): Promise<boolean> {
    const normalizedEmail = normalizedAdminEmail(email);
    if (!normalizedEmail) {
      return false;
    }

    const inFlight = this.inFlightAdminEligibility.get(normalizedEmail);
    if (inFlight) {
      return inFlight;
    }

    const epoch = ++this.adminEligibilityEpoch;
    this.adminEligibilityResolvedSubject.next(false);
    const run = this.runAdminEligibilityCheck(normalizedEmail, epoch);
    const shared = run.finally(() => {
      if (this.inFlightAdminEligibility.get(normalizedEmail) === shared) {
        this.inFlightAdminEligibility.delete(normalizedEmail);
      }
    });
    this.inFlightAdminEligibility.set(normalizedEmail, shared);
    return shared;
  }

  private async runAdminEligibilityCheck(
    normalizedEmail: string,
    epoch: number
  ): Promise<boolean> {
    const runCheck = async (): Promise<boolean> =>
      this.fetchAdminStatusFromEdge(normalizedEmail);

    try {
      const isAdmin = await runCheck();
      this.publishAdminEligibility(isAdmin, epoch);
      return isAdmin;
    } catch (firstError) {
      if (epoch !== this.adminEligibilityEpoch) {
        return false;
      }
      console.warn(
        '[AdminAuth] Admin check failed; retrying once:',
        firstError
      );
      await new Promise<void>((resolve) => {
        setTimeout(resolve, ADMIN_CHECK_RETRY_MS);
      });
      if (epoch !== this.adminEligibilityEpoch) {
        return false;
      }
      try {
        const isAdmin = await runCheck();
        this.publishAdminEligibility(isAdmin, epoch);
        return isAdmin;
      } catch (retryError) {
        console.error('[AdminAuth] Admin status retry failed:', retryError);
        this.publishAdminEligibility(false, epoch);
        return false;
      }
    }
  }

  private async checkAdminStatus(user: User): Promise<void> {
    const email = this.resolveAdminCheckEmail(user);
    if (!email) {
      const epoch = ++this.adminEligibilityEpoch;
      this.publishAdminEligibility(false, epoch);
      if (!user?.email) {
        this.acceptAuthenticated(false);
      }
      return;
    }

    await this.applyAdminEmailEligibility(email);
  }

  checkBlockedStatusInBackground(returnUrl?: string): void {
    const email = blockedCheckEmail(this.userSubject.value?.email);
    if (!email) {
      return;
    }

    const now = Date.now();
    if (!blockedCheckIsDue(now, this.lastBlockedCheck)) {
      return;
    }
    this.lastBlockedCheck = now;

    // Fire and forget – do not block UI rendering
    this.supabase.directQuery<{ is_blocked: boolean }>(
      'email_subscribers',
      {
        select: 'is_blocked',
        eq: { email },
        limit: 1,
        timeout: 5000
      }
    ).then(({ data, error }) => {
      if (error) {
        console.warn('[AdminAuth] Block check skipped due to error:', error);
        return;
      }

      const isBlocked = subscriberRowIsBlocked(data);
      if (isBlocked) {
        console.log('[AdminAuth] User is blocked - logging out');
        void this.logout({ skipNavigation: true });
        this.router.navigate(['/login'], {
          queryParams: {
            returnUrl: returnUrl || '/',
            blocked: 'true'
          }
        });
      }
    }).catch(error => {
      console.warn('[AdminAuth] Block check exception:', error);
    });
  }

  private trackUserActivity(): void {
    USER_ACTIVITY_DOM_EVENTS.forEach(event => {
      document.addEventListener(event, () => {
        this.lastActivity = Date.now();
      });
    });
  }

  /**
   * Record user activity to prevent inactivity timeout
   * Call this whenever user interacts with the admin panel
   */
  recordActivity(): void {
    this.lastActivity = Date.now();
  }

  private setupSessionTimeouts(): void {
    // Admin sessions now stay active indefinitely, matching normal user behavior
    // Sessions are maintained via Supabase auth and manual logout only
  }

  private getPersistedSessionStart(): number | null {
    try {
      return parsePersistedSessionStart(
        localStorage.getItem(ADMIN_SESSION_START_STORAGE_KEY)
      );
    } catch (e) {
      console.error('Error reading session start:', e);
    }
    return null;
  }

  private persistSessionStart(timestamp: number | null): void {
    try {
      if (timestamp === null) {
        localStorage.removeItem(ADMIN_SESSION_START_STORAGE_KEY);
      } else {
        localStorage.setItem(ADMIN_SESSION_START_STORAGE_KEY, timestamp.toString());
      }
    } catch (e) {
      console.error('Error persisting session start:', e);
    }
  }

  /**
   * Send MFA code via email for admin login (replaces magic link)
   */
  async sendMfaCode(email: string): Promise<{ success: boolean; error?: string; codeId?: string }> {
    try {
      console.log('[AdminAuth] Requesting MFA code for:', email);
      
      // Check if site-wide protection is enabled by fetching from database
      const { data: settings } = await this.supabase.client
        .from('admin_settings')
        .select('require_site_login')
        .eq('id', 1)
        .maybeSingle();
      
      const siteProtectionEnabled = requireSiteLoginEnabled(settings);
      console.log('[AdminAuth] Site protection enabled:', siteProtectionEnabled);
      
      // If site protection is enabled, allow any email
      // Otherwise, only allow admin emails
      if (!siteProtectionEnabled) {
        const isAdmin = await this.isEmailAdmin(email);
        if (!isAdmin) {
          return { success: false, error: 'Email address is not authorized for admin access' };
        }
      }

      // Use existing send-verification-code function with admin_login action
      const { data, error } = await this.supabase.client.functions.invoke('send-verification-code', {
        body: {
          email,
          actionType: 'admin_login',
          actionData: { timestamp: new Date().toISOString() }
        }
      });

      if (error) {
        console.error('[AdminAuth] Send verification code error:', error);
        return { success: false, error: error.message };
      }

      if (data.error) {
        console.error('[AdminAuth] Verification code service error:', data.error);
        return { success: false, error: data.error };
      }

      // Store the code ID for verification
      const codeId = data.codeId;
      if (codeId) {
        localStorage.setItem(MFA_LOGIN_CODE_ID_KEY, codeId);
        localStorage.setItem(MFA_LOGIN_CODE_USER_EMAIL_KEY, email);
      }

      console.log('[AdminAuth] MFA code sent successfully via Graph API');
      return { success: true, codeId };
    } catch (error) {
      console.error('[AdminAuth] Unexpected error sending MFA code:', error);
      return {
        success: false,
        error: authErrorMessage(error, 'Unknown error')
      };
    }
  }

  /**
   * Check if email is in admin list
   */
  private async isEmailAdmin(email: string): Promise<boolean> {
    try {
      return await this.fetchAdminStatusFromEdge(email);
    } catch (error) {
      console.error('[AdminAuth] Exception checking admin status:', error);
      return false;
    }
  }

  /**
   * Verify MFA code (uses existing verify-code function)
   */
  async verifyMfaCode(code: string): Promise<{ success: boolean; error?: string; isAdmin?: boolean }> {
    try {
      console.log('[AdminAuth] Verifying MFA code');
      
      const codeId = localStorage.getItem(MFA_LOGIN_CODE_ID_KEY);
      const email = localStorage.getItem(MFA_LOGIN_CODE_USER_EMAIL_KEY);
      
      if (!codeId || !email) {
        return missingMfaSessionResult();
      }

      // Use existing verify-code function
      const { data, error } = await this.supabase.client.functions.invoke('verify-code', {
        body: {
          codeId,
          code,
          [VERIFY_CODE_LINK_AUTH_SESSION]: true }
      });

      if (error) {
        console.error('[AdminAuth] Verify code error:', error);
        return { success: false, error: mfaVerifyTransportErrorMessage() };
      }

      if (data.error) {
        console.error('[AdminAuth] Code verification failed:', data.error);
        return { success: false, error: mfaVerifyDataErrorMessage(data.error) };
      }

      this.sessionEpoch += 1;
      markLocalAuthSessionActive();
      persistAuthResumeTokenFromVerifyResponse(data);

      const linkResult = await completeMfaVerifySupabaseLink(
        this.supabase.client,
        email,
        data
      );
      if (!linkResult.ok) {
        this.removeStoredSupabaseSession();
        await this.signOutBounded('signOut stale JWT after MFA');
        if (!mfaHashedTokenWasMinted(data.hashed_token)) {
          return { success: true, isAdmin: false };
        }
        return { success: false, error: linkResult.error };
      }
      const linkedUser = linkResult.user;
      this.ignoreSessionRestore = false;
      localStorage.setItem(MFA_AUTHENTICATED_EMAIL_STORAGE_KEY, email);
      this.acceptRestoredUser(linkedUser);
      this.acceptAuthenticated(true);

      const isAdmin = await this.applyAdminEmailEligibility(email);

      if (isAdmin) {
        this.adminSessionStart = Date.now();
        this.adminSessionExpiredSubject.next(false);
      }

      // Store MFA authenticated email for session restoration after browser restart
      localStorage.setItem(MFA_AUTHENTICATED_EMAIL_STORAGE_KEY, email);
      void persistNativeAuthBridgeFromLocalStorage();

      // Invalidate personal prayers cache on login to ensure fresh data
      // This prevents stale personal prayer data from being displayed if cache wasn't properly cleared on previous logout
      this.cacheService.invalidateCategory('personalPrayers');

      // Clean up
      localStorage.removeItem(MFA_LOGIN_CODE_ID_KEY);
      localStorage.removeItem(MFA_LOGIN_CODE_USER_EMAIL_KEY);

      console.log('[AdminAuth] MFA verification successful, session created (isAdmin:', isAdmin, ')');
      return { success: true, isAdmin };
    } catch (error) {
      console.error('[AdminAuth] Unexpected error verifying MFA:', error);
      return {
        success: false,
        error: authErrorMessage(error, 'Unknown error')
      };
    }
  }

  /**
   * Logout current user.
   * Navigation happens as soon as the local session and shared caches are cleared.
   * signOut and Preferences can hang on iOS; they must not leave the user on a wiped home page.
   * A code login that finishes first cancels that tail so it cannot revoke the new session.
   * skipNavigation is for the blocked-user path, which adds its own query params.
   */
  async logout(options?: { skipNavigation?: boolean }): Promise<void> {
    const userEmail = logoutUserEmail(
      this.userSubject.value?.email,
      localStorage.getItem(MFA_AUTHENTICATED_EMAIL_STORAGE_KEY)
    );
    const epoch = ++this.sessionEpoch;
    this.ignoreSessionRestore = true;
    const loggedOutToken = this.readStoredAccessToken();
    const sessionAtLogout = readLocalAuthSessionAt();

    const goToLogin = (): void => {
      if (options?.skipNavigation) {
        return;
      }
      const navigate = (): void => {
        void this.router.navigate([LOGIN_PATH], { replaceUrl: true }).then((opened) => {
          if (opened) {
            return;
          }
          openLoginPageNow();
        });
      };
      // Capacitor plugin callbacks resume outside Angular. Without this, iOS
      // can change the URL and leave the wiped home page on screen.
      if (this.ngZone) {
        this.ngZone.run(navigate);
      } else {
        navigate();
      }
    };

    try {
      // Do not wait on native I/O before leaving home. Push and badge flush
      // can hang on iOS and leave the wiped personal tab on screen.
      void this.removeDeviceTokenInBackground();
      void this.clearBadgeReadStateForLogout(userEmail);

      if (this.sessionEpoch !== epoch) {
        await this.revokeLoggedOutAccessToken(loggedOutToken, epoch);
        return;
      }

      this.invalidateAdminEligibilityChecks();
      this.userSubject.next(null);
      this.isAdminSubject.next(false);
      this.hasAdminEmailSubject.next(false);
      this.acceptAuthenticated(false);
      this.sessionStart = null;
      this.persistSessionStart(null);

      clearUserScopedLocalStorageOnLogout(userEmail);
      resetAppearanceForLoggedOutView(this.injector);

      this.invalidateLogoutCaches(userEmail);
      if (this.sessionEpoch === epoch && this.ignoreSessionRestore) {
        revokeLocalAuthBridge(sessionAtLogout);
      }
      goToLogin();

      if (this.sessionEpoch !== epoch) {
        if (!this.ignoreSessionRestore) {
          markLocalAuthSessionActive();
        }
        await this.revokeLoggedOutAccessToken(loggedOutToken, epoch);
        return;
      }
      await this.revokeLoggedOutAccessToken(loggedOutToken, epoch);
      if (this.sessionEpoch !== epoch) {
        return;
      }
      await clearNativeAuthBridge();
    } catch (error) {
      console.error('Error during logout:', error);
      if (this.sessionEpoch === epoch) {
        goToLogin();
      }
    }
  }

  private invalidateLogoutCaches(userEmail: string | null): void {
    for (const category of LOGOUT_CACHE_CATEGORIES) {
      this.cacheService.invalidateCategory(category);
    }
    if (userEmail) {
      try {
        this.injector.get(PlanningCenterListService).invalidateForUser(userEmail);
      } catch {
        // Ignore if service not yet available
      }
    }
    try {
      const prayerEncouragement = this.injector.get(PrayerEncouragementService);
      prayerEncouragement.clearCooldownKeys();
    } catch {
      // Ignore if service not available
    }
    try {
      this.injector.get(PrayerGroupService).resetSessionState();
    } catch {
      // Ignore if service not available
    }
  }

  /**
   * Revoke the access token captured when logout started. A newer login may
   * still be exchanging its OTP, so signOut() runs only when that login has
   * not started. Storage for the old token is removed either way.
   */
  private async revokeLoggedOutAccessToken(
    loggedOutToken: string | null,
    epoch: number
  ): Promise<void> {
    let token = loggedOutToken;
    if (!token && this.sessionEpoch === epoch) {
      token = await this.readSessionAccessToken();
      if (this.sessionEpoch !== epoch) {
        token = loggedOutToken;
      }
    }
    if (token) {
      await this.revokeAccessToken(token);
    }
    const current = this.readStoredAccessToken();
    const plan = planAfterAccessTokenRevoke({
      epoch,
      currentEpoch: this.sessionEpoch,
      revokedToken: token,
      currentStoredToken: current });
    if (plan.removeStoredSession) {
      this.removeStoredSupabaseSession();
    }
    if (plan.signOut) {
      await this.signOutBounded('signOut on logout');
    }
  }

  private removeStoredSupabaseSession(): void {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key) {
        keys.push(key);
      }
    }
    for (const key of supabaseAuthTokenKeysToRemove(keys)) {
      localStorage.removeItem(key);
    }
  }

  private readStoredAccessToken(): string | null {
    try {
      const entries: [string, string | null][] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key) {
          entries.push([key, localStorage.getItem(key)]);
        }
      }
      return readStoredAccessTokenFromEntries(entries);
    } catch (error) {
      console.warn('[AdminAuth] Could not read stored access token:', error);
    }
    return null;
  }

  private async readSessionAccessToken(): Promise<string | null> {
    try {
      const { data } = await withAuthStepDeadline(
        this.supabase.client.auth.getSession(),
        'logout getSession'
      );
      return data.session?.access_token ?? null;
    } catch (error) {
      console.warn('[AdminAuth] logout getSession failed:', error);
      return null;
    }
  }

  private async revokeAccessToken(accessToken: string): Promise<void> {
    try {
      await withAuthStepDeadline(
        fetch(`${this.supabase.getSupabaseUrl()}/auth/v1/logout`, {
          method: 'POST',
          headers: {
            apikey: this.supabase.getSupabaseKey(),
            Authorization: `Bearer ${accessToken}` } }),
        'logout token'
      );
    } catch (error) {
      console.warn('[AdminAuth] Token logout failed:', error);
    }
  }

  private removeDeviceTokenInBackground(): void {
    try {
      const pushService = this.injector.get(PushNotificationService);
      void withAuthStepDeadline(
        pushService.removeDeviceToken(),
        'remove device token'
      );
    } catch {
      // Ignore if push service not available (e.g. web)
    }
  }

  private async clearBadgeReadStateForLogout(
    userEmail: string | null | undefined
  ): Promise<void> {
    if (!userEmail) {
      localStorage.removeItem(BADGE_READ_PRAYERS_DATA_KEY);
      localStorage.removeItem(BADGE_READ_PROMPTS_DATA_KEY);
      return;
    }

    try {
      const badgeReadState = this.injector.get(BadgeReadStateService);
      await badgeReadState.flushBeforeLogout(userEmail);
      badgeReadState.invalidateForEmail(userEmail);
    } catch {
      // Ignore if service not yet available
    }

    localStorage.removeItem(BADGE_READ_PRAYERS_DATA_KEY);
    localStorage.removeItem(BADGE_READ_PROMPTS_DATA_KEY);
  }

  /**
   * Get current user
   */
  getUser(): User | null {
    return this.userSubject.value;
  }

  /**
   * Check if current user is admin
   */
  getIsAdmin(): boolean {
    return this.isAdminSubject.value;
  }

  /**
   * Check if auth is loading
   */
  isLoading(): boolean {
    return this.loadingSubject.value;
  }

  /**
   * Reload site protection setting from database
   */
  async reloadSiteProtectionSetting(): Promise<void> {
    try {
      const { data, error } = await this.supabase.directQuery<Array<{
        require_site_login: boolean;
      }>>('admin_settings', {
        select: 'require_site_login',
        eq: { id: 1 },
        limit: 1,
        timeout: 10000
      });

      if (!error && data && data[0]) {
        this.requireSiteLoginSubject.next(requireSiteLoginEnabled(data[0]));
      }
    } catch (error) {
      console.error('Error reloading site protection setting:', error);
    }
  }
}
