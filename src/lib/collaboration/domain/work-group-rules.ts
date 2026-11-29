import type { ContentQualitySummary } from "@/lib/collaboration/content-quality-contract";
import type { EvaluationStandards } from "@/lib/evaluation-standards";
import type { LeaderGroupRoleLabel } from "@/lib/collaboration/leader-groups";
import type {
  CollaborationMonthDataset,
  CollaborationReport,
  WorkGroupAggregate,
  WorkGroupDetailView,
  WorkGroupMemberRow,
  WorkGroupSummaryRow,
  WorkGroupViews,
  VideoSnapshotMetrics,
} from "./types";
import { accountMap, buildPerformanceMetrics, fromStatsStart } from "./report-rules";
import { buildContentQualitySummary } from "./quality-rules";

const ROLE_ORDER: LeaderGroupRoleLabel[] = ["达人", "文案", "运营", "剪辑"];

function uniqueReports(rows: CollaborationReport[]) {
  const byId = new Map<string, CollaborationReport>(); // gate:transient-map 本次分组计算索引，返回即释放
  for (const row of rows) byId.set(row.id, row);
  return Array.from(byId.values());
}

function roleLabelMap(dataset: CollaborationMonthDataset, rows: CollaborationReport[]) {
  const labels = new Map<string, Set<LeaderGroupRoleLabel>>(); // gate:transient-map 本次分组计算索引，返回即释放
  const accounts = accountMap(dataset.accounts);
  const add = (userId: string | null, label: LeaderGroupRoleLabel) => {
    if (!userId) return;
    const bucket = labels.get(userId) ?? new Set<LeaderGroupRoleLabel>();
    bucket.add(label);
    labels.set(userId, bucket);
  };
  for (const member of [...(dataset.workGroups?.roster ?? []), ...(dataset.workGroups?.ungrouped ?? [])]) {
    for (const label of member.roleLabels ?? []) add(member.id, label);
  }
  // 账号归属是达人岗位的既有事实来源，即使本月暂无作品也要保留岗位标签。
  for (const account of dataset.accounts) add(account.profile_id, "达人");
  for (const row of rows) {
    add(row.script_author_user_id, "文案");
    add(row.video_editor_user_id, "剪辑");
    const owner = accounts.get(row.account_id)?.profile_id ?? null;
    add(owner, "达人");
    if (row.operator_user_id && owner !== row.operator_user_id) add(row.operator_user_id, "运营");
  }
  for (const certification of dataset.writerCertifications ?? []) {
    if (certification.certified) add(certification.userId, "文案");
  }
  return labels;
}

function labelsFor(labels: Map<string, Set<LeaderGroupRoleLabel>>, userId: string) {
  const values = labels.get(userId);
  return ROLE_ORDER.filter((label) => values?.has(label));
}

function memberRowsByUser(dataset: CollaborationMonthDataset, rows: CollaborationReport[]) {
  const accounts = accountMap(dataset.accounts);
  const rowsByUser = new Map<string, CollaborationReport[]>(); // gate:transient-map 本次分组计算索引，返回即释放
  const add = (userId: string | null, row: CollaborationReport) => {
    if (!userId) return;
    const bucket = rowsByUser.get(userId) ?? [];
    bucket.push(row);
    rowsByUser.set(userId, bucket);
  };
  for (const row of rows) {
    add(row.script_author_user_id, row);
    add(accounts.get(row.account_id)?.profile_id ?? null, row);
  }
  return rowsByUser;
}

export function buildWorkGroupViews(
  dataset: CollaborationMonthDataset,
  evaluationStandards?: EvaluationStandards,
): WorkGroupViews {
  const directory = dataset.workGroups;
  if (!directory) return { ready: true, groups: [], details: [], ungrouped: [] };
  if (!directory.ready) return { ready: false, groups: [], details: [], ungrouped: [] };

  const scope = dataset.visibleUserIds ? new Set(dataset.visibleUserIds) : null;
  const rows = fromStatsStart(dataset.currentRows);
  const snapshots = dataset.videoSnapshots ?? new Map<string, VideoSnapshotMetrics>(); // gate:transient-map 本次分组计算索引，返回即释放
  const rowsByUser = memberRowsByUser(dataset, rows);
  const labels = roleLabelMap(dataset, rows);
  const groups: WorkGroupSummaryRow[] = [];
  const details: WorkGroupDetailView[] = [];

  for (const group of directory.groups) {
    const roster = directory.roster.filter((member) =>
      member.leaderId === group.leaderId && (!scope || scope.has(member.id)),
    );
    const members: WorkGroupMemberRow[] = roster.map((member) => ({
      userId: member.id,
      name: member.name?.trim() || "未命名成员",
      roleLabels: labelsFor(labels, member.id),
      isLeader: member.isLeader,
      ...buildPerformanceMetrics(uniqueReports(rowsByUser.get(member.id) ?? []), snapshots),
      contentQuality: dataset.videoTopicTags
        ? buildContentQualitySummary(uniqueReports(rowsByUser.get(member.id) ?? []), snapshots, dataset.videoTopicTags, evaluationStandards)
        : null,
    }));
    members.sort((a, b) => Number(Boolean(b.isLeader)) - Number(Boolean(a.isLeader))
      || b.totalPlay - a.totalPlay
      || b.reportCount - a.reportCount
      || a.name.localeCompare(b.name, "zh-CN"));

    const groupRows = uniqueReports(members.flatMap((member) => rowsByUser.get(member.userId) ?? []));
    const aggregate: WorkGroupAggregate = buildPerformanceMetrics(groupRows, snapshots);
    const contentQuality: ContentQualitySummary | null = dataset.videoTopicTags
      ? buildContentQualitySummary(groupRows, snapshots, dataset.videoTopicTags, evaluationStandards)
      : null;
    const summary: WorkGroupSummaryRow = {
      id: group.id,
      leaderId: group.leaderId,
      name: group.name,
      kind: "leader",
      teamId: group.teamId,
      memberCount: members.length,
      aggregate,
      contentQuality,
    };
    groups.push(summary);
    details.push({ summary, members });
  }

  const ungrouped = (directory.ungrouped ?? [])
    .filter((member) => !scope || scope.has(member.id))
    .map((member) => ({
      userId: member.id,
      name: member.name?.trim() || "未命名成员",
      teamId: member.teamId,
      leaderId: member.leaderId ?? null,
      roleLabels: labelsFor(labels, member.id),
    }));
  return { ready: true, groups, details, ungrouped };
}
