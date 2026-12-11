"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, type ReactNode } from "react";
import { X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Sheet, SheetBody, SheetContent, SheetHeader } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { LeaderboardDialog } from "./leaderboard-dialog";
import { OperatorTab } from "./operator-tab";
import { PersonalCard } from "./personal-card";
import { WriterTab } from "./writer-tab";
import { StaffTab } from "./staff-tab";
import { TalentTab } from "./talent-tab";
import { WorkGroupListTab } from "./work-group-list-tab";
import { WorkGroupDetailView } from "./work-group-detail-view";
import { WorkGroupManageDrawer } from "./work-group-manage-drawer";
import type { WorkGroupDirectoryModel } from "./work-group-directory";
import type { CollaborationDiagnosisDetail, WorkReviewPreviewInfo } from "@/components/admin/collaboration-work-review-link";
import type { EvaluationStandards } from "@/lib/evaluation-standards";
import type { OperatorRow, StaffRow, TalentRow, WriterCandidateRow, WorkGroupViews, WorkGroupRow, WorkGroupRosterMember } from "@/lib/collaboration/types";
import type { TabKey } from "@/lib/collaboration/domain/workbench-state";
import type { CollaborationPersonContext } from "@/lib/collaboration/data/workbench-loader";
import type { CollaborationSortDir } from "@/lib/collaboration/work-group-navigation";
import { prefetchPerson } from "@/app/(app)/admin/collaboration/workbench-prefetch";

function preloadContentDetailDialogModule() {
  return import("@/app/(app)/admin/content/content-detail-dialog");
}

