import {
  masterLevelFromCompletedCount,
  masterLevelLabel,
  PRACTICING_COMPLETED_BELOW,
} from './memorization-mastery';

/** One star per finished session until Mastered. Same bound as the mastery tier. */
export const MEMORIZE_PROGRESS_STAR_CAP = PRACTICING_COMPLETED_BELOW;

export interface MemorizeStarProgress {
  completedCount: number;
  filledCount: number;
  mastered: boolean;
  label: string;
}

export function memorizeStarProgress(completedCount: number): MemorizeStarProgress {
  const filledCount = Math.min(
    MEMORIZE_PROGRESS_STAR_CAP,
    Math.max(0, completedCount)
  );
  const mastered = completedCount >= MEMORIZE_PROGRESS_STAR_CAP;
  const label = mastered
    ? 'Mastered'
    : `${filledCount} of ${MEMORIZE_PROGRESS_STAR_CAP} sessions, ${masterLevelLabel(masterLevelFromCompletedCount(completedCount))}`;
  return { completedCount, filledCount, mastered, label };
}
