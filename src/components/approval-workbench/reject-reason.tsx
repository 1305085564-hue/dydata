"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** 就地写拒绝原因：Enter 确认，Esc 仅收起当前框并归还焦点；必填未填时在底部原范围提示槽位原地切换校验红字零跳动 */
export function RejectReason({
  hint,
  required = false,
  placeholder,
  confirmLabel = "确认拒绝",
  onConfirm,
  onCancel,
}: {
  hint: string;
  required?: boolean;
  placeholder?: string;
  confirmLabel?: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const trimmed = reason.trim();
  const isWhitespaceOnly = reason.length > 0 && trimmed.length === 0;
  const isExceeding = reason.length > 1000;
  const isInvalid = (required && trimmed.length === 0) || isExceeding;
  const inputPlaceholder = placeholder ?? (required ? "拒绝原因（必填，会发给成员）" : "拒绝原因（可不填）");

  const handleSubmit = () => {
    setHasAttemptedSubmit(true);
    if (isInvalid) return;
    onConfirm(trimmed);
  };

  const validationMessage = isExceeding
    ? "拒绝原因不能超过 1000 字"
    : hasAttemptedSubmit && required && trimmed.length === 0
      ? isWhitespaceOnly
        ? "拒绝原因不能只有空格，说点具体的"
        : "拒绝原因还没填"
      : null;

  return (
    <div className="mt-3 space-y-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2">
        <input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSubmit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation?.();
              onCancel();
            }
          }}
          placeholder={inputPlaceholder}
          aria-label="拒绝原因"
          aria-invalid={Boolean(validationMessage) || undefined}
          className={cn(
            "h-8 min-w-0 flex-1 rounded-md border bg-white px-3 text-[14px] text-[#1F1E1D] shadow-input outline-none placeholder:text-[#A8A29E] focus-visible:ring-2",
            validationMessage
              ? "border-status-danger focus-visible:border-status-danger focus-visible:ring-status-danger/20"
              : "border-[#E2E2DF] focus-visible:border-[#1F1E1D] focus-visible:ring-[#1F1E1D]/10",
          )}
        />
        <button
          type="button"
          onClick={onCancel}
          className="h-7 shrink-0 cursor-pointer rounded-md px-3 text-[14px] text-[#78716C] transition-colors hover:bg-[#EBEBE9] hover:text-[#141413]"
        >
          取消
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          className="h-7 shrink-0 cursor-pointer rounded-md border border-[#E2E2DF] bg-white px-3 text-[14px] text-[#1F1E1D] shadow-input transition-colors hover:bg-[#EBEBE9]"
        >
          {confirmLabel}
        </button>
      </div>
      <p
        role={validationMessage ? "alert" : undefined}
        className={cn("truncate text-[12px]", validationMessage ? "text-status-danger" : "text-[#78716C]")}
      >
        {validationMessage ?? hint}
      </p>
    </div>
  );
}
