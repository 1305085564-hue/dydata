"use client";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { InitialAvatar } from "@/components/ui/initial-avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { rowSelectionClass } from "@/components/ui/selection";
import { cn } from "@/lib/utils";
import type {
  LeaderCandidateOption,
  NormalizedWorkGroupMember,
} from "./work-group-directory";

export const WORK_GROUP_UNGROUPED_VALUE = "__ungrouped__";
export const WORK_GROUP_CURRENT_LEADER_VALUE = "__current_leader__";

export function WorkGroupManageSection({
  sectionId,
  title,
  members,
  focused = false,
  emptyText,
  selectAllLabel,
  deselectAllLabel,
  selectableIds,
  selectedIdSet,
  busyUserId,
  disabled,
  candidates,
  onToggleSelectMany,
  onToggleSelectUser,
  onAssignChange,
}: {
  sectionId: string;
  title: string;
  members: NormalizedWorkGroupMember[];
  focused?: boolean;
  emptyText?: string;
  selectAllLabel: string;
  deselectAllLabel: string;
  selectableIds: string[];
  selectedIdSet: Set<string>;
  busyUserId: string | null;
  disabled: boolean;
  candidates: LeaderCandidateOption[];
  onToggleSelectMany: (userIds: string[]) => void;
  onToggleSelectUser: (userId: string, checked: boolean) => void;
  onAssignChange: (member: NormalizedWorkGroupMember, nextValue: string | null) => void;
}) {
  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedIdSet.has(id));

  return (
    <section
      data-group-section={sectionId}
      data-focused={focused ? "true" : undefined}
      className={cn(
        "overflow-hidden rounded-xl border bg-white",
        focused ? "border-[#1F1E1D]" : "border-[#E2E2DF]",
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#E2E2DF]/60 bg-[#FCFCFB] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-[14px] leading-[1.40] text-[#141413]">{title}</h3>
          <Badge className="border-transparent bg-[#F1F1F0] text-[#78716C] tabular-nums">
            {members.length} 人
          </Badge>
        </div>
        {selectableIds.length > 0 && (
          <button
            type="button"
            onClick={() => onToggleSelectMany(selectableIds)}
            className="h-6 rounded-md px-2 text-[12px] text-[#78716C] transition-colors duration-150 hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
          >
            {allSelected ? deselectAllLabel : selectAllLabel}
          </button>
        )}
      </div>
      {members.length === 0 ? (
        emptyText ? (
          <div className="px-4 py-6 text-center text-[12px] text-[#A8A29E]">{emptyText}</div>
        ) : null
      ) : (
        <ul className="divide-y divide-[#E2E2DF]/60">
          {members.map((member) => (
            <WorkGroupManageMemberRow
              key={member.userId}
              member={member}
              selected={selectedIdSet.has(member.userId)}
              busy={busyUserId === member.userId}
              disabled={disabled}
              candidates={candidates}
              onToggleSelect={(checked) => onToggleSelectUser(member.userId, checked)}
              onAssignChange={(value) => onAssignChange(member, value)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function WorkGroupManageMemberRow({
  member,
  selected,
  busy,
  disabled,
  candidates,
  onToggleSelect,
  onAssignChange,
}: {
  member: NormalizedWorkGroupMember;
  selected: boolean;
  busy: boolean;
  disabled: boolean;
  candidates: LeaderCandidateOption[];
  onToggleSelect: (checked: boolean) => void;
  onAssignChange: (value: string | null) => void;
}) {
  const options = candidates.filter((item) => item.leaderId !== member.userId);
  const selectValue = member.isLeader
    ? WORK_GROUP_CURRENT_LEADER_VALUE
    : member.leaderId ?? "";

  return (
    <li
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 transition-colors duration-150",
        rowSelectionClass(selected),
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Checkbox
          checked={selected}
          disabled={disabled}
          aria-label={`选择${member.name}`}
          onCheckedChange={(checked) => onToggleSelect(Boolean(checked))}
          className="size-3.5"
        />
        <InitialAvatar name={member.name} size="xs" />
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <span className="truncate text-[14px] leading-[1.40] text-[#141413]">{member.name}</span>
          {member.isLeader && (
            <span className="inline-flex shrink-0 items-center rounded-md bg-[#F1F1F0] px-1.5 py-0 text-[12px] text-[#141413]">
              组长
            </span>
          )}
          {member.roleLabels.map((label) => (
            <span
              key={label}
              className="inline-flex shrink-0 items-center rounded-md bg-[#F1F1F0] px-1.5 py-0 text-[12px] text-[#78716C]"
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="shrink-0">
        {options.length > 0 || (member.leaderId && !member.isLeader) ? (
          <Select value={selectValue} disabled={disabled} onValueChange={onAssignChange}>
            <SelectTrigger
              aria-label={`调整${member.name}的组长`}
              className="h-7 w-fit min-w-[152px] border-[#E2E2DF] bg-white px-2.5 text-[12px] text-[#1F1E1D] shadow-input hover:bg-[#F7F7F6]"
            >
              <SelectValue placeholder={busy ? "调整中…" : "划给组长"}>
                {busy
                  ? "调整中…"
                  : member.isLeader
                    ? "当前组长"
                    : member.groupName ?? "划给组长"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {member.isLeader && (
                <SelectItem
                  value={WORK_GROUP_CURRENT_LEADER_VALUE}
                  className="text-[13px] text-[#78716C]"
                >
                  保持当前组长
                </SelectItem>
              )}
              {member.leaderId && !member.isLeader && (
                <SelectItem
                  value={WORK_GROUP_UNGROUPED_VALUE}
                  className="text-[13px] text-[#78716C]"
                >
                  移回未分组
                </SelectItem>
              )}
              {options.map((option) => (
                <SelectItem key={option.leaderId} value={option.leaderId} className="text-[13px]">
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="text-[12px] text-[#A8A29E]">暂无可选组长</span>
        )}
      </div>
    </li>
  );
}
