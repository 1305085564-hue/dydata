import { SHANGHAI_TIME_ZONE } from "@/lib/business-time";
import { buildWorkContentQualityFromMetrics, contentQualityRules } from "@/lib/content-quality";
import {
  contentAchievementTone,
  DEFAULT_EVALUATION_STANDARDS,
  interactionRateTone,
  type EvaluationStandards,
} from "@/lib/evaluation-standards";
import { interactionRate } from "@/lib/video-metrics";
import type { FeishuPaperCardModel } from "./feishu-report-card-image";
import {
  buildContentReviewDeepLink,
  formatCreatorCredits,
  resolveSubmissionStatusBadges,
  type FeishuAccountBaseline,
  type FeishuCreatorRoles,
  type FeishuRoleUserIds,
} from "./feishu-report-context";
import type { VideoSubmitValidationMetrics } from "./validation";

export type FeishuSubmissionNotice = {
  submitter: string | null | undefined;
  submitterUserId?: string | null | undefined;
  roleUserIds?: FeishuRoleUserIds | null | undefined;
  creatorRoles?: FeishuCreatorRoles | null | undefined;
  teamId?: string | null | undefined;
  accountId?: string | null | undefined;
  accountName?: string | null | undefined;
  accountBaseline?: FeishuAccountBaseline | null | undefined;
  videoId?: string | null | undefined;
  siteOrigin?: string | null | undefined;
  reportDate?: string | null | undefined;
  videoTitle: string | null | undefined;
  videoUrl?: string | null | undefined;
  topicTag?: string | null | undefined;
  anomalyStatus?: string | null | undefined;
  punishType?: string | null | undefined;
  postReviewReason?: "manual_published_at" | "expired" | null | undefined;
  publishedAt: string | null | undefined;
  submittedAt: string;
  standards?: EvaluationStandards;
  metrics: Pick<VideoSubmitValidationMetrics,
    | "play_count"
    | "likes"
    | "comments"
    | "shares"
    | "favorites"
    | "follower_gain"
    | "follower_loss"
    | "avg_play_duration"
    | "avg_play_ratio"
    | "bounce_rate_2s"
    | "completion_rate_5s"
    | "completion_rate"
  >;
};

