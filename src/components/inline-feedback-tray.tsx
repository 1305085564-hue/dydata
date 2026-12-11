"use client";

import { useState } from "react";
import { Check, Loader2, PenLine, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { usePlatformShortcuts } from "@/lib/platform-shortcut";

export interface InlineFeedbackTrayProps {
  initialAction?: "approved" | "rejected";
  title: string;
  scopeHint: string;
  onConfirm: (action: "approved" | "rejected", feedback: string) => void;
  onCancel: () => void;
  required?: boolean;
  confirmLabel?: string;
  isSubmitting?: boolean;
}

export function InlineFeedbackTray({
  initialAction = "approved",
  title,
  scopeHint,
  onConfirm,
  onCancel,
  required = false,
  confirmLabel,
  isSubmitting = false,
}: InlineFeedbackTrayProps) {
  const [feedback, setFeedback] = useState("");
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const shortcuts = usePlatformShortcuts();
  const isApprove = initialAction === "approved";

  const trimmed = feedback.trim();
  const isWhitespaceOnly = feedback.length > 0 && trimmed.length === 0;
  const isExceeding = feedback.length > 1000;
  const isInvalid = (required && !trimmed) || isExceeding;

  const handleSubmit = () => {
    setHasAttemptedSubmit(true);
    if (isInvalid || isSubmitting) return;
    onConfirm(initialAction, trimmed);
  };

  const placeholder = required
    ? `输入驳回原因（必填，${shortcuts.submit} 发送）...`
    : isApprove
      ? `输入同行批注或提醒（选填，按 ${shortcuts.submit} 发送）...`
      : `输入拒绝原因或建议（选填，按 ${shortcuts.submit} 发送）...`;

  return (
    <motion.div
      initial={{ opacity: 0, height: 0, marginTop: 0 }}
      animate={{ opacity: 1, height: "auto", marginTop: 10 }}
      exit={{ opacity: 0, height: 0, marginTop: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden pt-1 space-y-2"
    >
      <div className="flex items-center justify-between text-[12px]">
        <div className="flex items-center gap-1 font-normal text-[#1F1E1D]">
          <PenLine className="size-3.5 text-[#78716C]" />
          <span>{required ? title : `附带批注：${title}`}</span>
        </div>
        {required && (
          <span
            className={cn(
              "tabular-nums text-[12px]",
              isExceeding ? "text-status-danger font-normal" : "text-[#78716C]",
            )}
          >
            {feedback.length} / 1000
          </span>
        )}
      </div>

      <textarea
        value={feedback}
        autoFocus
        disabled={isSubmitting}
        onChange={(e) => setFeedback(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            handleSubmit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation?.();
            const rowEl =
              e.currentTarget.closest<HTMLElement>(
                "[data-feedback-row], [id^=\"approval-row-\"], tr, li, [role=\"listitem\"]",
              ) ??
              e.currentTarget.parentElement?.parentElement ??
              null;
            onCancel();
            if (rowEl && typeof window !== "undefined") {
              window.requestAnimationFrame(() => {
                const focusTarget = rowEl.querySelector<HTMLElement>(
                  "button:not([disabled]), [tabindex]:not([tabindex=\"-1\"])",
                );
                if (focusTarget) {
                  focusTarget.focus({ preventScroll: true });
                } else {
                  if (!rowEl.hasAttribute("tabindex")) rowEl.setAttribute("tabindex", "-1");
                  rowEl.focus({ preventScroll: true });
                }
              });
            }
          }
        }}
        placeholder={placeholder}
        rows={2}
        className={cn(
          "w-full rounded-md border bg-white p-2.5 sm:p-3 text-[14px] text-[#141413] placeholder:text-[#A8A29E] focus:outline-none transition resize-none shadow-input",
          hasAttemptedSubmit && isInvalid
            ? "border-status-danger focus:border-status-danger focus:ring-1 focus:ring-status-danger/20"
            : "border-[#E2E2DF] focus:border-[#78716C] focus:ring-1 focus:ring-[#141413]/10",
        )}
      />

      <div className="flex items-center justify-between gap-2 text-[12px] pt-0.5">
        {isExceeding ? (
          <span role="alert" className="text-status-danger truncate">
            驳回原因不能超过 1000 字
          </span>
        ) : hasAttemptedSubmit && required && !trimmed ? (
          <span role="alert" className="text-status-danger truncate">
            {isWhitespaceOnly ? "驳回原因不能只有空格，说点具体的" : "驳回原因还没填"}
          </span>
        ) : (
          <span className="text-[#78716C] truncate">{scopeHint}</span>
        )}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-md px-2.5 py-1 text-[12px] text-[#78716C] hover:text-[#141413] hover:bg-[#EBEBE9] transition-colors cursor-pointer disabled:opacity-40"
          >
            取消
          </button>
          <button
            type="button"
            disabled={isSubmitting || (hasAttemptedSubmit && isInvalid)}
            onClick={handleSubmit}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-md px-3 text-[12px] font-normal transition active:scale-[0.98] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
              isApprove
                ? "bg-status-success/[0.08] hover:bg-status-success/15 text-status-success"
                : "bg-status-danger/[0.08] hover:bg-status-danger/15 text-status-danger",
            )}
          >
            {isSubmitting ? (
              <Loader2 className="size-3 animate-spin" />
            ) : isApprove ? (
              <Check className="size-3 stroke-[2.2]" />
            ) : (
              <X className="size-3 stroke-[2.2]" />
            )}
            <span>
              {isSubmitting
                ? "提交中…"
                : confirmLabel
                  ? confirmLabel
                  : isApprove
                    ? "确认同意并附批注"
                    : "确认拒绝并附批注"}
            </span>
          </button>
        </div>
      </div>
    </motion.div>
  );
}
