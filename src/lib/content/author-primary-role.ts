import type { PersonProfileRole } from "@/lib/collaboration/domain/person-profile-rules";
import type { CollaborationReport } from "@/lib/collaboration/domain/types";

type RoleReport = Pick<CollaborationReport,
  "id" | "video_id" | "account_id" | "script_author_user_id" | "operator_user_id" | "video_editor_user_id">;

/** 调用方只传当前可见范围内、统计起日至今日的未作废历史作品。 */
export function resolveAuthorPrimaryRole(input: {
  userId: string;
  reports: readonly RoleReport[];
  ownAccountIds: readonly string[];
  writerCertified: boolean;
}): PersonProfileRole | null {
  const ownAccounts = new Set(input.ownAccountIds);
  const works = { talent: new Set<string>(), writer: new Set<string>(), operator: new Set<string>(), editor: new Set<string>() };
  for (const report of input.reports) {
    const key = report.video_id ?? report.id;
    const owned = ownAccounts.has(report.account_id);
    if (owned) works.talent.add(key);
    if (report.script_author_user_id === input.userId) works.writer.add(key);
    if (!owned && report.operator_user_id === input.userId) works.operator.add(key);
    if (!owned && report.video_editor_user_id === input.userId) works.editor.add(key);
  }
  const roles = Object.keys(works) as PersonProfileRole[];
  const maximum = Math.max(...roles.map(role => works[role].size));
  const winners = roles.filter(role => works[role].size === maximum);
  if (maximum > 0 && winners.length === 1) return winners[0];
  if (input.writerCertified) return "writer";
  if (ownAccounts.size > 0) return "talent";
  if (works.operator.size > 0) return "operator";
  if (works.editor.size > 0) return "editor";
  return null;
}
