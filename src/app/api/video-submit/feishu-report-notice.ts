import type { BreakoutGrade } from "@/lib/breakout-rating";
import {
  DEFAULT_EVALUATION_STANDARDS,
  evaluationTone,
  type EvaluationStandards,
  type EvaluationTone,
} from "@/lib/evaluation-standards";
import { loadEvaluationSettings } from "@/lib/evaluation-standards-store";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendFeishuWebhook, type FeishuWebhookResult } from "@/lib/飞书webhook";
import {
  buildFeishuPaperCardSvg,
  hasFeishuAppCredentials,
  renderFeishuPaperCardPng,
  uploadFeishuCardImage,
  type FeishuPaperCardModel,
} from "./feishu-report-card-image";
import {
  loadCreatorRolesFromIds,
  loadRecentAccountPlayBaseline,
  type FeishuAccountBaseline,
  type FeishuCreatorRoles,
} from "./feishu-report-context";
import {
  buildFeishuPaperCardModel,
  buildFeishuPaperImageCard,
  buildTitleMarkdown,
  computeNetFollowerGain,
  escapeFeishuMarkdown,
  formatNetFollowerGain,
  formatRetentionAchievement,
  formatSubmissionMetric,
  formatSubmissionReportDate,
  formatSubmissionShanghaiTime,
  hasFiniteMetric,
  markdownBlock,
  type FeishuSubmissionNotice,
} from "./feishu-report-format";

export {
  buildFeishuPaperCardModel,
  buildFeishuPaperCardSvg,
  buildFeishuPaperImageCard,
  computeNetFollowerGain,
  formatNetFollowerGain,
  formatRetentionAchievement,
  formatSubmissionMetric,
  formatSubmissionReportDate,
  formatSubmissionShanghaiTime,
  type FeishuSubmissionNotice,
};

export type FeishuSubmissionNoticeDeps = {
  send?: typeof sendFeishuWebhook;
  loadStandards?: (teamId: string) => Promise<EvaluationStandards>;
  loadCreatorRoles?: (input: FeishuSubmissionNotice) => Promise<FeishuCreatorRoles | null>;
  loadAccountBaseline?: (input: FeishuSubmissionNotice) => Promise<FeishuAccountBaseline | null>;
  renderCardPng?: (model: FeishuPaperCardModel) => Promise<Buffer>;
  uploadImage?: (pngBuffer: Buffer) => Promise<string | null>;
  logError?: (...args: unknown[]) => void;
};

const GRADE_TAG_COLOR: Record<BreakoutGrade, "purple" | "carmine" | "neutral"> = {
  优: "purple",
  良: "carmine",
  普: "neutral",
};

export function shouldNotifyFirstDailyReport(existingReport: unknown | null | undefined) {
  return existingReport == null;
}

export function scheduleFirstDailyReportNotice(
  existingReport: unknown | null | undefined,
  input: FeishuSubmissionNotice,
  deps: FeishuSubmissionNoticeDeps = {},
): void {
  if (shouldNotifyFirstDailyReport(existingReport)) {
    void dispatchFeishuSubmissionNotice(input, deps);
  }
}

function buildHeaderTitleLine(
  videoTitle: string | null | undefined,
  videoUrl: string | null | undefined,
  grade: BreakoutGrade | null,
  topicTag: string | null | undefined,
): string {
  const parts: string[] = [];
  if (grade) {
    parts.push(`<text_tag color='${GRADE_TAG_COLOR[grade]}'>${grade}</text_tag>`);
  }
  parts.push(buildTitleMarkdown(videoTitle, videoUrl));
  const trimmedTopic = typeof topicTag === "string" ? topicTag.trim() : "";
  if (trimmedTopic) {
    parts.push(`<text_tag color='neutral'>${escapeFeishuMarkdown(trimmedTopic)}</text_tag>`);
  }
  return parts.join(" ");
}

function buildAuthorMetaLine(
  creditsText: string,
  accountName: string | null,
  publishedTimeText: string,
  missingRetention: boolean,
): string {
  const accountPart = accountName ? `·  @${escapeFeishuMarkdown(accountName)}  ` : "";
  const suffix = missingRetention ? "  ·  留存未录" : "";
  return `**${escapeFeishuMarkdown(creditsText)}**  <font color='grey'>${accountPart}·  发布 ${publishedTimeText}${suffix}</font>`;
}

function formatTonedValue(value: string, tone: EvaluationTone): string {
  if (value === "-" || tone === "normal") return `**${value}**`;
  const color = tone === "good" ? "red" : "green";
  return `<font color='${color}'>**${value}**</font>`;
}