export function escapeFeishuMarkdown(value: string) {
  return value.replace(/[\\`*_{}\[\]()#+.!|<>~-]/g, "\\$&");
}

export function rawTrimmedText(value: string | null | undefined): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text || "-";
}

export function displayEscapedText(value: string | null | undefined) {
  const text = rawTrimmedText(value);
  return text === "-" ? "-" : escapeFeishuMarkdown(text);
}

export function formatSubmissionMetric(value: number | null | undefined, suffix = "") {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value)}${suffix}`;
}

export function formatNetFollowerGain(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  const formatted = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);
  return value > 0 ? `+${formatted}` : formatted;
}

export function formatRetentionAchievement(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${Math.round(value)}%`;
}

export function formatPlaySharePercent(
  count: number | null | undefined,
  playCount: number | null | undefined,
): string {
  if (
    typeof count !== "number"
    || !Number.isFinite(count)
    || typeof playCount !== "number"
    || !Number.isFinite(playCount)
    || playCount <= 0
  ) {
    return "-";
  }
  return `${((Math.max(0, count) / playCount) * 100).toFixed(2)}%`;
}

export function computeNetFollowerGain(
  metrics: Pick<FeishuSubmissionNotice["metrics"], "follower_gain" | "follower_loss">,
): number | null {
  if (typeof metrics.follower_gain !== "number" || !Number.isFinite(metrics.follower_gain)) return null;
  const loss = typeof metrics.follower_loss === "number" && Number.isFinite(metrics.follower_loss)
    ? metrics.follower_loss
    : 0;
  return metrics.follower_gain - loss;
}

export function formatSubmissionReportDate(
  reportDate: string | null | undefined,
  publishedAt: string | null | undefined,
): string {
  const dateOnlyMatch = typeof reportDate === "string" ? /^\d{4}-(\d{2})-(\d{2})$/.exec(reportDate.trim()) : null;
  if (dateOnlyMatch) return `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}`;
  if (!publishedAt) return "-";
  const date = new Date(publishedAt);
  if (!Number.isFinite(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SHANGHAI_TIME_ZONE,
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const month = parts.find((item) => item.type === "month")?.value;
  const day = parts.find((item) => item.type === "day")?.value;
  return month && day ? `${month}-${day}` : "-";
}

export function formatSubmissionShanghaiTime(value: string | null | undefined) {
  if (!value) return "未识别";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "未识别";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SHANGHAI_TIME_ZONE,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "-";
  return `${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

export function normalizeHttpUrl(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString().replace(/\(/g, "%28").replace(/\)/g, "%29");
  } catch {
    return null;
  }
}

export function buildTitleMarkdown(
  videoTitle: string | null | undefined,
  videoUrl: string | null | undefined,
): string {
  const escapedTitle = displayEscapedText(videoTitle);
  if (escapedTitle === "-") return "**-**";
  const safeUrl = normalizeHttpUrl(videoUrl);
  return safeUrl ? `[**《${escapedTitle}》**](${safeUrl})` : `**《${escapedTitle}》**`;
}

export function hasFiniteMetric(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function markdownBlock(
  content: string,
  textSize: "heading" | "normal" | "notation" = "normal",
) {
  return {
    tag: "markdown" as const,
    text_size: textSize,
    margin: "0px" as const,
    content,
  };
}

export function resolveFeishuCardJumpUrl(input: Pick<FeishuSubmissionNotice, "videoId" | "siteOrigin" | "videoUrl">): string | null {
  return buildContentReviewDeepLink(input.videoId, input.siteOrigin) ?? normalizeHttpUrl(input.videoUrl);
}

export function buildFeishuPaperCardModel(input: FeishuSubmissionNotice): FeishuPaperCardModel {
  const standards = input.standards ?? DEFAULT_EVALUATION_STANDARDS;
  const rules = contentQualityRules(standards);
  const metrics = input.metrics;
  const netFollowerGain = computeNetFollowerGain(metrics);
  const rawInteractionRate = interactionRate(metrics);
  const interactionRateText = formatSubmissionMetric(
    rawInteractionRate === null ? null : rawInteractionRate * 100,
    "%",
  );
  const quality = buildWorkContentQualityFromMetrics(
    {
      videoId: "feishu-notice",
      snapshot: {
        playCount: metrics.play_count ?? null,
        likes: metrics.likes ?? null,
        comments: metrics.comments ?? null,
        shares: metrics.shares ?? null,
        favorites: metrics.favorites ?? null,
        avgPlayDuration: metrics.avg_play_duration ?? null,
        avgPlayRatio: typeof metrics.avg_play_ratio === "number" && Number.isFinite(metrics.avg_play_ratio)
          ? metrics.avg_play_ratio / 100
          : null,
        bounceRate2s: metrics.bounce_rate_2s ?? null,
        completionRate5s: metrics.completion_rate_5s ?? null,
        completionRate: metrics.completion_rate ?? null,
      },
    },
    {
      state: "ready",
      tags: new Map([["feishu-notice", input.topicTag ?? null]]), // gate:transient-map 单条卡片构造期临时单元素 Map，函数返回即释放
    },
    standards,
  );
  const hasRetentionDetails =
    hasFiniteMetric(metrics.bounce_rate_2s)
    || hasFiniteMetric(metrics.completion_rate_5s)
    || hasFiniteMetric(metrics.avg_play_duration)
    || hasFiniteMetric(metrics.avg_play_ratio)
    || hasFiniteMetric(metrics.completion_rate);
  const missingRetention = !hasRetentionDetails && quality.contentAchievement === null;
  const trimmedTopic = typeof input.topicTag === "string" && input.topicTag.trim() ? input.topicTag.trim() : null;
  const trimmedAccount = typeof input.accountName === "string" && input.accountName.trim() ? input.accountName.trim() : null;
  const hasJumpLink = resolveFeishuCardJumpUrl(input) !== null;

  return {
    title: rawTrimmedText(input.videoTitle),
    grade: quality.overallGrade,
    topicTag: trimmedTopic,
    accountName: trimmedAccount,
    creditsText: formatCreatorCredits(input.submitter, input.creatorRoles),
    publishedTimeText: formatSubmissionShanghaiTime(input.publishedAt),
    statusBadges: resolveSubmissionStatusBadges({
      anomalyStatus: input.anomalyStatus,
      punishType: input.punishType,
      postReviewReason: input.postReviewReason,
    }),
    hasJumpLink,
    playCount: hasFiniteMetric(metrics.play_count) ? metrics.play_count : null,
    playCountText: formatSubmissionMetric(metrics.play_count),
    netFollowerText: formatNetFollowerGain(netFollowerGain),
    followerRateText: formatPlaySharePercent(netFollowerGain, metrics.play_count),
    accountBaseline: input.accountBaseline ?? null,
    interactionRateText,
    interactionTargetText: formatSubmissionMetric(standards.targets.interactionRate, "%"),
    interactionAchievement: quality.interactionAchievement,
    interactionTone: interactionRateTone(rawInteractionRate, metrics.play_count, standards),
    retentionAchievement: quality.contentAchievement,
    retentionTone: contentAchievementTone(quality.contentAchievement, metrics.play_count, standards.minPlayCount),
    missingRetention,
    likesText: formatSubmissionMetric(metrics.likes),
    likeRateText: formatPlaySharePercent(metrics.likes, metrics.play_count),
    commentsText: formatSubmissionMetric(metrics.comments),
    commentRateText: formatPlaySharePercent(metrics.comments, metrics.play_count),
    sharesText: formatSubmissionMetric(metrics.shares),
    shareRateText: formatPlaySharePercent(metrics.shares, metrics.play_count),
    favoritesText: formatSubmissionMetric(metrics.favorites),
    favoriteRateText: formatPlaySharePercent(metrics.favorites, metrics.play_count),
    quality,
    rules,
  };
}

/**
 * 方案 B 无黑边整幅通栏图卡：
 * - padding 置 0px + scale_type 置 fit_horizontal，让暖白纸面直接撑满卡片四边，消除外圈黑相框；
 * - 配置全局 card_link（优先直跳站内复盘抽屉，其次原视频）并关闭图片放大预览，点击整卡直达复盘台，砍掉底下重复标题的黑底尾栏。
 */
export function buildFeishuPaperImageCard(input: FeishuSubmissionNotice, imageKey: string) {
  const model = buildFeishuPaperCardModel(input);
  const jumpUrl = resolveFeishuCardJumpUrl(input);
  const altText = `${model.grade ? `[综合${model.grade}] ` : ""}${model.title === "-" ? "作品日报" : `《${model.title}》`} 播放 ${model.playCountText}`;

  return {
    msg_type: "interactive" as const,
    card: {
      schema: "2.0" as const,
      config: {
        width_mode: "compact" as const,
      },
      ...(jumpUrl ? { card_link: { url: jumpUrl } } : {}),
      body: {
        direction: "vertical" as const,
        padding: "0px" as const,
        vertical_spacing: "0px" as const,
        elements: [
          {
            tag: "img" as const,
            img_key: imageKey,
            scale_type: "fit_horizontal" as const,
            margin: "0px" as const,
            preview: !jumpUrl,
            alt: {
              tag: "plain_text" as const,
              content: altText,
            },
          },
        ],
      },
    },
  };
}
