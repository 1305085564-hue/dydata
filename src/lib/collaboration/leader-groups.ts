import { readQueryPages } from "@/lib/supabase/paged-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertSupabaseQuerySucceeded } from "@/lib/supabase/query-error";

export type LeaderGroupKind = "writer" | "talent" | "operator" | "leader";

export type LeaderGroupRoleLabel = "达人" | "文案" | "运营" | "剪辑";

export type LeaderGroupRow = {
  id: string;
  teamId: string;
  name: string;
  kind: LeaderGroupKind;
  leaderId?: string;
  createdAt: string | null;
  createdBy: string | null;
};

export type LeaderGroupRosterMember = {
  id: string;
  name: string | null;
  teamId: string | null;
  leaderId?: string | null;
  roleLabels?: LeaderGroupRoleLabel[];
  isLeader?: boolean;
};

export type LeaderGroupDirectory = {
  ready: boolean;
  groups: LeaderGroupRow[];
  roster: LeaderGroupRosterMember[];
  ungrouped?: LeaderGroupRosterMember[];
};

export type LeaderProfileRow = {
  id: string;
  name: string | null;
  team_id: string | null;
  membership_status: string | null;
  work_leader_id: string | null;
  role?: string | null;
  company_role?: string | null;
};

export const MAX_LEADER_GROUP_BATCH_ASSIGN_USERS = 20;
export const LEADER_GROUP_BATCH_LIMIT_ERROR_CODE = "LEADER_GROUP_BATCH_LIMIT_EXCEEDED";

export function isLeaderGroupSchemaMissing(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return /work_leader_id/i.test(error.message ?? "") && (
    ["42703", "PGRST204"].includes(error.code ?? "")
    || /does not exist|could not find|schema cache/i.test(error.message ?? "")
  );
}

function normalizeTeamIds(teamIds: Array<string | null | undefined>) {
  return Array.from(new Set(teamIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)));
}

function mapProfile(row: LeaderProfileRow): LeaderGroupRosterMember {
  return {
    id: row.id,
    name: row.name,
    teamId: row.team_id,
    leaderId: row.work_leader_id,
    roleLabels: [],
    isLeader: false,
  };
}

