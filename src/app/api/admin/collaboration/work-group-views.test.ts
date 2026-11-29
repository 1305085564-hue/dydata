import assert from "node:assert/strict";
import test from "node:test";
import { buildWorkGroupViews } from "@/lib/collaboration/domain/work-group-rules";
import type { WorkGroupDetailView } from "@/lib/collaboration/domain/types";
import { dataset } from "./work-group-views.fixtures";

function viewOf(groupId: string) {
  const view = buildWorkGroupViews(dataset).details.find((item) => item.summary.id === groupId);
  assert.ok(view);
  return view as WorkGroupDetailView;
}

test("组长本人排第一，组内可混编，成员返回岗位标签", () => {
  const view = viewOf("lead-1");
  assert.deepEqual(view.members.map((member) => member.userId), ["lead-1", "talent-1", "writer-1"]);
  assert.deepEqual(view.members.find((member) => member.userId === "talent-1")?.roleLabels, ["达人"]);
  assert.deepEqual(view.members.find((member) => member.userId === "writer-1")?.roleLabels, ["文案"]);
});

test("同一条作品由达人和文案共同署名时，组综合只算一次", () => {
  const view = viewOf("lead-1");
  assert.equal(view.summary.aggregate.reportCount, 4);
  assert.equal(view.summary.aggregate.totalPlay, 17000);
  assert.equal(view.summary.aggregate.snapshotCount, 3);
});

test("组长本人作品计入组合计，运营署名作品不计入分组", () => {
  const view = viewOf("lead-1");
  assert.equal(view.members.find((member) => member.userId === "lead-1")?.reportCount, 1);
  assert.equal(view.summary.aggregate.reportCount, 4);
  assert.equal(view.summary.aggregate.reportCount, 4, "运营署名的第五条作品没有进入分组");
});

test("组长离职后的成员与未挂组长成员进入未分组", () => {
  const views = buildWorkGroupViews(dataset);
  assert.deepEqual(views.ungrouped?.map((member) => member.userId), ["child-of-archived", "unassigned"]);
});

test("组员只读范围裁剪后，组成员和组合计同步收窄", () => {
  const views = buildWorkGroupViews({ ...dataset, visibleUserIds: ["lead-1", "writer-1"] });
  const view = views.details[0];
  assert.deepEqual(view?.members.map((member) => member.userId), ["lead-1", "writer-1"]);
  assert.equal(view?.summary.aggregate.reportCount, 3);
});

test("新结构未执行时返回明确未就绪状态", () => {
  assert.deepEqual(buildWorkGroupViews({ ...dataset, workGroups: { ready: false, groups: [], roster: [] } }), {
    ready: false,
    groups: [],
    details: [],
    ungrouped: [],
  });
});

test("同一成员同时是账号主人和文案时个人去重，零产出成员保留", () => {
  const views = buildWorkGroupViews({ ...dataset,
    currentRows: dataset.currentRows.map((row) => row.id === "shared" ? { ...row, script_author_user_id: "talent-1" } : row),
    writerCertifications: [{ userId: "zero-writer", certified: true, certifiedByName: "管理员" }],
    visibleUserIds: [...dataset.visibleUserIds!, "zero-writer"],
    workGroups: { ...dataset.workGroups!, roster: [...dataset.workGroups!.roster,
      { id: "zero-writer", name: "零产出", teamId: "team-1", leaderId: "lead-1", isLeader: false }],
    },
  });
  const members = views.details[0].members;
  assert.equal(members.find((m) => m.userId === "talent-1")?.reportCount, 2);
  const zero = members.find((m) => m.userId === "zero-writer")!;
  assert.equal(zero.reportCount, 0);
  assert.equal(zero.totalPlay, 0);
  assert.equal(zero.interactionRate, null);
  assert.deepEqual(zero.roleLabels, ["文案"]);
  assert.equal(views.groups[0].aggregate.reportCount, 4);
});

test("全组合计先加分子分母再算比率", () => {
  const snapshots = new Map(dataset.videoSnapshots);
  snapshots.set("video-shared", { ...snapshots.get("video-shared")!, likes: 1000 });
  const views = buildWorkGroupViews({ ...dataset, videoSnapshots: snapshots });
  assert.equal(views.groups[0].aggregate.interactionRate, 1240 / 17000);
  assert.equal(views.groups[0].aggregate.followerConversionRate, 170 / 17000);
});
