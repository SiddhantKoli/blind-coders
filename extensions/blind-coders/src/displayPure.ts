/**
  * Pure display helpers — no VS Code dependency, unit-testable with
  * plain node (see src/test/displayPure.test.ts). display.ts owns the
  * configuration wiring.
  */

export const FONT_SIZE_STEP = 2;
export const FONT_SIZE_MIN = 6;
export const FONT_SIZE_MAX = 72;
export const FONT_SIZE_DEFAULT = 14;
/** Editor size applied by the large-text option (low vision). */
export const LARGE_TEXT_FONT_SIZE = 22;
/** Editor line-height multiplier applied by the large-text option. */
export const LARGE_TEXT_LINE_HEIGHT = 1.6;
/**
 * Big cursor for low-vision users who can see light/shapes: a full
 * block cursor (theme paints it purple, letter stays white) instead
 * of a thin line that is easy to lose on a white editor. Width is
 * the line-mode thickness kept for users who switch style back.
 */
export const BIG_CURSOR_STYLE = 'block';
export const BIG_CURSOR_WIDTH = 4;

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
