/**
  * Pure display helpers — no VS Code dependency, unit-testable with
  * plain node (see src/test/displayPure.test.ts). display.ts owns the
  * configuration wiring.
  */

export const FONT_SIZE_STEP = 2;
export const FONT_SIZE_MIN = 6;
export const FONT_SIZE_MAX = 72;
export const FONT_SIZE_DEFAULT = 14;

/** The font size after one step in `direction`, clamped to 6–72. */
export function nextFontSize(
  current: number,
  direction: 'bigger' | 'smaller',
): number {
  const base = Number.isFinite(current) ? current : FONT_SIZE_DEFAULT;
  const next =
    base + (direction === 'bigger' ? FONT_SIZE_STEP : -FONT_SIZE_STEP);
  return Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, next));
}