export async function loadLeaderGroupDirectory(
  supabase: SupabaseClient,
  input: { teamIds: Array<string | null | undefined>; includeRoster?: boolean },
): Promise<LeaderGroupDirectory> {
  const teamIds = normalizeTeamIds(input.teamIds);
  if (teamIds.length === 0) return { ready: true, groups: [], roster: [], ungrouped: [] };

  const result = await readQueryPages((from, to, signal) => supabase
    .from("profiles")
    .select("id, name, team_id, membership_status, work_leader_id, role, company_role")
    .in("team_id", teamIds)
    .order("id", { ascending: true })
    .range(from, to)
    .abortSignal(signal));
  if (isLeaderGroupSchemaMissing(result.error)) return { ready: false, groups: [], roster: [], ungrouped: [] };
  assertSupabaseQuerySucceeded(result.error, "加载组长分组成员失败");

  const active = ((result.data ?? []) as LeaderProfileRow[])
    .filter((row) => row.membership_status === "active")
    .map(mapProfile);
  // 名下账号也是岗位事实，零产出月份仍要给达人标签，不能只看当月作品。
  const ownerIds = new Set<string>();
  for (let offset = 0; offset < active.length; offset += 100) {
    const accounts = await readQueryPages((from, to, signal) => supabase
      .from("accounts").select("id, profile_id")
      .in("profile_id", active.slice(offset, offset + 100).map((member) => member.id))
      .order("id", { ascending: true }).range(from, to).abortSignal(signal));
    assertSupabaseQuerySucceeded(accounts.error, "加载成员岗位依据失败");
    for (const account of (accounts.data ?? []) as Array<{ profile_id: string }>) ownerIds.add(account.profile_id);
  }
  for (const member of active) member.roleLabels = ownerIds.has(member.id) ? ["达人"] : [];
  const activeById = new Map(active.map((member) => [member.id, member])); // gate:transient-map 本次目录加载索引，返回即释放
  const groupedByLeader = new Map<string, LeaderGroupRosterMember[]>(); // gate:transient-map 本次目录分桶，返回即释放
  const ungrouped: LeaderGroupRosterMember[] = [];

  for (const member of active) {
    const leader = member.leaderId ? activeById.get(member.leaderId) : null;
    if (!leader || leader.teamId !== member.teamId) {
      ungrouped.push(member);
      continue;
    }
    const bucket = groupedByLeader.get(leader.id) ?? [];
    bucket.push({ ...member, isLeader: member.id === leader.id });
    groupedByLeader.set(leader.id, bucket);
  }

  for (const leader of active) {
    if (!groupedByLeader.has(leader.id)) continue;
    const bucket = groupedByLeader.get(leader.id)!;
    if (!bucket.some((member) => member.id === leader.id)) {
      bucket.unshift({ ...leader, leaderId: leader.id, isLeader: true });
    }
    bucket.sort((a, b) => Number(b.isLeader) - Number(a.isLeader) || (a.name ?? "").localeCompare(b.name ?? "", "zh-CN"));
  }

  const leaderIds = new Set(groupedByLeader.keys());
  const groups = Array.from(groupedByLeader.keys())
    .map((leaderId) => {
      const leader = activeById.get(leaderId)!;
      return {
        id: leaderId,
        teamId: leader.teamId!,
        name: `${leader.name?.trim() || "未命名成员"}组`,
        kind: "leader" as const,
        leaderId,
        createdAt: null,
        createdBy: null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  const roster = groups.flatMap((group) => groupedByLeader.get(group.leaderId) ?? []);
  return { ready: true, groups, roster, ungrouped: ungrouped.filter((member) => !leaderIds.has(member.id)) };
}

export type LeaderGroupWriteResult = {
  ok: boolean;
  changed?: boolean | number;
  previous_leader_id?: string | null;
  previous_leader_ids?: Array<string | null>;
  reason?: string;
};

export type AuthenticatedLeaderGroupRpcClient = {
  rpc: (
    functionName: "set_work_leader" | "set_work_leaders",
    args: { p_member_id: string; p_leader_id: string | null } | { p_member_ids: string[]; p_leader_id: string | null },
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

export function parseLeaderGroupWriteResult(value: unknown): LeaderGroupWriteResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as LeaderGroupWriteResult;
}

export function leaderGroupWriteFailure(error: { code?: string; message?: string } | null, result: LeaderGroupWriteResult | null) {
  if (error?.code === "42501") return { status: 403, message: "无权限调整组长分组", code: "FORBIDDEN" };
  if (error?.code === "PGRST202" || error?.code === "42883") return { status: 503, message: "组长分组服务尚未就绪", code: "SERVICE_UNAVAILABLE" };
  const messages: Record<string, { status: number; message: string; code: string }> = {
    unauthenticated: { status: 401, message: "请登录后操作", code: "UNAUTHENTICATED" },
    forbidden: { status: 403, message: "无权限调整组长分组", code: "FORBIDDEN" },
    member_not_found: { status: 404, message: "成员不存在", code: "MEMBER_NOT_FOUND" },
    member_not_active: { status: 403, message: "只能分配在职成员", code: "MEMBER_NOT_ACTIVE" },
    leader_not_active: { status: 403, message: "组长必须是在职成员", code: "LEADER_NOT_ACTIVE" },
    cross_company: { status: 403, message: "不能分配其他公司的成员", code: "CROSS_COMPANY" },
    leader_has_leader: { status: 400, message: "组长不能挂到别的组长下面", code: "LEADER_HAS_LEADER" },
    member_is_leader: { status: 400, message: "已经带人的成员不能再挂到别人下面", code: "MEMBER_IS_LEADER" },
    self_assignment: { status: 400, message: "不能把成员挂到自己下面", code: "SELF_ASSIGNMENT" },
    batch_limit: { status: 400, message: `批量划人一次最多 ${MAX_LEADER_GROUP_BATCH_ASSIGN_USERS} 人`, code: LEADER_GROUP_BATCH_LIMIT_ERROR_CODE },
    invalid_input: { status: 400, message: "组长分组参数不正确", code: "INVALID_INPUT" },
  };
  return messages[result?.reason ?? ""] ?? { status: 500, message: "组长分组调整失败，请刷新后重试", code: "WRITE_FAILED" };
}
