import type { LeaderGroupDirectory, LeaderGroupRosterMember } from "@/lib/collaboration/leader-groups";
import type {
  CollaborationAccount,
  CollaborationProfile,
  CollaborationMonthDataset,
  CollaborationReport,
  VideoSnapshotMetrics,
} from "@/lib/collaboration/domain/types";

export const TEAM = "team-1";

export const profiles: CollaborationProfile[] = [
  { id: "lead-1", name: "雷洋", team_id: TEAM, membership_status: "active" },
  { id: "writer-1", name: "文案甲", team_id: TEAM, work_leader_id: "lead-1", membership_status: "active" },
  { id: "talent-1", name: "达人甲", team_id: TEAM, work_leader_id: "lead-1", membership_status: "active" },
  { id: "archived-leader", name: "离职组长", team_id: TEAM, membership_status: "archived" },
  { id: "child-of-archived", name: "待重新分组", team_id: TEAM, work_leader_id: "archived-leader", membership_status: "active" },
  { id: "unassigned", name: "未分组", team_id: TEAM, membership_status: "active" },
];

export const accounts: CollaborationAccount[] = [
  { id: "account-lead", name: "组长账号", profile_id: "lead-1" },
  { id: "account-talent", name: "达人账号", profile_id: "talent-1" },
  { id: "account-free", name: "悬空账号", profile_id: null },
];

export const roster: LeaderGroupRosterMember[] = [
  { id: "lead-1", name: "雷洋", teamId: TEAM, leaderId: "lead-1", isLeader: true, roleLabels: [] },
  { id: "writer-1", name: "文案甲", teamId: TEAM, leaderId: "lead-1", isLeader: false, roleLabels: [] },
  { id: "talent-1", name: "达人甲", teamId: TEAM, leaderId: "lead-1", isLeader: false, roleLabels: [] },
];

export const directory: LeaderGroupDirectory = {
  ready: true,
  groups: [{ id: "lead-1", leaderId: "lead-1", teamId: TEAM, name: "雷洋组", kind: "leader", createdAt: null, createdBy: null }],
  roster,
  ungrouped: [
    { id: "child-of-archived", name: "待重新分组", teamId: TEAM, leaderId: "archived-leader", roleLabels: [] },
    { id: "unassigned", name: "未分组", teamId: TEAM, leaderId: null, roleLabels: [] },
  ],
};

export function report(overrides: Partial<CollaborationReport> = {}): CollaborationReport {
  return {
    id: overrides.id ?? "report-1",
    user_id: overrides.user_id ?? "talent-1",
    report_date: overrides.report_date ?? "2026-09-02",
    account_id: overrides.account_id ?? "account-talent",
    video_id: overrides.video_id ?? "video-1",
    title: overrides.title ?? "作品",
    play_count: overrides.play_count ?? 100,
    follower_convert: overrides.follower_convert ?? 0,
    data_source: overrides.data_source ?? null,
    script_author_user_id: overrides.script_author_user_id ?? null,
    video_editor_user_id: overrides.video_editor_user_id ?? null,
    operator_user_id: overrides.operator_user_id ?? null,
  };
}

export const currentRows: CollaborationReport[] = [
  report({ id: "lead-work", account_id: "account-lead", video_id: "video-lead" }),
  report({ id: "shared", video_id: "video-shared", script_author_user_id: "writer-1" }),
  report({ id: "talent-only", video_id: "video-talent", script_author_user_id: null }),
  report({ id: "writer-only", account_id: "account-free", video_id: "video-writer", script_author_user_id: "writer-1" }),
  report({ id: "operator-only", account_id: "account-free", video_id: "video-operator", operator_user_id: "unassigned" }),
];

export const snapshots = new Map<string, VideoSnapshotMetrics>([
  { videoId: "video-lead", playCount: 2000, likes: 20, comments: 10, shares: 5, favorites: 5, followerGain: 20 },
  { videoId: "video-shared", playCount: 10000, likes: 100, comments: 50, shares: 25, favorites: 25, followerGain: 100 },
  { videoId: "video-talent", playCount: 5000, likes: 50, comments: 25, shares: 10, favorites: 15, followerGain: 50 },
].map((row) => [row.videoId, row]));

export const dataset: CollaborationMonthDataset = {
  currentRows,
  profiles,
  accounts,
  visibleUserIds: profiles.map((profile) => profile.id),
  workGroups: directory,
  videoSnapshots: snapshots,
};