function heroColumn(label: string, value: string, tone: EvaluationTone = "normal") {
  return {
    tag: "column" as const,
    width: "weighted" as const,
    weight: 1,
    vertical_align: "top" as const,
    vertical_spacing: "0px" as const,
    elements: [
      markdownBlock(`<font color='grey'>${label}</font>`, "notation"),
      markdownBlock(formatTonedValue(value, tone), "heading"),
    ],
  };
}

function metricColumn(label: string, value: string, tone: EvaluationTone = "normal") {
  return {
    tag: "column" as const,
    width: "weighted" as const,
    weight: 1,
    vertical_align: "top" as const,
    vertical_spacing: "0px" as const,
    elements: [
      markdownBlock(`<font color='grey'>${label}</font>\n${formatTonedValue(value, tone)}`, "notation"),
    ],
  };
}

function metricColumnSet(
  columns: Array<ReturnType<typeof heroColumn> | ReturnType<typeof metricColumn>>,
  backgroundStyle: "grey" | "default",
) {
  return {
    tag: "column_set" as const,
    flex_mode: "none" as const,
    background_style: backgroundStyle,
    horizontal_spacing: "small" as const,
    margin: "0px" as const,
    columns,
  };
}

/**
 * 原生 JSON 2.0 兜底卡片：当未配置飞书应用凭证或图片上传异常时自动回退使用，确保播报永不丢失。
 */
export function buildFeishuSubmissionCard(input: FeishuSubmissionNotice) {
  const standards = input.standards ?? DEFAULT_EVALUATION_STANDARDS;
  const metrics = input.metrics;
  const model = buildFeishuPaperCardModel(input);
  const retentionAchievementText = formatRetentionAchievement(model.retentionAchievement);
  const hasFourRetentionCols =
    hasFiniteMetric(metrics.bounce_rate_2s)
    || hasFiniteMetric(metrics.completion_rate_5s)
    || hasFiniteMetric(metrics.avg_play_duration)
    || hasFiniteMetric(metrics.completion_rate);
  const legacyMissingRetention = !hasFourRetentionCols && model.retentionAchievement === null;

  const elements: Array<
    | ReturnType<typeof markdownBlock>
    | ReturnType<typeof metricColumnSet>
    | { tag: "hr"; margin: "0px" }
  > = [
    markdownBlock(
      buildHeaderTitleLine(input.videoTitle, input.videoUrl, model.grade, input.topicTag),
      "normal",
    ),
    markdownBlock(
      buildAuthorMetaLine(model.creditsText, model.accountName, model.publishedTimeText, legacyMissingRetention),
      "notation",
    ),
    metricColumnSet(
      [
        heroColumn("播放量", model.playCountText),
        heroColumn("净涨粉", model.netFollowerText),
        heroColumn("互动率", model.interactionRateText, model.interactionTone),
        heroColumn("留存达成", retentionAchievementText, model.retentionTone),
      ],
      "grey",
    ),
    metricColumnSet(
      [
        metricColumn("点赞", model.likesText),
        metricColumn("评论", model.commentsText),
        metricColumn("分享", model.sharesText),
        metricColumn("收藏", model.favoritesText),
      ],
      "default",
    ),
  ];

  if (hasFourRetentionCols) {
    elements.push(
      { tag: "hr" as const, margin: "0px" as const },
      metricColumnSet(
        [
          metricColumn("2秒跳出", formatSubmissionMetric(metrics.bounce_rate_2s, "%"), evaluationTone("bounceRate2s", metrics.bounce_rate_2s, metrics.play_count, standards)),
          metricColumn("5秒完播", formatSubmissionMetric(metrics.completion_rate_5s, "%"), evaluationTone("completionRate5s", metrics.completion_rate_5s, metrics.play_count, standards)),
          metricColumn("均播时长", formatSubmissionMetric(metrics.avg_play_duration, "s"), evaluationTone("avgPlayDuration", metrics.avg_play_duration, metrics.play_count, standards)),
          metricColumn("整体完播", formatSubmissionMetric(metrics.completion_rate, "%"), evaluationTone("completionRate", metrics.completion_rate, metrics.play_count, standards)),
        ],
        "default",
      ),
    );
  }

  return {
    msg_type: "interactive" as const,
    card: {
      schema: "2.0" as const,
      config: {
        width_mode: "default" as const,
      },
      body: {
        direction: "vertical" as const,
        padding: "10px 12px 10px 12px" as const,
        vertical_spacing: "6px" as const,
        elements,
      },
    },
  };
}

