import assert from "node:assert/strict";
import test from "node:test";
import { applyLightboxDragPan, applyLightboxWheelZoom, INITIAL_LIGHTBOX_ZOOM, stepLightboxIndex, toggleLightboxClickZoom } from "./content-detail-preview-zoom";

test("狭长截图可拖到末端，缩回原图时清除位移", () => {
  const size = { width: 200, height: 640 };
  const zoomed = toggleLightboxClickZoom(INITIAL_LIGHTBOX_ZOOM);
  assert.equal(zoomed.scale, 2);
  const pan = applyLightboxDragPan(zoomed, 500, -500, zoomed.scale, size);
  assert.deepEqual(pan, { offsetX: 100, offsetY: -320 });
  assert.deepEqual(toggleLightboxClickZoom({ ...zoomed, ...pan }), INITIAL_LIGHTBOX_ZOOM);
  assert.equal(applyLightboxWheelZoom(INITIAL_LIGHTBOX_ZOOM, -10, size).scale, 1.25);
});

test("左右切图在两张证据间循环，关闭后不会重开", () => {
  assert.equal(stepLightboxIndex(0, 2, -1), 1);
  assert.equal(stepLightboxIndex(1, 2, 1), 0);
  assert.equal(stepLightboxIndex(null, 2, 1), null);
});
