import assert from "node:assert/strict";
import test from "node:test";
import { getMetricSanityWarning } from "./metric-sanity";

test("完播与跳出比例及时提醒超出 100%，普通播放比与刚好 100% 可正常核对", () => {
  assert.equal(getMetricSanityWarning("completion_rate", "100.1%", ""), "比例高于 100%");
  assert.equal(getMetricSanityWarning("completion_rate_5s", "105", ""), "比例高于 100%");
  assert.equal(getMetricSanityWarning("bounce_rate_2s", "101", ""), "比例高于 100%");
  assert.equal(getMetricSanityWarning("bounce_rate_2s", "100%", ""), null);
  assert.equal(getMetricSanityWarning("avg_play_ratio", "130", ""), null);
  assert.equal(getMetricSanityWarning("completion_rate", "100x", ""), null);
});

test("粘贴带单位的互动量也即时比较，播放量尚未填写时不误报", () => {
  assert.equal(getMetricSanityWarning("likes", "1.2万", "10,000"), "高于播放量，请确认");
  assert.equal(getMetricSanityWarning("likes", "2", "0"), "高于播放量，请确认");
  assert.equal(getMetricSanityWarning("likes", "2", ""), null);
});
