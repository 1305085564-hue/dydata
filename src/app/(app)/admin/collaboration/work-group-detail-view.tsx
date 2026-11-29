"use client";

import { useMemo } from "react";
import { ChevronLeft, Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { DeskStudyIllustration } from "@/components/editorial/editorial-illustrations";
import { teamMetricColumns } from "./collaboration-quality-hints";
import { RoleTable } from "./role-table";
import { goodExcellentText } from "./talent-tab";
import {
  formatBigNumber,
  type WorkGroupDetailView as WorkGroupDetailViewType,
  type WorkGroupMemberRow,
} from "@/lib/collaboration/types";
import type { EvaluationStandards } from "@/lib/evaluation-standards";
import { useCollaborationDetailMode } from "@/lib/table-view-mode";

interface WorkGroupDetailViewProps {
  detail: WorkGroupDetailViewType;
  canManage?: boolean;
  currentUserId?: string | null;
  evaluationStandards?: EvaluationStandards;
  sortKey?: string | null;
  sortOrder?: "asc" | "desc";
  onSortChange?: (next: { sortKey: string; sortOrder: "asc" | "desc" }) => void;
  onBack: () => void;
  onOpenManageDrawer?: (groupId: string) => void;
  onSelectPerson: (userId: string) => void;
  onPrefetchPerson?: (userId: string) => void;
}

/**
 * 小队详情：标题即该组本月的结论，表头下一行是「全队合计」，下面组长固定首位、其余按指标排序。
 * 混编组内每位成员行标出岗位事实标签（达人/文案/运营/剪辑），零产出成员照常出行。
 */
export function WorkGroupDetailView({
  detail,
  canManage = false,
  currentUserId = null,
  evaluationStandards,
  sortKey = null,
  sortOrder = "desc",
  onSortChange,
  onBack,
  onOpenManageDrawer,
  onSelectPerson,
  onPrefetchPerson,
}: WorkGroupDetailViewProps) {
  const { summary, members } = detail;
  const { showDetail } = useCollaborationDetailMode();

  const withQuality = summary.contentQuality !== null || members.some((m) => m.contentQuality !== null);
  const columns = useMemo(
    () => teamMetricColumns<WorkGroupMemberRow>({ showDetail, withQuality, standards: evaluationStandards }),
    [showDetail, withQuality, evaluationStandards],
  );

  const summaryRow: WorkGroupMemberRow = useMemo(
    () => ({ ...summary.aggregate, userId: summary.id, name: "全队合计", contentQuality: summary.contentQuality }),
    [summary],
  );

  const headline = [
    summary.memberCount > 0 ? `${summary.memberCount} 人 · 含组长` : "0 人",
    `本月 ${summary.aggregate.reportCount} 篇`,
    summary.contentQuality ? goodExcellentText(summary.contentQuality) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="-ml-2 inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-[#78716C] hover:bg-[#EBEBE9] hover:text-[#141413] transition-colors duration-150 cursor-pointer"
          >
            <ChevronLeft className="size-3.5" aria-hidden />
            全部小队
          </button>
          <h2 className="font-serif text-[20px] leading-[1.30] tracking-tight text-[#141413]">{summary.name}</h2>
          <p className="text-[12px] text-[#78716C] tabular-nums">{headline}</p>
        </div>
        {canManage && onOpenManageDrawer && (
          <button
            type="button"
            onClick={() => onOpenManageDrawer(summary.id)}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[14px] text-[#1F1E1D] hover:bg-[#EBEBE9] transition-colors duration-150 cursor-pointer"
          >
            <Users className="size-3.5 text-[#78716C]" aria-hidden />
            调整分组
          </button>
        )}
      </header>

      {members.length === 0 ? (
        <EmptyState
          className="py-16"
          illustration={<DeskStudyIllustration size={80} />}
          title="这支小队还没有成员"
          description={canManage ? "点右上角「调整分组」把成员划入该组。" : "管理者划分成员后，会在这里显示。"}
        />
      ) : (
        <div className="space-y-2">
          <RoleTable
            rows={members}
            columns={columns}
            defaultSortKey="totalPlay"
            sortKey={sortKey}
            sortOrder={sortOrder}
            onSortChange={onSortChange}
            summary={{ name: "全队合计", sub: "比率按全队作品合计重算", row: summaryRow }}
            getId={(row) => row.userId}
            getName={(row) => row.name}
            isPinnedFirst={(row) => Boolean(row.isLeader)}
            getNameBadge={(row) =>
              row.isLeader ? (
                <span className="ml-1 inline-flex shrink-0 items-center rounded-md bg-[#F1F1F0] px-1.5 py-0 text-[12px] text-[#141413]">
                  组长
                </span>
              ) : null
            }
            getSub={(row) =>
              row.roleLabels && row.roleLabels.length > 0 ? (
                <>
                  {row.roleLabels.map((label) => (
                    <span
                      key={label}
                      className="inline-flex items-center rounded-md bg-[#F1F1F0] px-1.5 py-0 text-[12px] leading-[1.50] text-[#78716C]"
                    >
                      {label}
                    </span>
                  ))}
                </>
              ) : null
            }
            isZero={(row) => row.reportCount === 0}
            getMobileSummary={(row) => ({
              primary: formatBigNumber(row.totalPlay),
              secondary: row.contentQuality
                ? `${row.reportCount} 篇 · ${goodExcellentText(row.contentQuality)}`
                : `${row.reportCount} 篇`,
            })}
            currentUserId={currentUserId}
            onSelectPerson={onSelectPerson}
            onPrefetchPerson={onPrefetchPerson}
          />
        </div>
      )}
    </div>
  );
}
