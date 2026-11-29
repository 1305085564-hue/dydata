import assert from "node:assert/strict";
import test from "node:test";
import { loadPersonProfileData } from "./person-profile-loader";

test("组长本人和组员的个人档案都显示当前所属组，离职组长不形成组", async () => {
  for (const archived of [false, true]) {
    const profiles = [
      { id: "leader", name: "雷洋", team_id: "team", membership_status: archived ? "archived" : "active", work_leader_id: null },
      { id: "member", name: "组员", team_id: "team", membership_status: "active", work_leader_id: "leader" },
    ];
    const client = { from(table: string) {
      let target: string | null = null;
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "in", "gte", "lte", "or", "order", "abortSignal", "range"]) builder[method] = () => builder;
      builder.eq = (field: string, value: string) => { if (field === "id") target = value; return builder; };
      builder.maybeSingle = async () => ({ data: table === "profiles" ? profiles.find((p) => p.id === target) : { name: "公司" }, error: null });
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: table === "profiles" ? profiles : [], error: null }).then(resolve);
      return builder;
    } };
    for (const targetUserId of ["leader", "member"]) {
      const result = await loadPersonProfileData({ supabase: client as never, visibleUserIds: ["leader", "member"], targetUserId, today: "2026-11-29" });
      assert.deepEqual(result?.person.workGroupNames, archived ? [] : ["雷洋组"]);
    }
  }
});
