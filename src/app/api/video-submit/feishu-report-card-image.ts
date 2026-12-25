import sharp from "sharp";
import type { BreakoutGrade } from "@/lib/breakout-rating";
import {
  retentionSubMetricDetails,
  retentionWarningLabels,
  type ContentQualityRules,
  type RetentionSubMetricDetail,
  type WorkContentQuality,
} from "@/lib/collaboration/content-quality-contract";
import type { EvaluationTone } from "@/lib/evaluation-standards";
import { getFeishuClient } from "@/lib/feishu/client";
import { TOPIC_LIBRARY_QUALIFY_PLAY_COUNT } from "@/lib/topics/metrics";
import {
  formatCompactChineseCount,
  type FeishuAccountBaseline,
  type FeishuNoticeStatusBadge,
} from "./feishu-report-context";

export type FeishuPaperCardModel = {
  title: string;
  grade: BreakoutGrade | null;
  topicTag: string | null;
  accountName: string | null;
  creditsText: string;
  publishedTimeText: string;
  statusBadges: FeishuNoticeStatusBadge[];
  hasJumpLink?: boolean;
  playCount: number | null;
  playCountText: string;
  netFollowerText: string;
  followerRateText: string;
  accountBaseline: FeishuAccountBaseline | null;
  interactionRateText: string;
  interactionTargetText: string;
  interactionAchievement: number | null;
  interactionTone: EvaluationTone;
  retentionAchievement: number | null;
  retentionTone: EvaluationTone;
  missingRetention: boolean;
  likesText: string;
  likeRateText: string;
  commentsText: string;
  commentRateText: string;
  sharesText: string;
  shareRateText: string;
  favoritesText: string;
  favoriteRateText: string;
  quality: WorkContentQuality;
  rules: ContentQualityRules;
};

export type FeishuImageUploadClient = {
  im: {
    image: {
      create: (payload: {
        data: {
          image_type: "message" | "avatar";
          image: Buffer;
        };
      }) => Promise<unknown>;
    };
  };
};

const AXIS_MAX_PCT = 140;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function estimateTextPx(text: string, fontSize: number): number {
  let px = 0;
  for (const ch of text) {
    px += ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.56;
  }
  return Math.round(px);
}

function truncateToMaxPx(text: string, fontSize: number, maxPx: number): string {
  if (estimateTextPx(text, fontSize) <= maxPx) return text;
  const ellipsisPx = fontSize;
  let acc = 0;
  let out = "";
  for (const ch of text) {
    const step = ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.56;
    if (acc + step + ellipsisPx > maxPx) break;
    out += ch;
    acc += step;
  }
  return `${out}…`;
}

function gradeStampColors(grade: BreakoutGrade | null): { text: string; bg: string; label: string } {
  if (grade === "优") return { text: "#7E5C99", bg: "#F1F1F0", label: "优" };
  if (grade === "良") return { text: "#A85A6B", bg: "#F1F1F0", label: "良" };
  if (grade === "普") return { text: "#6F6B2F", bg: "#F1F1F0", label: "普" };
  return { text: "#78716C", bg: "#F1F1F0", label: "-" };
}

/** 全站统一「好红差绿」口径：达标标红（#C0685C），跌破差线标绿（#6FAA7D / #4B6B4E）。 */
function barColorByTone(tone: EvaluationTone | "missing"): string {
  if (tone === "good") return "#C0685C";
  if (tone === "poor") return "#6FAA7D";
  if (tone === "missing") return "#D6D3D1";
  return "#43718E";
}

function textColorByTone(tone: EvaluationTone | "missing"): string {
  if (tone === "good") return "#C0685C";
  if (tone === "poor") return "#4B6B4E";
  if (tone === "missing") return "#A8A29E";
  return "#141413";
}

export function resolvePlayTierNote(playCount: number | null, rules: ContentQualityRules): string {
  if (playCount === null || !Number.isFinite(playCount)) return "待录";
  const { floor, good, excellent } = rules.playFloors;
  if (playCount < floor) return `未满${formatCompactChineseCount(floor)}`;
  if (playCount < good) return `封顶普`;
  if (playCount < excellent) return `封顶良`;
  return `过优线`;
}

