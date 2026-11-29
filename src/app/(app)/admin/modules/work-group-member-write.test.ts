import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentPermissionContext } from "@/lib/current-permission-context";
import {
  assignMemberLeaderBatchForManagement,
  assignMemberWorkGroupForManagement,
  unassignMemberWorkGroupForManagement,
  type MemberWorkGroupWriteDeps,
} from "./work-group-member-write";

const ACTOR_ID = "10000000-0000-4000-8000-000000000001";
const MEMBER_ID = "20000000-0000-4000-8000-000000000002";
const LEADER_ID = "30000000-0000-4000-8000-000000000003";
const TEAM_ID = "40000000-0000-4000-8000-000000000004";

function context(overrides: Partial<CurrentPermissionContext["permissionInfo"]> = {}): CurrentPermissionContext {
  return {
    permissionInfo: {
      userId: ACTOR_ID,
      name: "管理员",
      role: "admin",
      permissions: { manage_members: true },
      dataScope: "team",
      teamId: TEAM_ID,
      companyRole: "admin",
      membershipStatus: "active",
      ...overrides,
    },
    scope: { teamId: TEAM_ID } as never,
  };
}

function setup(options: {
  member?: Record<string, unknown>;
  rpcData?: unknown;
  rpcError?: { code?: string; message?: string } | null;
  permission?: CurrentPermissionContext | null;
} = {}) {
  const calls: Array<{ name: string; args: unknown }> = [];
  const admin = {
    from(table: string) {
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = () => builder;
      builder.maybeSingle = async () => table === "profiles"
        ? { data: options.member ?? { id: MEMBER_ID, name: "成员", team_id: TEAM_ID, membership_status: "active", work_leader_id: null }, error: null }
        : { data: null, error: null };
      return builder;
    },
  };
  const authenticated = {
    async rpc(name: string, args: unknown) {
      calls.push({ name, args });
      return { data: options.rpcData ?? { ok: true, changed: true, previous_leader_id: null }, error: options.rpcError ?? null };
    },
  };
  const deps: MemberWorkGroupWriteDeps = {
    resolvePermissionContext: async () => options.permission === undefined ? context() : options.permission,
    createAdminClient: () => admin as unknown as SupabaseClient,
    createAuthenticatedClient: async () => authenticated,
  };
  return { deps, calls };
}

test("单人改挂调用新 RPC，并透传替换前组长", async () => {
  const fixture = setup({
    member: { id: MEMBER_ID, name: "成员", team_id: TEAM_ID, membership_status: "active", work_leader_id: LEADER_ID },
  });
  const result = await assignMemberWorkGroupForManagement({ groupId: LEADER_ID, userId: MEMBER_ID }, fixture.deps);
  assert.equal(result.ok, true);
  assert.deepEqual(fixture.calls[0], {
    name: "set_work_leader",
    args: { p_member_id: MEMBER_ID, p_leader_id: LEADER_ID },
  });
});

test("取消归属写入 null 组长", async () => {
  const fixture = setup({
    member: { id: MEMBER_ID, name: "成员", team_id: TEAM_ID, membership_status: "active", work_leader_id: LEADER_ID },
  });
  const result = await unassignMemberWorkGroupForManagement({ groupId: LEADER_ID, userId: MEMBER_ID }, fixture.deps);
  assert.equal(result.ok, true);
  assert.deepEqual(fixture.calls[0]?.args, { p_member_id: MEMBER_ID, p_leader_id: null });
});

test("批量超过上限时不触发 RPC", async () => {
  const fixture = setup();
  const result = await assignMemberLeaderBatchForManagement({
    leaderId: LEADER_ID,
    userIds: Array.from({ length: 21 }, (_, index) => `member-${index}`),
  }, fixture.deps);
  assert.equal(result.ok, false);
  assert.equal(result.code, "LEADER_GROUP_BATCH_LIMIT_EXCEEDED");
  assert.equal(fixture.calls.length, 0);
});

test("批量写入是单次原子 RPC，RPC 拒绝时返回中文原因", async () => {
  const fixture = setup({ rpcData: { ok: false, reason: "member_is_leader" } });
  const result = await assignMemberLeaderBatchForManagement({ leaderId: LEADER_ID, userIds: [MEMBER_ID] }, fixture.deps);
  assert.deepEqual(fixture.calls[0], {
    name: "set_work_leaders",
    args: { p_member_ids: [MEMBER_ID], p_leader_id: LEADER_ID },
  });
  assert.equal(result.ok, false);
  assert.equal(result.message, "已经带人的成员不能再挂到别人下面");
});

test("跨公司和归档成员由统一事务拒绝，服务返回中文原因", async () => {
  for (const [reason, expected] of [["cross_company", "不能分配其他公司的成员"], ["member_not_active", "只能分配在职成员"]]) {
    const fixture = setup({ rpcData: { ok: false, reason } });
    const result = await assignMemberWorkGroupForManagement({ groupId: LEADER_ID, userId: MEMBER_ID }, fixture.deps);
    assert.equal(result.ok, false);
    assert.equal(result.message, expected);
    assert.equal(fixture.calls.length, 1);
  }
});

test("普通成员与非在职管理者不能写入，也不调用 RPC", async () => {
  for (const permission of [context({ companyRole: "member" }), context({ membershipStatus: "archived" }), null]) {
    const fixture = setup({ permission });
    const result = await assignMemberLeaderBatchForManagement({ leaderId: LEADER_ID, userIds: [MEMBER_ID] }, fixture.deps);
    assert.equal(result.ok, false);
    assert.equal(result.code, "FORBIDDEN");
    assert.equal(fixture.calls.length, 0);
  }
});
