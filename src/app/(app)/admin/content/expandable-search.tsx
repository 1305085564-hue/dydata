"use client";

import { Search, X } from "lucide-react";
import { useState, useRef, useEffect, useCallback } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function shouldTriggerSearchSlashShortcut(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  target?: EventTarget | null;
  hasOpenModalDialog?: boolean;
}): boolean {
  if (event.defaultPrevented) return false;
  if (event.key !== "/") return false;
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.hasOpenModalDialog) return false;
  const target = event.target as {
    tagName?: string;
    isContentEditable?: boolean;
  } | null;
  if (!target) return true;
  const tag = (target.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
    return false;
  }
  return true;
}

interface ExpandableSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  enableSlashShortcut?: boolean;
}

export function ExpandableSearch({
  value,
  onChange,
  placeholder = "搜索标题/文案…",
  enableSlashShortcut = true,
}: ExpandableSearchProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // 有内容时保持展开
  const shouldExpand = isExpanded || value.length > 0;

  const expandAndFocus = useCallback(() => {
    setIsExpanded(true);
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else {
      inputRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (isExpanded && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isExpanded]);

  useEffect(() => {
    if (!enableSlashShortcut) return;
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const hasOpenModalDialog =
        typeof document !== "undefined" &&
        Boolean(document.querySelector("[role=\"dialog\"][aria-modal=\"true\"]"));
      if (
        !shouldTriggerSearchSlashShortcut({
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          defaultPrevented: event.defaultPrevented,
          target: event.target,
          hasOpenModalDialog,
        })
      ) {
        return;
      }
      event.preventDefault();
      expandAndFocus();
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [enableSlashShortcut, expandAndFocus]);

  const handleClearAndCollapse = useCallback(() => {
    onChange("");
    setIsExpanded(false);
    inputRef.current?.blur();
  }, [onChange]);

  return (
    <div
      data-expanded={shouldExpand ? "true" : "false"}
      className={cn(
        "relative flex items-center overflow-hidden transition-[width] duration-150 ease-smooth",
        shouldExpand ? "w-36 md:w-44" : "w-11 sm:w-7",
      )}
    >
      {shouldExpand ? (
        <div className="relative flex w-full items-center">
          <Input
            ref={inputRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation?.();
                handleClearAndCollapse();
              }
            }}
            onBlur={() => {
              if (value.length === 0) {
                setIsExpanded(false);
              }
            }}
            placeholder={placeholder}
            aria-label="搜索标题或文案"
            className="min-h-[44px] sm:min-h-0 sm:h-7 w-full rounded-md border-[#E2E2DF] bg-white pl-7 pr-7 text-[12px] shadow-input"
          />
          <Search className="absolute left-2 size-3.5 text-[#78716C] pointer-events-none" aria-hidden="true" />
          {value && (
            <button
              type="button"
              onClick={handleClearAndCollapse}
              className="absolute right-2 size-3.5 text-[#78716C] hover:text-[#1F1E1D] transition-colors cursor-pointer"
              aria-label="清除搜索"
            >
              <X className="size-full" />
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={expandAndFocus}
          title="搜索标题或文案（快捷键 /）"
          className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md text-[#78716C] hover:bg-[#EBEBE9] hover:text-[#1F1E1D] cursor-pointer transition-colors"
          aria-label="展开搜索"
        >
          <Search className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
