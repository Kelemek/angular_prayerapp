import { describe, expect, it } from 'vitest';
import {
  prayerCardPrayedCountReplacement,
  prayerCardToggleAnsweredEvent,
  prayerWithPersonalCategoryResult,
} from './prayer-card-writes';

describe('prayer card write snapshots', () => {
  it('copies the current prayer with the new prayed-for count when the id still matches', () => {
    const current = { id: 'a', prayed_for_count: 1, title: 'Keep' };
    const next = prayerCardPrayedCountReplacement(current, 'a', 5);
    expect(next).toEqual({ id: 'a', prayed_for_count: 5, title: 'Keep' });
    expect(current.prayed_for_count).toBe(1);
    expect(prayerCardPrayedCountReplacement(current, 'a', 0)?.prayed_for_count).toBe(0);
    expect(prayerCardPrayedCountReplacement(current, 'b', 5)).toBeNull();
    expect(prayerCardPrayedCountReplacement(null, 'a', 5)).toBeNull();
    expect(prayerCardPrayedCountReplacement(undefined, 'a', 5)).toBeNull();
  });

  it('stores a cleared category as undefined on the prayer and null on the change event', () => {
    const prayer = { id: 'p1', category: 'Health' as string | null, status: 'current' as const };
    const cleared = { category: null, status: 'current' as const };
    const next = prayerWithPersonalCategoryResult(prayer, cleared);
    expect(next).toEqual({ id: 'p1', category: undefined, status: 'current' });
    expect(prayer.category).toBe('Health');
    expect(cleared.category).toBeNull();

    const marked = prayerWithPersonalCategoryResult(prayer, {
      category: 'Answered',
      status: 'answered',
    });
    expect(marked.category).toBe('Answered');
    expect(marked.status).toBe('answered');
  });

  it('flips is_answered and treats a missing flag as not answered', () => {
    expect(prayerCardToggleAnsweredEvent({ id: 'u1', is_answered: true }, 'p1')).toEqual({
      updateId: 'u1',
      prayerId: 'p1',
      isAnswered: false,
    });
    expect(prayerCardToggleAnsweredEvent({ id: 'u1', is_answered: false }, 'p1').isAnswered).toBe(
      true,
    );
    expect(prayerCardToggleAnsweredEvent({ id: 'u1' }, 'p1').isAnswered).toBe(true);
  });
});
