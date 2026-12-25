import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";

import { runScreenshotOcr } from "./ocr-runner";
import { parseDurationSeconds } from "./ocr-contract";
import { AiChannelError } from "@/lib/ai/client";

import {
  getScreenshotTypeByAssetRole,
  hasJsonObject,
  parseOcrResponse,
  parseRetentionContent,
  normalizeVisionDataUrl,
  resolveKnownScreenshotType,
} from "./route";

test("asset_role 只保留旧类型别名映射，不再把截图槽位强制映射为 OCR 类型", () => {
  assert.equal(getScreenshotTypeByAssetRole("overview"), "data");
  assert.equal(getScreenshotTypeByAssetRole("traffic_curve"), null);
  assert.equal(getScreenshotTypeByAssetRole("retention_curve"), "retention");
  assert.equal(getScreenshotTypeByAssetRole("engagement_extra"), "data");
  assert.equal(getScreenshotTypeByAssetRole("other"), "data");
  assert.equal(getScreenshotTypeByAssetRole("screenshot_1"), null);
  assert.equal(getScreenshotTypeByAssetRole("screenshot_2"), null);
  assert.equal(getScreenshotTypeByAssetRole("unknown"), null);
});

test("只认显式类型：没给类型时不按槽位名或内容兜底（路由据此返回 400）", () => {
  assert.deepEqual(
    resolveKnownScreenshotType({ screenshotType: null, assetRole: "screenshot_1" }),
    null,
  );
  assert.deepEqual(
    resolveKnownScreenshotType({ screenshotType: null, assetRole: "screenshot_2" }),
    null,
  );
  assert.deepEqual(
    resolveKnownScreenshotType({ screenshotType: "data", assetRole: "screenshot_1" }),
    { type: "data", source: "explicit" },
  );
  assert.deepEqual(
    resolveKnownScreenshotType({ screenshotType: "data", assetRole: "screenshot_2" }),
    { type: "data", source: "explicit" },
  );
  assert.equal(resolveKnownScreenshotType({ screenshotType: null, assetRole: null }), null);
});

test("曲线形态识别已下线：curve 别名不再产出任何识别结果", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      recognized: true,
      curve_pattern: "二次起量",
      first_peak_position: "前段",
      drop_severity: "medium",
      tail_strength: "high",
      confidence: 0.86,
    }),
    "traffic_curve",
  );
  assert.equal(result, null);
});

test("overview OCR 返回待确认结果结构", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      play_count: 32100,
      likes: 1280,
      comments: 68,
      shares: 15,
      favorites: 106,
      follower_gain: 42,
      confidence: {
        play_count: "high",
        likes: "medium",
        comments: "high",
        shares: "low",
        favorites: "high",
        follower_gain: "medium",
      },
    }),
    "overview",
  );

  assert.deepEqual(result, {
    slot_status: "pending_confirm",
    screenshot_type: "data",
    confidence_score: 0.67,
    requires_manual_confirmation: true,
    recognized_fields: {
      play_count: 32100,
      likes: 1280,
      comments: 68,
      shares: 15,
      favorites: 106,
      follower_gain: 42,
    },
    confidence: {
      play_count: "high",
      likes: "medium",
      comments: "high",
      shares: "low",
      favorites: "high",
      follower_gain: "medium",
    },
  });
});

test("只从明确发布时间字段提取作品发布时间，不把趋势图日期写入结果", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      play_count: 68000,
      likes: 1697,
      comments: 355,
      shares: 236,
      favorites: 674,
      follower_gain: null,
      published_at: "2026-03-05T20:42:00+08:00",
      published_at_text: "2026-03-05 20:42 发布",
      published_at_confidence: "high",
      trend_dates: ["03-05", "03-06", "03-07"],
      confidence: {
        play_count: "high",
        likes: "high",
        comments: "high",
        shares: "high",
        favorites: "high",
        follower_gain: "low",
      },
    }),
    "overview",
  );

  assert.equal((result?.recognized_fields as Record<string, unknown>)?.published_at, "2026-03-05T12:42:00.000Z");
  assert.equal((result?.recognized_fields as Record<string, unknown>)?.trend_dates, undefined);
});

