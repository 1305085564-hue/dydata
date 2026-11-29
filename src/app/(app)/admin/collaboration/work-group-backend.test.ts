import assert from "node:assert/strict";
import test from "node:test";
import { assignWorkGroupMemberAction, assignWorkGroupMembersAction, unassignWorkGroupMemberAction } from "./work-group-actions";

test("legacy collaboration group ids are rejected before any database or auth request", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Blocked actions must not issue external requests"); };
  try {
    for (const result of [
      await assignWorkGroupMemberAction({ groupId: "invalid", userId: "invalid" }),
      await unassignWorkGroupMemberAction({ groupId: "invalid", userId: "invalid" }),
      await assignWorkGroupMembersAction({ groupId: "invalid", userIds: ["invalid"] }),
    ]) assert.equal(result.ok, false);
  } finally {
    globalThis.fetch = oldFetch;
  }
});


test("旧建组动作和成员管理旧写入口统一停用，不触发数据库", async () => {
  const collaboration = await import("./work-group-actions");
  const modules = await import("../modules/work-group-member-actions");
  const results = await Promise.all([
    collaboration.createWorkGroupAction({ name: "旧组", kind: "writer" }),
    collaboration.renameWorkGroupAction({ groupId: "old", name: "改名" }),
    collaboration.deleteWorkGroupAction({ groupId: "old" }),
    modules.assignWorkGroupMemberAction({ groupId: "old", userId: "member" }),
    modules.unassignWorkGroupMemberAction({ groupId: "old", userId: "member" }),
  ]);
  for (const result of results) {
    assert.equal(result.ok, false);
    assert.equal(result.status, 410);
    assert.equal(result.code, "LEGACY_WORK_GROUP_DISABLED");
  }
});
