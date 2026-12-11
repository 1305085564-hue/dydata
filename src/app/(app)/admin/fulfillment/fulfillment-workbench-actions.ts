"use client";

import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { feedbackToast } from "@/components/ui/feedback-toast";
import { getApiFailureMessage } from "@/lib/api-failure-message";
import type { FulfillmentDayRecord } from "@/types/fulfillment";
import {
  countsTowardFulfillmentRequirement,
  isFulfilledFulfillmentStatus,
  isManualFulfillmentMarkStatus,
  isWaivedFulfillmentStatus,
  FULFILLMENT_ACTION_LABELS,
  type ManualFulfillmentMarkStatus,
} from "@/lib/fulfillment-status";
import { dispatchFulfillmentDataChanged } from "@/lib/fulfillment-sync";
import { trackUsageEvent } from "@/lib/usage-events/client";
import {
  formatDisplayDate,
  resolveClearedOverrideStatus,
  restoreMemberDayRecord,
  updateMemberDayOptimistically,
} from "@/lib/fulfillment/domain/workbench";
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

  // 单格并发序号与进行中动作锁：防止连点同一动作重复发包，也防止旧失败响应回滚掉更新的操作
  const cellMutationSeqRef = useRef<Record<string, number>>({});
  const cellInFlightActionRef = useRef<Record<string, string | undefined>>({});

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

  const handleUndoMark = useCallback(
    async (
      userId: string,
      date: string,
      expectedCurrentStatus: MarkAction,
      prevRecord?: FulfillmentDayRecord,
    ) => {
      const latestMembers = calendarDataRef.current.members;
      const currentTargetMember = latestMembers.find((m) => m.userId === userId);
      const currentCellStatus = currentTargetMember?.days[date]?.status;
      if (currentCellStatus && currentCellStatus !== expectedCurrentStatus) {
        toast.info("该记录已发生后续调整，无法撤销旧操作");
        return;
      }

      const cellKey = `${userId}_${date}`;
      const seq = (cellMutationSeqRef.current[cellKey] ?? 0) + 1;
      cellMutationSeqRef.current[cellKey] = seq;

      const snapshotBeforeUndo = currentTargetMember?.days[date];
      const userName = currentTargetMember?.userName || "成员";
      const dateLabel = formatDisplayDate(date, today);
      const prevStatus = prevRecord?.status ?? resolveClearedOverrideStatus(prevRecord);

      setCalendarData((prev) => ({
        ...prev,
        members: prevRecord
          ? restoreMemberDayRecord(prev.members, userId, date, prevRecord)
          : updateMemberDayOptimistically(prev.members, userId, date, prevStatus, "", ""),
      }));

      let res: Response | undefined;
      try {
        if (prevRecord?.status && isManualFulfillmentMarkStatus(prevRecord.status)) {
          res = await fetch("/api/admin/fulfillment/mark", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId,
              recordDate: date,
              status: prevRecord.status,
              reason: prevRecord.reason || "",
            }),
          });
        } else {
          res = await fetch("/api/admin/fulfillment/remove", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId,
              recordDate: date,
            }),
          });
        }
        if (!res.ok) {
          const message = await getApiFailureMessage(res, "撤销失败，请稍后重试");
          throw new Error(message);
        }

        toast.success(`已撤销对 ${userName} ${dateLabel} 的标记`);
        void fetchAppeals();
        void refreshVisibleCalendar();
      } catch (err) {
        const message = res
          ? (err instanceof Error && err.message ? err.message : "撤销失败，请稍后重试")
          : await getApiFailureMessage(undefined, "撤销失败，请稍后重试");
        if (cellMutationSeqRef.current[cellKey] === seq) {
          setCalendarData((prev) => ({
            ...prev,
            members: restoreMemberDayRecord(prev.members, userId, date, snapshotBeforeUndo),
          }));
        }
        feedbackToast.error(message);
      }
    },
    [fetchAppeals, refreshVisibleCalendar, setCalendarData, today],
  );

  const handleQuickMarkCell = useCallback(
    async (userId: string, date: string, action: MarkAction) => {
      const cellKey = `${userId}_${date}`;
      if (cellInFlightActionRef.current[cellKey] === action) return;

      const latestCalendar = calendarDataRef.current;
      const targetMember = latestCalendar.members.find((m) => m.userId === userId);
      const prevRecord = targetMember?.days[date];
      const userName = targetMember?.userName || "成员";
      const actionLabel = FULFILLMENT_ACTION_LABELS[action] || action;
      const dateLabel = formatDisplayDate(date, today);

      const seq = (cellMutationSeqRef.current[cellKey] ?? 0) + 1;
      cellMutationSeqRef.current[cellKey] = seq;
      cellInFlightActionRef.current[cellKey] = action;

      // 当场乐观切换目标状态色
      setCalendarData((prev) => ({
        ...prev,
        members: updateMemberDayOptimistically(
          prev.members,
          userId,
          date,
          action,
        ),
      }));

      let res: Response | undefined;
      try {
        res = await fetch("/api/admin/fulfillment/mark", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId,
            recordDate: date,
            status: action,
          }),
        });
        if (!res.ok) {
          const message = await getApiFailureMessage(res, "改判失败，请稍后重试");
          throw new Error(message);
        }

        toast.success(`已将 ${userName} ${dateLabel} 标记为「${actionLabel}」`, {
          action: {
            label: "撤销",
            onClick: () => {
              void handleUndoMark(userId, date, action, prevRecord);
            },
          },
          duration: 5000,
        });

        trackUsageEvent({
          path: "/admin/fulfillment",
          eventType: "mark_fulfillment_status",
        });

        void fetchAppeals();
        if (refreshVisibleCalendar) {
          void refreshVisibleCalendar();
        } else {
          const calendarRes = await fetch(
            `/api/admin/fulfillment/calendar?year=${latestCalendar.year}&month=${latestCalendar.month}`,
          );
          if (calendarRes.ok && cellMutationSeqRef.current[cellKey] === seq) {
            const refreshResult = await calendarRes.json();
            setCalendarData(refreshResult.data);
          }
        }
      } catch (err) {
        const message = res
          ? (err instanceof Error && err.message ? err.message : "改判失败，请稍后重试")
          : await getApiFailureMessage(undefined, "改判失败，请稍后重试");
        if (cellMutationSeqRef.current[cellKey] === seq) {
          setCalendarData((prev) => ({
            ...prev,
            members: restoreMemberDayRecord(prev.members, userId, date, prevRecord),
          }));
        }
        feedbackToast.error(message);
      } finally {
        if (cellMutationSeqRef.current[cellKey] === seq) {
          delete cellInFlightActionRef.current[cellKey];
        }
      }
    },
    [
      fetchAppeals,
      handleUndoMark,
      refreshVisibleCalendar,
      setCalendarData,
      today,
    ],
  );

  // 11. 快速与批量打标的乐观更新机制
  const handleQuickMark = useCallback(
    async (userId: string, status: MarkAction) => {
      const latestCalendar = calendarDataRef.current;
      const targetMember = latestCalendar.members.find((m) => m.userId === userId);
      const prevRecord = targetMember?.days[today];
      const userName = targetMember?.userName || "成员";
      const actionLabel = FULFILLMENT_ACTION_LABELS[status] || status;

      // 乐观更新状态
      setCalendarData((prev) => ({
        ...prev,
        members: updateMemberDayOptimistically(
          prev.members,
          userId,
          today,
          status,
        ),
      }));

      // 静默发包
      let res: Response | undefined;
      try {
        res = await fetch("/api/admin/fulfillment/mark", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId,
            recordDate: today,
            status,
          }),
        });
        if (!res.ok) {
          const message = await getApiFailureMessage(res, "标记失败，请稍后重试");
          throw new Error(message);
        }

        toast.success(`已将 ${userName} 今日标记为「${actionLabel}」`, {
          action: {
            label: "撤销",
            onClick: () => {
              void handleUndoMark(userId, today, status, prevRecord);
            },
          },
          duration: 5000,
        });

        trackUsageEvent({
          path: "/admin/fulfillment",
          eventType: "mark_fulfillment_status",
        });

        if (refreshVisibleCalendar) {
          void refreshVisibleCalendar();
        } else {
          const refreshRes = await fetch(
            `/api/admin/fulfillment/calendar?year=${latestCalendar.year}&month=${latestCalendar.month}`,
          );
          if (refreshRes.ok) {
            const refreshResult = await refreshRes.json();
            setCalendarData(refreshResult.data);
          }
        }
      } catch (err) {
        const message = res
          ? (err instanceof Error && err.message ? err.message : "标记失败，已回滚")
          : await getApiFailureMessage(undefined, "标记失败，已回滚");
        setCalendarData((prev) => ({
          ...prev,
          members: restoreMemberDayRecord(prev.members, userId, today, prevRecord),
        }));
        feedbackToast.error(message);
      }
    },
    [
      handleUndoMark,
      refreshVisibleCalendar,
      setCalendarData,
      today,
    ],
  );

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

  const handleClearManualOverrideCell = useCallback(
    async (userId: string, date: string) => {
      const cellKey = `${userId}_${date}`;
      if (cellInFlightActionRef.current[cellKey] === "__clear__") return;

      const latestMembers = calendarDataRef.current.members;
      const targetMember = latestMembers.find((m) => m.userId === userId);
      const prevRecord = targetMember?.days[date];
      const nextStatus = resolveClearedOverrideStatus(prevRecord);

      const seq = (cellMutationSeqRef.current[cellKey] ?? 0) + 1;
      cellMutationSeqRef.current[cellKey] = seq;
      cellInFlightActionRef.current[cellKey] = "__clear__";

      // 当场乐观切换为系统默认判定状态色（已发作品→绿，未发→待确认白格）
      setCalendarData((prev) => ({
        ...prev,
        members: updateMemberDayOptimistically(
          prev.members,
          userId,
          date,
          nextStatus,
          "",
          "",
        ),
      }));

      let res: Response | undefined;
      try {
        res = await fetch("/api/admin/fulfillment/remove", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, recordDate: date }),
        });
        if (!res.ok) {
          const message = await getApiFailureMessage(res, "清除人工标记失败，请稍后重试");
          throw new Error(message);
        }
        toast.success("已清除人工标记，恢复系统自动判定");
        void fetchAppeals();
        void refreshVisibleCalendar();
      } catch (err) {
        const message = res
          ? (err instanceof Error && err.message ? err.message : "清除人工标记失败，请稍后重试")
          : await getApiFailureMessage(undefined, "清除人工标记失败，请稍后重试");
        if (cellMutationSeqRef.current[cellKey] === seq) {
          setCalendarData((prev) => ({
            ...prev,
            members: restoreMemberDayRecord(prev.members, userId, date, prevRecord),
          }));
        }
        feedbackToast.error(message);
      } finally {
        if (cellMutationSeqRef.current[cellKey] === seq) {
          delete cellInFlightActionRef.current[cellKey];
        }
      }
    },
    [fetchAppeals, refreshVisibleCalendar, setCalendarData],
  );

  return {
    handleFeishuChange,
    handleHandleAppeal,
    handleReviewPendingExemption,
    handleActionComplete,
    handleQuickMarkCell,
    handleClearManualOverrideCell,
    handleQuickMark,
    handleBatchMark,
    handleUndoMark,
  };
}
