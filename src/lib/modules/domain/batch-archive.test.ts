import assert from "node:assert/strict";
import test from "node:test";
import { archiveMemberGroups } from "./batch-archive";

test("批量归档每组完成即更新进度，保留失败成员并继续处理后续成员", async () => {
  const progress: Array<[number, number]> = [];
  const result = await archiveMemberGroups(["甲", "乙", "丙", "丁", "戊", "己", "庚"], async (ids) => {
    if (ids.includes("丁")) throw new Error("网络中断");
    return ids.map((id) => ({ id, ...(id === "乙" ? { error: "无权限" } : {}) }));
  }, (completed, total) => progress.push([completed, total]));
  assert.deepEqual(progress, [[3, 7], [6, 7], [7, 7]]);
  assert.deepEqual(result.successIds, ["甲", "丙", "庚"]);
  assert.deepEqual(result.failures.map(({ id }) => id), ["乙", "丁", "戊", "己"]);
  assert.equal(result.failures[0].error, "无权限");
});
