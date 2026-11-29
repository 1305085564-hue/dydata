import type {
  LeaderGroupRoleLabel,
  LeaderGroupRosterMember,
  LeaderGroupRow,
} from "@/lib/collaboration/leader-groups";
import type { WorkGroupSummaryRow, WorkGroupViews } from "@/lib/collaboration/types";

export interface NormalizedWorkGroupMember {
  userId: string;
  name: string;
  teamId: string | null;
  leaderId: string | null;
  isLeader: boolean;
  groupName: string | null;
  roleLabels: LeaderGroupRoleLabel[];
}

export interface WorkGroupSectionModel {
  leaderId: string;
  groupName: string;
  members: NormalizedWorkGroupMember[];
}

export interface LeaderCandidateOption {
  leaderId: string;
  name: string;
  groupName: string;
  status: "current_leader" | "ungrouped" | "member_in_group";
  currentGroupName: string | null;
  label: string;
}

export interface WorkGroupDirectoryModel {
  sections: WorkGroupSectionModel[];
  ungrouped: NormalizedWorkGroupMember[];
  allMembers: NormalizedWorkGroupMember[];
  leaderCandidates: LeaderCandidateOption[];
}

const ROLE_ORDER: LeaderGroupRoleLabel[] = ["达人", "文案", "运营", "剪辑"];

function mergeRoleLabels(
  first?: readonly LeaderGroupRoleLabel[] | null,
  second?: readonly LeaderGroupRoleLabel[] | null,
): LeaderGroupRoleLabel[] {
  const seen = new Set<LeaderGroupRoleLabel>();
  for (const label of first ?? []) seen.add(label);
  for (const label of second ?? []) seen.add(label);
  return ROLE_ORDER.filter((label) => seen.has(label));
}

export function formatLeaderGroupName(leaderName: string | null | undefined): string {
  return `${leaderName?.trim() || "未命名成员"}组`;
}

/**
 * 将协作视图与组长目录归一化为面板与未分组区共用的唯一数据结构：
 * - 组内成员按组长首位、其余按姓名排布
 * - 未分组成员的有效 leaderId 一律视为 null（离职组长的残留编号不当作有效归属）
 * - 候选组长列出全部在职成员，清晰标注「当前已是组长」「新设组长」「已在某某组下」
 */
