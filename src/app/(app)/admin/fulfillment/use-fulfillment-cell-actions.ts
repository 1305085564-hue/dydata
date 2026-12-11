"use client";

import { useCallback, useRef, type RefObject } from "react";
import { toast } from "sonner";
import { feedbackToast } from "@/components/ui/feedback-toast";
import { getApiFailureMessage } from "@/lib/api-failure-message";
import type { FulfillmentDayRecord } from "@/types/fulfillment";
import {
  FULFILLMENT_ACTION_LABELS,
  isManualFulfillmentMarkStatus,
  type ManualFulfillmentMarkStatus as MarkAction,
} from "@/lib/fulfillment-status";
import { trackUsageEvent } from "@/lib/usage-events/client";
import {
  formatDisplayDate,
  resolveClearedOverrideStatus,
  restoreMemberDayRecord,
  updateMemberDayOptimistically,
} from "@/lib/fulfillment/domain/workbench";
import type { FulfillmentWorkbenchState } from "./fulfillment-workbench-state";

type CellActionsOptions = Pick<FulfillmentWorkbenchState,
  "fetchAppeals" | "refreshVisibleCalendar" | "setCalendarData" | "today"
> & { calendarDataRef: RefObject<FulfillmentWorkbenchState["calendarData"]> };

export function useFulfillmentCellActions({
  calendarDataRef, fetchAppeals, refreshVisibleCalendar, setCalendarData, today,
}: CellActionsOptions) {
  // 单格并发序号与进行中动作锁：同一格写入完成前不发送下一次写入，也防止旧失败响应回滚掉更新的操作
  const cellMutationSeqRef = useRef<Record<string, number>>({});
  const cellsInFlight = useRef(new Set<string>());
  const refreshAfterWrites = useRef(false);

  const finishCellMutation = useCallback((cellKey: string, saved: boolean) => {
    cellsInFlight.current.delete(cellKey);
    refreshAfterWrites.current ||= saved;
    if (cellsInFlight.current.size === 0 && refreshAfterWrites.current) {
      refreshAfterWrites.current = false;
      void refreshVisibleCalendar();
    }
  }, [refreshVisibleCalendar]);

  const handleUndoMark = useCallback(
    async (
      userId: string,
      date: string,
      expectedCurrentStatus: MarkAction,
      expectedSequence: number,
      prevRecord?: FulfillmentDayRecord,
    ) => {
      const latestMembers = calendarDataRef.current.members;
      const currentTargetMember = latestMembers.find((m) => m.userId === userId);
      const currentCellStatus = currentTargetMember?.days[date]?.status;
      const cellKey = `${userId}_${date}`;
      if (cellsInFlight.current.has(cellKey) || cellMutationSeqRef.current[cellKey] !== expectedSequence
          || (currentCellStatus && currentCellStatus !== expectedCurrentStatus)) {
        toast.info("该记录已发生后续调整，无法撤销旧操作");
        return;
      }

      const seq = expectedSequence + 1;
      cellMutationSeqRef.current[cellKey] = seq;
      cellsInFlight.current.add(cellKey);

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
      let saved = false;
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
        saved = res.ok;
        if (!saved) {
          const message = await getApiFailureMessage(res, "撤销失败，请稍后重试");
          throw new Error(message);
        }

        toast.success(`已撤销对 ${userName} ${dateLabel} 的标记`);
        void fetchAppeals();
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
      } finally {
        finishCellMutation(cellKey, saved);
      }
    },
    [calendarDataRef, fetchAppeals, finishCellMutation, setCalendarData, today],
  );

  const handleQuickMarkCell = useCallback(
    async (userId: string, date: string, action: MarkAction) => {
      const cellKey = `${userId}_${date}`;
      if (cellsInFlight.current.has(cellKey)) return;

      const latestCalendar = calendarDataRef.current;
      const targetMember = latestCalendar.members.find((m) => m.userId === userId);
      const prevRecord = targetMember?.days[date];
      const userName = targetMember?.userName || "成员";
      const actionLabel = FULFILLMENT_ACTION_LABELS[action] || action;
      const dateLabel = formatDisplayDate(date, today);

      const seq = (cellMutationSeqRef.current[cellKey] ?? 0) + 1;
      cellMutationSeqRef.current[cellKey] = seq;
      cellsInFlight.current.add(cellKey);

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
      let saved = false;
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
        saved = res.ok;
        if (!saved) {
          const message = await getApiFailureMessage(res, "改判失败，请稍后重试");
          throw new Error(message);
        }

        toast.success(`已将 ${userName} ${dateLabel} 标记为「${actionLabel}」`, {
          action: {
            label: "撤销",
            onClick: () => {
              void handleUndoMark(userId, date, action, seq, prevRecord);
            },
          },
          duration: 5000,
        });

        trackUsageEvent({
          path: "/admin/fulfillment",
          eventType: "mark_fulfillment_status",
        });

        void fetchAppeals();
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
        finishCellMutation(cellKey, saved);
      }
    },
    [
      fetchAppeals,
      handleUndoMark,
      calendarDataRef,
      finishCellMutation,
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
      const cellKey = `${userId}_${today}`;
      if (cellsInFlight.current.has(cellKey)) return;
      const seq = (cellMutationSeqRef.current[cellKey] ?? 0) + 1;
      cellMutationSeqRef.current[cellKey] = seq;
      cellsInFlight.current.add(cellKey);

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
      let saved = false;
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
        saved = res.ok;
        if (!saved) {
          const message = await getApiFailureMessage(res, "标记失败，请稍后重试");
          throw new Error(message);
        }

        toast.success(`已将 ${userName} 今日标记为「${actionLabel}」`, {
          action: {
            label: "撤销",
            onClick: () => {
              void handleUndoMark(userId, today, status, seq, prevRecord);
            },
          },
          duration: 5000,
        });

        trackUsageEvent({
          path: "/admin/fulfillment",
          eventType: "mark_fulfillment_status",
        });

      } catch (err) {
        const message = res
          ? (err instanceof Error && err.message ? err.message : "标记失败，已回滚")
          : await getApiFailureMessage(undefined, "标记失败，已回滚");
        setCalendarData((prev) => ({
          ...prev,
          members: restoreMemberDayRecord(prev.members, userId, today, prevRecord),
        }));
        feedbackToast.error(message);
      } finally {
        finishCellMutation(cellKey, saved);
      }
    },
    [
      handleUndoMark,
      calendarDataRef,
      finishCellMutation,
      setCalendarData,
      today,
    ],
  );

  const handleClearManualOverrideCell = useCallback(
    async (userId: string, date: string) => {
      const cellKey = `${userId}_${date}`;
      if (cellsInFlight.current.has(cellKey)) return;

      const latestMembers = calendarDataRef.current.members;
      const targetMember = latestMembers.find((m) => m.userId === userId);
      const prevRecord = targetMember?.days[date];
      const nextStatus = resolveClearedOverrideStatus(prevRecord);

      const seq = (cellMutationSeqRef.current[cellKey] ?? 0) + 1;
      cellMutationSeqRef.current[cellKey] = seq;
      cellsInFlight.current.add(cellKey);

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
      let saved = false;
      try {
        res = await fetch("/api/admin/fulfillment/remove", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, recordDate: date }),
        });
        saved = res.ok;
        if (!saved) {
          const message = await getApiFailureMessage(res, "清除人工标记失败，请稍后重试");
          throw new Error(message);
        }
        toast.success("已清除人工标记，恢复系统自动判定");
        void fetchAppeals();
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
        finishCellMutation(cellKey, saved);
      }
    },
    [calendarDataRef, fetchAppeals, finishCellMutation, setCalendarData],
  );

  return { handleQuickMarkCell, handleClearManualOverrideCell, handleQuickMark, handleUndoMark };
}
