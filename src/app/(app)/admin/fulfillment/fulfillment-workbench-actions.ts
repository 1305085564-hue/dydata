"use client";

import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { getApiFailureMessage } from "@/lib/api-failure-message";
import {
  countsTowardFulfillmentRequirement,
  isFulfilledFulfillmentStatus,
  isWaivedFulfillmentStatus,
  FULFILLMENT_ACTION_LABELS,
  type ManualFulfillmentMarkStatus,
} from "@/lib/fulfillment-status";
import { dispatchFulfillmentDataChanged } from "@/lib/fulfillment-sync";
import { trackUsageEvent } from "@/lib/usage-events/client";
import { useFulfillmentCellActions } from "./use-fulfillment-cell-actions";
import type { FulfillmentWorkbenchState } from "./fulfillment-workbench-state";

type MarkAction = ManualFulfillmentMarkStatus;

interface FulfillmentWorkbenchActionProps {
  state: FulfillmentWorkbenchState;
}

export function useFulfillmentWorkbenchActions({
  state,
}: FulfillmentWorkbenchActionProps) {
  const {
    today, calendarData, setCalendarData, setFeishuEnabled, setIsUpdatingSettings,
    fetchAppeals, refreshVisibleCalendar, source, queueRef, queueIndexRef,
    setSelectedIds, setSelectedMember, setSelectedDate, setSheetOpen,
  } = state;

  const calendarDataRef = useRef(calendarData);
  useEffect(() => {
    calendarDataRef.current = calendarData;
  }, [calendarData]);

  const cellActions = useFulfillmentCellActions({
    calendarDataRef, fetchAppeals, refreshVisibleCalendar, setCalendarData, today,
  });

  // 6. 飞书总开关变更处理
  const handleFeishuChange = async (checked: boolean) => {
    setIsUpdatingSettings(true);
    // 乐观更新
    setFeishuEnabled(checked);
    let res: Response | undefined;
    try {
      res = await fetch("/api/admin/system/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feishuFulfillmentReminderEnabled: checked }),
      });
    } catch {
      // 网络异常与接口拒绝统一在下方提示并回滚。
    } finally {
      if (!res?.ok) {
        setFeishuEnabled(!checked);
        toast.error(`${await getApiFailureMessage(res, "催交配置没能更新")}（已恢复原样）`);
      }
      setIsUpdatingSettings(false);
    }
  };

  // 7. 处理补交审批动作：只更新补交单状态，不触碰考勤日历
  const handleHandleAppeal = useCallback(
    async (appealId: string, decision: "approve" | "reject", reason?: string) => {
      try {
        const res = await fetch("/api/admin/fulfillment/appeal/handle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appealId, decision, ...(reason ? { reason } : {}) }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: "没能完成，稍后重试" }));
          toast.error(err.error || "没能完成，稍后重试");
          return;
        }

        await fetchAppeals();
      } catch {
        toast.error("处理补交时出了点问题，稍后重试");
      }
    },
    [fetchAppeals],
  );

  const handleReviewPendingExemption = useCallback(
    async (requestId: string, action: "approved" | "rejected") => {
      const response = await fetch("/api/exemptions/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: requestId, action, feedback: null }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({ error: "未能保存审批结果" }));
        throw new Error(payload.error || "未能保存审批结果");
      }
      await refreshVisibleCalendar();
      dispatchFulfillmentDataChanged({
        source: "fulfillment-calendar",
        requestIds: [requestId],
      });
    },
    [refreshVisibleCalendar],
  );

  // 10. 操作回调
  const handleActionComplete = useCallback(() => {
    setSelectedIds(new Set());

    // 重新拉取最新的日历和申诉
    fetchAppeals();
    void refreshVisibleCalendar();

    if (source === "queue") {
      const queue = queueRef.current;
      const nextIndex = queueIndexRef.current + 1;
      const nextMember = queue[nextIndex];

      if (nextMember) {
        queueIndexRef.current = nextIndex;
        setSelectedMember(nextMember);
        setSelectedDate(today);
      } else {
        setSheetOpen(false);
      }
    } else {
      setSheetOpen(false);
    }
  }, [source, today, refreshVisibleCalendar, fetchAppeals, queueIndexRef, queueRef, setSelectedDate, setSelectedIds, setSelectedMember, setSheetOpen]);

  const handleBatchMark = useCallback(
    async (userIds: string[], status: MarkAction, reason: string) => {
      const originalMembers = calendarDataRef.current.members;

      // 乐观更新状态
      setCalendarData((prev) => {
        const nextMembers = prev.members.map((m) => {
          if (!userIds.includes(m.userId)) return m;
          const originalRecord = m.days[today];
          const newRecord = {
            ...originalRecord,
            userId: m.userId,
            userName: m.userName,
            teamId: m.teamId,
            teamName: m.teamName,
            date: today,
            status,
            reason,
            markedByName: "您",
            publishedCount: originalRecord?.publishedCount || 0,
            consecutiveMissing: 0,
          };
          const nextDays = { ...m.days, [today]: newRecord };

          let publishedDays = 0;
          let leaveDays = 0;
          let waivedDays = 0;
          let absentDays = 0;
          let publishedCount = 0;
          let requiredCount = 0;
          Object.values(nextDays).forEach((d) => {
            publishedCount += d.publishedCount;
            if (isFulfilledFulfillmentStatus(d.status))
              publishedDays++;
            else if (d.status === "leave") leaveDays++;
            else if (isWaivedFulfillmentStatus(d.status))
              waivedDays++;
            else if (d.status === "absent") absentDays++;
            if (countsTowardFulfillmentRequirement(d.status)) {
              requiredCount++;
            }
          });

          return {
            ...m,
            consecutiveMissing: 0,
            publishedDays,
            leaveDays,
            waivedDays,
            absentDays,
            publishedCount,
            requiredCount,
            remainingCount: Math.max(0, requiredCount - publishedCount),
            fulfillmentRate:
              requiredCount > 0
                ? Math.round((publishedCount / requiredCount) * 100)
                : 0,
            days: nextDays,
          };
        });
        return { ...prev, members: nextMembers };
      });

      setSelectedIds(new Set());

      // 静默发包
      try {
        const res = await fetch("/api/admin/fulfillment/bulk-mark", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userIds,
            recordDate: today,
            status,
            reason: reason || null,
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: "批量标记失败" }));
          throw new Error(err.error || "批量标记失败");
        }
        trackUsageEvent({
          path: "/admin/fulfillment",
          eventType: "mark_fulfillment_status",
        });

        if (refreshVisibleCalendar) {
          void refreshVisibleCalendar();
        } else {
          const latestCalendar = calendarDataRef.current;
          const refreshRes = await fetch(
            `/api/admin/fulfillment/calendar?year=${latestCalendar.year}&month=${latestCalendar.month}`,
          );
          if (refreshRes.ok) {
            const refreshResult = await refreshRes.json();
            setCalendarData(refreshResult.data);
          }
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "批量标记失败，已回滚",
        );
        setCalendarData((prev) => ({ ...prev, members: originalMembers }));
      }
    },
    [refreshVisibleCalendar, setCalendarData, setSelectedIds, today],
  );

  return {
    handleFeishuChange,
    handleHandleAppeal,
    handleReviewPendingExemption,
    handleActionComplete,
    ...cellActions,
    handleBatchMark,
  };
}
