import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/angular';
import { MemorizeProgressStarsComponent } from './memorize-progress-stars.component';

function stubReducedMotion(reduce: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

describe('MemorizeProgressStarsComponent', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function renderStars(
    completedCount: number,
    motion: 'static' | 'celebrate' = 'static'
  ) {
    return render(MemorizeProgressStarsComponent, {
      componentInputs: { completedCount, motion },
    });
  }

  function starPaths(container: Element): SVGPathElement[] {
    return [...container.querySelectorAll('path')];
  }

  it('draws 10 stars, fills the completed count, and names the level', async () => {
    stubReducedMotion(false);
    const { container } = await renderStars(3);
    const paths = starPaths(container);
    expect(paths).toHaveLength(10);
    expect(paths.filter((path) => path.classList.contains('memorize-star-filled'))).toHaveLength(3);
    expect(paths.filter((path) => path.classList.contains('memorize-star-outline'))).toHaveLength(7);
    expect(screen.getByRole('img', { name: '3 of 10 sessions, Practicing' })).toBeTruthy();
    expect(screen.queryByText('Mastered')).toBeNull();
    expect(container.textContent).not.toMatch(/\+\d/);
  });

  it('shows nine stars as Practicing', async () => {
    stubReducedMotion(false);
    await renderStars(9);
    expect(screen.getByRole('img', { name: '9 of 10 sessions, Practicing' })).toBeTruthy();
    expect(screen.queryByText('Mastered')).toBeNull();
  });

  it('overlays Mastered at 10 and keeps 10 filled stars past 10', async () => {
    stubReducedMotion(false);
    const { container } = await renderStars(15);
    const paths = starPaths(container);
    expect(paths.filter((path) => path.classList.contains('memorize-star-filled'))).toHaveLength(10);
    expect(paths.filter((path) => path.classList.contains('memorize-star-pop'))).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'Mastered' })).toBeTruthy();
    expect(screen.getByText('Mastered')).toBeTruthy();
    expect(container.textContent).not.toMatch(/\+\d/);
    expect(container.querySelector('.memorize-mastered-fade')).toBeNull();
  });

  it('pops only the new star when the finished count is below 10', async () => {
    stubReducedMotion(false);
    const { container } = await renderStars(4, 'celebrate');
    const paths = starPaths(container);
    expect(paths.filter((path) => path.classList.contains('memorize-star-filled'))).toHaveLength(3);
    expect(paths[3]?.classList.contains('memorize-star-pop')).toBe(true);
    expect(container.querySelector('.memorize-mastered')).toBeNull();
  });

  it('pops the 10th star and then fades Mastered', async () => {
    stubReducedMotion(false);
    const { container } = await renderStars(10, 'celebrate');
    const paths = starPaths(container);
    expect(paths.filter((path) => path.classList.contains('memorize-star-filled'))).toHaveLength(9);
    expect(paths[9]?.classList.contains('memorize-star-pop')).toBe(true);
    expect(container.querySelector('.memorize-mastered-fade')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Mastered' })).toBeTruthy();
  });

  it('shows 10 filled stars and a static Mastered label past 10', async () => {
    stubReducedMotion(false);
    const { container } = await renderStars(11, 'celebrate');
    const paths = starPaths(container);
    expect(paths.filter((path) => path.classList.contains('memorize-star-filled'))).toHaveLength(10);
    expect(paths.filter((path) => path.classList.contains('memorize-star-pop'))).toHaveLength(0);
    expect(container.querySelector('.memorize-mastered-fade')).toBeNull();
    expect(screen.getByText('Mastered')).toBeTruthy();
  });

  it('skips the pop and the fade when reduced motion is on', async () => {
    stubReducedMotion(true);
    const { container } = await renderStars(10, 'celebrate');
    const paths = starPaths(container);
    expect(paths.filter((path) => path.classList.contains('memorize-star-filled'))).toHaveLength(10);
    expect(paths.filter((path) => path.classList.contains('memorize-star-pop'))).toHaveLength(0);
    expect(container.querySelector('.memorize-mastered-fade')).toBeNull();
    expect(screen.getByText('Mastered')).toBeTruthy();
  });
});
