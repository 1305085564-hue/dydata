"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader } from "@/components/ui/sheet";
import {
  MAX_LEADER_GROUP_BATCH_ASSIGN_USERS,
  type LeaderGroupRosterMember as WorkGroupRosterMember,
  type LeaderGroupRow as WorkGroupRow,
} from "@/lib/collaboration/leader-groups";
import type { WorkGroupViews } from "@/lib/collaboration/types";
import {
  assignLeaderMembersAction,
  assignWorkGroupMemberAction,
  unassignWorkGroupMemberAction,
} from "./work-group-actions";
import {
  buildWorkGroupDirectoryModel,
  type NormalizedWorkGroupMember,
  type WorkGroupDirectoryModel,
} from "./work-group-directory";
import {
  WORK_GROUP_CURRENT_LEADER_VALUE,
  WORK_GROUP_UNGROUPED_VALUE,
  WorkGroupManageSection,
} from "./work-group-manage-section";

export interface WorkGroupManageDrawerProps {
  open: boolean;
  onClose: () => void;
  groups: WorkGroupRow[];
  roster: WorkGroupRosterMember[];
  views?: WorkGroupViews | null;
  directory?: WorkGroupDirectoryModel;
  teamId?: string | null;
  initialSelectedGroupId?: string | null;
  onMutationSuccess?: () => Promise<void> | void;
  onGroupsChange?: (groups: WorkGroupRow[]) => void;
  onRosterChange?: (roster: WorkGroupRosterMember[]) => void;
}

export interface WorkGroupManageActions {
  assignMember: typeof assignWorkGroupMemberAction;
  unassignMember: typeof unassignWorkGroupMemberAction;
  assignBatch: typeof assignLeaderMembersAction;
}

const DEFAULT_ACTIONS: WorkGroupManageActions = {
  assignMember: assignWorkGroupMemberAction,
  unassignMember: unassignWorkGroupMemberAction,
  assignBatch: assignLeaderMembersAction,
};

