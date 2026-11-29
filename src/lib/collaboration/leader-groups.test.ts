import assert from "node:assert/strict";
import test from "node:test";
import {
  leaderGroupWriteFailure,
  MAX_LEADER_GROUP_BATCH_ASSIGN_USERS,
  parseLeaderGroupWriteResult,
} from "./leader-groups";

test("组长分组错误码都有可直接展示的中文原因", () => {
  assert.equal(leaderGroupWriteFailure(null, { ok: false, reason: "cross_company" }).message, "不能分配其他公司的成员");
  assert.equal(leaderGroupWriteFailure(null, { ok: false, reason: "leader_has_leader" }).message, "组长不能挂到别的组长下面");
  assert.equal(leaderGroupWriteFailure(null, { ok: false, reason: "member_is_leader" }).message, "已经带人的成员不能再挂到别人下面");
  assert.equal(leaderGroupWriteFailure(null, { ok: false, reason: "batch_limit" }).message, `批量划人一次最多 ${MAX_LEADER_GROUP_BATCH_ASSIGN_USERS} 人`);
});

test("RPC 回执解析拒绝数组和空值，保留原子失败结果", () => {
  assert.equal(parseLeaderGroupWriteResult(null), null);
  assert.equal(parseLeaderGroupWriteResult([]), null);
  assert.deepEqual(parseLeaderGroupWriteResult({ ok: false, reason: "member_is_leader" }), {
    ok: false,
    reason: "member_is_leader",
  });
});
