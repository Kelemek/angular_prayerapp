import { describe, expect, it } from 'vitest';
import { MEMORIZE_PROGRESS_STAR_CAP, memorizeStarProgress } from './memorize-star-progress';

describe('memorizeStarProgress', () => {
  it('caps the row at 10 stars and labels Mastered at 10 or more', () => {
    expect(MEMORIZE_PROGRESS_STAR_CAP).toBe(10);

    expect(memorizeStarProgress(0)).toEqual({
      completedCount: 0,
      filledCount: 0,
      mastered: false,
      label: '0 of 10 sessions, Learning',
    });
    expect(memorizeStarProgress(3)).toMatchObject({
      filledCount: 3,
      mastered: false,
      label: '3 of 10 sessions, Practicing',
    });
    expect(memorizeStarProgress(9)).toMatchObject({
      filledCount: 9,
      mastered: false,
      label: '9 of 10 sessions, Practicing',
    });
    expect(memorizeStarProgress(10)).toEqual({
      completedCount: 10,
      filledCount: 10,
      mastered: true,
      label: 'Mastered',
    });
    expect(memorizeStarProgress(15)).toEqual({
      completedCount: 15,
      filledCount: 10,
      mastered: true,
      label: 'Mastered',
    });
  });
});