function CollaborationDiagnosisDrawerSkeleton({
  open,
  title,
  onClose,
}: {
  open: boolean;
  title?: string;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-label="协作管理 · 作品诊断"
        className="w-full max-w-full p-0 md:w-[min(820px,60vw)] lg:w-[min(820px,58vw)] md:min-w-[520px] md:max-w-[820px] border-l border-[#E2E2DF] bg-white shadow-claude-dialog overflow-hidden"
      >
        <div className="flex h-full flex-col">
          <SheetHeader className="shrink-0 gap-2 px-4 py-2 sm:px-6">
            <span className="text-[12px] text-[#78716C]">协作管理 · 作品诊断</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭作品诊断"
              className="inline-flex size-7 items-center justify-center rounded-md text-[#78716C] hover:bg-[#EBEBE9] hover:text-[#141413] transition-colors duration-150 cursor-pointer"
            >
              <X className="size-4" aria-hidden />
            </button>
          </SheetHeader>
          <SheetBody className="px-4 pt-3 sm:px-6 space-y-5" role="status" aria-busy="true">
            <div className="space-y-2">
              <h3 className="font-serif text-[20px] leading-[1.30] tracking-tight text-[#141413]">
                {title || "正在载入作品诊断…"}
              </h3>
              <Skeleton className="h-4 w-48 rounded-md" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-20 w-full rounded-xl" />
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Skeleton className="min-h-40 w-full rounded-xl" />
              <Skeleton className="min-h-40 w-full rounded-xl" />
            </div>
            <Skeleton className="h-28 w-full rounded-xl" />
          </SheetBody>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** 切岗位页签加载态：保持白色托盘外框不动，内部展示 6 行等高表格骨架，彻底消灭高度塌陷 */
export function CollaborationRoleTableSkeleton({ rowCount = 6 }: { rowCount?: number }) {
  return (
    <Card
      data-slot="collaboration-tab-skeleton"
      role="status"
      aria-busy="true"
      aria-label="正在加载当前页签数据"
      className="overflow-hidden bg-white p-0 gap-0"
    >
      <div className="flex h-9 items-center justify-between border-b border-[#E2E2DF]/60 bg-[#FCFCFB] px-4">
        <Skeleton className="h-3.5 w-14 rounded-md" />
        <div className="hidden sm:flex items-center gap-5">
          <Skeleton className="h-3.5 w-14 rounded-md" />
          <Skeleton className="h-3.5 w-14 rounded-md" />
          <Skeleton className="h-3.5 w-14 rounded-md" />
          <Skeleton className="h-3.5 w-14 rounded-md" />
          <Skeleton className="h-3.5 w-14 rounded-md" />
        </div>
      </div>
      <div className="divide-y divide-[#E2E2DF]/60 bg-white">
        {Array.from({ length: rowCount }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Skeleton className="size-6 shrink-0 rounded-full" />
              <div className="flex flex-col gap-1">
                <Skeleton className="h-[18px] w-24 rounded-md" />
                <Skeleton className="h-[16px] w-36 rounded-md" />
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-5">
              <Skeleton className="h-4 w-12 rounded-md" />
              <Skeleton className="h-4 w-16 rounded-md" />
              <Skeleton className="h-4 w-14 rounded-md" />
              <Skeleton className="h-4 w-14 rounded-md" />
              <Skeleton className="h-4 w-14 rounded-md" />
            </div>
            <div className="flex sm:hidden flex-col items-end gap-1">
              <Skeleton className="h-4 w-14 rounded-md" />
              <Skeleton className="h-3.5 w-20 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// 视频详情抽屉按需加载：空闲预热 + 加载中由标准右侧抽屉骨架无缝承接，彻底移除全屏黑底转圈遮罩
const ContentDetailDialog = dynamic(
  () => preloadContentDetailDialogModule().then((mod) => mod.ContentDetailDialog),
  {
    ssr: false,
    loading: () => null,
  },
);

interface CollaborationWorkbenchContentProps {
  year: number; month: number; view: "roles" | "teams"; tab: TabKey; sortKey?: string | null; sortDir?: CollaborationSortDir; onSortChange?: (next: { sortKey: string; sortOrder: CollaborationSortDir }) => void;
  activeGroupDetail: WorkGroupViews["details"][number] | null | undefined; groupIdNotFound: boolean; resolvedWorkGroupViews?: WorkGroupViews;
  canManageWorkGroups: boolean; canManageVideos: boolean; currentRawGroups: WorkGroupRow[]; currentRoster: WorkGroupRosterMember[]; actorTeamId: string | null; evaluationStandards: EvaluationStandards;
  manageDrawerOpen: boolean; manageDrawerFocusGroupId: string | null; selectedPersonId: string | null; personRole: TabKey; getPersonRole: (userId: string) => TabKey; workGroupDirectory: WorkGroupDirectoryModel; personCardRefreshKey: number; isLoadingTab: boolean; personContext: CollaborationPersonContext; onRefreshData: () => void; onRefreshTeamsData: () => Promise<void> | void;
  diagnosisDetail: CollaborationDiagnosisDetail | null; openingReportId: string | null; openingDiagnosisPreview?: WorkReviewPreviewInfo | null; leaderboardDialogOpen: boolean; rulesEntry?: ReactNode;
  talents: TalentRow[]; operators: OperatorRow[]; writerStaff: StaffRow[]; editorStaff: StaffRow[]; writerCandidates: WriterCandidateRow[]; isOwnerOrTeamAdmin: boolean; currentUserId?: string | null; restrictToSelf?: boolean; loadFailed: boolean;
  onBackToGroupList: () => void; onOpenManageDrawer: (groupId: string | null) => void; onSelectGroup: (id: string) => void; onSelectPerson: (id: string | null) => void;
  onLeaderboardChange: (open: boolean) => void; onCloseDiagnosis: () => void; onLifecycleChanged: () => void; onCloseManageDrawer: () => void;
  onGroupsChange: (groups: WorkGroupRow[]) => void; onRosterChange: (roster: WorkGroupRosterMember[]) => void;
}

export function CollaborationWorkbenchContent({
  year, month, view, tab, sortKey = null, sortDir = "desc", onSortChange, activeGroupDetail, groupIdNotFound, resolvedWorkGroupViews, canManageWorkGroups, canManageVideos, currentRawGroups, currentRoster, actorTeamId, evaluationStandards, manageDrawerOpen, manageDrawerFocusGroupId, selectedPersonId, personRole, getPersonRole, workGroupDirectory, personCardRefreshKey, diagnosisDetail, openingReportId, openingDiagnosisPreview = null, leaderboardDialogOpen, rulesEntry, talents, operators, writerStaff, editorStaff, writerCandidates, isOwnerOrTeamAdmin, currentUserId = null, restrictToSelf = false, loadFailed, isLoadingTab, personContext, onRefreshData, onRefreshTeamsData, onBackToGroupList, onOpenManageDrawer, onSelectGroup, onSelectPerson, onLeaderboardChange, onCloseDiagnosis, onLifecycleChanged, onCloseManageDrawer, onGroupsChange, onRosterChange,
}: CollaborationWorkbenchContentProps) {
  const evaluationStandardsKey = JSON.stringify(evaluationStandards);
  const isMemberViewer = Boolean(currentUserId && (!isOwnerOrTeamAdmin || restrictToSelf));

  useEffect(() => {
    if (typeof window === "undefined") return;
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleWindow.requestIdleCallback === "function") {
      const id = idleWindow.requestIdleCallback(() => {
        void preloadContentDetailDialogModule().catch(() => undefined);
      }, { timeout: 2000 });
      return () => idleWindow.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => {
      void preloadContentDetailDialogModule().catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const selectedPersonInitialName = useMemo(() => {
    if (!selectedPersonId) return null;
    return (
      talents.find((r) => r.userId === selectedPersonId)?.name ??
      operators.find((r) => r.userId === selectedPersonId)?.name ??
      writerStaff.find((r) => r.userId === selectedPersonId)?.name ??
      editorStaff.find((r) => r.userId === selectedPersonId)?.name ??
      writerCandidates.find((r) => r.userId === selectedPersonId)?.name ??
      activeGroupDetail?.members.find((m) => m.userId === selectedPersonId)?.name ??
      workGroupDirectory.allMembers.find((m) => m.userId === selectedPersonId)?.name ??
      null
    );
  }, [activeGroupDetail, editorStaff, operators, selectedPersonId, talents, workGroupDirectory.allMembers, writerCandidates, writerStaff]);

  return (
    <>
        {/* Tab / View Content 区域 */}
        {/* 切岗位/小组/页签时新内容淡入（规范 §5.2）；key 变化才重放 */}
        <div key={view === "teams" ? `teams-${activeGroupDetail ? "detail" : "list"}` : tab} className="view-fade-in space-y-5">
        {isLoadingTab ? (
          <CollaborationRoleTableSkeleton rowCount={6} />
        ) : loadFailed ? (
          <Alert variant="error">
            <span className="font-normal text-[#1F1E1D]">当前页签的数据没加载出来</span>
            <span className="text-[#78716C]">· 切换页签或刷新后重试</span>
          </Alert>
        ) : view === "teams" ? (
          activeGroupDetail ? (
            <WorkGroupDetailView
              detail={activeGroupDetail}
              sortKey={sortKey}
              sortOrder={sortDir}
              onSortChange={onSortChange}
              canManage={canManageWorkGroups}
              currentUserId={currentUserId}
              evaluationStandards={evaluationStandards}
              onBack={onBackToGroupList}
              onOpenManageDrawer={(groupId) => {
                onOpenManageDrawer(groupId);
              }}
              onSelectPerson={onSelectPerson}
              onPrefetchPerson={(id) => prefetchPerson(id, year, month, getPersonRole(id), evaluationStandardsKey)}
            />
          ) : (
            <>
              {groupIdNotFound && (
                <Alert variant="warning">
                  <span className="font-normal text-[#1F1E1D]">该小队不存在或已解散</span>
                  <span className="text-[#78716C]">· 已返回小队列表</span>
                </Alert>
              )}
              <WorkGroupListTab
                groups={resolvedWorkGroupViews?.groups ?? []}
                ungrouped={resolvedWorkGroupViews?.ungrouped ?? []}
                leaderCandidates={workGroupDirectory.leaderCandidates}
                sortKey={sortKey}
                sortOrder={sortDir}
                onSortChange={onSortChange}
                ready={resolvedWorkGroupViews?.ready ?? true}
                canManage={canManageWorkGroups}
                evaluationStandards={evaluationStandards}
                onOpenManageDrawer={() => {
                  onOpenManageDrawer(null);
                }}
                onRefreshData={onRefreshTeamsData}
                onSelectGroup={onSelectGroup}
              />
            </>
          )
        ) : tab === "talents" ? (
          <TalentTab
            talents={talents}
            sortKey={sortKey}
            sortOrder={sortDir}
            onSortChange={onSortChange}
            rulesEntry={rulesEntry}
            evaluationStandards={evaluationStandards}
            currentUserId={currentUserId}
            isMemberViewer={isMemberViewer}
            onSelectPerson={onSelectPerson}
            onPrefetchPerson={(id) => prefetchPerson(id, year, month, getPersonRole(id), evaluationStandardsKey)}
          />
        ) : tab === "operators" ? (
          <OperatorTab
            operators={operators}
            sortKey={sortKey}
            sortOrder={sortDir}
            onSortChange={onSortChange}
            evaluationStandards={evaluationStandards}
            currentUserId={currentUserId}
            isMemberViewer={isMemberViewer}
            onSelectPerson={onSelectPerson}
            onPrefetchPerson={(id) => prefetchPerson(id, year, month, getPersonRole(id), evaluationStandardsKey)}
          />
        ) : tab === "writers" ? (
          <WriterTab
            rows={writerStaff}
            sortKey={sortKey}
            sortOrder={sortDir}
            onSortChange={onSortChange}
            candidates={writerCandidates}
            canCertify={isOwnerOrTeamAdmin && !loadFailed}
            rulesEntry={rulesEntry}
            evaluationStandards={evaluationStandards}
            currentUserId={currentUserId}
            isMemberViewer={isMemberViewer}
            onSelectPerson={onSelectPerson}
            onPrefetchPerson={(id) => prefetchPerson(id, year, month, getPersonRole(id), evaluationStandardsKey)}
            onRefreshData={onRefreshData}
          />
        ) : (
          <StaffTab
            rows={editorStaff}
            sortKey={sortKey}
            sortOrder={sortDir}
            onSortChange={onSortChange}
            role="editor"
            currentUserId={currentUserId}
            isMemberViewer={isMemberViewer}
            onSelectPerson={onSelectPerson}
            onPrefetchPerson={(id) => prefetchPerson(id, year, month, getPersonRole(id), evaluationStandardsKey)}
          />
        )}
        </div>

        {/* 账号表现榜中心弹窗 */}
        <LeaderboardDialog
          open={leaderboardDialogOpen}
          onOpenChange={onLeaderboardChange}
          year={year}
          month={month}
        />

        {/* 个人档案卡对话框（第 0ms 即滑出抽屉外壳展示已有姓名与等高骨架，内嵌作品诊断子视图支持单抽屉视口平滑长宽） */}
        <PersonalCard
          userId={selectedPersonId}
          initialName={selectedPersonInitialName}
          year={year}
          month={month}
          activeTab={personRole}
          ownAccountIds={personContext.ownAccountIds}
          operatorAccounts={personContext.operatorAccounts}
          refreshTrigger={personCardRefreshKey}
          diagnosisDetail={selectedPersonId ? diagnosisDetail : null}
          openingDiagnosisPreview={selectedPersonId && openingReportId ? openingDiagnosisPreview : null}
          evaluationStandards={evaluationStandards}
          onCloseDiagnosis={() => onCloseDiagnosis()}
          canManageVideos={canManageVideos}
          onLifecycleChanged={onLifecycleChanged}
          onClose={() => {
            onSelectPerson(null);
            onCloseDiagnosis();
          }}
        />

        {/* 视频诊断独立抽屉第 0ms 外壳：数据未返回前立即滑出展示标题与等高骨架 */}
        {!diagnosisDetail && Boolean(openingReportId) && !selectedPersonId && (
          <CollaborationDiagnosisDrawerSkeleton
            open={true}
            title={openingDiagnosisPreview?.title}
            onClose={onCloseDiagnosis}
          />
        )}

        {/* 视频诊断独立抽屉：仅在从员工看板等非档案卡直接点击作品时独立滑出 */}
        {diagnosisDetail && !selectedPersonId && (
          <ContentDetailDialog
            open={true}
            onOpenChange={(open) => {
              if (!open) onCloseDiagnosis();
            }}
            video={diagnosisDetail.video}
            snapshot={diagnosisDetail.snapshot}
            contentQuality={diagnosisDetail.contentQuality ?? null}
            topicKind={diagnosisDetail.topicKind ?? null}
            evaluationStandards={evaluationStandards}
            canOperateLifecycle={canManageVideos}
            canPurge={false}
            titlePrefix="协作管理"
            onLifecycleChanged={onLifecycleChanged}
          />
        )}

        {/* 分组管理抽屉 */}
        {canManageWorkGroups && (
          <WorkGroupManageDrawer
            open={manageDrawerOpen}
            onClose={onCloseManageDrawer}
            groups={currentRawGroups}
            roster={currentRoster}
            views={resolvedWorkGroupViews}
            directory={workGroupDirectory}
            teamId={actorTeamId}
            initialSelectedGroupId={manageDrawerFocusGroupId}
            onMutationSuccess={onRefreshTeamsData}
            onGroupsChange={onGroupsChange}
            onRosterChange={onRosterChange}
          />
        )}

    </>
  );
}