async function resolveNoticeStandards(
  input: FeishuSubmissionNotice,
  deps: FeishuSubmissionNoticeDeps,
  safeLogError: (...args: unknown[]) => void,
): Promise<EvaluationStandards> {
  if (input.standards) return input.standards;
  if (!input.teamId) return DEFAULT_EVALUATION_STANDARDS;
  try {
    if (deps.loadStandards) {
      return await deps.loadStandards(input.teamId);
    }
    const { standards } = await loadEvaluationSettings(createAdminClient(), input.teamId);
    return standards;
  } catch {
    safeLogError("[video-submit] 飞书播报读取团队评价标准失败，已回退默认标准");
    return DEFAULT_EVALUATION_STANDARDS;
  }
}

async function resolveNoticeEnrichment(
  input: FeishuSubmissionNotice,
  deps: FeishuSubmissionNoticeDeps,
): Promise<{
  creatorRoles: FeishuCreatorRoles | null;
  accountBaseline: FeishuAccountBaseline | null;
}> {
  const resolveRoles = async (): Promise<FeishuCreatorRoles | null> => {
    if (input.creatorRoles !== undefined) return input.creatorRoles;
    try {
      if (deps.loadCreatorRoles) return await deps.loadCreatorRoles(input);
      if (!input.roleUserIds) return null;
      return await loadCreatorRolesFromIds(
        createAdminClient(),
        input.submitter,
        input.submitterUserId,
        input.roleUserIds,
      );
    } catch {
      return null;
    }
  };

  const resolveBaseline = async (): Promise<FeishuAccountBaseline | null> => {
    if (input.accountBaseline !== undefined) return input.accountBaseline;
    try {
      if (deps.loadAccountBaseline) return await deps.loadAccountBaseline(input);
      if (!input.accountId) return null;
      return await loadRecentAccountPlayBaseline(
        createAdminClient(),
        input.accountId,
        input.videoId,
        input.metrics.play_count,
      );
    } catch {
      return null;
    }
  };

  const [creatorRoles, accountBaseline] = await Promise.all([resolveRoles(), resolveBaseline()]);
  return { creatorRoles, accountBaseline };
}

export async function dispatchFeishuSubmissionNotice(
  input: FeishuSubmissionNotice,
  deps: FeishuSubmissionNoticeDeps = {},
): Promise<FeishuWebhookResult> {
  const logError = deps.logError ?? console.error;
  const safeLogError = (...args: unknown[]) => {
    try { logError(...args); } catch { /* logging must not escape the side-effect boundary */ }
  };
  try {
    if (!deps.send && !process.env.FEISHU_WEBHOOK_URL) {
      safeLogError("[video-submit] 作品日报飞书播报失败", {
        reason: "not_configured",
        status: undefined,
      });
      return { ok: false, reason: "not_configured" };
    }

    const needsEnrichment =
      input.creatorRoles !== undefined
      || input.accountBaseline !== undefined
      || Boolean(deps.loadCreatorRoles)
      || Boolean(deps.loadAccountBaseline)
      || Boolean(input.roleUserIds)
      || Boolean(input.accountId);

    const standards = await resolveNoticeStandards(input, deps, safeLogError);
    const enrichment = needsEnrichment
      ? await resolveNoticeEnrichment(input, deps)
      : { creatorRoles: null, accountBaseline: null };

    const enrichedInput: FeishuSubmissionNotice = {
      ...input,
      standards,
      creatorRoles: enrichment.creatorRoles,
      accountBaseline: enrichment.accountBaseline,
    };

    let payload: unknown = null;
    const canUploadImage = Boolean(deps.uploadImage) || (!deps.send && hasFeishuAppCredentials());
    if (canUploadImage) {
      try {
        const model = buildFeishuPaperCardModel(enrichedInput);
        const pngBuffer = await (deps.renderCardPng ?? renderFeishuPaperCardPng)(model);
        const imageKey = await (deps.uploadImage ?? uploadFeishuCardImage)(pngBuffer);
        if (imageKey) {
          payload = buildFeishuPaperImageCard(enrichedInput, imageKey);
        } else {
          safeLogError("[video-submit] 飞书图卡上传未返回 image_key，已回退原生卡片");
        }
      } catch {
        safeLogError("[video-submit] 飞书图卡渲染或上传失败，已回退原生卡片");
      }
    }

    if (!payload) {
      payload = buildFeishuSubmissionCard(enrichedInput);
    }

    const result = await (deps.send ?? sendFeishuWebhook)(payload);
    if (!result.ok) {
      safeLogError("[video-submit] 作品日报飞书播报失败", {
        reason: result.reason,
        status: result.status,
      });
    }
    return result;
  } catch {
    safeLogError("[video-submit] 作品日报飞书播报异常");
    return { ok: false, reason: "network" };
  }
}
