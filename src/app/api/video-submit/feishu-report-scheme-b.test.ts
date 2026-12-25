import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  buildFeishuDiagnosisSummary,
  buildFeishuPaperCardSvg,
  renderFeishuPaperCardPng,
  uploadFeishuCardImage,
} from "./feishu-report-card-image";
import {
  buildContentReviewDeepLink,
  formatCreatorCredits,
  loadCreatorRolesFromIds,
  loadRecentAccountPlayBaseline,
  resolveSubmissionStatusBadges,
} from "./feishu-report-context";
import {
  buildFeishuPaperCardModel,
  buildFeishuPaperImageCard,
  dispatchFeishuSubmissionNotice,
  type FeishuSubmissionNotice,
} from "./feishu-report-notice";

const TEST_VIDEO_URL = "https://www.douyin.com/video/123456";

const dragonNotice: FeishuSubmissionNotice = {
  submitter: "张学",
  creatorRoles: {
    scriptAuthor: "张学",
    videoEditor: "林凯",
    operator: "张学",
  },
  accountName: "星涌复盘主号",
  accountBaseline: {
    sampleCount: 10,
    avgPlayCount: 18200,
    multiple: 69100 / 18200,
  },
  videoId: "f1a2b3c4-d5e6-4789-8012-3456789abcde",
  siteOrigin: TEST_VIDEO_URL,
  reportDate: "2026-12-24",
  videoTitle: "12.24复盘 跨年龙之争",
  videoUrl: TEST_VIDEO_URL,
  topicTag: "复盘",
  anomalyStatus: "normal",
  punishType: "throttled",
  postReviewReason: "expired",
  publishedAt: "2026-12-24T13:46:00.000Z",
  submittedAt: "2026-12-25T08:24:00.000Z",
  metrics: {
    play_count: 69100,
    likes: 637,
    comments: 75,
    shares: 127,
    favorites: 194,
    follower_gain: 465,
    follower_loss: 0,
    avg_play_duration: 24,
    avg_play_ratio: 19.3,
    bounce_rate_2s: 28.67,
    completion_rate_5s: 50.34,
    completion_rate: 4.52,
  },
};

test("创作分工署名合并规则：同一人合并、文案剪辑不同人拆开、代提交运营单独追加", () => {
  assert.equal(
    formatCreatorCredits("张学", { scriptAuthor: "张学", videoEditor: "张学", operator: "张学" }),
    "张学",
  );
  assert.equal(
    formatCreatorCredits("张学", { scriptAuthor: "张学", videoEditor: "林凯", operator: "张学" }),
    "文案 张学 · 剪辑 林凯",
  );
  assert.equal(
    formatCreatorCredits("王五", { scriptAuthor: "张学", videoEditor: "张学", operator: "王五" }),
    "张学 · 运营 王五",
  );
  assert.equal(
    formatCreatorCredits("王五", { scriptAuthor: "张学", videoEditor: "林凯", operator: "王五" }),
    "文案 张学 · 剪辑 林凯 · 运营 王五",
  );
});

test("异常状态签与站内复盘深链构造：安全过滤非法协议并编码 videoId", () => {
  assert.deepEqual(
    resolveSubmissionStatusBadges({ anomalyStatus: "normal", punishType: "throttled", postReviewReason: "expired" }),
    [
      { label: "限流", tone: "danger" },
      { label: "超时待核查", tone: "amber" },
    ],
  );
  assert.deepEqual(
    resolveSubmissionStatusBadges({ anomalyStatus: "abnormal", punishType: "deleted", postReviewReason: "manual_published_at" }),
    [
      { label: "删稿", tone: "danger" },
      { label: "手填时间待核查", tone: "amber" },
    ],
  );

  const deepLink = buildContentReviewDeepLink("vid-123", TEST_VIDEO_URL);
  assert.ok(deepLink !== null);
  const parsed = new URL(deepLink);
  assert.equal(parsed.pathname, "/admin/content");
  assert.equal(parsed.searchParams.get("videoId"), "vid-123");
  assert.equal(buildContentReviewDeepLink("vid-123", "javascript:alert(1)"), null);
  assert.equal(buildContentReviewDeepLink("", TEST_VIDEO_URL), null);
});