export function buildFeishuDiagnosisSummary(model: Pick<
  FeishuPaperCardModel,
  "playCount" | "quality" | "rules" | "missingRetention" | "interactionAchievement" | "retentionAchievement"
>): { text: string; positive: boolean } {
  const { playCount, quality, rules, missingRetention } = model;
  const interAch = model.interactionAchievement !== null ? Math.round(model.interactionAchievement) : null;
  const retAch = model.retentionAchievement !== null ? Math.round(model.retentionAchievement) : null;
  const { floor, good, excellent } = rules.playFloors;

  if (playCount === null || !Number.isFinite(playCount) || playCount <= 0) {
    return { text: "播放未就绪", positive: false };
  }
  if (playCount < floor) {
    return { text: `播放未满 ${formatCompactChineseCount(floor)} 判普`, positive: false };
  }
  if (missingRetention) {
    return { text: "留存未录", positive: false };
  }
  if (quality.overallGrade === "优") {
    return { text: `播放破 ${formatCompactChineseCount(excellent)} · 双达成达优`, positive: true };
  }
  if (
    interAch !== null
    && retAch !== null
    && interAch >= rules.gradeThresholds.good
    && retAch >= rules.gradeThresholds.good
    && (interAch + retAch) / 2 >= rules.gradeThresholds.excellent
    && playCount < excellent
  ) {
    const nextFloor = playCount >= good ? excellent : good;
    return { text: `双达成达优 · 播放未满 ${formatCompactChineseCount(nextFloor)} 封顶`, positive: playCount >= good };
  }

  const blockers: string[] = [];
  if (playCount < good) blockers.push(`播放未满 ${formatCompactChineseCount(good)}`);
  if (interAch !== null && interAch < rules.gradeThresholds.good) blockers.push(`互动 ${interAch}%`);
  const weak = retentionWarningLabels(quality.retentionMetrics, rules)
    .map((item) => item.replace("平均播放占比", "占比").replace("整体完播率", "完播").replace("均播时长", "均播").replace("率", "").replace("2 秒", "2s").replace("5 秒", "5s"));
  if (weak.length > 0) blockers.push(`${weak.slice(0, 2).join("/")}弱`);
  else if (retAch !== null && retAch < rules.gradeThresholds.good) blockers.push(`留存 ${retAch}%`);

  if (playCount >= excellent && blockers.length > 0) {
    return { text: `过 ${formatCompactChineseCount(excellent)} 优线 · 卡在${blockers.join("、")}`, positive: false };
  }
  return { text: blockers.length > 0 ? `卡在${blockers.join("、")}` : "指标常态区间", positive: quality.overallGrade === "良" };
}

function shortRetentionName(key: RetentionSubMetricDetail["key"]): string {
  switch (key) {
    case "bounceRate2s":
      return "2s跳出";
    case "completionRate5s":
      return "5s完播";
    case "avgPlayDuration":
      return "均播";
    case "avgPlayRatio":
      return "占比";
    case "completionRate":
      return "完播";
  }
}

/**
 * 构建 400×192 极简紧凑型 Paper Ticket 逻辑画布（配合飞书 width_mode: "compact" 400px 窄卡，1:1 真实字号零缩放）。
 * - 顶栏：单行评级章 + 标题 + 胶囊；
 * - 左栏：纯净双行 2×2 核心矩阵（播放量 / 净涨粉 / 互动率 / 留存达成），无任何冗余小字；
 * - 右栏：五项留存微条 + 100% 极细基准虚线，上下基线与左栏严格齐平；
 * - 底栏：仅展示赞、藏、转、评四项纯数值与复盘跳转标识。
 */
