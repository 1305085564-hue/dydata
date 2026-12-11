"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActiveUndoItem, ReviewAction } from "@/lib/command-hub/types";
import type { ExemptionRequest } from "@/lib/exemption-approvals";
import {
  computeRemainingSeconds,
  createUndoQueueController,
  DEFAULT_UNDO_DURATION_MS,
  type UndoCountdownSnapshot,
} from "@/lib/command-hub/domain/undo-countdown";

export interface UndoEntry {
  id: string;
  title: string;
  requestIds: string[];
  action: ReviewAction;
  originalItems: ExemptionRequest[];
  feedback?: string;
  dates?: string[];
  source: "exemption" | "fulfillment_appeal";
  suppressedTodoIds?: string[];
  /** 本条审批乐观扣减顶栏待办数的数量（整单/申诉为 1..N；多日单尚未审完最后一日时为 0） */
  optimisticCount: number;
}

function newUndoId() {
  return `undo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function sendKeepalive(url: string, payload: unknown) {
  const body = JSON.stringify(payload);
  const sent =
    typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function"
      ? navigator.sendBeacon(url, new Blob([body], { type: "application/json" }))
      : false;
  if (!sent) {
    void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true })
      .catch((error) => console.error("Failed to flush pending review", error));
  }
}

function mergeUndoSnapshots(prev: ActiveUndoItem[], snapshots: UndoCountdownSnapshot[]): ActiveUndoItem[] {
  let changed = prev.length !== snapshots.length;
  const next: ActiveUndoItem[] = [];
  for (const item of prev) {
    const matched = snapshots.find((snapshot) => snapshot.id === item.id);
    if (!matched) {
      changed = true;
      continue;
    }
    if (matched.remainingSeconds !== item.remainingSeconds) changed = true;
    next.push(
      matched.remainingSeconds === item.remainingSeconds
        ? item
        : { ...item, remainingSeconds: matched.remainingSeconds },
    );
  }
  return changed ? next : prev;
}

export function useApprovalUndoQueue({
  open,
  onExpire,
}: {
  open: boolean;
  onExpire: (entry: UndoEntry) => void;
}) {
  const [undoList, setUndoList] = useState<ActiveUndoItem[]>([]);
  const [queuedEntries, setQueuedEntries] = useState<UndoEntry[]>([]);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  const [controller] = useState(() =>
    createUndoQueueController<UndoEntry>({
      onChange: (snapshots) => {
        setUndoList((prev) => mergeUndoSnapshots(prev, snapshots));
        const activeIds = new Set(snapshots.map((s) => s.id));
        setQueuedEntries((prev) => (prev.every((e) => activeIds.has(e.id)) ? prev : prev.filter((e) => activeIds.has(e.id))));
      },
      onExpire: (expired) => {
        setQueuedEntries((prev) => prev.filter((e) => e.id !== expired.id));
        onExpireRef.current(expired);
      },
    }),
  );

  const schedule = useCallback((entry: Omit<UndoEntry, "id">) => {
    if (entry.requestIds.length === 0) return;
    const id = newUndoId();
    const fullEntry: UndoEntry = { ...entry, id };
    const title = entry.feedback ? `${entry.title}（附原因）` : entry.title;
    setQueuedEntries((current) => [...current, fullEntry]);
    setUndoList((current) => [
      ...current,
      { id, title, action: entry.action, remainingSeconds: computeRemainingSeconds(DEFAULT_UNDO_DURATION_MS) },
    ]);
    controller.schedule(fullEntry);
  }, [controller]);

  const pauseUndo = useCallback(() => {
    controller.pause();
  }, [controller]);

  const resumeUndo = useCallback(() => {
    controller.resume();
  }, [controller]);

  const takeUndoEntry = useCallback((undoId: string): UndoEntry | null => {
    const taken = controller.take(undoId);
    if (taken) {
      setQueuedEntries((prev) => prev.filter((e) => e.id !== undoId));
    }
    return taken;
  }, [controller]);

  // 面板在站内关闭（组件仍挂载于顶栏 Portal）：立刻转入正式后台提交流程，保持乐观计数平稳过渡并在失败时回滚报错
  const flushToImmediateCommit = useCallback(() => {
    const entries = controller.flush();
    if (entries.length === 0) return;
    setUndoList([]);
    setQueuedEntries([]);
    for (const entry of entries) {
      onExpireRef.current(entry);
    }
  }, [controller]);

  // 浏览器标签页真正关闭 / 刷新时：使用 keepalive 兜底补发
  const flushKeepaliveOnUnload = useCallback(() => {
    const entries = controller.flush();
    if (entries.length === 0) return;
    for (const entry of entries) {
      if (entry.source === "fulfillment_appeal") {
        sendKeepalive("/api/admin/fulfillment/appeal/handle", {
          appealId: entry.requestIds[0],
          decision: entry.action === "approved" ? "approve" : "reject",
          reason: entry.feedback || undefined,
        });
      } else {
        for (const requestId of entry.requestIds) {
          sendKeepalive("/api/exemptions/review", {
            request_id: requestId,
            action: entry.action,
            feedback: entry.feedback ?? null,
            dates: entry.dates,
          });
        }
      }
    }
  }, [controller]);

  useEffect(() => {
    window.addEventListener("beforeunload", flushKeepaliveOnUnload);
    window.addEventListener("pagehide", flushKeepaliveOnUnload);
    return () => {
      window.removeEventListener("beforeunload", flushKeepaliveOnUnload);
      window.removeEventListener("pagehide", flushKeepaliveOnUnload);
      flushKeepaliveOnUnload();
    };
  }, [flushKeepaliveOnUnload]);

  const wasOpenRef = useRef(open);
  useEffect(() => {
    if (wasOpenRef.current && !open) {
      flushToImmediateCommit();
    }
    wasOpenRef.current = open;
  }, [flushToImmediateCommit, open]);

  return {
    undoList,
    queuedEntries,
    pauseUndo,
    resumeUndo,
    schedule,
    takeUndoEntry,
  };
}
