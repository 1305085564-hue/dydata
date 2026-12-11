import type { ProfileSummary } from "../types";

export const MEMBER_ARCHIVE_BATCH_SIZE = 3;

export type MemberArchiveResult = { id: string; error?: string };

export async function archiveMemberGroups(
  ids: readonly string[],
  archiveGroup: (group: string[]) => Promise<MemberArchiveResult[]>,
  onProgress: (completed: number, total: number) => void,
) {
  const results: MemberArchiveResult[] = [];
  for (let offset = 0; offset < ids.length; offset += MEMBER_ARCHIVE_BATCH_SIZE) {
    const group = ids.slice(offset, offset + MEMBER_ARCHIVE_BATCH_SIZE);
    try {
      results.push(...await archiveGroup(group));
    } catch {
      results.push(...group.map((id) => ({ id, error: "未能确认归档结果，请刷新后重试" })));
    }
    onProgress(results.length, ids.length);
  }
  return {
    successIds: results.filter((result) => !result.error).map((result) => result.id),
    failures: results.filter((result) => Boolean(result.error)),
  };
}

export function projectArchivedMember(profile: ProfileSummary, reason: string): ProfileSummary {
  return {
    ...profile,
    membership_status: "archived",
    archived_at: new Date().toISOString(),
    archive_reason: reason,
    archive_snapshot: {
      team_id: profile.team_id,
      team_name: profile.team_name,
      role: profile.role,
      company_role: profile.company_role ?? null,
    },
    team_id: null,
    team_name: null,
  };
}
