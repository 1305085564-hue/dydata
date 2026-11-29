"use client";

import { useMemo, useState } from "react";
import { Users } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { InitialAvatar } from "@/components/ui/initial-avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CompassConstellationIllustration, DeskStudyIllustration } from "@/components/editorial/editorial-illustrations";
import { teamMetricColumns } from "./collaboration-quality-hints";
import { goodExcellentText } from "./talent-tab";
import { RoleTable } from "./role-table";
import { assignWorkGroupMemberAction } from "./work-group-actions";
import { buildQuickLeaderCandidates, type LeaderCandidateOption } from "./work-group-directory";
import { formatBigNumber, type WorkGroupSummaryRow, type WorkGroupViews } from "@/lib/collaboration/types";
import type { EvaluationStandards } from "@/lib/evaluation-standards";
import { useCollaborationDetailMode } from "@/lib/table-view-mode";

type UngroupedMember = NonNullable<WorkGroupViews["ungrouped"]>[number];

interface WorkGroupListTabProps {
  groups: WorkGroupSummaryRow[];
  ungrouped?: UngroupedMember[];
  leaderCandidates?: LeaderCandidateOption[];
  ready?: boolean;
  canManage?: boolean;
  evaluationStandards?: EvaluationStandards;
  sortKey?: string | null;
  sortOrder?: "asc" | "desc";
  onSortChange?: (next: { sortKey: string; sortOrder: "asc" | "desc" }) => void;
  onOpenManageDrawer?: () => void;
  onRefreshData?: () => Promise<void> | void;
  onSelectGroup: (groupId: string) => void;
}

/** 表格一行 = 组长分组的合计指标 + 组名、人数（拍平成与岗位表同形的行）。 */
type GroupRow = WorkGroupSummaryRow["aggregate"] & {
  id: string;
  name: string;
  memberCount: number;
  contentQuality: WorkGroupSummaryRow["contentQuality"];
};

/**
 * 小队列表：一行一个组长分组，点一行进该组详情；下方分区展示未分组成员。
 * 和四张岗位表同一套表格：列名、口径、悬停说明一致，窄屏改成列表。
 */