test("上下文读取器：全本人分工零额外查库，外部成员与同账号近 10 篇播放均值精准计算", async () => {
  let profileQueries = 0;
  const sameUserRoles = await loadCreatorRolesFromIds(
    {
      from: () => {
        profileQueries += 1;
        throw new Error("should not query profiles when all role IDs equal submitter");
      },
    } as never,
    "张学",
    "u-1",
    { scriptAuthorUserId: "u-1", videoEditorUserId: "u-1", operatorUserId: "u-1" },
  );
  assert.equal(profileQueries, 0);
  assert.deepEqual(sameUserRoles, { scriptAuthor: "张学", videoEditor: "张学", operator: "张学" });

  const mixedRoles = await loadCreatorRolesFromIds(
    {
      from: () => ({
        select: () => ({
          in: async () => ({
            data: [{ id: "u-2", name: "林凯" }],
            error: null,
          }),
        }),
      }),
    } as never,
    "张学",
    "u-1",
    { scriptAuthorUserId: "u-1", videoEditorUserId: "u-2", operatorUserId: "u-1" },
  );
  assert.deepEqual(mixedRoles, { scriptAuthor: "张学", videoEditor: "林凯", operator: "张学" });

  const baselineStub = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            gt: () => ({
              order: () => ({
                limit: async () => ({
                  data: [
                    { video_id: "vid-current", play_count: 69100 },
                    { video_id: "vid-prev-1", play_count: 20000 },
                    { video_id: "vid-prev-2", play_count: 10000 },
                    { video_id: "vid-prev-3", play_count: 30000 },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };
  const baseline = await loadRecentAccountPlayBaseline(baselineStub as never, "acc-1", "vid-current", 60000);
  assert.deepEqual(baseline, {
    sampleCount: 3,
    avgPlayCount: 20000,
    multiple: 3,
  });
});

test("400×192 极简紧凑 Paper Ticket 逻辑画布 + 1000×480 @2.5x 超采样 PNG：好红差绿与播放满 3 万标红", async () => {
  const model = buildFeishuPaperCardModel(dragonNotice);
  const diagnosis = buildFeishuDiagnosisSummary(model);
  assert.match(diagnosis.text, /过 1\.5万 优线/);
  assert.match(diagnosis.text, /互动 43%/);

  const svg = buildFeishuPaperCardSvg(model);
  assert.ok(svg.includes('viewBox="0 0 400 192"'));
  assert.ok(svg.includes(">普<"));
  assert.ok(svg.includes("12.24复盘 跨年龙之争"));
  assert.ok(!svg.includes("@星涌复盘主号"));
  assert.ok(!svg.includes("近期 3.8x"));
  assert.ok(!svg.includes("转粉"));
  assert.ok(!svg.includes("互动达成"));
  assert.ok(svg.includes(">互动率<"));
  // 播放量 69,100 >= 30,000 标红（#C0685C）；互动率 1.49% 跌破差线按「好红差绿」标绿（#4B6B4E）
  assert.ok(svg.includes('fill="#C0685C">69,100</text>'));
  assert.ok(svg.includes('fill="#4B6B4E">1.49%</text>'));
  assert.ok(svg.includes("赞 637 · 藏 194 · 转 127 · 评 75"));
  assert.ok(!svg.includes("(0.92%)"));
  assert.ok(svg.includes("2s跳出"));
  assert.ok(svg.includes("5s完播"));
  assert.ok(svg.includes("均播"));
  assert.ok(svg.includes("占比"));
  assert.ok(svg.includes("完播"));
  assert.ok(svg.includes("复盘 ↗"));

  // 边界校验：29,999 不标红（#141413），30,000 恰好标红（#C0685C），高达标项标红
  const below30kSvg = buildFeishuPaperCardSvg(buildFeishuPaperCardModel({
    ...dragonNotice,
    metrics: { ...dragonNotice.metrics, play_count: 29999 },
  }));
  assert.ok(below30kSvg.includes('fill="#141413">29,999</text>'));

  const exact30kGoodSvg = buildFeishuPaperCardSvg(buildFeishuPaperCardModel({
    ...dragonNotice,
    metrics: {
      ...dragonNotice.metrics,
      play_count: 30000,
      likes: 900,
      comments: 120,
      shares: 90,
      favorites: 150,
      bounce_rate_2s: 20,
      completion_rate_5s: 65,
      avg_play_duration: 58,
      avg_play_ratio: 30,
      completion_rate: 12,
    },
  }));
  assert.ok(exact30kGoodSvg.includes('fill="#C0685C">30,000</text>'));
  assert.ok(exact30kGoodSvg.includes('fill="#C0685C">4.2%</text>'));
  assert.ok(exact30kGoodSvg.includes('fill="#C0685C">118%</text>'));

  const png = await renderFeishuPaperCardPng(model);
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, 1000);
  assert.equal(meta.height, 480);
});

test("紧凑窄卡容器（width_mode: compact）与 dispatch 主链路：0px 内边距 + card_link 整卡直达，上传失败无感回退原生卡片", async () => {
  const imageCard = buildFeishuPaperImageCard(dragonNotice, "img_v3_paper_002");
  assert.equal(imageCard.card.schema, "2.0");
  assert.equal(imageCard.card.config.width_mode, "compact");
  assert.equal(imageCard.card.body.padding, "0px");
  assert.equal(imageCard.card.body.elements.length, 1);
  assert.ok("card_link" in imageCard.card);
  if ("card_link" in imageCard.card && imageCard.card.card_link) {
    assert.ok(imageCard.card.card_link.url.includes("/admin/content?videoId=f1a2b3c4-d5e6-4789-8012-3456789abcde"));
  }
  const [imgEl] = imageCard.card.body.elements;
  assert.equal(imgEl?.tag, "img");
  assert.equal(imgEl?.img_key, "img_v3_paper_002");
  assert.equal(imgEl?.scale_type, "fit_horizontal");
  assert.equal(imgEl?.preview, false);

  const keyDirect = await uploadFeishuCardImage(Buffer.from("png"), () => ({
    im: { image: { create: async () => ({ image_key: "img_direct" }) } },
  }));
  assert.equal(keyDirect, "img_direct");
  const keyNested = await uploadFeishuCardImage(Buffer.from("png"), () => ({
    im: { image: { create: async () => ({ data: { image_key: "img_nested" } }) } },
  }));
  assert.equal(keyNested, "img_nested");

  let sentSuccessPayload: unknown = null;
  const okRes = await dispatchFeishuSubmissionNotice(dragonNotice, {
    renderCardPng: async () => Buffer.from("fake-png"),
    uploadImage: async () => "img_v3_uploaded",
    send: async (payload) => {
      sentSuccessPayload = payload;
      return { ok: true };
    },
    logError: () => {},
  });
  assert.deepEqual(okRes, { ok: true });
  assert.ok(JSON.stringify(sentSuccessPayload).includes("\"img_key\":\"img_v3_uploaded\""));

  const fallbackLogs: unknown[][] = [];
  let sentFallbackPayload: unknown = null;
  const fbRes = await dispatchFeishuSubmissionNotice(dragonNotice, {
    renderCardPng: async () => Buffer.from("fake-png"),
    uploadImage: async () => {
      throw new Error("missing im:resource permission");
    },
    send: async (payload) => {
      sentFallbackPayload = payload;
      return { ok: true };
    },
    logError: (...args) => fallbackLogs.push(args),
  });
  assert.deepEqual(fbRes, { ok: true });
  assert.equal(fallbackLogs.length, 1);
  assert.equal(fallbackLogs[0]?.[0], "[video-submit] 飞书图卡渲染或上传失败，已回退原生卡片");
  const fbJson = JSON.stringify(sentFallbackPayload);
  assert.ok(!fbJson.includes("\"tag\":\"img\""));
  assert.ok(fbJson.includes("69,100"));
  assert.ok(fbJson.includes("文案 张学 · 剪辑 林凯"));
});
