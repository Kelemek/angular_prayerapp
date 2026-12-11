export function isPersonalCategoryDragHandleTarget(
  target: EventTarget | null
): boolean {
  return (
    target instanceof Element &&
    !!target.closest('[data-personal-category-drag-handle]')
  );
}

/** Clears native text selection started by a mobile long-press gesture. */
export function clearBrowserTextSelection(): void {
  window.getSelection()?.removeAllRanges();
}
