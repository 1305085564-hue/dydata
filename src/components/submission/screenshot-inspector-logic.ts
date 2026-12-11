export interface InspectorPoint {
  x: number;
  y: number;
}

export interface InspectorWindowPosition {
  left: number;
  top: number;
}

export const INSPECTOR_MIN_SCALE = 1;
export const INSPECTOR_MAX_SCALE = 2;
export const INSPECTOR_WHEEL_STEP = 0.25;

export function clampInspectorScale(scale: number): number {
  if (!Number.isFinite(scale)) return INSPECTOR_MIN_SCALE;
  const clamped = Math.min(INSPECTOR_MAX_SCALE, Math.max(INSPECTOR_MIN_SCALE, scale));
  return Math.round(clamped * 100) / 100;
}

export function stepInspectorWheelScale(currentScale: number, deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return clampInspectorScale(currentScale);
  const delta = deltaY < 0 ? INSPECTOR_WHEEL_STEP : -INSPECTOR_WHEEL_STEP;
  return clampInspectorScale(currentScale + delta);
}

export function toggleInspectorClickScale(currentScale: number): number {
  return currentScale > INSPECTOR_MIN_SCALE ? INSPECTOR_MIN_SCALE : INSPECTOR_MAX_SCALE;
}

/**
 * 放大态平移限位：限制平移偏移不超过放大后多出的可视半宽/半高，防止图片被拖飞出视窗。
 */
export function clampInspectorPan(args: {
  pan: InspectorPoint;
  scale: number;
  stageWidth: number;
  stageHeight: number;
}): InspectorPoint {
  const { pan, scale, stageWidth, stageHeight } = args;
  if (scale <= INSPECTOR_MIN_SCALE) {
    return { x: 0, y: 0 };
  }
  const maxX = Math.max(80, ((scale - 1) * Math.max(stageWidth, 240)) / 2);
  const maxY = Math.max(80, ((scale - 1) * Math.max(stageHeight, 200)) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, Number.isFinite(pan.x) ? pan.x : 0)),
    y: Math.min(maxY, Math.max(-maxY, Number.isFinite(pan.y) ? pan.y : 0)),
  };
}

/**
 * 检视器窗口自由拖拽限位：严格限制在当前可视窗口内，不跑出屏幕边界。
 */
export function clampInspectorWindowPosition(args: {
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}): InspectorWindowPosition {
  const {
    left,
    top,
    width,
    height,
    viewportWidth,
    viewportHeight,
    margin = 8,
  } = args;
  const safeWidth = Math.max(0, width);
  const safeHeight = Math.max(0, height);
  const maxLeft = Math.max(margin, viewportWidth - safeWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - safeHeight - margin);

  return {
    left: Math.min(maxLeft, Math.max(margin, Math.round(left))),
    top: Math.min(maxTop, Math.max(margin, Math.round(top))),
  };
}
