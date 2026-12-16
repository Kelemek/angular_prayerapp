import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import {
  MEMORIZE_PROGRESS_STAR_CAP,
  memorizeStarProgress,
} from '../../lib/memorization/memorize-star-progress';

const STAR_PATH =
  'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z';

export type MemorizeProgressStarMotion = 'static' | 'celebrate';
export type MemorizeProgressStarSize = 'row' | 'finish';

interface StarSlot {
  filled: boolean;
  pop: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof matchMedia !== 'function') return false;
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

@Component({
  selector: 'app-memorize-progress-stars',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'img',
    '[attr.aria-label]': 'label',
    '[attr.title]': 'label',
    '[class.finish]': 'size === "finish"',
  },
  template: `
    <span class="memorize-star-row" aria-hidden="true">
      @for (star of stars; track $index) {
        <svg viewBox="0 0 24 24" class="memorize-star" aria-hidden="true">
          <path
            [attr.d]="starPath"
            fill="inherit"
            stroke="inherit"
            stroke-width="1.6"
            stroke-linejoin="round"
            [class.memorize-star-filled]="star.filled"
            [class.memorize-star-outline]="!star.filled && !star.pop"
            [class.memorize-star-pop]="star.pop"
          />
        </svg>
      }
    </span>
    @if (progress.mastered) {
      <span
        class="memorize-mastered"
        [class.memorize-mastered-fade]="fadeMastered"
        aria-hidden="true"
      >
        <span class="memorize-mastered-label">Mastered</span>
      </span>
    }
  `,
  styles: [`
    :host {
      position: relative;
      display: inline-flex;
      vertical-align: middle;
      max-width: 100%;
    }

    .memorize-star-row {
      display: inline-flex;
      align-items: center;
      gap: 1px;
    }

    :host(.finish) .memorize-star-row {
      gap: 3px;
    }

    .memorize-star {
      width: 0.875rem;
      height: 0.875rem;
      overflow: visible;
      flex: none;
    }

    :host(.finish) .memorize-star {
      width: 1.5rem;
      height: 1.5rem;
    }

    .memorize-star-filled,
    .memorize-star-pop {
      fill: #facc15;
      stroke: #eab308;
    }

    .memorize-star-outline {
      fill: transparent;
      stroke: #9ca3af;
    }

    :host-context(.dark) .memorize-star-outline {
      stroke: #d1d5db;
    }

    .memorize-star-pop {
      transform-box: fill-box;
      transform-origin: center;
      animation: memorize-star-pop 560ms ease-out both;
    }

    .memorize-mastered {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }

    .memorize-mastered-label {
      border-radius: 0.125rem;
      background: #fff;
      padding: 1px 4px;
      font-size: 10px;
      font-weight: 700;
      line-height: 1;
      letter-spacing: 0.02em;
      color: #111827;
      box-shadow: 0 1px 2px rgb(0 0 0 / 0.12);
    }

    :host(.finish) .memorize-mastered-label {
      font-size: 0.75rem;
      padding: 2px 6px;
    }

    :host-context(.dark) .memorize-mastered-label {
      background: #111827;
      color: #fffbeb;
    }

    .memorize-mastered-fade {
      animation: memorize-mastered-in 420ms ease-out 560ms both;
    }

    @keyframes memorize-star-pop {
      0% {
        transform: scale(0.55);
        fill: transparent;
        stroke: #9ca3af;
      }
      55% {
        transform: scale(1.22);
        fill: #facc15;
        stroke: #eab308;
      }
      100% {
        transform: scale(1);
        fill: #facc15;
        stroke: #eab308;
      }
    }

    @keyframes memorize-mastered-in {
      from {
        opacity: 0;
      }
      to {
        opacity: 1;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .memorize-star-pop,
      .memorize-mastered-fade {
        animation: none;
        transform: none;
      }
    }
  `],
})
export class MemorizeProgressStarsComponent {
  @Input({ required: true }) completedCount = 0;
  @Input() motion: MemorizeProgressStarMotion = 'static';
  @Input() size: MemorizeProgressStarSize = 'row';

  readonly starPath = STAR_PATH;

  private readonly reducedMotion = prefersReducedMotion();

  get progress() {
    return memorizeStarProgress(this.completedCount);
  }

  get label(): string {
    return this.progress.label;
  }

  get fadeMastered(): boolean {
    return (
      this.motion === 'celebrate' &&
      !this.reducedMotion &&
      this.progress.completedCount === MEMORIZE_PROGRESS_STAR_CAP
    );
  }

  get stars(): StarSlot[] {
    const progress = this.progress;
    const popIndex =
      this.motion === 'celebrate' &&
      !this.reducedMotion &&
      progress.completedCount >= 1 &&
      progress.completedCount <= MEMORIZE_PROGRESS_STAR_CAP
        ? progress.filledCount - 1
        : -1;
    return Array.from({ length: MEMORIZE_PROGRESS_STAR_CAP }, (_, index) => ({
      filled: index < progress.filledCount && index !== popIndex,
      pop: index === popIndex,
    }));
  }
}