export function WorkGroupListTab({
  groups,
  ungrouped = [],
  leaderCandidates,
  ready = true,
  canManage = false,
  evaluationStandards,
  sortKey = null,
  sortOrder = "desc",
  onSortChange,
  onOpenManageDrawer,
  onRefreshData,
  onSelectGroup,
}: WorkGroupListTabProps) {
  const { showDetail } = useCollaborationDetailMode();
  const [assigningUserId, setAssigningUserId] = useState<string | null>(null);
  const [quickAssignError, setQuickAssignError] = useState<string | null>(null);

  const rows = useMemo<GroupRow[]>(
    () =>
      groups.map((group) => ({
        ...group.aggregate,
        id: group.id,
        name: group.name,
        memberCount: group.memberCount,
        contentQuality: group.contentQuality,
      })),
    [groups],
  );

  const withQuality = groups.some((group) => group.contentQuality !== null);
  const columns = useMemo(
    () => teamMetricColumns<GroupRow>({ showDetail, withQuality, standards: evaluationStandards }),
    [showDetail, withQuality, evaluationStandards],
  );

  const resolvedCandidates = useMemo(
    () => leaderCandidates ?? buildQuickLeaderCandidates({ groups, ungrouped }),
    [leaderCandidates, groups, ungrouped],
  );

  const handleQuickAssign = async (member: UngroupedMember, targetLeaderId: string | null) => {
    if (!targetLeaderId || assigningUserId) return;
    const candidate = resolvedCandidates.find((item) => item.leaderId === targetLeaderId);
    setAssigningUserId(member.userId);
    setQuickAssignError(null);
    try {
      const result = await assignWorkGroupMemberAction({
        groupId: targetLeaderId,
        userId: member.userId,
      });
      if (!result.ok) {
        setQuickAssignError(result.message);
        toast.error(result.message);
        return;
      }
      const targetName = candidate?.groupName ?? "目标分组";
      toast.success(`已将 ${member.name} 划入${targetName}`);
      await onRefreshData?.();
    } catch {
      const fallback = "分组调整失败，请刷新后重试";
      setQuickAssignError(fallback);
      toast.error(fallback);
    } finally {
      setAssigningUserId(null);
    }
  };

  if (!ready) {
    return (
      <EmptyState
        illustration={<CompassConstellationIllustration size={96} />}
        title="小队功能还在上线中"
        description="上线后就能在这里按组长分组看本月数据。"
      />
    );
  }

  return (
    <div className="space-y-5">
      {groups.length === 0 ? (
        <EmptyState
          illustration={<DeskStudyIllustration size={96} />}
          title="本月还没有分组"
          description={
            canManage
              ? ungrouped.length > 0
                ? "给成员指定组长后，系统会自动形成「某某组」；也可以直接在下方未分组名单里点选补挂。"
                : "目前没有可分组的在职成员。"
              : "组长分组准备就绪后，会在这里显示。"
          }
          action={
            canManage && ungrouped.length > 0 && onOpenManageDrawer
              ? { label: "调整分组", onClick: onOpenManageDrawer }
              : undefined
          }
        />
      ) : (
        <RoleTable
          rows={rows}
          columns={columns}
          defaultSortKey="totalPlay"
          sortKey={sortKey}
          sortOrder={sortOrder}
          onSortChange={onSortChange}
          nameLabel="小队"
          showAvatar={false}
          getId={(row) => row.id}
          getName={(row) => row.name}
          getSub={(row) => (row.memberCount > 0 ? `${row.memberCount} 人 · 含组长` : "0 人")}
          isZero={(row) => row.reportCount === 0}
          rowAriaLabel={(row) => `进入${row.name}详情`}
          getMobileSummary={(row) => ({
            primary: formatBigNumber(row.totalPlay),
            secondary: row.contentQuality
              ? `${row.reportCount} 篇 · ${goodExcellentText(row.contentQuality)}`
              : `${row.reportCount} 篇`,
          })}
          onSelectPerson={onSelectGroup}
        />
      )}

      {ungrouped.length > 0 && (
        <section aria-labelledby="work-group-ungrouped-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 id="work-group-ungrouped-heading" className="text-[14px] leading-[1.40] text-[#141413]">
                  未分组
                </h2>
                <Badge className="border-transparent bg-[#F1F1F0] text-[#78716C] tabular-nums">
                  {ungrouped.length} 人
                </Badge>
              </div>
              <p className="text-[12px] leading-[1.50] text-[#78716C]">
                未指定组长的在职成员（含剪辑、辅助运营或原组长已离职）
              </p>
            </div>
            {canManage && onOpenManageDrawer && (
              <Button variant="outline" size="m" onClick={onOpenManageDrawer}>
                <Users className="size-3.5 text-[#78716C]" aria-hidden />
                调整分组
              </Button>
            )}
          </div>

          {quickAssignError && (
            <Alert variant="error">
              <span className="text-[#1F1E1D]">{quickAssignError}</span>
            </Alert>
          )}

          <Card className="overflow-hidden p-0 gap-0">
            <ul className="divide-y divide-[#E2E2DF]/60">
              {ungrouped.map((member) => {
                const options = resolvedCandidates.filter((item) => item.leaderId !== member.userId);
                const busy = assigningUserId === member.userId;
                return (
                  <li
                    key={member.userId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 transition-colors duration-150 hover:bg-[#F7F7F6]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <InitialAvatar name={member.name} size="xs" />
                      <span className="truncate text-[14px] leading-[1.40] text-[#141413]">
                        {member.name}
                      </span>
                      {member.roleLabels.length > 0 && (
                        <span className="flex flex-wrap items-center gap-1">
                          {member.roleLabels.map((label) => (
                            <Badge
                              key={label}
                              className="border-transparent bg-[#F1F1F0] text-[#78716C]"
                            >
                              {label}
                            </Badge>
                          ))}
                        </span>
                      )}
                    </div>

                    {canManage && (
                      <div className="shrink-0">
                        {options.length > 0 ? (
                          <Select
                            value=""
                            disabled={Boolean(assigningUserId)}
                            onValueChange={(value) => {
                              void handleQuickAssign(member, value);
                            }}
                          >
                            <SelectTrigger
                              aria-label={`为${member.name}指定组长`}
                              className="h-7 w-fit min-w-[144px] border-[#E2E2DF] bg-white px-2.5 text-[12px] text-[#1F1E1D] shadow-input hover:bg-[#F7F7F6]"
                            >
                              <SelectValue placeholder={busy ? "正在调整…" : "划给组长"} />
                            </SelectTrigger>
                            <SelectContent>
                              {options.map((option) => (
                                <SelectItem
                                  key={option.leaderId}
                                  value={option.leaderId}
                                  className="text-[13px]"
                                >
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <span className="text-[12px] text-[#A8A29E]">需另有成员才可分组</span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}