export function WorkGroupManagePanel({
  groups,
  roster,
  views = null,
  directory: providedDirectory,
  initialSelectedGroupId = null,
  onClose,
  onMutationSuccess,
  actions = DEFAULT_ACTIONS,
}: Omit<WorkGroupManageDrawerProps, "open"> & { actions?: WorkGroupManageActions }) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [batchLeaderId, setBatchLeaderId] = useState<string>("");
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [isBatchSubmitting, setIsBatchSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const directory = useMemo(
    () => providedDirectory ?? buildWorkGroupDirectoryModel({ views, rawGroups: groups, roster }),
    [providedDirectory, views, groups, roster],
  );

  const validUserIdSet = useMemo(
    () => new Set(directory.allMembers.map((member) => member.userId)),
    [directory.allMembers],
  );
  const activeSelectedIds = useMemo(
    () => selectedUserIds.filter((id) => validUserIdSet.has(id)),
    [selectedUserIds, validUserIdSet],
  );
  const selectedIdSet = useMemo(() => new Set(activeSelectedIds), [activeSelectedIds]);
  const keyword = searchQuery.trim().toLowerCase();

  const orderedSections = useMemo(() => {
    const list = directory.sections.slice();
    if (initialSelectedGroupId) {
      list.sort((a, b) => Number(b.leaderId === initialSelectedGroupId) - Number(a.leaderId === initialSelectedGroupId));
    }
    if (!keyword) return list;
    return list
      .map((section) => {
        const groupMatched = section.groupName.toLowerCase().includes(keyword);
        const members = groupMatched
          ? section.members
          : section.members.filter((member) => member.name.toLowerCase().includes(keyword));
        return { ...section, members };
      })
      .filter((section) => section.members.length > 0);
  }, [directory.sections, initialSelectedGroupId, keyword]);

  const filteredUngrouped = useMemo(() => {
    if (!keyword) return directory.ungrouped;
    return directory.ungrouped.filter((member) => member.name.toLowerCase().includes(keyword));
  }, [directory.ungrouped, keyword]);

  const isAnyPending = Boolean(busyUserId) || isBatchSubmitting;
  const exceedsBatchLimit = activeSelectedIds.length > MAX_LEADER_GROUP_BATCH_ASSIGN_USERS;
  const hasSearchEmpty = Boolean(keyword) && orderedSections.length === 0 && filteredUngrouped.length === 0;

  const toggleSelectUser = (userId: string, checked: boolean) => {
    setSelectedUserIds((prev) => {
      if (checked) return prev.includes(userId) ? prev : [...prev, userId];
      return prev.filter((id) => id !== userId);
    });
  };

  const toggleSelectMany = (userIds: string[]) => {
    if (userIds.length === 0) return;
    const allChecked = userIds.every((id) => selectedIdSet.has(id));
    setSelectedUserIds((prev) => {
      if (allChecked) {
        const removeSet = new Set(userIds);
        return prev.filter((id) => !removeSet.has(id));
      }
      return Array.from(new Set([...prev, ...userIds]));
    });
  };

  const handleSingleChange = async (member: NormalizedWorkGroupMember, nextValue: string | null) => {
    if (!nextValue || nextValue === WORK_GROUP_CURRENT_LEADER_VALUE || isAnyPending) return;
    if (nextValue === member.leaderId && !member.isLeader) return;
    setErrorMessage(null);
    setBusyUserId(member.userId);
    try {
      if (nextValue === WORK_GROUP_UNGROUPED_VALUE) {
        if (!member.leaderId) return;
        const result = await actions.unassignMember({ groupId: member.leaderId, userId: member.userId });
        if (!result.ok) {
          setErrorMessage(result.message);
          toast.error(result.message);
          return;
        }
        toast.success(`已将 ${member.name} 移回未分组`);
        await onMutationSuccess?.();
        return;
      }

      const target = directory.leaderCandidates.find((item) => item.leaderId === nextValue);
      const result = await actions.assignMember({ groupId: nextValue, userId: member.userId });
      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }
      const targetGroupName = target?.groupName ?? "目标分组";
      const feedback = result.value.replacedGroupName
        ? `已将 ${member.name} 从${result.value.replacedGroupName}调至${targetGroupName}`
        : `已将 ${member.name} 划入${targetGroupName}`;
      toast.success(feedback);
      await onMutationSuccess?.();
    } catch {
      const fallback = "分组调整失败，请刷新后重试";
      setErrorMessage(fallback);
      toast.error(fallback);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleBatchSubmit = async () => {
    if (!batchLeaderId || activeSelectedIds.length === 0 || isAnyPending) return;
    setErrorMessage(null);
    setIsBatchSubmitting(true);
    try {
      const target = directory.leaderCandidates.find((item) => item.leaderId === batchLeaderId);
      const result = await actions.assignBatch({ leaderId: batchLeaderId, userIds: activeSelectedIds });
      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }
      const targetGroupName = target?.groupName ?? "目标分组";
      toast.success(`已将 ${activeSelectedIds.length} 人划入${targetGroupName}`);
      setSelectedUserIds([]);
      setBatchLeaderId("");
      await onMutationSuccess?.();
    } catch {
      const fallback = "批量划人失败，请刷新后重试";
      setErrorMessage(fallback);
      toast.error(fallback);
    } finally {
      setIsBatchSubmitting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <SheetHeader className="shrink-0 items-start pt-5 pb-4">
        <div className="min-w-0 space-y-1">
          <h2 id="work-group-manage-title" className="font-serif text-[20px] leading-[1.30] tracking-tight text-[#141413]">
            调整分组
          </h2>
          <p className="text-[12px] leading-[1.50] text-[#78716C]">
            指定组长即自动形成「某某组」；每人最多挂一位组长，只支持一层关系。
          </p>
        </div>
        <button
          type="button"
          aria-label="关闭分组面板"
          onClick={onClose}
          className="rounded-md p-1.5 text-[#78716C] transition-colors duration-150 hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
        >
          <X className="size-4" aria-hidden />
        </button>
      </SheetHeader>

      <div className="shrink-0 space-y-3 border-b border-[#E2E2DF]/60 bg-[#FCFCFB] px-6 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[#A8A29E]"
              aria-hidden
            />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="按姓名或组名搜索成员"
              aria-label="按姓名搜索成员"
              className="pl-8 pr-8"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => setSearchQuery("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-0.5 text-[#A8A29E] hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
          <span className="text-[12px] text-[#78716C] tabular-nums">
            共 {directory.sections.length} 个组 · {directory.ungrouped.length} 位未分组
          </span>
        </div>

        {errorMessage && (
          <Alert variant="error" className="items-center justify-between gap-2">
            <span className="text-[13px] text-[#1F1E1D]">{errorMessage}</span>
            <button
              type="button"
              aria-label="关闭错误提示"
              onClick={() => setErrorMessage(null)}
              className="shrink-0 rounded-md px-1.5 py-0.5 text-[12px] text-[#78716C] hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
            >
              知道了
            </button>
          </Alert>
        )}
      </div>

      <SheetBody className="space-y-5 px-6 py-4">
        {directory.allMembers.length === 0 ? (
          <div className="py-12 text-center text-[14px] text-[#78716C]">
            当前没有可分组的在职成员
          </div>
        ) : hasSearchEmpty ? (
          <div className="py-12 text-center text-[14px] text-[#78716C]">
            没找到「{searchQuery.trim()}」
          </div>
        ) : (
          <>
            {orderedSections.map((section) => (
              <WorkGroupManageSection
                key={section.leaderId}
                sectionId={section.leaderId}
                title={section.groupName}
                members={section.members}
                focused={Boolean(initialSelectedGroupId && section.leaderId === initialSelectedGroupId)}
                selectAllLabel="全选组员"
                deselectAllLabel="取消全选组员"
                selectableIds={section.members.filter((m) => !m.isLeader).map((m) => m.userId)}
                selectedIdSet={selectedIdSet}
                busyUserId={busyUserId}
                disabled={isAnyPending}
                candidates={directory.leaderCandidates}
                onToggleSelectMany={toggleSelectMany}
                onToggleSelectUser={toggleSelectUser}
                onAssignChange={(member, value) => {
                  void handleSingleChange(member, value);
                }}
              />
            ))}

            {(!keyword || filteredUngrouped.length > 0) && (
              <WorkGroupManageSection
                sectionId="ungrouped"
                title="未分组"
                members={filteredUngrouped}
                emptyText="当前没有未分组成员"
                selectAllLabel="全选未分组"
                deselectAllLabel="取消全选"
                selectableIds={filteredUngrouped.map((m) => m.userId)}
                selectedIdSet={selectedIdSet}
                busyUserId={busyUserId}
                disabled={isAnyPending}
                candidates={directory.leaderCandidates}
                onToggleSelectMany={toggleSelectMany}
                onToggleSelectUser={toggleSelectUser}
                onAssignChange={(member, value) => {
                  void handleSingleChange(member, value);
                }}
              />
            )}
          </>
        )}
      </SheetBody>

      {activeSelectedIds.length > 0 && (
        <div
          data-batch-bar="true"
          className="shrink-0 space-y-2 border-t border-[#E2E2DF] bg-[#FCFCFB] px-6 py-3"
        >
          {exceedsBatchLimit && (
            <p role="alert" className="text-[12px] text-status-danger">
              已选 {activeSelectedIds.length} 人，批量划人一次最多 {MAX_LEADER_GROUP_BATCH_ASSIGN_USERS} 人
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] text-[#141413] tabular-nums">
              <span>已选 {activeSelectedIds.length} 人</span>
              <button
                type="button"
                disabled={isAnyPending}
                onClick={() => setSelectedUserIds([])}
                className="h-6 rounded-md px-2 text-[12px] text-[#78716C] hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer disabled:opacity-50"
              >
                清空
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={batchLeaderId}
                disabled={isAnyPending}
                onValueChange={(value) => setBatchLeaderId(value ?? "")}
              >
                <SelectTrigger
                  aria-label="选择批量划入的目标组长"
                  className="h-7 w-fit min-w-[180px] border-[#E2E2DF] bg-white px-2.5 text-[13px] text-[#1F1E1D] shadow-input"
                >
                  <SelectValue placeholder="选择目标组长" />
                </SelectTrigger>
                <SelectContent>
                  {directory.leaderCandidates.map((option) => (
                    <SelectItem key={option.leaderId} value={option.leaderId} className="text-[13px]">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="default"
                size="m"
                loading={isBatchSubmitting}
                disabled={!batchLeaderId || isAnyPending}
                onClick={() => {
                  void handleBatchSubmit();
                }}
              >
                划入该组
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function WorkGroupManageDrawer({ open, onClose, ...rest }: WorkGroupManageDrawerProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-labelledby="work-group-manage-title"
        className="w-full max-w-2xl sm:max-w-2xl rounded-l-2xl border-l border-[#E2E2DF] bg-white p-0 gap-0 shadow-claude-dialog"
      >
        {open && <WorkGroupManagePanel onClose={onClose} {...rest} />}
      </SheetContent>
    </Sheet>
  );
}
