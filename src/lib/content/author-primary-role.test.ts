import assert from "node:assert/strict";
import test from "node:test";
import { resolveAuthorPrimaryRole } from "./author-primary-role";

type Input = Parameters<typeof resolveAuthorPrimaryRole>[0];
type Role = "writer" | "talent" | "operator" | "editor";
function report(id: string, roles: Role[]): Input["reports"][number] {
  return { id, video_id: `v-${id}`, account_id: roles.includes("talent") ? "own" : "other",
    script_author_user_id: roles.includes("writer") ? "user" : null,
    operator_user_id: roles.includes("operator") ? "user" : null,
    video_editor_user_id: roles.includes("editor") ? "user" : null };
}
const resolve = (reports: Input["reports"], ownAccountIds: string[] = [], writerCertified = false) =>
  resolveAuthorPrimaryRole({ userId: "user", reports, ownAccountIds, writerCertified });

for (const role of ["writer", "talent", "operator", "editor"] as const) {
  test(`单岗位 ${role} 直接作为主岗位`, () => {
    assert.equal(resolve([report("1", [role])], role === "talent" ? ["own"] : []), role);
  });
}
test("兼任多岗按历史产出最多胜出，认证和账号不覆盖唯一胜者", () => {
  for (const winner of ["writer", "talent", "operator", "editor"] as const) {
    const reports = [report("shared", ["talent", "writer"]), report("op", ["operator"]), report("ed", ["editor"]),
      report("win1", [winner]), report("win2", [winner])];
    assert.equal(resolve(reports, ["own"], true), winner);
  }
});
test("最高产出平票时按文案认证、名下账号、运营、剪辑依次兜底", () => {
  const tie = [report("1", ["operator", "editor"])];
  assert.equal(resolve(tie, ["own"], true), "writer");
  assert.equal(resolve(tie, ["own"]), "talent");
  assert.equal(resolve(tie), "operator");
  assert.equal(resolve([report("1", ["writer", "editor"])]), "editor");
});
test("无作品但文案认证有效优先文案，否则有名下账号就是达人", () => {
  assert.equal(resolve([], ["own"], true), "writer");
  assert.equal(resolve([], [], true), "writer");
  assert.equal(resolve([], ["own"]), "talent");
});
test("本人账号的运营和剪辑署名不计入该岗位，且作品双路加载不重复计数", () => {
  const own = report("1", ["talent", "operator", "editor"]);
  const writer = report("2", ["writer"]);
  assert.equal(resolve([own, report("external-op", ["operator"])], ["own"]), "talent");
  assert.equal(resolve([own, report("external-ed", ["editor"])], ["own"]), "talent");
  assert.equal(resolve([own, own, writer, report("3", ["writer"])], ["own"]), "writer");
  const repeated = { ...own, id: "duplicate-report" };
  assert.equal(resolve([own, repeated, writer], ["own"], true), "writer");
});
test("无视频编号的历史作品按日报编号计数，无任何岗位事实返回 null", () => {
  assert.equal(resolve([{ ...report("1", ["editor"]), video_id: null }]), "editor");
  assert.equal(resolve([]), null);
  assert.equal(resolve([report("1", [])]), null);
});
