"use server";

/** 成员管理旧写入口停用，归属只能在协作管理调整。 */
export async function assignWorkGroupMemberAction(input: { groupId: string; userId: string }) {
  void input;
  return { ok: false as const, status: 410, code: "LEGACY_WORK_GROUP_DISABLED", message: "成员管理的旧小队入口已停用，请到协作管理调整组长" };
}

export async function unassignWorkGroupMemberAction(input: { groupId: string; userId: string }) {
  void input;
  return { ok: false as const, status: 410, code: "LEGACY_WORK_GROUP_DISABLED", message: "成员管理的旧小队入口已停用，请到协作管理调整组长" };
}
