import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { resolveMemberRoleTab } from "@/lib/collaboration/domain/workbench-state";
import type { WorkGroupViews } from "@/lib/collaboration/types";
import { CollaborationWorkbenchToolbar } from "./collaboration-workbench-toolbar";
import { buildWorkGroupDirectoryModel } from "./work-group-directory";
import { WorkGroupManagePanel } from "./work-group-manage-drawer";

function stripTags(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

const sampleViews: WorkGroupViews = {
  ready: true,
  groups: [
    {
      id: "u-leiyang",
      leaderId: "u-leiyang",
      name: "雷洋组",
      kind: "leader",
      teamId: "t-1",
      memberCount: 2,
      aggregate: {
        reportCount: 3,
        snapshotCount: 3,
        totalPlay: 30000,
        avgPlay: 10000,
        followerConversionRate: 0.01,
        interactionRate: 0.04,
        likeRate: 0.02,
        commentRate: 0.005,
        shareRate: 0.005,
        favoriteRate: 0.01,
      },
      contentQuality: null,
    },
    {
      id: "u-huhang",
      leaderId: "u-huhang",
      name: "胡航组",
      kind: "leader",
      teamId: "t-1",
      memberCount: 2,
      aggregate: {
        reportCount: 1,
        snapshotCount: 1,
        totalPlay: 5000,
        avgPlay: 5000,
        followerConversionRate: null,
        interactionRate: null,
        likeRate: null,
        commentRate: null,
        shareRate: null,
        favoriteRate: null,
      },
      contentQuality: null,
    },
  ],
  details: [
    {
      summary: {
        id: "u-leiyang",
        leaderId: "u-leiyang",
        name: "雷洋组",
        kind: "leader",
        teamId: "t-1",
        memberCount: 2,
        aggregate: {
          reportCount: 3,
          snapshotCount: 3,
          totalPlay: 30000,
          avgPlay: 10000,
          followerConversionRate: 0.01,
          interactionRate: 0.04,
          likeRate: 0.02,
          commentRate: 0.005,
          shareRate: 0.005,
          favoriteRate: 0.01,
        },
        contentQuality: null,
      },
      members: [
        {
          userId: "u-leiyang",
          name: "雷洋",
          roleLabels: ["达人"],
          isLeader: true,
          reportCount: 2,
          snapshotCount: 2,
          totalPlay: 20000,
          avgPlay: 10000,
          followerConversionRate: 0.01,
          interactionRate: 0.04,
          likeRate: 0.02,
          commentRate: 0.005,
          shareRate: 0.005,
          favoriteRate: 0.01,
          contentQuality: null,
        },
        {
          userId: "u-a",
          name: "小王",
          roleLabels: ["文案"],
          isLeader: false,
          reportCount: 1,
          snapshotCount: 1,
          totalPlay: 10000,
          avgPlay: 10000,
          followerConversionRate: 0.01,
          interactionRate: 0.04,
          likeRate: 0.02,
          commentRate: 0.005,
          shareRate: 0.005,
          favoriteRate: 0.01,
          contentQuality: null,
        },
      ],
    },
    {
      summary: {
        id: "u-huhang",
        leaderId: "u-huhang",
        name: "胡航组",
        kind: "leader",
        teamId: "t-1",
        memberCount: 2,
        aggregate: {
          reportCount: 1,
          snapshotCount: 1,
          totalPlay: 5000,
          avgPlay: 5000,
          followerConversionRate: null,
          interactionRate: null,
          likeRate: null,
          commentRate: null,
          shareRate: null,
          favoriteRate: null,
        },
        contentQuality: null,
      },
      members: [
        {
          userId: "u-huhang",
          name: "胡航",
          roleLabels: ["文案"],
          isLeader: true,
          reportCount: 1,
          snapshotCount: 1,
          totalPlay: 5000,
          avgPlay: 5000,
          followerConversionRate: null,
          interactionRate: null,
          likeRate: null,
          commentRate: null,
          shareRate: null,
          favoriteRate: null,
          contentQuality: null,
        },
        {
          userId: "u-b",
          name: "小李",
          roleLabels: ["达人", "文案"],
          isLeader: false,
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
          contentQuality: null,
        },
      ],
    },
  ],
  ungrouped: [
    { userId: "u-edit", name: "陈剪辑", teamId: "t-1", leaderId: null, roleLabels: ["剪辑"] },
    { userId: "u-orphan", name: "周回流", teamId: "t-1", leaderId: "archived-leader", roleLabels: ["运营"] },
  ],
};

test("resolveMemberRoleTab：按成员自身岗位标签决定混编个人卡视角，达人优先，无标签默认 talents", () => {
  assert.equal(resolveMemberRoleTab(["达人"]), "talents");
  assert.equal(resolveMemberRoleTab(["达人", "文案"]), "talents");
  assert.equal(resolveMemberRoleTab(["文案", "达人"]), "talents");
  assert.equal(resolveMemberRoleTab(["文案"]), "writers");
  assert.equal(resolveMemberRoleTab(["文案", "运营"]), "writers");
  assert.equal(resolveMemberRoleTab(["运营"]), "operators");
  assert.equal(resolveMemberRoleTab(["剪辑"]), "editors");
  assert.equal(resolveMemberRoleTab([]), "talents");
  assert.equal(resolveMemberRoleTab(undefined), "talents");
});

test("buildWorkGroupDirectoryModel：按各组长分块 + 未分组归一化，离职组长残留归属归一为未分组并带候选防呆提示", () => {
  const model = buildWorkGroupDirectoryModel({ views: sampleViews, rawGroups: [], roster: [] });

  assert.equal(model.sections.length, 2);
  const leiyangSection = model.sections.find((s) => s.leaderId === "u-leiyang");
  assert.ok(leiyangSection);
  assert.equal(leiyangSection.members[0].userId, "u-leiyang", "分块内组长排第一位");
  assert.equal(leiyangSection.members[0].isLeader, true);

  assert.equal(model.ungrouped.length, 2);
  const orphan = model.ungrouped.find((m) => m.userId === "u-orphan");
  assert.equal(orphan?.leaderId, null, "原组长已离职的残留 leaderId 归一为 null");

  const leiyangCandidate = model.leaderCandidates.find((c) => c.leaderId === "u-leiyang");
  assert.match(leiyangCandidate?.label ?? "", /当前已是组长/);
  const memberCandidate = model.leaderCandidates.find((c) => c.leaderId === "u-a");
  assert.match(memberCandidate?.label ?? "", /已被挂在雷洋组下/);
  const ungroupedCandidate = model.leaderCandidates.find((c) => c.leaderId === "u-edit");
  assert.match(ungroupedCandidate?.label ?? "", /陈剪辑组.*设为组长/);
});

test("WorkGroupManagePanel：按各组长分块与未分组渲染，聚焦组置顶高亮，不含旧建组/删组入口", () => {
  const html = renderToStaticMarkup(
    <WorkGroupManagePanel
      groups={[]}
      roster={[]}
      views={sampleViews}
      initialSelectedGroupId="u-leiyang"
      onClose={() => {}}
    />,
  );
  const text = stripTags(html);

  assert.ok(text.includes("调整分组"));
  assert.ok(text.includes("共 2 个组 · 2 位未分组"));
  assert.ok(text.includes("雷洋组") && text.includes("胡航组") && text.includes("未分组"));
  assert.ok(text.includes("陈剪辑") && text.includes("周回流"));
  assert.match(html, /data-group-section="u-leiyang"[^>]*data-focused="true"/);
  assert.ok(html.indexOf("雷洋组") < html.indexOf("胡航组"), "聚焦的雷洋组排在最前");
  assert.match(html, /aria-label="按姓名搜索成员"/);
  assert.match(html, /aria-label="选择小王"/);
  assert.match(html, /aria-label="调整小王的组长"/);
  assert.doesNotMatch(text, /新建小队|重命名小队|删除小队|文案小队|达人小队|运营小队/);
});

test("顶栏工具栏权限隔离：普通组员看不到「调整分组」，管理者在小队列表页可见", () => {
  const baseProps = {
    monthOptions: [{ year: 2026, month: 11, label: "2026年11月", value: "2026-11" }],
    currentMonthValue: "2026-11",
    segment: "teams" as const,
    loadFailed: false,
    hasActiveGroupDetail: false,
    counts: { talents: 3, writers: 4, operators: 2, editors: 1, teams: 2 },
    onMonthChange: () => {},
    onSegmentChange: () => {},
    onOpenManageDrawer: () => {},
    onLeaderboardOpen: () => {},
  };

  const managerHtml = renderToStaticMarkup(
    <CollaborationWorkbenchToolbar {...baseProps} canManageWorkGroups={true} />,
  );
  assert.ok(managerHtml.includes("调整分组"));
  assert.equal(managerHtml.includes("管理小队"), false);

  const memberHtml = renderToStaticMarkup(
    <CollaborationWorkbenchToolbar {...baseProps} canManageWorkGroups={false} />,
  );
  assert.equal(memberHtml.includes("调整分组"), false, "组员看不到调分组按钮");
  assert.equal(memberHtml.includes("管理小队"), false);
});
