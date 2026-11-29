"use server";

import { validActionIds } from "@/lib/server-action-input";
import { revalidatePath } from "next/cache";

import { getCurrentPermissionContext } from "@/lib/current-permission-context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import {
  assignMemberWorkGroupForManagement,
  assignMemberLeaderBatchForManagement,
  unassignMemberWorkGroupForManagement,
  type MemberWorkGroupWriteDeps,
} from "../modules/work-group-member-write";
import type { AuthenticatedLeaderGroupRpcClient } from "@/lib/collaboration/leader-groups";

const deps: MemberWorkGroupWriteDeps = {
  resolvePermissionContext: () => getCurrentPermissionContext("company", null),
  createAdminClient,
  createAuthenticatedClient: async () => (await createClient()) as unknown as AuthenticatedLeaderGroupRpcClient,
};

const DISABLED = {
  ok: false as const,
  status: 410 as const,
  message: "旧小队入口已停用，请在组长分组面板调整归属",
  code: "LEGACY_WORK_GROUP_DISABLED" as const,
};

export async function createWorkGroupAction(_input: { name: string; kind: string }) {
  void _input;
  return DISABLED;
}

export async function renameWorkGroupAction(_input: { groupId: string; name: string }) {
  void _input;
  return DISABLED;
}

export async function deleteWorkGroupAction(_input: { groupId: string }) {
  void _input;
  return DISABLED;
}

export async function assignWorkGroupMemberAction(input: { groupId: string; userId: string }) {
  if (!input || !validActionIds(input.groupId, input.userId)) return { ok: false as const, status: 400, message: "组长或成员编号格式不正确", code: "INVALID_INPUT" };
  const result = await assignMemberWorkGroupForManagement(input, deps);
  if (result.ok) {
    revalidatePath("/admin/modules");
    revalidatePath("/admin/collaboration");
  }
  return result;
}

export async function assignLeaderMembersAction(input: { leaderId: string; userIds: string[] }) {
  if (!input || !validActionIds(input.leaderId) || !Array.isArray(input.userIds) || input.userIds.some((id) => !validActionIds(id))) {
    return { ok: false as const, status: 400, message: "组长或成员编号格式不正确", code: "INVALID_INPUT" };
  }
  const result = await assignMemberLeaderBatchForManagement(input, deps);
  if (result.ok) {
    revalidatePath("/admin/modules");
    revalidatePath("/admin/collaboration");
  }
  return result;
}

export async function unassignWorkGroupMemberAction(input: { groupId: string; userId: string }) {
  if (!input || !validActionIds(input.groupId, input.userId)) return { ok: false as const, status: 400, message: "组长或成员编号格式不正确", code: "INVALID_INPUT" };
  const result = await unassignMemberWorkGroupForManagement(input, deps);
  if (result.ok) {
    revalidatePath("/admin/modules");
    revalidatePath("/admin/collaboration");
  }
  return result;
}

/** 现有协作界面的批量入参兼容别名，同样走唯一组长写入入口。 */
export async function assignWorkGroupMembersAction(input: { groupId: string; userIds: string[] }) {
  if (!input || !validActionIds(input.groupId) || !Array.isArray(input.userIds)) {
    return { ok: false as const, status: 400, message: "组长或成员编号格式不正确", code: "INVALID_INPUT" };
  }
  return assignLeaderMembersAction({ leaderId: input.groupId, userIds: input.userIds });
}
