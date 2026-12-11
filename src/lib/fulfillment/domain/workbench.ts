import type {
  FulfillmentDayRecord,
  FulfillmentMemberSummary,
  FulfillmentStatus,
} from "@/types/fulfillment";
import {
  countsTowardFulfillmentRequirement,
  isFulfilledFulfillmentStatus,
  isWaivedFulfillmentStatus,
} from "@/lib/fulfillment-status";
import { formatShanghaiDateOnly } from "@/lib/business-time";

export function formatTodayDateOnly() {
  return formatShanghaiDateOnly();
}

export function toPercent(numerator: number, denominator: number) {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

/** 发布管理按团队收窄；看的始终是整月（2026-11-19 去掉「今天/最近7天/自定义」时间预设）。 */
export function filterMembers(
  members: FulfillmentMemberSummary[],
  teamName: string | null,
): FulfillmentMemberSummary[] {
  if (!teamName) return members;
  return members.filter((m) => m.teamName === teamName);
}

export function sortExceptions(
  members: FulfillmentMemberSummary[],
  today: string,
): FulfillmentMemberSummary[] {
  return [...members].sort((a, b) => {
    // 1. 连续未发天数 desc
    if (b.consecutiveMissing !== a.consecutiveMissing) {
      return b.consecutiveMissing - a.consecutiveMissing;
    }
    // 2. 今日未处理优先
    const aUnconfirmed = a.days[today]?.status === "unconfirmed" ? 1 : 0;
    const bUnconfirmed = b.days[today]?.status === "unconfirmed" ? 1 : 0;
    if (bUnconfirmed !== aUnconfirmed) {
      return bUnconfirmed - aUnconfirmed;
    }
    // 3. 发布率 asc
    return a.fulfillmentRate - b.fulfillmentRate;
  });
}

export function formatDisplayDate(date: string, today: string) {
  if (date === today) return "今日";
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  return `${m}月${d}日`;
}

function recomputeMemberSummary(
  member: FulfillmentMemberSummary,
  nextDays: Record<string, FulfillmentDayRecord>,
): FulfillmentMemberSummary {
  let publishedDays = 0;
  let leaveDays = 0;
  let waivedDays = 0;
  let absentDays = 0;
  let unconfirmedDays = 0;
  let publishedCount = 0;
  let requiredCount = 0;

  Object.values(nextDays).forEach((d) => {
    publishedCount += d.publishedCount;
    if (isFulfilledFulfillmentStatus(d.status)) publishedDays++;
    else if (d.status === "leave") leaveDays++;
    else if (isWaivedFulfillmentStatus(d.status)) waivedDays++;
    else if (d.status === "absent") absentDays++;
    else if (d.status === "unconfirmed") unconfirmedDays++;
    if (countsTowardFulfillmentRequirement(d.status)) {
      requiredCount++;
    }
  });

  return {
    ...member,
    // 连续未发来自服务端考勤记录，单格乐观修改期间保留已确认的值。
    publishedDays,
    leaveDays,
    waivedDays,
    absentDays,
    unconfirmedDays,
    publishedCount,
    requiredCount,
    remainingCount: Math.max(0, requiredCount - publishedCount),
    fulfillmentRate:
      requiredCount > 0
        ? Math.round((publishedCount / requiredCount) * 100)
        : 0,
    days: nextDays,
  };
}

/** 撤掉人工标记后的系统默认判定状态：当天已有作品则为已发，否则回退待确认（后台静默刷新再对齐豁免授权）。 */
export function resolveClearedOverrideStatus(
  record?: Pick<FulfillmentDayRecord, "publishedCount"> | null,
): FulfillmentStatus {
  return (record?.publishedCount ?? 0) > 0 ? "published" : "unconfirmed";
}

export function updateMemberDayOptimistically(
  members: FulfillmentMemberSummary[],
  userId: string,
  date: string,
  status: FulfillmentStatus,
  reason = "",
  markedByName = "您",
): FulfillmentMemberSummary[] {
  return members.map((m) => {
    if (m.userId !== userId) return m;
    const originalRecord = m.days[date];
    const newRecord: FulfillmentDayRecord = {
      ...originalRecord,
      userId,
      userName: m.userName,
      teamId: m.teamId,
      teamName: m.teamName,
      date,
      status,
      reason,
      markedAt: originalRecord?.markedAt ?? "",
      markedByName,
      publishedCount: originalRecord?.publishedCount || 0,
      consecutiveMissing: originalRecord?.consecutiveMissing ?? 0,
    };
    const nextDays = { ...m.days, [date]: newRecord };
    return recomputeMemberSummary(m, nextDays);
  });
}

/** 单格精准回滚：仅还原目标 (userId, date) 的原记录并重算该成员统计，不覆盖其他格子的并发操作。 */
export function restoreMemberDayRecord(
  members: FulfillmentMemberSummary[],
  userId: string,
  date: string,
  previousRecord: FulfillmentDayRecord | undefined,
): FulfillmentMemberSummary[] {
  return members.map((m) => {
    if (m.userId !== userId) return m;
    const nextDays = { ...m.days };
    if (previousRecord) {
      nextDays[date] = previousRecord;
    } else {
      delete nextDays[date];
    }
    return recomputeMemberSummary(m, nextDays);
  });
}

export function calcStats(members: FulfillmentMemberSummary[], today: string) {
  const totalMembers = members.length;
  const publishedToday = members.filter((m) => {
    const s = m.days[today]?.status;
    return isFulfilledFulfillmentStatus(s);
  }).length;
  const pendingToday = members.filter(
    (m) => m.days[today]?.status === "unconfirmed",
  ).length;
  const leaveToday = members.filter(
    (m) => m.days[today]?.status === "leave",
  ).length;
  const waivedToday = members.filter((m) => {
    const s = m.days[today]?.status;
    return isWaivedFulfillmentStatus(s);
  }).length;
  const absentToday = members.filter(
    (m) => m.days[today]?.status === "absent",
  ).length;
  const consecutiveMissingMembers = members.filter(
    (m) => m.consecutiveMissing > 0,
  ).length;
  const publishedCount = members.reduce((sum, member) => sum + member.publishedCount, 0);
  const requiredCount = members.reduce((sum, member) => sum + member.requiredCount, 0);
  const periodFulfillmentRate = toPercent(publishedCount, requiredCount);
  const pendingRequestIds = new Set(
    members.flatMap((member) =>
      Object.values(member.days)
        .map((day) => day.pendingExemption?.id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  return {
    totalMembers,
    publishedToday,
    pendingToday,
    leaveToday,
    waivedToday,
    absentToday,
    periodFulfillmentRate,
    consecutiveMissingMembers,
    publishedCount,
    requiredCount,
    pendingExemptionRequests: pendingRequestIds.size,
  };
}
