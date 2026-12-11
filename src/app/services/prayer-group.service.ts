import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject, distinctUntilChanged, map } from 'rxjs';
import { messageFromFunctionsInvokeError } from '../lib/edge-function-invoke-error';
import {
  GROUP_PRAYER_CATALOG_CACHE_KEY,
  groupPrayerCatalogCacheMatchesViewer,
  type GroupPrayerCatalogSnapshot,
} from '../lib/prayer-group-catalog-load';
import { runGroupPrayerCatalogLoad } from '../lib/prayer-group-catalog-load-wire';
import { CacheService } from './cache.service';
import { SupabaseService } from './supabase.service';
import { UserSessionService } from './user-session.service';
import {
  isPrayerGroupsFeatureEnabled,
  prayerGroupCatalogSessionGateKey,
} from '../lib/prayer-groups-feature';
import { type PrayerGroupRole } from '../lib/prayer-group-owners';
import type { GroupFilterMode } from '../lib/home-group-catalog';
import {
  catalogHasLoadedSnapshot,
  catalogLoadErrorMessage,
  catalogOwnerEmailFromGateKey,
  GROUP_PRAYER_AUTHOR_ONLY_ANSWERED_MESSAGE,
  isGroupPrayerAnsweredUpdateDenied,
  leavePrayerGroupSucceeded,
  shouldNotifyPrayerAnswered,
  signedOutSessionError,
} from '../../lib/prayer-group-decisions';
import {
  indexActiveGroupMembers,
  normalizePrayerGroupSummary,
  prayerGroupSummariesForViewer,
  viewerEmailFromAuthSession,
  type ActiveGroupMemberRow,
  type GroupMembershipListRow,
} from '../../lib/prayer-group-rows';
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
} from '../../lib/prayer-group-writes';

export { prayerGroupSummariesForViewer };

export interface PrayerGroupSummary {
  id: string;
  name: string;
  color: string;
  role: PrayerGroupRole;
  memberCount: number;
  updatesRequesterOnly: boolean;
  answeredRequesterOnly: boolean;
  prayForDisabled: boolean;
}

export type PrayerGroupSettingsPatch = Pick<
  PrayerGroupSummary,
  'updatesRequesterOnly' | 'answeredRequesterOnly' | 'prayForDisabled'
>;

export interface PrayerGroupMemberRow {
  user_email: string;
  role: PrayerGroupRole;
  name: string | null;
}

export type PrayerGroupInviteResult = {
  emailError: string | null;
};

export interface GroupPrayerRow {
  id: string;
  group_id: string;
  title: string;
  description: string | null;
  prayer_for: string;
  requester: string;
  email: string;
  status: 'current' | 'answered';
  date_requested: string;
  prayed_for_count: number;
  created_at: string;
  updated_at: string;
}

export interface GroupPrayerUpdateRow {
  id: string;
  group_prayer_id: string;
  content: string;
  author: string;
  author_email: string;
  mark_as_answered: boolean;
  created_at: string;
  updated_at: string;
}

@Injectable({ providedIn: 'root' })
export class PrayerGroupService {
  /** Reloads group prayers after a create, update, or delete. */
  readonly changed$ = new Subject<void>();
  /** Re-applies a pending `groupId` deep link without a full catalog reload. */
  readonly groupDeepLinkApply$ = new Subject<void>();
  /** Group chosen on the Groups tab, used when Request opens there. */
  preferredGroupId: string | null = null;
  /** Groups tab chip filter for Pray → presentation handoff. */
  groupsTabFilterMode: GroupFilterMode = 'current';
  groupsTabSelectedGroupId: string | null = null;
  private readonly groupsTabReturnAppliedSubject = new Subject<void>();
  readonly groupsTabReturnApplied$ =
    this.groupsTabReturnAppliedSubject.asObservable();
  /** Prayer id from `?prayerId=` while on the Group tab; applied when the catalog is ready. */
  pendingPrayerDeepLinkId: string | null = null;