test("无时区的发布时间按上海本地时间解析", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      play_count: 100,
      published_at: "2026-03-05T20:42",
      published_at_text: "2026-03-05 20:42 发布",
      published_at_confidence: "high",
    }),
    "data",
  );

  assert.equal(
    (result?.recognized_fields as Record<string, unknown>)?.published_at,
    "2026-03-05T12:42:00.000Z",
  );
});

test("OCR 会提取作品标题供首页自动回填", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      video_title: "神鼓下周一怎么走？华字辈怎么应对？",
      play_count: 100,
      confidence: {
        play_count: "high",
        likes: "low",
        comments: "low",
        shares: "low",
        favorites: "low",
        follower_gain: "low",
      },
    }),
    "overview",
  );

  assert.equal(
    (result?.recognized_fields as Record<string, unknown>)?.video_title,
    "神鼓下周一怎么走？华字辈怎么应对？",
  );
});

test("OCR 标题字段保留模型返回的主标题结果，不把话题当成额外字段", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      video_title: "神鼓下周一怎么走？华字辈怎么应对？",
      play_count: 100,
      confidence: {
        play_count: "high",
        likes: "low",
        comments: "low",
        shares: "low",
        favorites: "low",
        follower_gain: "low",
      },
    }),
    "overview",
  );

  const fields = result?.recognized_fields as Record<string, unknown>;
  assert.equal(fields.video_title, "神鼓下周一怎么走？华字辈怎么应对？");
  assert.equal(fields.topic, undefined);
});

test("data OCR 忽略 AI 返回的 curve_info / retention_info", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      play_count: 1000,
      likes: 10,
      comments: null,
      shares: null,
      favorites: null,
      follower_gain: null,
      confidence: {
        play_count: "high",
        likes: "high",
        comments: "low",
        shares: "low",
        favorites: "low",
        follower_gain: "low",
      },
      curve_info: { curve_pattern: "二次起量" },
      retention_info: { bounce_peak_time: "0-3秒" },
    }),
    "overview",
  );

  assert.ok(result);
  assert.deepEqual(result.recognized_fields, {
    play_count: 1000,
    likes: 10,
  });
});

test("跳出回看图返回五个 retention_metrics 数字指标", () => {
  const result = parseRetentionContent(
    JSON.stringify({
      recognized: true,
      retention_metrics: {
        avg_play_duration: "23.6秒",
        bounce_rate_2s: "41.2%",
        completion_rate_5s: "32.8%",
        completion_rate: "18.5%",
      },
      retention_analysis: {
        bounce_peak_time: "0-3秒",
        replay_peak_time: "12-15秒",
        segment_summary: [{ segment: "0-5秒", performance: "跳出高" }],
      },
      confidence: 0.78,
    }),
  );

  assert.deepEqual(result, {
    recognized: true,
    retention_metrics: {
      avg_play_duration: 23.6,
      avg_play_ratio: null,
      bounce_rate_2s: 41.2,
      completion_rate_5s: 32.8,
      completion_rate: 18.5,
    },
    confidence: 0.78,
  });
});

