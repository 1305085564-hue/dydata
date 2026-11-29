"use client";

import type { LeaderGroupRow as WorkGroupRow, LeaderGroupRosterMember as WorkGroupRosterMember } from "@/lib/collaboration/leader-groups";

export function WorkGroupManageDrawer({
  open,
  onClose,
  groups,
  roster,
}: {
  open: boolean;
  onClose: () => void;
  groups: WorkGroupRow[];
  roster: WorkGroupRosterMember[];
  teamId?: string | null;
  initialSelectedGroupId?: string | null;
  onGroupsChange?: (groups: WorkGroupRow[]) => void;
  onRosterChange?: (roster: WorkGroupRosterMember[]) => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-xl border border-[#E2E2DF] bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-[20px] text-[#141413]">组长分组</h2>
          <button type="button" onClick={onClose} className="text-[13px] text-[#78716C]">关闭</button>
        </div>
        <p className="mt-3 text-[13px] text-[#78716C]">分组名称由组长姓名自动生成，成员改挂请使用分组面板。</p>
        <div className="mt-4 space-y-2">
          {groups.length === 0 ? <div className="text-[13px] text-[#A8A29E]">暂无已形成的组</div> : groups.map((group) => (
            <div key={group.id} className="flex items-center justify-between rounded-md border border-[#E2E2DF] px-3 py-2">
              <span className="text-[14px] text-[#141413]">{group.name}</span>
              <span className="text-[12px] text-[#78716C]">{roster.filter((member) => member.leaderId === group.leaderId).length} 人</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
