// Pure maths of the banner text drag (banner-text-drag.ts): where the ✥ handle is and where a dragged block may go.
// Kept free of CKEditor and the DOM so it is unit-tested.

export const HANDLE = 24;
export const MOVE_THRESHOLD = 3;

/** Where the handle is drawn, relative to the text block (mirrors the ::before rule in the editor stylesheet). */
export function handleOrigin(free: boolean): { x: number; y: number } {
  return free ? { x: -12, y: -12 } : { x: 8, y: 8 };
}

/** left/top in percent of the banner, kept inside the picture (and inside what the sanitizer accepts). */
export function clampPosition(leftPx: number, topPx: number, banner: { left: number; top: number; width: number; height: number }, size: { width: number; height: number }): { left: number; top: number } {
  const maxLeft = Math.min(95, Math.max(0, 100 - (size.width / banner.width) * 100));
  const maxTop = Math.min(95, Math.max(0, 100 - (size.height / banner.height) * 100));
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    left: round(Math.min(maxLeft, Math.max(0, ((leftPx - banner.left) / banner.width) * 100))),
    top: round(Math.min(maxTop, Math.max(0, ((topPx - banner.top) / banner.height) * 100))),
  };
}

