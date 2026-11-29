import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentPermissionContext } from "@/lib/current-permission-context";
import {
  leaderGroupWriteFailure,
  MAX_LEADER_GROUP_BATCH_ASSIGN_USERS,
  parseLeaderGroupWriteResult,
  type AuthenticatedLeaderGroupRpcClient,
} from "@/lib/collaboration/leader-groups";
import { hasFixedPermission } from "@/lib/company-permissions";

export type MemberWorkGroupAssignment = {
  groupId: string;
  userId: string;
  changed: boolean;
  replacedGroupName: string | null;
};

export type MemberWorkGroupUnassignment = {
  groupId: string;
  userId: string;
  changed: boolean;
};

export type MemberLeaderBatchAssignment = {
  leaderId: string | null;
  userIds: string[];
  changed: number;
};

type WorkGroupChangeInput = { groupId: string; userId: string };

export type MemberWorkGroupWriteDeps = {
  resolvePermissionContext: () => Promise<CurrentPermissionContext | null>;
  createAdminClient: () => SupabaseClient;
  createAuthenticatedClient: () => Promise<AuthenticatedLeaderGroupRpcClient>;
};

function failure(status: number, message: string, code?: string) {
  return { ok: false as const, status, message, ...(code ? { code } : {}) };
}

function wasChanged(value: boolean | number | undefined) {
  return value === true || (typeof value === "number" && value > 0);
}

async function resolveActor(deps: MemberWorkGroupWriteDeps) {
  const permission = await deps.resolvePermissionContext();
  if (!permission) return failure(403, "用户权限范围加载失败", "FORBIDDEN");
  const { permissionInfo, scope } = permission;
  if (permissionInfo.membershipStatus !== "active" || !hasFixedPermission(permissionInfo.companyRole, "manage_members")) {
    return failure(403, "无权限管理组长分组", "FORBIDDEN");
  }
  const teamId = scope.teamId?.trim();
  if (!teamId) return failure(403, "无法确认操作人所属团队，已拒绝管理组长分组", "FORBIDDEN");
  return { ok: true as const, actorId: permissionInfo.userId, teamId };
}

async function loadMember(client: SupabaseClient, userId: string) {
  const result = await client
    .from("profiles")
    .select("id, name, team_id, membership_status, work_leader_id")
    .eq("id", userId)
    .maybeSingle();
  if (result.error) return { ok: false as const, error: failure(500, "加载成员资料失败", "DEPENDENCY_FAILED") };
  if (!result.data) return { ok: false as const, error: failure(404, "成员不存在", "MEMBER_NOT_FOUND") };
  return { ok: true as const, value: result.data as { id: string; name: string | null; team_id: string | null; membership_status: string; work_leader_id: string | null } };
}

async function callRpc(
  deps: MemberWorkGroupWriteDeps,
  functionName: "set_work_leader" | "set_work_leaders",
  args: Parameters<AuthenticatedLeaderGroupRpcClient["rpc"]>[1],
) {
  const client = await deps.createAuthenticatedClient();
  const { data, error } = await client.rpc(functionName, args as never);
  const result = parseLeaderGroupWriteResult(data);
  if (error || result?.ok !== true) {
    const mapped = leaderGroupWriteFailure(error, result);
    return { ok: false as const, ...mapped };
  }
  return { ok: true as const, value: result };
}

export async function assignMemberWorkGroupForManagement(
  input: WorkGroupChangeInput,
  deps: MemberWorkGroupWriteDeps,
) {
  const actor = await resolveActor(deps);
  if (!actor.ok) return actor;
  const mutation = await callRpc(deps, "set_work_leader", { p_member_id: input.userId, p_leader_id: input.groupId });
  if (!mutation.ok) return mutation;
  const previousLeaderId = mutation.value.previous_leader_id;
  let replacedGroupName: string | null = null;
  if (wasChanged(mutation.value.changed) && previousLeaderId && previousLeaderId !== input.groupId) {
    const previous = await loadMember(deps.createAdminClient(), previousLeaderId);
    replacedGroupName = previous.ok ? `${previous.value.name?.trim() || "未命名成员"}组` : null;
  }
  return {
    ok: true as const,
    value: {
      groupId: input.groupId,
      userId: input.userId,
      changed: wasChanged(mutation.value.changed),
      replacedGroupName,
    },
  };
}

export async function unassignMemberWorkGroupForManagement(
  input: WorkGroupChangeInput,
  deps: MemberWorkGroupWriteDeps,
) {
  const actor = await resolveActor(deps);
  if (!actor.ok) return actor;
  const mutation = await callRpc(deps, "set_work_leader", { p_member_id: input.userId, p_leader_id: null });
  if (!mutation.ok) return mutation;
  return { ok: true as const, value: { groupId: input.groupId, userId: input.userId, changed: wasChanged(mutation.value.changed) } };
}

export async function assignMemberLeaderBatchForManagement(
  input: { leaderId: string; userIds: string[] },
  deps: MemberWorkGroupWriteDeps,
) {
  if (!Array.isArray(input.userIds) || input.userIds.length === 0) return failure(400, "至少选择一名成员", "INVALID_INPUT");
  if (input.userIds.length > MAX_LEADER_GROUP_BATCH_ASSIGN_USERS) {
    return failure(400, `批量划人一次最多 ${MAX_LEADER_GROUP_BATCH_ASSIGN_USERS} 人`, "LEADER_GROUP_BATCH_LIMIT_EXCEEDED");
  }
  const actor = await resolveActor(deps);
  if (!actor.ok) return actor;
  const mutation = await callRpc(deps, "set_work_leaders", { p_member_ids: input.userIds, p_leader_id: input.leaderId });
  if (!mutation.ok) return mutation;
  return { ok: true as const, value: { leaderId: input.leaderId, userIds: input.userIds, changed: Number(mutation.value.changed ?? 0) } };
}

export const MAX_WORK_GROUP_BATCH_ASSIGN_USERS = MAX_LEADER_GROUP_BATCH_ASSIGN_USERS;