  private readonly groupsSubject = new BehaviorSubject<PrayerGroupSummary[]>([]);
  private readonly prayersSubject = new BehaviorSubject<GroupPrayerRow[]>([]);
  private readonly updatesSubject = new BehaviorSubject<GroupPrayerUpdateRow[]>([]);
  private readonly loadingSubject = new BehaviorSubject<boolean>(true);
  private readonly errorSubject = new BehaviorSubject<string | null>(null);

  readonly groups$ = this.groupsSubject.asObservable();
  readonly prayers$ = this.prayersSubject.asObservable();
  readonly updates$ = this.updatesSubject.asObservable();
  readonly loading$ = this.loadingSubject.asObservable();
  readonly error$ = this.errorSubject.asObservable();

  private readonly membersByGroupId = new Map<string, PrayerGroupMemberRow[]>();
  private catalogLoadToken = 0;
  private catalogDbFetchComplete = false;
  private catalogOwnerEmail: string | null = null;
  private sessionWired = false;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly cache: CacheService,
    private readonly userSessionService: UserSessionService,
  ) {
    this.changed$.subscribe(() => {
      void this.loadCatalog(true);
    });
    this.wireSessionCatalogLoads();
  }

  getGroupsSnapshot(): PrayerGroupSummary[] {
    return this.groupsSubject.value;
  }

  getPrayersSnapshot(): GroupPrayerRow[] {
    return this.prayersSubject.value;
  }

  getUpdatesSnapshot(): GroupPrayerUpdateRow[] {
    return this.updatesSubject.value;
  }

  hasCatalogSnapshot(): boolean {
    return catalogHasLoadedSnapshot({
      dbFetchComplete: this.catalogDbFetchComplete,
      groupCount: this.groupsSubject.value.length,
      prayerCount: this.prayersSubject.value.length,
    });
  }

  async loadCatalog(silentRefresh = false): Promise<void> {
    if (
      !isPrayerGroupsFeatureEnabled(this.userSessionService.getCurrentSession())
    ) {
      this.catalogLoadToken += 1;
      this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
      this.groupsSubject.next([]);
      this.prayersSubject.next([]);
      this.updatesSubject.next([]);
      this.loadingSubject.next(false);
      this.catalogDbFetchComplete = false;
      return;
    }
    const token = ++this.catalogLoadToken;
    this.errorSubject.next(null);
    try {
      await runGroupPrayerCatalogLoad(
      {
        readCache: () => {
          const viewerEmail =
            this.userSessionService.getCurrentSession()?.email ?? null;
          const cached = this.cache.get<GroupPrayerCatalogSnapshot>(
            GROUP_PRAYER_CATALOG_CACHE_KEY,
          );
          if (!groupPrayerCatalogCacheMatchesViewer(cached, viewerEmail)) {
            if (cached) {
              this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
            }
            return null;
          }
          return cached;
        },
        writeCache: (snapshot) => {
          this.cache.set(GROUP_PRAYER_CATALOG_CACHE_KEY, snapshot);
        },
        invalidateCache: () => {
          this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
        },
        setLoading: (loading) => {
          if (token === this.catalogLoadToken) {
            this.loadingSubject.next(loading);
          }
        },
        markFetchComplete: () => {
          if (token === this.catalogLoadToken) {
            this.catalogDbFetchComplete = true;
          }
        },
        publishSnapshot: (snapshot) => {
          if (token !== this.catalogLoadToken) {
            return;
          }
          this.groupsSubject.next(snapshot.groups);
          this.prayersSubject.next(snapshot.prayers);
          this.updatesSubject.next(snapshot.updates);
          this.groupDeepLinkApply$.next();
        },
        fetchFromDb: () => this.fetchCatalogFromDb(),
      },
      silentRefresh,
    );
    } catch (err: unknown) {
      if (token !== this.catalogLoadToken) {
        return;
      }
      const cached = this.readCatalogCacheForCurrentViewer();
      if (cached) {
        this.publishCatalogSnapshot(cached);
        return;
      }
      this.errorSubject.next(catalogLoadErrorMessage(err));
      this.loadingSubject.next(false);
    }
  }

  private wireSessionCatalogLoads(): void {
    if (this.sessionWired) {
      return;
    }
    this.sessionWired = true;
    this.userSessionService.userSession$
      .pipe(
        map((session) => prayerGroupCatalogSessionGateKey(session)),
        distinctUntilChanged(),
      )
      .subscribe((gateKey) => {
        if (!gateKey) {
          this.resetSessionState();
          return;
        }
        const email = catalogOwnerEmailFromGateKey(gateKey);
        if (this.catalogOwnerEmail !== null && this.catalogOwnerEmail !== email) {
          this.resetSessionState();
        }
        void this.loadCatalog(false);
        this.catalogOwnerEmail = email;
      });
  }

  private readCatalogCacheForCurrentViewer(): GroupPrayerCatalogSnapshot | null {
    const viewerEmail = this.userSessionService.getCurrentSession()?.email ?? null;
    const cached = this.cache.get<GroupPrayerCatalogSnapshot>(
      GROUP_PRAYER_CATALOG_CACHE_KEY,
    );
    if (!groupPrayerCatalogCacheMatchesViewer(cached, viewerEmail)) {
      return null;
    }
    return cached;
  }

  private async fetchCatalogFromDb(): Promise<GroupPrayerCatalogSnapshot> {
    const client = await this.supabase.db();
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    const viewerEmail = viewerEmailFromAuthSession(sessionData.session);
    if (sessionError || !viewerEmail) {
      throw signedOutSessionError(sessionError);
    }
    const groups = await this.listGroups();
    const prayers = await this.listAllPrayers();
    const updates = await this.listUpdates(prayers.map((prayer) => prayer.id));
    return {
      viewerEmail,
      groups: groups.map(normalizePrayerGroupSummary),
      prayers,
      updates,
    };
  }

  private publishCatalogSnapshot(snapshot: GroupPrayerCatalogSnapshot): void {
    this.groupsSubject.next(snapshot.groups.map(normalizePrayerGroupSummary));
    this.prayersSubject.next(snapshot.prayers);
    this.updatesSubject.next(snapshot.updates);
  }

  private patchGroupInCatalog(
    groupId: string,
    patch: Partial<
      Pick<
        PrayerGroupSummary,
        | 'name'
        | 'color'
        | 'updatesRequesterOnly'
        | 'answeredRequesterOnly'
        | 'prayForDisabled'
      >
    >,
  ): void {
    const groups = this.groupsSubject.value.map((group) =>
      group.id === groupId ? { ...group, ...patch } : group,
    );
    this.groupsSubject.next(groups);
    const cached = this.readCatalogCacheForCurrentViewer();
    if (!cached) {
      return;
    }
    this.cache.set(GROUP_PRAYER_CATALOG_CACHE_KEY, {
      ...cached,
      groups: cached.groups.map((group) =>
        group.id === groupId ? { ...group, ...patch } : group,
      ),
    });
  }

  /** Members from the latest listGroups() or listMembers() for this group. */
  membersForGroup(groupId: string): PrayerGroupMemberRow[] | undefined {
    return this.membersByGroupId.get(groupId);
  }

  notifyChanged(): void {
    this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
    this.changed$.next();
  }

  /** After a membership or group-structure write, bypass stale cache before reload. */
  async refreshCatalogAfterWrite(): Promise<void> {
    this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
    await this.loadCatalog(true);
  }

  notifyGroupDeepLinkPending(): void {
    this.groupDeepLinkApply$.next();
  }

  syncGroupsTabPresentationState(
    mode: GroupFilterMode,
    selectedGroupId: string | null,
  ): void {
    this.groupsTabFilterMode = mode;
    this.groupsTabSelectedGroupId = selectedGroupId;
  }

  applyGroupsTabReturnContext(context: {
    groupFilterMode?: GroupFilterMode;
    selectedGroupId?: string | null;
  }): void {
    if (context.groupFilterMode) {
      this.groupsTabFilterMode = context.groupFilterMode;
    }
    this.groupsTabSelectedGroupId = context.selectedGroupId ?? null;
    if (this.groupsTabSelectedGroupId) {
      this.preferredGroupId = this.groupsTabSelectedGroupId;
    }
    this.groupsTabReturnAppliedSubject.next();
  }

  /** Clears in-memory membership cache when the signed-in account changes. */
  resetSessionState(): void {
    this.catalogLoadToken += 1;
    this.membersByGroupId.clear();
    this.preferredGroupId = null;
    this.groupsTabFilterMode = 'current';
    this.groupsTabSelectedGroupId = null;
    this.pendingPrayerDeepLinkId = null;
    this.catalogDbFetchComplete = false;
    this.catalogOwnerEmail = null;
    this.publishCatalogSnapshot({
      viewerEmail: '',
      groups: [],
      prayers: [],
      updates: [],
    });
    this.loadingSubject.next(true);
    this.errorSubject.next(null);
    this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
  }

  async listGroups(): Promise<PrayerGroupSummary[]> {
    const client = await this.supabase.db();
    // Local session only. auth.getUser() calls the Auth server while holding the
    // client lock, so a reload after create never finished and the button stayed
    // on "Creating…".
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    const viewerEmail = viewerEmailFromAuthSession(sessionData.session);
    if (sessionError || !viewerEmail) {
      throw signedOutSessionError(sessionError);
    }
    const { data: memberships, error } = await client
      .from('prayer_group_members')
      .select(
        'group_id, user_email, role, prayer_groups(id, name, color, updates_requester_only, answered_requester_only, pray_for_disabled)',
      )
      .eq('is_active', true)
      .eq('user_email', viewerEmail)
      .order('display_order', { ascending: true });
    if (error) throw error;

    const groups = prayerGroupSummariesForViewer(
      (memberships ?? []) as GroupMembershipListRow[],
      viewerEmail,
    ).map((group) => ({ ...group, memberCount: 0 }));

    if (groups.length === 0) {
      this.membersByGroupId.clear();
      return [];
    }

    const groupIds = groups.map((group) => group.id);
    const { data: memberRows, error: membersError } = await client
      .from('prayer_group_members')
      .select('group_id, user_email, role, name')
      .in('group_id', groupIds)
      .eq('is_active', true)
      .order('created_at', { ascending: true });
    if (membersError) throw membersError;

    const indexed = indexActiveGroupMembers(
      groupIds,
      (memberRows ?? []) as ActiveGroupMemberRow[],
    );
    this.membersByGroupId.clear();
    for (const [groupId, members] of indexed.membersByGroupId) {
      this.membersByGroupId.set(groupId, members);
    }
    return groups.map((group) => ({
      ...group,
      memberCount: indexed.memberCountByGroupId.get(group.id) ?? 0,
    }));
  }

  async listMembers(groupId: string): Promise<PrayerGroupMemberRow[]> {
    const client = await this.supabase.db();
    const { data, error } = await client
      .from('prayer_group_members')
      .select('user_email, role, name')
      .eq('group_id', groupId)
      .eq('is_active', true)
      .order('created_at', { ascending: true });
    if (error) throw error;
    const rows = (data ?? []) as PrayerGroupMemberRow[];
    this.membersByGroupId.set(groupId, rows);
    return rows;
  }

  async listPrayers(groupId: string): Promise<GroupPrayerRow[]> {
    const client = await this.supabase.db();
    const { data, error } = await client
      .from('group_prayers')
      .select(
        'id, group_id, title, description, prayer_for, requester, email, status, date_requested, prayed_for_count, created_at, updated_at',
      )
      .eq('group_id', groupId)
      .order('date_requested', { ascending: false });
    if (error) throw error;
    return (data ?? []) as GroupPrayerRow[];
  }

  async createGroup(name: string, color?: string): Promise<string> {
    const client = await this.supabase.db();
    const { data, error } = await client.rpc(
      'create_prayer_group',
      createPrayerGroupRpcArgs(name, color),
    );
    if (error) throw error;
    this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
    void this.loadCatalog(true);
    return data as string;
  }

  async invite(groupId: string, email: string): Promise<PrayerGroupInviteResult> {
    const client = await this.supabase.db();
    const { error } = await client.rpc('invite_prayer_group_member', {
      p_group_id: groupId,
      p_email: email,
    });
    if (error) throw error;
    const { error: notifyError } = await client.functions.invoke('notify-group-activity', {
      body: inviteGroupNotifyBody(groupId, email),
    });
    if (!notifyError) {
      return { emailError: null };
    }
    return {
      emailError: await messageFromFunctionsInvokeError(
        notifyError,
        'Added to the group, but the invitation email could not be sent',
      ),
    };
  }

  async setMemberRole(groupId: string, email: string, role: PrayerGroupRole): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.rpc('set_prayer_group_member_role', {
      p_group_id: groupId,
      p_email: email,
      p_role: role,
    });
    if (error) throw error;
    await this.refreshCatalogAfterWrite();
  }

  async leave(groupId: string): Promise<boolean> {
    const client = await this.supabase.db();
    const { data, error } = await client.rpc('leave_prayer_group', { p_group_id: groupId });
    if (error) throw error;
    await this.refreshCatalogAfterWrite();
    return leavePrayerGroupSucceeded(data);
  }

  async completeMemberProfile(firstName: string, lastName: string): Promise<void> {
    const profileName = memberProfileFullName(firstName, lastName);
    if (!profileName.ok) {
      throw new Error(profileName.message);
    }
    const fullName = profileName.fullName;
    const client = await this.supabase.db();
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    const email = viewerEmailFromAuthSession(sessionData.session);
    if (sessionError || !email) {
      throw signedOutSessionError(sessionError);
    }
    const { error: rpcError } = await client.rpc('set_prayer_group_member_name', {
      p_name: fullName,
    });
    if (rpcError) throw rpcError;
    const { error: updateError } = await client
      .from('email_subscribers')
      .update({ name: fullName })
      .eq('email', email);
    if (updateError) throw updateError;
  }

  async addPrayer(input: {
    groupId: string;
    title: string;
    prayerFor: string;
    description: string;
    requester: string;
    email: string;
  }): Promise<void> {
    const client = await this.supabase.db();
    const { data, error } = await client
      .from('group_prayers')
      .insert(groupPrayerInsertRow(input))
      .select('id')
      .single();
    if (error) throw error;
    this.notifyChanged();
    void this.invokeGroupActivityNotify(prayerAddedNotifyBody(input.groupId, data.id));
  }

  async listAllPrayers(): Promise<GroupPrayerRow[]> {
    const client = await this.supabase.db();
    const { data, error } = await client
      .from('group_prayers')
      .select(
        'id, group_id, title, description, prayer_for, requester, email, status, date_requested, prayed_for_count, created_at, updated_at',
      )
      .order('date_requested', { ascending: false });
    if (error) throw error;
    return (data ?? []) as GroupPrayerRow[];
  }

  async updateGroupColor(groupId: string, color: string): Promise<void> {
    const colorArgs = updatePrayerGroupColorRpcArgs(groupId, color);
    const client = await this.supabase.db();
    const { error } = await client.rpc('update_prayer_group_color', colorArgs);
    if (error) throw error;
    this.patchGroupInCatalog(groupId, { color: colorArgs.p_color });
    this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
    void this.loadCatalog(true);
  }

  async updateGroupSettings(
    groupId: string,
    settings: PrayerGroupSettingsPatch,
  ): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.rpc(
      'update_prayer_group_settings',
      updatePrayerGroupSettingsRpcArgs(groupId, settings),
    );
    if (error) throw error;
    this.patchGroupInCatalog(groupId, settings);
    this.cache.invalidate(GROUP_PRAYER_CATALOG_CACHE_KEY);
    void this.loadCatalog(true);
  }

  async renameGroup(
    groupId: string,
    name: string,
    color?: string,
  ): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.rpc(
      'rename_prayer_group',
      renamePrayerGroupRpcArgs(groupId, name, color),
    );
    if (error) throw error;
    await this.refreshCatalogAfterWrite();
  }

  async deleteGroup(groupId: string): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.rpc('delete_prayer_group', { p_group_id: groupId });
    if (error) throw error;
    await this.refreshCatalogAfterWrite();
  }

  async removeMember(groupId: string, email: string): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.rpc('remove_prayer_group_member', {
      p_group_id: groupId,
      p_email: email,
    });
    if (error) throw error;
    await this.refreshCatalogAfterWrite();
  }

  async listUpdates(prayerIds: string[]): Promise<GroupPrayerUpdateRow[]> {
    if (prayerIds.length === 0) return [];
    const client = await this.supabase.db();
    const { data, error } = await client
      .from('group_prayer_updates')
      .select(
        'id, group_prayer_id, content, author, author_email, mark_as_answered, created_at, updated_at',
      )
      .in('group_prayer_id', prayerIds)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data ?? []) as GroupPrayerUpdateRow[];
  }

  async setAnswered(
    prayerId: string,
    answered: boolean,
    options?: { updateId?: string },
  ): Promise<void> {
    const client = await this.supabase.db();
    let priorStatus: GroupPrayerRow['status'] | null = null;
    if (answered) {
      const { data: prior, error: priorError } = await client
        .from('group_prayers')
        .select('status')
        .eq('id', prayerId)
        .maybeSingle();
      if (priorError) throw priorError;
      priorStatus = (prior?.status as GroupPrayerRow['status'] | undefined) ?? null;
    }
    const { error } = await client.rpc('set_group_prayer_status', {
      p_id: prayerId,
      p_answered: answered,
    });
    if (error) throw error;
    this.notifyChanged();
    if (shouldNotifyPrayerAnswered(answered, priorStatus)) {
      void this.invokeGroupActivityNotify(
        prayerAnsweredNotifyBody(prayerId, options?.updateId),
      );
    }
  }

  async updatePrayer(prayerId: string, prayerFor: string, description: string): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client
      .from('group_prayers')
      .update(groupPrayerEditFields(prayerFor, description))
      .eq('id', prayerId);
    if (error) throw error;
    this.notifyChanged();
  }

  async deletePrayer(prayerId: string): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.from('group_prayers').delete().eq('id', prayerId);
    if (error) throw error;
    this.notifyChanged();
  }

  async addUpdate(input: {
    prayerId: string;
    content: string;
    author: string;
    authorEmail: string;
    markAsAnswered: boolean;
  }): Promise<void> {
    const client = await this.supabase.db();
    const { data, error } = await client
      .from('group_prayer_updates')
      .insert(groupPrayerUpdateInsertRow(input))
      .select('id')
      .single();
    if (error) {
      if (isGroupPrayerAnsweredUpdateDenied(error)) {
        throw new Error(GROUP_PRAYER_AUTHOR_ONLY_ANSWERED_MESSAGE);
      }
      throw error;
    }
    this.notifyChanged();
    const updateId = data.id as string;
    if (!input.markAsAnswered) {
      void this.invokeGroupActivityNotify(prayerUpdateNotifyBody(input.prayerId, updateId));
      return;
    }
    try {
      await this.setAnswered(input.prayerId, true, { updateId });
    } catch (err: unknown) {
      void this.invokeGroupActivityNotify(prayerUpdateNotifyBody(input.prayerId, updateId));
      if (isGroupPrayerAnsweredUpdateDenied(err)) {
        throw new Error(GROUP_PRAYER_AUTHOR_ONLY_ANSWERED_MESSAGE);
      }
      throw err;
    }
  }

  async deleteUpdate(updateId: string): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.from('group_prayer_updates').delete().eq('id', updateId);
    if (error) throw error;
    this.notifyChanged();
  }

  async updateUpdate(updateId: string, content: string): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client
      .from('group_prayer_updates')
      .update({ content })
      .eq('id', updateId);
    if (error) throw error;
    this.notifyChanged();
  }

  async reorderGroups(groupIds: string[]): Promise<void> {
    const client = await this.supabase.db();
    const { error } = await client.rpc('reorder_prayer_groups', {
      p_ordered_group_ids: groupIds,
    });
    if (error) throw error;
    await this.refreshCatalogAfterWrite();
  }

  private async invokeGroupActivityNotify(body: {
    kind: 'prayer_added' | 'prayer_update' | 'prayer_answered';
    groupId?: string;
    prayerId: string;
    updateId?: string;
  }): Promise<void> {
    try {
      const client = await this.supabase.db();
      await client.functions.invoke('notify-group-activity', { body });
    } catch {
      // Prayer/update save already succeeded; notification is best-effort.
    }
  }
}
