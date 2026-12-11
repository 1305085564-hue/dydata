"use client";

import { useEffect, useRef, useState } from "react";
import { toast, type ExternalToast } from "sonner";
import { Check, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

interface FeedbackOptions extends ExternalToast {
  description?: string;
  details?: string;
}

async function copyErrorTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 降级到 textarea 复制兜底
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = typeof document.execCommand === "function" ? document.execCommand("copy") : false;
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function DetailToast({
  description,
  details,
  copyPayload,
}: {
  description?: string;
  details?: string;
  copyPayload?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasDetails = Boolean(details && details.trim().length > 0);
  const textToCopy = (copyPayload ?? details ?? "").trim();

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (!textToCopy) return;
    const ok = await copyErrorTextToClipboard(textToCopy);
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1500);
  };

  return (
    <div className="flex flex-col gap-1">
      {description && (
        <div className="text-[14px] text-[#1F1E1D]">{description}</div>
      )}
      {hasDetails && (
        <div className="mt-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[12px] text-[#78716C] transition-colors duration-150 hover:text-[#141413] cursor-pointer"
            >
              {expanded ? (
                <>
                  收起详情 <ChevronUp className="size-3" />
                </>
              ) : (
                <>
                  查看详情 <ChevronDown className="size-3" />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-[#E2E2DF] bg-white px-2 text-[12px] text-[#1F1E1D] shadow-input transition-colors duration-150 hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="size-3 text-status-success" />
                  已复制
                </>
              ) : (
                <>
                  <Copy className="size-3 text-[#78716C]" />
                  复制报错
                </>
              )}
            </button>
          </div>
          <div
            data-slot="detail-toast-collapse"
            data-expanded={expanded ? "true" : "false"}
            style={{ transitionTimingFunction: "var(--ease-smooth)" }}
            className={cn(
              "grid transition-[grid-template-rows,opacity,margin] duration-200 ease-smooth",
              expanded ? "mt-2 grid-rows-[1fr] opacity-100" : "mt-0 grid-rows-[0fr] opacity-0",
            )}
          >
            <div className="min-h-0 overflow-hidden">
              <pre className="max-h-[280px] overflow-auto whitespace-pre-wrap break-all rounded-md bg-[#141413]/[0.06] p-2 text-[12px] text-[#1F1E1D]">
                {details}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function buildToastContent(
  message: string,
  options: FeedbackOptions | undefined,
  type: "success" | "error" | "warning" | "loading",
) {
  const { details, description, ...rest } = options ?? {};

  // 开发环境下，error toast 自动附加堆栈
  let finalDetails = details;
  if (
    type === "error" &&
    !finalDetails &&
    process.env.NODE_ENV === "development"
  ) {
    const stack = new Error().stack;
    if (stack) {
      finalDetails = stack;
    }
  }

  const hasDetails = Boolean(finalDetails && finalDetails.trim().length > 0);

  // 只有存在 details 时，才用 DetailToast 包装；主标题已由 Sonner 顶栏渲染，详情区不再重复渲染第二遍 message
  if (hasDetails) {
    const trimmedDetails = finalDetails!.trim();
    const copyPayload = trimmedDetails.includes(message)
      ? trimmedDetails
      : [message, description, trimmedDetails].filter(Boolean).join("\n");
    return {
      ...rest,
      description: (
        <DetailToast
          description={description}
          details={finalDetails}
          copyPayload={copyPayload}
        />
      ),
    };
  }

  return { ...rest, description };
}

function success(message: string, options?: FeedbackOptions) {
  const toastOptions = buildToastContent(message, options, "success");
  return toast.success(message, toastOptions);
}

function error(message: string, options?: FeedbackOptions) {
  const toastOptions = buildToastContent(message, options, "error");
  return toast.error(message, toastOptions);
}

function warning(message: string, options?: FeedbackOptions) {
  const toastOptions = buildToastContent(message, options, "warning");
  return toast.warning(message, toastOptions);
}

function loading(message: string, options?: FeedbackOptions) {
  const toastOptions = buildToastContent(message, options, "loading");
  return toast.loading(message, toastOptions);
}

function dismiss(toastId?: string | number) {
  return toast.dismiss(toastId);
}

export const feedbackToast = {
  success,
  error,
  warning,
  loading,
  dismiss,
};
