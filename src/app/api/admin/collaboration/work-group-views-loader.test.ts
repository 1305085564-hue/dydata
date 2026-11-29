import assert from "node:assert/strict";
import test from "node:test";
import { buildWorkGroupViews } from "@/lib/collaboration/domain/work-group-rules";
import { loadCollaborationMonthDataset } from "@/lib/collaboration/data/dataset";
import { dataset, TEAM, profiles, accounts, currentRows, snapshots, directory } from "./work-group-views.fixtures";

function fakeSupabase() {
  const db: Record<string, unknown[]> = {
    daily_reports: currentRows.map((row) => ({ ...row, is_void: false })),
    accounts: [...accounts, { id: "empty-account", name: "暂无作品账号", profile_id: "child-of-archived" }],
    profiles: profiles.map((profile) => ({
      id: profile.id,
      name: profile.name,
      team_id: profile.team_id,
      membership_status: profile.membership_status ?? "active",
      work_leader_id: profile.work_leader_id ?? null,
      role: profile.role ?? "member",
      company_role: profile.company_role ?? "member",
    })),
    video_metrics_snapshots: Array.from(snapshots.values()).map((row) => ({
      video_id: row.videoId,
      snapshot_type: "24h",
      captured_at: "2026-09-30T00:00:00Z",
      play_count: row.playCount,
      likes: row.likes,
      comments: row.comments,
      shares: row.shares,
      favorites: row.favorites,
      follower_gain: row.followerGain,
      avg_play_duration: row.avgPlayDuration ?? null,
      avg_play_ratio: row.avgPlayRatio ?? null,
      bounce_rate_2s: row.bounceRate2s ?? null,
      completion_rate_5s: row.completionRate5s ?? null,
      completion_rate: row.completionRate ?? null,
    })),
    video_tags: [],
  };
  return {
    from(table: string) {
      let rows = [...(db[table] ?? [])] as Array<Record<string, unknown>>;
      const api: Record<string, unknown> = {};
      api.select = () => api;
      api.in = (_field: string, values: string[]) => {
        rows = rows.filter((row) => values.includes(String(row[_field])));
        return api;
      };
      api.eq = (field: string, value: unknown) => {
        rows = rows.filter((row) => row[field] === value);
        return api;
      };
      api.gte = () => api;
      api.lte = () => api;
      api.or = () => api;
      api.order = () => api;
      api.abortSignal = () => api;
      api.range = () => api;
      api.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve);
      api.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
      return api;
    },
  };
}

test("loader 读取新组长归属并把目录交给分组计算", async () => {
  const loaded = await loadCollaborationMonthDataset({
    supabase: fakeSupabase() as never,
    visibleUserIds: profiles.map((profile) => profile.id),
    range: { year: 2026, month: 9, start: "2026-09-01", end: "2026-09-30" },
    workGroupTeamIds: [TEAM],
  });
  assert.equal(loaded.workGroups?.groups[0]?.name, directory.groups[0]?.name);
  assert.equal(loaded.workGroups?.roster.find((member) => member.id === "writer-1")?.leaderId, "lead-1");
  const views = buildWorkGroupViews(loaded);
  assert.equal(views.groups.length, 1);
  assert.equal(views.details[0]?.summary.aggregate.reportCount, 4);
});

test("没有团队参数时不加载组长目录", async () => {
  const loaded = await loadCollaborationMonthDataset({
    supabase: fakeSupabase() as never,
    visibleUserIds: ["lead-1"],
    range: { year: 2026, month: 9, start: "2026-09-01", end: "2026-09-30" },
  });
  assert.equal(loaded.workGroups, undefined);
});

test("工作台快照缺失时仍返回作品数，不伪造播放数据", () => {
  const views = buildWorkGroupViews({ ...dataset, videoSnapshots: undefined });
  assert.equal(views.details[0]?.summary.aggregate.reportCount, 4);
  assert.equal(views.details[0]?.summary.aggregate.totalPlay, 0);
  assert.equal(views.details[0]?.summary.aggregate.interactionRate, null);
});

test("目录实际过滤离职组长，组长本人只进本组且不重复进入未分组", async () => {
  const loaded = await loadCollaborationMonthDataset({
    supabase: fakeSupabase() as never,
    visibleUserIds: profiles.map((profile) => profile.id),
    range: { year: 2026, month: 9, start: "2026-09-01", end: "2026-09-30" },
    workGroupTeamIds: [TEAM],
  });
  assert.deepEqual(loaded.workGroups?.groups.map((group) => group.id), ["lead-1"]);
  assert.deepEqual(loaded.workGroups?.roster.map((member) => member.id), ["lead-1", "talent-1", "writer-1"]);
  assert.deepEqual(loaded.workGroups?.ungrouped?.map((member) => member.id).sort(), ["child-of-archived", "unassigned"]);
});


test("没有当月作品的账号主人仍有达人岗位标签", async () => {
  const loaded = await loadCollaborationMonthDataset({
    supabase: fakeSupabase() as never,
    visibleUserIds: profiles.map((profile) => profile.id),
    range: { year: 2026, month: 9, start: "2026-09-01", end: "2026-09-30" },
    workGroupTeamIds: [TEAM],
  });
  const views = buildWorkGroupViews(loaded);
  assert.deepEqual(views.ungrouped?.find((member) => member.userId === "child-of-archived")?.roleLabels, ["达人"]);
});
