import type { PrayerStatus } from '../app/lib/prayer-types';

export function prayerCardPrayedCountReplacement<T extends { id: string }>(
  current: T | null | undefined,
  prayedForId: string,
  count: number,
): (T & { prayed_for_count: number }) | null {
  if (current?.id !== prayedForId) return null;
  return { ...current, prayed_for_count: count };
}

export function prayerWithPersonalCategoryResult<T extends object>(
  prayer: T,
  result: { category: string | null; status: PrayerStatus },
): T & { category: string | undefined; status: PrayerStatus } {
  return {
    ...prayer,
    category: result.category ?? undefined,
    status: result.status,
  };
}

export function prayerCardToggleAnsweredEvent(
  update: { id: string; is_answered?: boolean },
  prayerId: string,
): { updateId: string; prayerId: string; isAnswered: boolean } {
  return {
    updateId: update.id,
    prayerId,
    isAnswered: !update.is_answered,
  };
}