test("parseDurationSeconds 与视觉留存解析兼容超过 1 分钟的分秒与冒号格式", () => {
  assert.equal(parseDurationSeconds("1分15秒"), 75);
  assert.equal(parseDurationSeconds("1分 05秒"), 65);
  assert.equal(parseDurationSeconds("1分15.6秒"), 75.6);
  assert.equal(parseDurationSeconds("1分15"), 75);
  assert.equal(parseDurationSeconds("1分"), 60);
  assert.equal(parseDurationSeconds("1分钟"), 60);
  assert.equal(parseDurationSeconds("1小时2分3秒"), 3723);
  assert.equal(parseDurationSeconds("1m15s"), 75);
  assert.equal(parseDurationSeconds("1min15.5sec"), 75.5);
  assert.equal(parseDurationSeconds("01:15"), 75);
  assert.equal(parseDurationSeconds("０１：１５"), 75);
  assert.equal(parseDurationSeconds("1:02:03"), 3723);
  assert.equal(parseDurationSeconds("58秒"), 58);
  assert.equal(parseDurationSeconds(23.6), 23.6);
  assert.equal(parseDurationSeconds(0), 0);

  assert.equal(parseDurationSeconds("-5"), null);
  assert.equal(parseDurationSeconds("23.5%"), null);
  assert.equal(parseDurationSeconds("1:75"), null);
  assert.equal(parseDurationSeconds("abc"), null);
  assert.equal(parseDurationSeconds(""), null);
  assert.equal(parseDurationSeconds(null), null);

  const visionRes = parseRetentionContent(
    JSON.stringify({
      recognized: true,
      retention_metrics: {
        avg_play_duration: "1分15秒",
        bounce_rate_2s: "22.92%",
        completion_rate_5s: "54.14%",
        completion_rate: "10.22%",
      },
      confidence: 0.85,
    }),
  );
  assert.equal(visionRes?.recognized, true);
  if (!visionRes || !visionRes.recognized) throw new Error("expected recognized");
  assert.equal(visionRes.retention_metrics.avg_play_duration, 75);
});

test("OCR 平均播放占比按 0–100 百分数保留 23.02、0 和空值语义", () => {
  const result = parseRetentionContent(JSON.stringify({
    recognized: true,
    retention_metrics: {
      avg_play_duration: "56秒",
      avg_play_ratio: "23.02%",
      bounce_rate_2s: "21.53%",
      completion_rate_5s: "57.61%",
      completion_rate: "14.81%",
    },
  }));
  assert.equal(result?.recognized, true);
  assert.equal(result?.retention_metrics.avg_play_ratio, 23.02);

  const zero = parseRetentionContent(JSON.stringify({
    recognized: true,
    retention_metrics: { avg_play_ratio: 0 },
  }));
  assert.equal(zero?.recognized, true);
  if (!zero || !zero.recognized) throw new Error("zero ratio should be recognized");
  assert.equal(zero.retention_metrics.avg_play_ratio, 0);

  const blank = parseRetentionContent(JSON.stringify({
    recognized: true,
    retention_metrics: { avg_play_ratio: "" },
  }));
  assert.equal(blank, null, "只有空占比且没有其他留存数字时仍视为未识别");
});

test("视觉模型以字符串返回 confidence 时仍按数字解析", () => {
  const result = parseRetentionContent(JSON.stringify({
    recognized: true,
    retention_metrics: {
      avg_play_duration: "23.6秒",
      bounce_rate_2s: "41.2%",
      completion_rate_5s: "32.8%",
      completion_rate: "18.5%",
    },
    confidence: "0.78",
  }));

  assert.equal(result?.recognized, true);
  assert.equal(result?.confidence, 0.78);
});

test("视觉调用会把超过 API9 长边限制的手机长截图压到 2048 以内", async () => {
  const source = await sharp({
    create: {
      width: 1206,
      height: 2622,
      channels: 3,
      background: "white",
    },
  }).jpeg().toBuffer();

  const normalized = await normalizeVisionDataUrl(`data:image/jpeg;base64,${source.toString("base64")}`);
  const output = Buffer.from(normalized.slice(normalized.indexOf(",") + 1), "base64");
  const metadata = await sharp(output).metadata();

  assert.equal(metadata.format, "jpeg");
  assert.equal(metadata.width, 942);
  assert.equal(metadata.height, 2048);
});

