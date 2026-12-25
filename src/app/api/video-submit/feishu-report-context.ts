import { createAdminClient } from "@/lib/supabase/admin";

export type FeishuRoleUserIds = {
  scriptAuthorUserId?: string | null;
  videoEditorUserId?: string | null;
  operatorUserId?: string | null;
};

export type FeishuCreatorRoles = {
  scriptAuthor?: string | null;
  videoEditor?: string | null;
  operator?: string | null;
};

export type FeishuAccountBaseline = {
  sampleCount: number;
  avgPlayCount: number;
  multiple: number | null;
};

export type FeishuNoticeStatusBadge = {
  label: string;
  tone: "danger" | "amber";
};

type AdminClientLike = ReturnType<typeof createAdminClient>;

function cleanName(value: string | null | undefined): string | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : null;
}

/**
 * 创作分工署名合成规则：
 * - 文案与剪辑同一人（或未拆分）时合并展示，不重复写两次同一个名字；
 * - 文案与剪辑不同人时拆成「文案 X · 剪辑 Y」；
 * - 运营与文案/剪辑均不同时，末尾补充「运营 Z」。
 */
export function formatCreatorCredits(
  submitter: string | null | undefined,
  roles?: FeishuCreatorRoles | null,
): string {
  const fallback = cleanName(submitter) ?? "-";
  if (!roles) return fallback;

  const script = cleanName(roles.scriptAuthor) ?? fallback;
  const editor = cleanName(roles.videoEditor) ?? script;
  const operator = cleanName(roles.operator);

  const parts: string[] = [];
  if (script === editor) {
    parts.push(script);
  } else {
    parts.push(`文案 ${script}`, `剪辑 ${editor}`);
  }

  if (operator && operator !== script && operator !== editor) {
    parts.push(`运营 ${operator}`);
  }

  return parts.join(" · ");
}

export function resolveSubmissionStatusBadges(input: {
  anomalyStatus?: string | null;
  punishType?: string | null;
  postReviewReason?: "manual_published_at" | "expired" | null;
}): FeishuNoticeStatusBadge[] {
  const badges: FeishuNoticeStatusBadge[] = [];
  if (input.punishType === "throttled") {
    badges.push({ label: "限流", tone: "danger" });
  } else if (input.punishType === "deleted") {
    badges.push({ label: "删稿", tone: "danger" });
  } else if (input.anomalyStatus === "abnormal") {
    badges.push({ label: "异常上报", tone: "danger" });
  }

  if (input.postReviewReason === "expired") {
    badges.push({ label: "超时待核查", tone: "amber" });
  } else if (input.postReviewReason === "manual_published_at") {
    badges.push({ label: "手填时间待核查", tone: "amber" });
  }

  return badges;
}

export function buildContentReviewDeepLink(
  videoId: string | null | undefined,
  siteOrigin: string | null | undefined,
): string | null {
  const id = typeof videoId === "string" ? videoId.trim() : "";
  const rawOrigin = typeof siteOrigin === "string" ? siteOrigin.trim() : "";
  if (!id || !rawOrigin) return null;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const url = new URL("/admin/content", parsed.origin);
    url.searchParams.set("videoId", id);
    return url.toString().replace(/\(/g, "%28").replace(/\)/g, "%29");
  } catch {
    return null;
  }
}

export function formatCompactChineseCount(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  if (Math.abs(value) >= 10000) {
    const wan = value / 10000;
    return `${wan >= 10 ? wan.toFixed(1) : wan.toFixed(2).replace(/\.?0+$/, "")}万`;
  }
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }).format(Math.round(value));
}

export async function loadCreatorRolesFromIds(
  admin: AdminClientLike,
  submitter: string | null | undefined,
  submitterUserId: string | null | undefined,
  roleUserIds?: FeishuRoleUserIds | null,
): Promise<FeishuCreatorRoles | null> {
  if (!roleUserIds) return null;
  const submitterName = cleanName(submitter);
  const candidateIds = [
    roleUserIds.scriptAuthorUserId,
    roleUserIds.videoEditorUserId,
    roleUserIds.operatorUserId,
  ].filter((id): id is string => typeof id === "string" && id.trim().length > 0);

  if (candidateIds.length === 0) return null;

  const externalIds = Array.from(
    new Set(candidateIds.filter((id) => !submitterUserId || id !== submitterUserId)),
  );

  const nameById = new Map<string, string>(); // gate:transient-map 单次播报构造期人员姓名映射，返回即释放
  if (submitterUserId && submitterName) {
    nameById.set(submitterUserId, submitterName);
  }

  if (externalIds.length > 0) {
    const { data, error } = await admin
      .from("profiles")
      .select("id, name")
      .in("id", externalIds);
    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{ id?: string | null; name?: string | null }>) {
        const clean = cleanName(row.name);
        if (row.id && clean) nameById.set(row.id, clean);
      }
    }
  }

  const pick = (id: string | null | undefined) => (id ? nameById.get(id) ?? submitterName : submitterName);
  return {
    scriptAuthor: pick(roleUserIds.scriptAuthorUserId),
    videoEditor: pick(roleUserIds.videoEditorUserId),
    operator: pick(roleUserIds.operatorUserId),
  };
}

/**
 * 查询同账号近 10 篇有效作品（排除当前刚入库的这一篇）的播放量均值与倍数。
 * 样本不足 2 篇时返回 null，避免新号首篇或孤立样本产生误导对比。
 */
export async function loadRecentAccountPlayBaseline(
  admin: AdminClientLike,
  accountId: string | null | undefined,
  currentVideoId: string | null | undefined,
  currentPlayCount: number | null | undefined,
): Promise<FeishuAccountBaseline | null> {
  const accId = typeof accountId === "string" ? accountId.trim() : "";
  if (!accId) return null;

  const { data, error } = await admin
    .from("daily_reports")
    .select("video_id, play_count")
    .eq("account_id", accId)
    .eq("is_void", false)
    .gt("play_count", 0)
    .order("report_date", { ascending: false })
    .limit(12);

  if (error || !Array.isArray(data)) return null;

  const excludedId = typeof currentVideoId === "string" ? currentVideoId.trim() : "";
  const plays = (data as Array<{ video_id?: string | null; play_count?: number | null }>)
    .filter((row) => !excludedId || row.video_id !== excludedId)
    .map((row) => row.play_count)
    .filter((val): val is number => typeof val === "number" && Number.isFinite(val) && val > 0)
    .slice(0, 10);

  if (plays.length < 2) return null;

  const avgPlayCount = Math.round(plays.reduce((sum, val) => sum + val, 0) / plays.length);
  if (avgPlayCount <= 0) return null;

  const multiple =
    typeof currentPlayCount === "number" && Number.isFinite(currentPlayCount) && currentPlayCount >= 0
      ? currentPlayCount / avgPlayCount
      : null;

  return {
    sampleCount: plays.length,
    avgPlayCount,
    multiple,
  };
}
