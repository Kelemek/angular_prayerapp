import { emitClientPreferencesLocalChange } from '../client-preferences-notify';

export type MemorizeListView = 'cards' | 'table';

export type MemorizeTableSortBy = 'reference' | 'progress';

export type MemorizeTableSortDirection = 'asc' | 'desc';

export interface MemorizeTableSortPrefs {
  sortBy: MemorizeTableSortBy;
  sortDirection: MemorizeTableSortDirection;
}

export const MEMORIZE_LIST_VIEW_KEY = 'prayer_app_memorize_list_view';
export const MEMORIZE_TABLE_SORT_KEY = 'prayer_app_memorize_table_sort';

export const DEFAULT_MEMORIZE_LIST_VIEW: MemorizeListView = 'cards';

export const DEFAULT_MEMORIZE_TABLE_SORT: MemorizeTableSortPrefs = {
  sortBy: 'progress',
  sortDirection: 'asc',
};

const LEGACY_PROGRESS_SORT = new Set(['sessions', 'mastery']);

function isMemorizeListView(value: unknown): value is MemorizeListView {
  return value === 'cards' || value === 'table';
}

function isMemorizeTableSortDirection(
  value: unknown
): value is MemorizeTableSortDirection {
  return value === 'asc' || value === 'desc';
}

export function loadMemorizeListView(): MemorizeListView {
  try {
    const stored = localStorage.getItem(MEMORIZE_LIST_VIEW_KEY);
    if (isMemorizeListView(stored)) return stored;
  } catch {
    /* ignore */
  }
  return DEFAULT_MEMORIZE_LIST_VIEW;
}

export function saveMemorizeListView(view: MemorizeListView): void {
  try {
    localStorage.setItem(MEMORIZE_LIST_VIEW_KEY, view);
    emitClientPreferencesLocalChange();
  } catch {
    /* ignore */
  }
}

export function migrateMemorizeTableSort(
  value: unknown
): MemorizeTableSortPrefs | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as { sortBy?: unknown; sortDirection?: unknown };
  if (!isMemorizeTableSortDirection(raw.sortDirection)) return undefined;
  let sortBy: MemorizeTableSortBy | undefined;
  if (raw.sortBy === 'reference' || raw.sortBy === 'progress') {
    sortBy = raw.sortBy;
  } else if (typeof raw.sortBy === 'string' && LEGACY_PROGRESS_SORT.has(raw.sortBy)) {
    sortBy = 'progress';
  }
  if (!sortBy) return undefined;
  return { sortBy, sortDirection: raw.sortDirection };
}

export function loadMemorizeTableSort(): MemorizeTableSortPrefs {
  try {
    const raw = localStorage.getItem(MEMORIZE_TABLE_SORT_KEY);
    if (!raw) return { ...DEFAULT_MEMORIZE_TABLE_SORT };
    const parsed = JSON.parse(raw) as unknown;
    const migrated = migrateMemorizeTableSort(parsed);
    if (!migrated) return { ...DEFAULT_MEMORIZE_TABLE_SORT };
    const storedBy =
      parsed && typeof parsed === 'object'
        ? (parsed as { sortBy?: unknown }).sortBy
        : undefined;
    if (typeof storedBy === 'string' && LEGACY_PROGRESS_SORT.has(storedBy)) {
      saveMemorizeTableSort(migrated);
    }
    return migrated;
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_MEMORIZE_TABLE_SORT };
}

export function saveMemorizeTableSort(prefs: MemorizeTableSortPrefs): void {
  try {
    localStorage.setItem(
      MEMORIZE_TABLE_SORT_KEY,
      JSON.stringify({
        sortBy: prefs.sortBy,
        sortDirection: prefs.sortDirection,
      })
    );
    emitClientPreferencesLocalChange();
  } catch {
    /* ignore */
  }
}