export function buildWorkGroupDirectoryModel(input: {
  views?: WorkGroupViews | null;
  rawGroups?: readonly LeaderGroupRow[] | null;
  roster?: readonly LeaderGroupRosterMember[] | null;
}): WorkGroupDirectoryModel {
  const views = input.views ?? null;
  const rawGroups = input.rawGroups ?? [];
  const roster = input.roster ?? [];

  const groupNameByLeader: Record<string, string> = Object.create(null);
  const sectionOrder: string[] = [];
  const registerGroup = (leaderId: string, name: string) => {
    if (!groupNameByLeader[leaderId]) sectionOrder.push(leaderId);
    groupNameByLeader[leaderId] = name;
  };

  for (const group of views?.groups ?? []) {
    registerGroup(group.leaderId ?? group.id, group.name);
  }
  for (const group of rawGroups) {
    registerGroup(group.leaderId ?? group.id, group.name);
  }

  const membersById: Record<string, NormalizedWorkGroupMember> = Object.create(null);

  for (const detail of views?.details ?? []) {
    const leaderId = detail.summary.leaderId ?? detail.summary.id;
    registerGroup(leaderId, detail.summary.name);
    for (const member of detail.members) {
      membersById[member.userId] = {
        userId: member.userId,
        name: member.name.trim() || "未命名成员",
        teamId: detail.summary.teamId ?? null,
        leaderId,
        isLeader: Boolean(member.isLeader || member.userId === leaderId),
        groupName: detail.summary.name,
        roleLabels: mergeRoleLabels(member.roleLabels),
      };
    }
  }

  for (const member of roster) {
    const leaderId = member.leaderId ?? null;
    if (!leaderId || !groupNameByLeader[leaderId]) continue;
    const existing = membersById[member.id];
    const name = member.name?.trim() || existing?.name || "未命名成员";
    membersById[member.id] = {
      userId: member.id,
      name,
      teamId: member.teamId ?? existing?.teamId ?? null,
      leaderId,
      isLeader: Boolean(existing?.isLeader || member.isLeader || member.id === leaderId),
      groupName: groupNameByLeader[leaderId],
      roleLabels: mergeRoleLabels(existing?.roleLabels, member.roleLabels),
    };
  }

  for (const member of views?.ungrouped ?? []) {
    const existing = membersById[member.userId];
    if (existing && existing.leaderId) continue;
    membersById[member.userId] = {
      userId: member.userId,
      name: member.name.trim() || existing?.name || "未命名成员",
      teamId: member.teamId ?? existing?.teamId ?? null,
      leaderId: null,
      isLeader: false,
      groupName: null,
      roleLabels: mergeRoleLabels(existing?.roleLabels, member.roleLabels),
    };
  }

  const allMembers = Object.values(membersById);
  const groupedBuckets: Record<string, NormalizedWorkGroupMember[]> = Object.create(null);
  const ungrouped: NormalizedWorkGroupMember[] = [];

  for (const member of allMembers) {
    if (member.leaderId && groupNameByLeader[member.leaderId]) {
      const list = groupedBuckets[member.leaderId] ?? (groupedBuckets[member.leaderId] = []);
      list.push(member);
    } else {
      ungrouped.push(member);
    }
  }

  const sections: WorkGroupSectionModel[] = sectionOrder
    .map((leaderId) => {
      const members = (groupedBuckets[leaderId] ?? []).slice().sort(
        (a, b) => Number(b.isLeader) - Number(a.isLeader) || a.name.localeCompare(b.name, "zh-CN"),
      );
      return {
        leaderId,
        groupName: groupNameByLeader[leaderId],
        members,
      };
    })
    .filter((section) => section.members.length > 0)
    .sort((a, b) => a.groupName.localeCompare(b.groupName, "zh-CN"));

  ungrouped.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  const candidateList: LeaderCandidateOption[] = allMembers.map((member) => {
    const groupName = member.isLeader && member.groupName
      ? member.groupName
      : formatLeaderGroupName(member.name);
    if (member.isLeader) {
      return {
        leaderId: member.userId,
        name: member.name,
        groupName,
        status: "current_leader",
        currentGroupName: member.groupName,
        label: `${groupName}（当前已是组长）`,
      };
    }
    if (member.leaderId && member.groupName) {
      return {
        leaderId: member.userId,
        name: member.name,
        groupName,
        status: "member_in_group",
        currentGroupName: member.groupName,
        label: `${member.name}（已被挂在${member.groupName}下）`,
      };
    }
    return {
      leaderId: member.userId,
      name: member.name,
      groupName,
      status: "ungrouped",
      currentGroupName: null,
      label: `${groupName}（${member.name} · 设为组长）`,
    };
  });

  const statusRank: Record<LeaderCandidateOption["status"], number> = {
    current_leader: 0,
    ungrouped: 1,
    member_in_group: 2,
  };
  candidateList.sort(
    (a, b) => statusRank[a.status] - statusRank[b.status] || a.name.localeCompare(b.name, "zh-CN"),
  );

  return { sections, ungrouped, allMembers, leaderCandidates: candidateList };
}

/** 仅依据列表页 props 构建未分组快捷补挂时的候选组长（用于测试或直接挂载）。 */
export function buildQuickLeaderCandidates(input: {
  groups: readonly WorkGroupSummaryRow[];
  ungrouped: readonly NonNullable<WorkGroupViews["ungrouped"]>[number][];
}): LeaderCandidateOption[] {
  const candidates: LeaderCandidateOption[] = [];
  const seen = new Set<string>();

  for (const group of input.groups) {
    const leaderId = group.leaderId ?? group.id;
    if (seen.has(leaderId)) continue;
    seen.add(leaderId);
    const leaderName = group.name.endsWith("组") ? group.name.slice(0, -1) : group.name;
    candidates.push({
      leaderId,
      name: leaderName || group.name,
      groupName: group.name,
      status: "current_leader",
      currentGroupName: group.name,
      label: `${group.name}（当前已是组长）`,
    });
  }

  for (const member of input.ungrouped) {
    if (seen.has(member.userId)) continue;
    seen.add(member.userId);
    const groupName = formatLeaderGroupName(member.name);
    candidates.push({
      leaderId: member.userId,
      name: member.name,
      groupName,
      status: "ungrouped",
      currentGroupName: null,
      label: `${groupName}（${member.name} · 设为组长）`,
    });
  }

  const statusRank: Record<LeaderCandidateOption["status"], number> = {
    current_leader: 0,
    ungrouped: 1,
    member_in_group: 2,
  };
  return candidates.sort(
    (a, b) => statusRank[a.status] - statusRank[b.status] || a.name.localeCompare(b.name, "zh-CN"),
  );
}
