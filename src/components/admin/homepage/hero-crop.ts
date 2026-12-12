export interface Crop { x: number; y: number; zoom: number }

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export const DEFAULT_CROP: Crop = { x: 50, y: 50, zoom: 1 };

/** Maps a pointer position inside `rect` to a focal point in percent (0-100, 2 decimals). */
export function pointerToCrop(rect: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number): { x: number; y: number } {
  const x = rect.width > 0 ? ((clientX - rect.left) / rect.width) * 100 : 50;
  const y = rect.height > 0 ? ((clientY - rect.top) / rect.height) * 100 : 50;
  return { x: round2(clamp(x, 0, 100)), y: round2(clamp(y, 0, 100)) };
}

/** Arrow keys move the focal point 1%, with shift 10%. Other keys return the crop unchanged. */
export function nudge(crop: Crop, key: string, shift: boolean): Crop {
  const step = shift ? 10 : 1;
  const dx = key === "ArrowRight" ? step : key === "ArrowLeft" ? -step : 0;
  const dy = key === "ArrowDown" ? step : key === "ArrowUp" ? -step : 0;
  if (!dx && !dy) return crop;
  return { ...crop, x: round2(clamp(crop.x + dx, 0, 100)), y: round2(clamp(crop.y + dy, 0, 100)) };
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return round2(clamp(zoom, 0.5, 3));
}
