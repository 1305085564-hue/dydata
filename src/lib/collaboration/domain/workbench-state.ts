import type {
  WorkGroupKind,
  WorkGroupRosterMember,
  WorkGroupRow,
  WorkGroupSummaryRow,
  WorkGroupViews,
} from "@/lib/collaboration/types";
import type { LeaderGroupRoleLabel } from "@/lib/collaboration/leader-groups";
import { getShanghaiYearMonth } from "@/lib/business-time";

export type TabKey = "talents" | "operators" | "writers" | "editors";

/**
 * 混编组内按成员自身岗位标签决定个人档案卡与预取的视角：
 * 达人优先 → 文案 → 运营 → 剪辑；无岗位事实默认达人。
 */
export function resolveMemberRoleTab(
  roleLabels?: readonly LeaderGroupRoleLabel[] | null,
): TabKey {
  if (!roleLabels || roleLabels.length === 0) return "talents";
  if (roleLabels.includes("达人")) return "talents";
  if (roleLabels.includes("文案")) return "writers";
  if (roleLabels.includes("运营")) return "operators";
  if (roleLabels.includes("剪辑")) return "editors";
  return "talents";
}

/** 兼容旧引用：保留导出，组长混编组应改用 resolveMemberRoleTab(member.roleLabels)。 */
export const WORK_GROUP_ROLE_TAB: Record<WorkGroupKind, TabKey> = {
  writer: "writers",
  talent: "talents",
  operator: "operators",
  leader: "talents",
};

export function generateMonthOptions() {
  const options: Array<{ year: number; month: number; label: string; value: string }> = [];
  const startYear = 2026;
  const startMonth = 7; // Earliest allowed month 2026-07

  const now = getShanghaiYearMonth();
  let currentYear = now.year;
  let currentMonth = now.month;

  if (currentYear < 2026 || (currentYear === 2026 && currentMonth < 7)) {
    currentYear = 2026;
    currentMonth = 7;
  }

  let y = currentYear;
  let m = currentMonth;

  for (let i = 0; i < 12; i++) {
    if (y < startYear || (y === startYear && m < startMonth)) break;
    options.push({
      year: y,
      month: m,
      label: `${y} 年 ${m} 月`,
      value: `${y}-${m}`,
    });
    m--;
    if (m < 1) {
      m = 12;
      y--;
    }
  }

  return options;
}

/**
 * 拆分文案名单：
 * - activeWriters：已在 writerStaff 中（已认证或本月有产出）+ 候选里已认证但尚未入列的成员
 * - uncertifiedCandidates：未在 writerStaff 中且未认证的零产出候选成员（默认折叠在表底）
 * Toolbar 徽标计数与 WriterTab 默认主表行数同源，杜绝两边口径漂移。
 */
export function partitionWriterCandidates<
  TStaff extends { userId: string },
  TCandidate extends { userId: string; certified: boolean },
>(writerStaff: TStaff[], candidates: TCandidate[] = []) {
  const existingUserIds = new Set(writerStaff.map((w) => w.userId));
  const certifiedSupplemental: TCandidate[] = [];
  const uncertifiedCandidates: TCandidate[] = [];

  for (const candidate of candidates) {
    if (existingUserIds.has(candidate.userId)) continue;
    if (candidate.certified) {
      certifiedSupplemental.push(candidate);
    } else {
      uncertifiedCandidates.push(candidate);
    }
  }

  return {
    activeWriterCount: writerStaff.length + certifiedSupplemental.length,
    certifiedSupplemental,
    uncertifiedCandidates,
  };
}

/** 当前登录用户本人在表格中存在时，稳定置顶到第一行，其余行保持原有排序。 */
export function pinCurrentUserFirst<T extends { userId: string }>(
  rows: T[],
  currentUserId?: string | null,
): T[] {
  if (!currentUserId) return rows;
  const selfIndex = rows.findIndex((row) => row.userId === currentUserId);
  if (selfIndex <= 0) return rows;
  return [rows[selfIndex], ...rows.slice(0, selfIndex), ...rows.slice(selfIndex + 1)];
}

