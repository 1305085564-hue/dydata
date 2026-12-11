import { test } from "node:test";
import assert from "node:assert/strict";
import {
  METRIC_TAB_ORDER,
  getNextMetricFocusTarget,
  getPrevMetricFocusTarget,
  resolveNextConfirmFocusTarget,
} from "./metric-focus-flow";
import type { EditableMetricKey } from "@/components/submission/提交状态机";

test("METRIC_TAB_ORDER: 包含 12 个指标且首尾项符合发布规范", () => {
  assert.equal(METRIC_TAB_ORDER.length, 12);
  assert.equal(METRIC_TAB_ORDER[0], "play_count");
  assert.equal(METRIC_TAB_ORDER[11], "completion_rate");
});

test("getNextMetricFocusTarget: 正常指标按顺序跳格到下一个指标", () => {
  assert.equal(getNextMetricFocusTarget("play_count"), "follower_gain");
  assert.equal(getNextMetricFocusTarget("follower_gain"), "follower_convert");
  assert.equal(getNextMetricFocusTarget("follower_convert"), "avg_play_ratio");
  assert.equal(getNextMetricFocusTarget("avg_play_ratio"), "likes");
  assert.equal(getNextMetricFocusTarget("likes"), "comments");
  assert.equal(getNextMetricFocusTarget("comments"), "shares");
  assert.equal(getNextMetricFocusTarget("shares"), "favorites");
  assert.equal(getNextMetricFocusTarget("favorites"), "avg_play_duration");
  assert.equal(getNextMetricFocusTarget("avg_play_duration"), "bounce_rate_2s");
  assert.equal(getNextMetricFocusTarget("bounce_rate_2s"), "completion_rate_5s");
  assert.equal(getNextMetricFocusTarget("completion_rate_5s"), "completion_rate");
});

test("getNextMetricFocusTarget: 最后一个指标 (completion_rate) 按回车返回 video_title 聚焦标题输入区", () => {
  assert.equal(getNextMetricFocusTarget("completion_rate"), "video_title");
});

test("getNextMetricFocusTarget: 不在 TAB_ORDER 中的键返回 null", () => {
  assert.equal(getNextMetricFocusTarget("unknown_key" as EditableMetricKey), null);
});

test("getPrevMetricFocusTarget: 正常指标按 Shift+Enter 回退到上一个指标", () => {
  assert.equal(getPrevMetricFocusTarget("follower_gain"), "play_count");
  assert.equal(getPrevMetricFocusTarget("completion_rate"), "completion_rate_5s");
  assert.equal(getPrevMetricFocusTarget("comments"), "likes");
});

test("getPrevMetricFocusTarget: 首个指标 (play_count) 没有上一个指标，返回 null", () => {
  assert.equal(getPrevMetricFocusTarget("play_count"), null);
});

test("getPrevMetricFocusTarget: 不在 TAB_ORDER 中的键返回 null", () => {
  assert.equal(getPrevMetricFocusTarget("unknown_key" as EditableMetricKey), null);
});

test("支持自定义 tabOrder 序列", () => {
  const customOrder: EditableMetricKey[] = ["play_count", "likes", "completion_rate"];
  assert.equal(getNextMetricFocusTarget("play_count", customOrder), "likes");
  assert.equal(getNextMetricFocusTarget("likes", customOrder), "completion_rate");
  assert.equal(getNextMetricFocusTarget("completion_rate", customOrder), "video_title");
  assert.equal(getPrevMetricFocusTarget("likes", customOrder), "play_count");
  assert.equal(getPrevMetricFocusTarget("play_count", customOrder), null);
});

test("resolveNextConfirmFocusTarget: 确认当前存疑数字后自动连跳至下一个待核对或必填缺漏格，末尾回绕，全清后落入文案框", () => {
  const baseCandidates = METRIC_TAB_ORDER.map((key) => ({
    key,
    needsAttention: false,
    disabled: false,
  }));

  // 1. 当前格后面还有待核对或必填缺漏格（跳过已稳态和禁用格）
  const withTrailingIssues = baseCandidates.map((item) => {
    if (item.key === "avg_play_ratio") return { ...item, needsAttention: true, disabled: true };
    if (item.key === "shares" || item.key === "completion_rate") return { ...item, needsAttention: true };
    return item;
  });
  assert.equal(resolveNextConfirmFocusTarget("follower_gain", withTrailingIssues), "shares");
  assert.equal(resolveNextConfirmFocusTarget("shares", withTrailingIssues), "completion_rate");

  // 2. 当前格在后排，前面还有未处理的待核对格，应平滑回绕过去
  const withEarlierIssue = baseCandidates.map((item) =>
    item.key === "likes" ? { ...item, needsAttention: true } : item,
  );
  assert.equal(resolveNextConfirmFocusTarget("completion_rate", withEarlierIssue), "likes");

  // 3. 所有待核对/缺漏数字均已处理完毕，焦点落入 content（「文案」输入框）
  const onlyCurrentHadIssue = baseCandidates.map((item) =>
    item.key === "likes" ? { ...item, needsAttention: true } : item,
  );
  assert.equal(resolveNextConfirmFocusTarget("likes", onlyCurrentHadIssue), "content");
});