test("短截图不经过无意义的重编码", async () => {
  const source = await sharp({
    create: {
      width: 600,
      height: 1200,
      channels: 3,
      background: "white",
    },
  }).jpeg().toBuffer();
  const dataUrl = `data:image/jpeg;base64,${source.toString("base64")}`;

  assert.equal(await normalizeVisionDataUrl(dataUrl), dataUrl);
});

test("retention 部分识别也返回待确认结果", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      recognized: true,
      retention_metrics: {
        avg_play_duration: null,
        bounce_rate_2s: "41.2%",
        completion_rate_5s: null,
        completion_rate: "18.5%",
      },
      confidence: 0.69,
    }),
    "retention_curve",
  );

  assert.deepEqual(result, {
    slot_status: "pending_confirm",
    screenshot_type: "retention",
    confidence_score: 0.69,
    requires_manual_confirmation: true,
    recognized_fields: {
      recognized: true,
      retention_metrics: {
        avg_play_duration: null,
        avg_play_ratio: null,
        bounce_rate_2s: 41.2,
        completion_rate_5s: null,
        completion_rate: 18.5,
      },
      confidence: 0.69,
    },
  });
});

test("识别失败时返回 failed 槽位状态", () => {
  const result = parseOcrResponse(
    JSON.stringify({
      recognized: false,
      reason: "图片不清晰",
    }),
    "retention_curve",
  );

  assert.deepEqual(result, {
    slot_status: "failed",
    screenshot_type: "retention",
    confidence_score: 0,
    requires_manual_confirmation: true,
    error_code: "LOW_CONFIDENCE",
    error: "图片不清晰",
    recognized_fields: null,
  });
});

test("渠道正文契约探针：只有可解析的 JSON 对象才算识别结果", () => {
  assert.equal(hasJsonObject('{"play_count":32100}'), true);
  assert.equal(hasJsonObject('```json\n{"play_count":32100}\n```'), true);
  assert.equal(hasJsonObject('思考过程…\n{"play_count":32100}'), true);

  assert.equal(hasJsonObject("I'm ready. Please provide the screenshot."), false);
  assert.equal(hasJsonObject("我理解了你的需求，请上传截图，我会严格返回 JSON。"), false);
  assert.equal(hasJsonObject(""), false);
  assert.equal(hasJsonObject(null), false);
  assert.equal(hasJsonObject("{不是合法 JSON}"), false);
  assert.equal(hasJsonObject("[1,2,3]"), false);
});

test("统一 OCR 调度器拒绝非 JSON 正文，换用下一条渠道返回实际识别结果", async () => {
  const tried: string[] = [];
  const result = await runScreenshotOcr({ dataUrl: "data:image/png;base64,AA==", screenshotType: "data", timings: {}, requestId: "ocr-contract-test" }, {
    getServiceClient: () => null,
    getFeatureConfig: async () => null,
    resolveFeatureChannelChain: async () => ["bad", "good"].map((id) => ({ id, name: id, baseUrl: "https://vision.test", apiKey: "fake", model: "m", source: "provider_key_model" as const })),
    normalizeVisionDataUrl: async (url) => url,
    recordAiCallAttempt: async () => {},
    sendToChannel: async (channel, options) => {
      tried.push(channel.id!);
      const content = channel.id === "bad" ? "请先提供截图" : '{"play_count":32100}';
      // 外部渠道替身只执行真实调度器交给它的正文校验契约。
      assert.equal(typeof options.validateContent, "function");
      assert.equal(options.validateContent!("{broken}"), false);
      assert.equal(options.validateContent!("[1,2]"), false);
      if (!options.validateContent!(content)) throw new AiChannelError("正文不符合契约", "parse_failed", true);
      return { content, model: "m", channelName: channel.id!, elapsedMs: 1 };
    },
  });
  assert.deepEqual(tried, ["bad", "good"]);
  assert.equal(result.parsed.recognized_fields?.play_count, 32100);
  assert.equal(result.channelName, "good");
  assert.equal(result.fallbackDetail.attempts[0].ok, false);
});