export const ROLE_ZERO_OUTPUT_RULE_TEXT: Record<TabKey, string> = {
  talents: "你本月暂无计入该岗位的作品（统计规则：按名下绑定账号在本月发布的作品统计）",
  operators: "你本月暂无计入该岗位的作品（统计规则：仅统计为他人孵化、负责账号的跨账号作品，自营账号归入达人）",
  writers: "你本月暂无计入该岗位的作品（统计规则：统计本人本月署名文案的作品；管理员认证后计入文案绩效）",
  editors: "你本月暂无计入该岗位的作品（统计规则：仅统计为他人账号协同剪辑的作品，自营账号剪辑不计入）",
};

/**
 * 页面标题＝这个月的事实结论（一页一问：这个月谁干得好？先给全团底数）。
 * 只写事实，不点名掉队；组员只看自己时写「我的」。
 */
export function buildCollaborationHeadline(input: {
  month: number;
  loadFailed?: boolean;
  overview: { total: number; goodExcellentRate: number | null; restrictToSelf?: boolean } | null;
}): string {
  const { month, loadFailed = false, overview } = input;
  if (loadFailed) return `${month}月 · 数据没加载出来`;
  if (!overview) return `${month}月`;
  const scope = overview.restrictToSelf ? "我的" : "全团";
  if (overview.total === 0) return `${month}月 · ${scope}还没有作品`;
  const rate =
    overview.goodExcellentRate != null ? `，良优率 ${Math.round(overview.goodExcellentRate * 100)}%` : "";
  return `${month}月 · ${scope} ${overview.total} 篇${rate}`;
}

/** 翻月：最早 2026 年 7 月，最晚本月；越界返回 null。 */
export function stepCollaborationMonth(
  year: number,
  month: number,
  delta: -1 | 1,
  now: { year: number; month: number } = getShanghaiYearMonth(),
): { year: number; month: number } | null {
  let y = year;
  let m = month + delta;
  if (m < 1) {
    m = 12;
    y--;
  } else if (m > 12) {
    m = 1;
    y++;
  }
  if (y < 2026 || (y === 2026 && m < 7)) return null;
  if (y > now.year || (y === now.year && m > now.month)) return null;
  return { year: y, month: m };
}

/**
 * 小队编制就地更新后的视图：名字、工种、人数跟本地编制走，统计仍用服务端结果。
 * 本地刚建、服务端还没有统计的小队给全零/— 的空绩效，并补一条空名单详情，否则点进去要等下次刷新。
 */
export function mergeLocalWorkGroupViews(
  workGroupViews: WorkGroupViews | undefined,
  rawGroups: WorkGroupRow[],
  roster: WorkGroupRosterMember[],
): WorkGroupViews | undefined {
  if (!workGroupViews) return undefined;
  if (rawGroups.length === 0 && roster.length === 0) return workGroupViews;
  const groups: WorkGroupSummaryRow[] = rawGroups.map((rg) => {
    const existing = workGroupViews.groups.find((g) => g.id === rg.id);
    const memberCount = roster.filter((m) => m.leaderId === rg.leaderId).length;
    if (existing) return { ...existing, name: rg.name, kind: rg.kind, memberCount };
    return {
      id: rg.id,
      leaderId: rg.leaderId,
      name: rg.name,
      kind: rg.kind,
      teamId: rg.teamId,
      memberCount,
      aggregate: {
        reportCount: 0,
        snapshotCount: 0,
        totalPlay: 0,
        avgPlay: 0,
        followerConversionRate: null,
        interactionRate: null,
        likeRate: null,
        commentRate: null,
        shareRate: null,
        favoriteRate: null,
      },
      contentQuality: null,
    };
  });

  const details = workGroupViews.details.map((detail) => {
    const groupSummary = groups.find((g) => g.id === detail.summary.id);
    return groupSummary ? { ...detail, summary: groupSummary } : detail;
  });
  const knownDetailIds = new Set(workGroupViews.details.map((detail) => detail.summary.id));
  for (const group of groups) {
    if (!knownDetailIds.has(group.id)) details.push({ summary: group, members: [] });
  }
  return { ready: workGroupViews.ready, groups, details, ungrouped: workGroupViews.ungrouped };
}
