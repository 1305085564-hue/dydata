export const MIN_LIGHTBOX_ZOOM = 1;
export const MAX_LIGHTBOX_ZOOM = 3;
export const CLICK_LIGHTBOX_ZOOM = 2;
export const WHEEL_LIGHTBOX_ZOOM_STEP = 0.25;
export const LIGHTBOX_DRAG_THRESHOLD_PX = 4;
const BASE_MAX_PAN_PX = 420;

export interface LightboxZoomState {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export const INITIAL_LIGHTBOX_ZOOM: LightboxZoomState = {
  scale: MIN_LIGHTBOX_ZOOM,
  offsetX: 0,
  offsetY: 0,
};

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampLightboxOffset(
  offsetX: number,
  offsetY: number,
  scale: number,
): { offsetX: number; offsetY: number } {
  if (scale <= MIN_LIGHTBOX_ZOOM) return { offsetX: 0, offsetY: 0 };
  const maxPan = Math.round((scale - MIN_LIGHTBOX_ZOOM) * BASE_MAX_PAN_PX);
  return {
    offsetX: clampNumber(Math.round(offsetX), -maxPan, maxPan),
    offsetY: clampNumber(Math.round(offsetY), -maxPan, maxPan),
  };
}

export function toggleLightboxClickZoom(current: LightboxZoomState): LightboxZoomState {
  if (current.scale > MIN_LIGHTBOX_ZOOM) return INITIAL_LIGHTBOX_ZOOM;
  return { scale: CLICK_LIGHTBOX_ZOOM, offsetX: 0, offsetY: 0 };
}

export function applyLightboxWheelZoom(
  current: LightboxZoomState,
  deltaY: number,
): LightboxZoomState {
  if (!Number.isFinite(deltaY) || deltaY === 0) return current;
  const delta = deltaY < 0 ? WHEEL_LIGHTBOX_ZOOM_STEP : -WHEEL_LIGHTBOX_ZOOM_STEP;
  const nextScale = Number(
    clampNumber(current.scale + delta, MIN_LIGHTBOX_ZOOM, MAX_LIGHTBOX_ZOOM).toFixed(2),
  );
  if (nextScale <= MIN_LIGHTBOX_ZOOM) return INITIAL_LIGHTBOX_ZOOM;
  const ratio = current.scale > 0 ? nextScale / current.scale : 1;
  const clamped = clampLightboxOffset(current.offsetX * ratio, current.offsetY * ratio, nextScale);
  return { scale: nextScale, ...clamped };
}

export function applyLightboxDragPan(
  startOffset: { offsetX: number; offsetY: number },
  deltaX: number,
  deltaY: number,
  scale: number,
): { offsetX: number; offsetY: number } {
  return clampLightboxOffset(startOffset.offsetX + deltaX, startOffset.offsetY + deltaY, scale);
}

export function stepLightboxIndex(
  currentIndex: number | null,
  total: number,
  direction: -1 | 1,
): number | null {
  if (currentIndex === null || total <= 1) return currentIndex;
  return (currentIndex + direction + total) % total;
}

export function formatLightboxPage(index: number, total: number): string {
  return `${index + 1} / ${total}`;
}

export function buildLightboxMicroHint(options: { total: number; zoomed: boolean }): string {
  const switchHint = options.total > 1 ? " · ← → 切图" : "";
  return options.zoomed
    ? `拖拽查看细节 · 单击还原${switchHint}`
    : `单击或滚轮放大${switchHint}`;
}