export function buildFeishuPaperCardSvg(model: FeishuPaperCardModel): string {
  const W = 400;
  const H = 192;
  const fontStack = "PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, Noto Sans SC, Microsoft YaHei, sans-serif";
  const gradeStyle = gradeStampColors(model.grade);

  // 顶栏单行右侧胶囊（右对齐：异常签居最右，话题签居左）
  let rightEdge = 384;
  const rightPillParts: string[] = [];
  const trailingPills: Array<{ label: string; bg: string; fg: string }> = [];
  if (model.topicTag) {
    trailingPills.push({ label: model.topicTag, bg: "#F1F1F0", fg: "#78716C" });
  }
  for (const badge of model.statusBadges) {
    trailingPills.push({
      label: badge.label,
      bg: badge.tone === "danger" ? "#F7EAEA" : "#F7F3ED",
      fg: badge.tone === "danger" ? "#C0685C" : "#8A6A2F",
    });
  }
  for (let i = trailingPills.length - 1; i >= 0; i -= 1) {
    const pill = trailingPills[i]!;
    const pw = Math.max(32, estimateTextPx(pill.label, 12) + 12);
    if (rightEdge - pw < 196) break;
    const px = rightEdge - pw;
    rightPillParts.push(
      `<rect x="${px}" y="11" width="${pw}" height="20" rx="4" fill="${pill.bg}"/>`,
      `<text x="${px + pw / 2}" y="25.5" text-anchor="middle" font-size="12" fill="${pill.fg}">${escapeXml(pill.label)}</text>`,
    );
    rightEdge = px - 5;
  }

  const stampW = 22;
  const titleX = 16 + stampW + 6;
  const maxTitlePx = Math.max(120, rightEdge - titleX - 6);
  const rawTitle = (model.title === "-" ? "未命名作品" : model.title).replace(/^《|》$/g, "");
  const displayTitle = truncateToMaxPx(rawTitle, 14, maxTitlePx);

  // 左栏纯净 2×2 核心指标（播放量满 3 万标红；互动率与留存达成按好红差绿着色）
  const playValueColor =
    model.playCount !== null && model.playCount >= TOPIC_LIBRARY_QUALIFY_PLAY_COUNT
      ? "#C0685C"
      : "#141413";
  const interValueTone: EvaluationTone | "missing" =
    model.interactionRateText === "-" ? "missing" : model.interactionTone;
  const retAchText = model.retentionAchievement !== null
    ? `${Math.round(model.retentionAchievement)}%`
    : (model.missingRetention ? "未录" : "-");
  const retValueTone: EvaluationTone | "missing" =
    model.retentionAchievement === null ? "missing" : model.retentionTone;

  // 右栏：五项留存精密微条
  const rawDetails = retentionSubMetricDetails(model.quality.retentionMetrics, model.rules);
  const orderedKeys: Array<RetentionSubMetricDetail["key"]> = [
    "bounceRate2s",
    "completionRate5s",
    "avgPlayDuration",
    "avgPlayRatio",
    "completionRate",
  ];
  const detailByKey = new Map(rawDetails.map((d) => [d.key, d])); // gate:transient-map 单张卡片五项留存映射，函数返回即释放
  const details: RetentionSubMetricDetail[] = orderedKeys.map((key) => detailByKey.get(key) ?? {
    key,
    label: shortRetentionName(key),
    actualText: "—",
    targetText: "",
    achievement: null,
    status: "missing",
  });

  const trackX = 244;
  const trackW = 58;
  const targetLineX = trackX + Math.round((100 / AXIS_MAX_PCT) * trackW);
  const rowStartY = 60;
  const rowGap = 22;

  const sparkRowsSvg = details.map((item, idx) => {
    const cy = rowStartY + idx * rowGap;
    const barY = cy - 2.5;
    const tone: EvaluationTone | "missing" =
      item.status === "missing"
        ? "missing"
        : (model.playCount !== null && model.playCount < model.rules.playFloors.good ? "normal" : item.status);
    const barW = item.achievement !== null
      ? Math.round(Math.max(0, Math.min(1, item.achievement / AXIS_MAX_PCT)) * trackW)
      : 0;
    const achLabel = item.achievement !== null ? `${item.achievement}%` : "未录";
    const actualLabel = item.actualText === "—" ? "-" : item.actualText;

    return [
      `<text x="198" y="${cy + 4}" font-size="12" fill="#78716C">${escapeXml(shortRetentionName(item.key))}</text>`,
      `<rect x="${trackX}" y="${barY}" width="${trackW}" height="5" rx="2.5" fill="#EBEBE9"/>`,
      barW > 0
        ? `<rect x="${trackX}" y="${barY}" width="${barW}" height="5" rx="2.5" fill="${barColorByTone(tone)}"/>`
        : "",
      `<text x="346" y="${cy + 4}" text-anchor="end" font-size="12" fill="#1F1E1D">${escapeXml(actualLabel)}</text>`,
      `<text x="384" y="${cy + 4}" text-anchor="end" font-size="12" fill="${textColorByTone(tone)}">${escapeXml(achLabel)}</text>`,
    ].join("");
  }).join("");

  const interFootnote = truncateToMaxPx(
    `赞 ${model.likesText} · 藏 ${model.favoritesText} · 转 ${model.sharesText} · 评 ${model.commentsText}`,
    12,
    318,
  );
  const rightActionLabel = model.hasJumpLink ? "复盘 ↗" : "DYData";
  const rightActionColor = model.hasJumpLink ? "#43718E" : "#A8A29E";

  return [
    `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`,
    `<style>text { font-family: ${fontStack}; font-weight: 400; font-variant-numeric: tabular-nums; }</style>`,
    `<rect width="${W}" height="${H}" fill="#FCFCFB"/>`,

    // Zone 1: 单行极简顶栏（评级方章 + 标题 + 胶囊）
    `<rect x="16" y="11" width="${stampW}" height="20" rx="4" fill="${gradeStyle.bg}"/>`,
    `<text x="${16 + stampW / 2}" y="25.5" text-anchor="middle" font-size="12" fill="${gradeStyle.text}">${escapeXml(gradeStyle.label)}</text>`,
    `<text x="${titleX}" y="26" font-size="14" fill="#141413">${escapeXml(displayTitle)}</text>`,
    ...rightPillParts,
    `<line x1="16" y1="42" x2="384" y2="42" stroke="#EBEBE9" stroke-width="1"/>`,

    // Zone 2 Left: 纯净双行 2×2 矩阵（上下半区严格对称，25px 标签数值基线距）
    `<text x="16" y="65" font-size="12" fill="#78716C">播放量</text>`,
    `<text x="16" y="90" font-size="18" fill="${playValueColor}">${escapeXml(model.playCountText)}</text>`,

    `<text x="108" y="65" font-size="12" fill="#78716C">净涨粉</text>`,
    `<text x="108" y="90" font-size="17" fill="#141413">${escapeXml(model.netFollowerText)}</text>`,

    `<line x1="16" y1="104" x2="172" y2="104" stroke="#F1F1F0" stroke-width="1"/>`,

    `<text x="16" y="127" font-size="12" fill="#78716C">互动率</text>`,
    `<text x="16" y="152" font-size="17" fill="${textColorByTone(interValueTone)}">${escapeXml(model.interactionRateText)}</text>`,

    `<text x="108" y="127" font-size="12" fill="#78716C">留存达成</text>`,
    `<text x="108" y="152" font-size="17" fill="${textColorByTone(retValueTone)}">${escapeXml(retAchText)}</text>`,

    // Vertical Hairline
    `<line x1="185" y1="52" x2="185" y2="156" stroke="#EBEBE9" stroke-width="1"/>`,

    // Zone 2 Right: 五项留存微条 + 100% 极细基准线
    sparkRowsSvg,
    `<line x1="${targetLineX}" y1="52" x2="${targetLineX}" y2="156" stroke="#A8A29E" stroke-width="1" stroke-dasharray="2 2"/>`,

    // Zone 3: 底部纯数值弱化互动明细
    `<line x1="16" y1="166" x2="384" y2="166" stroke="#EBEBE9" stroke-width="1"/>`,
    `<text x="16" y="183" font-size="12" fill="#A8A29E">${escapeXml(interFootnote)}</text>`,
    `<text x="384" y="183" text-anchor="end" font-size="12" fill="${rightActionColor}">${escapeXml(rightActionLabel)}</text>`,
    `</svg>`,
  ].join("");
}

export async function renderFeishuPaperCardPng(model: FeishuPaperCardModel): Promise<Buffer> {
  const svg = buildFeishuPaperCardSvg(model);
  return sharp(Buffer.from(svg, "utf8"), { density: 180 })
    .resize(1000)
    .png({ compressionLevel: 8 })
    .toBuffer();
}

function extractUploadedImageKey(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;
  const direct = (response as { image_key?: unknown }).image_key;
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const nested = (response as { data?: { image_key?: unknown } | null }).data?.image_key;
  if (typeof nested === "string" && nested.trim()) return nested.trim();
  return null;
}

export function hasFeishuAppCredentials(): boolean {
  return Boolean(process.env.FEISHU_APP_ID?.trim() && process.env.FEISHU_APP_SECRET?.trim());
}

export async function uploadFeishuCardImage(
  pngBuffer: Buffer,
  clientFactory: () => FeishuImageUploadClient = () => getFeishuClient() as unknown as FeishuImageUploadClient,
): Promise<string | null> {
  const client = clientFactory();
  const response = await client.im.image.create({
    data: {
      image_type: "message",
      image: pngBuffer,
    },
  });
  return extractUploadedImageKey(response);
}
