"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const ADAPTIVE_SHEET_CLOSE_THRESHOLD = 75;
const DRAG_ACTIVATION_SLOP_PX = 6;

export type AdaptiveSheetGesturePhase = "idle" | "dragging" | "snapping" | "closing";
export type AdaptiveSheetTouchZone = "header" | "body" | "none";

export interface AdaptiveSheetReleaseDecision {
  shouldClose: boolean;
  nextPhase: AdaptiveSheetGesturePhase;
  nextOffset: number;
}

/**
 * 纯函数：松手时判定「顺势滑出关闭」还是「150ms 平滑回弹归位」。
 * 超过阈值时绝不将偏移清零，保持当前下拉位置直接滑出屏幕底部。
 */
export function evaluateAdaptiveSheetRelease(dragOffset: number): AdaptiveSheetReleaseDecision {
  if (dragOffset > ADAPTIVE_SHEET_CLOSE_THRESHOLD) {
    return {
      shouldClose: true,
      nextPhase: "closing",
      nextOffset: dragOffset,
    };
  }
  if (dragOffset > 0) {
    return {
      shouldClose: false,
      nextPhase: "snapping",
      nextOffset: 0,
    };
  }
  return {
    shouldClose: false,
    nextPhase: "idle",
    nextOffset: 0,
  };
}

/**
 * 纯函数：计算移动过程中的有效下拉偏移（支援头部全热区，以及正文滚至最顶部 scrollTop <= 0 后继续下拉）。
 */
export function computeAdaptiveSheetMoveOffset(input: {
  zone: AdaptiveSheetTouchZone;
  startY: number;
  startX: number;
  currentY: number;
  currentX: number;
  bodyScrollTop: number;
  alreadyDragging: boolean;
}): { shouldEngage: boolean; offset: number; nextAnchorY: number } {
  const { zone, startY, startX, currentY, currentX, bodyScrollTop, alreadyDragging } = input;
  if (zone === "none") {
    return { shouldEngage: false, offset: 0, nextAnchorY: startY };
  }

  if (zone === "body" && bodyScrollTop > 0 && !alreadyDragging) {
    // 正文尚未滚到顶部：随手指更新锚点，保证滚到顶部继续下拉时从 0 平滑起拉不跳变
    return { shouldEngage: false, offset: 0, nextAnchorY: currentY };
  }

  const deltaY = currentY - startY;
  const deltaX = Math.abs(currentX - startX);

  if (!alreadyDragging) {
    if (deltaY <= DRAG_ACTIVATION_SLOP_PX || deltaX > deltaY) {
      return { shouldEngage: false, offset: 0, nextAnchorY: startY };
    }
  }

  return {
    shouldEngage: true,
    offset: Math.max(0, deltaY),
    nextAnchorY: startY,
  };
}

export function getAdaptiveSheetInlineStyle(
  phase: AdaptiveSheetGesturePhase,
  dragOffset: number,
): React.CSSProperties | undefined {
  if (phase === "dragging") {
    return {
      transform: dragOffset > 0 ? `translateY(${dragOffset}px)` : undefined,
      transition: "none",
    };
  }
  if (phase === "snapping") {
    return {
      transform: "translateY(0px)",
      transition: "transform 150ms var(--ease-smooth)",
    };
  }
  if (phase === "closing") {
    return {
      transform: "translateY(100%)",
      transition: "transform 180ms var(--ease-smooth)",
    };
  }
  return undefined;
}

interface AdaptiveSheetProps extends DialogPrimitive.Root.Props {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function AdaptiveSheet({ ...props }: AdaptiveSheetProps) {
  return <DialogPrimitive.Root data-slot="adaptive-sheet" {...props} />;
}

export function AdaptiveSheetTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="adaptive-sheet-trigger" {...props} />;
}

export function AdaptiveSheetClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="adaptive-sheet-close" {...props} />;
}

export function AdaptiveSheetPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="adaptive-sheet-portal" {...props} />;
}

export function AdaptiveSheetOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="adaptive-sheet-overlay"
      className={cn(
        "fixed inset-0 isolate z-[70] bg-[#141413]/20 transition-opacity duration-200 ease-smooth data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:duration-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

interface AdaptiveSheetContentProps extends DialogPrimitive.Popup.Props {
  showCloseButton?: boolean;
  className?: string;
  children?: React.ReactNode;
  id?: string;
  onDragClose?: () => void;
}

export function AdaptiveSheetContent({
  className,
  children,
  showCloseButton = true,
  id,
  onDragClose,
  ...props
}: AdaptiveSheetContentProps) {
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const touchSessionRef = React.useRef<{
    startY: number;
    startX: number;
    zone: AdaptiveSheetTouchZone;
    scrollableEl: HTMLElement | null;
    engaged: boolean;
  } | null>(null);
  const settleTimerRef = React.useRef<number | null>(null);
  const [dragOffset, setDragOffset] = React.useState(0);
  const [phase, setPhase] = React.useState<AdaptiveSheetGesturePhase>("idle");

  const clearSettleTimer = React.useCallback(() => {
    if (settleTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => () => clearSettleTimer(), [clearSettleTimer]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
      touchSessionRef.current = null;
      return;
    }
    if (phase === "closing" || e.touches.length !== 1) return;

    const target = e.target instanceof HTMLElement ? e.target : null;
    if (target?.closest("input, textarea, select, [contenteditable=\"true\"]")) {
      touchSessionRef.current = null;
      return;
    }

    const inHandleOrHeader = Boolean(
      target?.closest("[data-slot=\"adaptive-sheet-handle\"], [data-slot=\"adaptive-sheet-header\"]"),
    );
    const bodyEl = target?.closest<HTMLElement>("[data-slot=\"adaptive-sheet-body\"]") ?? null;

    const zone: AdaptiveSheetTouchZone = inHandleOrHeader
      ? "header"
      : bodyEl
        ? "body"
        : "none";

    if (zone === "none") {
      touchSessionRef.current = null;
      return;
    }

    clearSettleTimer();
    touchSessionRef.current = {
      startY: e.touches[0].clientY,
      startX: e.touches[0].clientX,
      zone,
      scrollableEl: bodyEl,
      engaged: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const session = touchSessionRef.current;
    if (!session || phase === "closing" || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const bodyScrollTop = session.scrollableEl ? session.scrollableEl.scrollTop : 0;
    const move = computeAdaptiveSheetMoveOffset({
      zone: session.zone,
      startY: session.startY,
      startX: session.startX,
      currentY: touch.clientY,
      currentX: touch.clientX,
      bodyScrollTop,
      alreadyDragging: session.engaged,
    });

    session.startY = move.nextAnchorY;
    if (!move.shouldEngage) return;

    if (!session.engaged) {
      session.engaged = true;
      setPhase("dragging");
    }
    if (e.cancelable) {
      e.preventDefault();
    }
    setDragOffset(move.offset);
  };

  const handleTouchEnd = () => {
    const session = touchSessionRef.current;
    touchSessionRef.current = null;
    if (!session || !session.engaged || phase === "closing") return;

    const decision = evaluateAdaptiveSheetRelease(dragOffset);
    setPhase(decision.nextPhase);
    setDragOffset(decision.nextOffset);

    if (decision.shouldClose) {
      if (onDragClose) {
        onDragClose();
      } else if (closeButtonRef.current) {
        closeButtonRef.current.click();
      }
      if (typeof window !== "undefined") {
        settleTimerRef.current = window.setTimeout(() => {
          setPhase("idle");
          setDragOffset(0);
          settleTimerRef.current = null;
        }, 220);
      }
      return;
    }

    if (decision.nextPhase === "snapping" && typeof window !== "undefined") {
      settleTimerRef.current = window.setTimeout(() => {
        setPhase("idle");
        settleTimerRef.current = null;
      }, 160);
    }
  };

  const isClosingByDrag = phase === "closing";

  return (
    <AdaptiveSheetPortal>
      <AdaptiveSheetOverlay />
      <DialogPrimitive.Popup
        ref={contentRef}
        id={id}
        data-slot="adaptive-sheet-content"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={getAdaptiveSheetInlineStyle(phase, dragOffset)}
        className={cn(
          // 通用层
          "fixed z-[70] flex flex-col overscroll-contain bg-[#FCFCFB] text-[14px] text-[#1F1E1D] outline-none shadow-claude-dialog duration-200 ease-smooth motion-reduce:duration-0 motion-reduce:transition-none",
          // 移动端：底部抽屉模式 (Bottom Sheet)
          "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-2xl border-t border-[#E2E2DF] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] px-4 pt-2.5",
          "data-open:animate-in data-open:slide-in-from-bottom-6 data-open:fade-in-0",
          isClosingByDrag
            ? "data-closed:animate-none"
            : "data-closed:animate-out data-closed:slide-out-to-bottom-6 data-closed:fade-out-0",
          // 桌面端：居中弹窗模式 (Centered Dialog)
          "md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-full md:max-w-lg md:max-h-[calc(100dvh-2rem)] md:rounded-2xl md:p-6 md:pb-6",
          "md:data-open:zoom-in-95 md:data-closed:zoom-out-95",
          className,
        )}
        {...props}
      >
        {/* 移动端顶部抓手条 (Pull Handle · 整个头部与到顶正文均支持下拉关闭) */}
        <div
          data-slot="adaptive-sheet-handle"
          className="flex justify-center py-2 -mt-1 cursor-grab active:cursor-grabbing md:hidden select-none touch-none"
          aria-label="按住向下拉动关闭"
        >
          <span className="h-1.5 w-10 rounded-full bg-[#E2E2DF] hover:bg-[#78716C]/40 transition-colors" aria-hidden="true" />
        </div>

        {children}

        {showCloseButton && (
          <DialogPrimitive.Close
            ref={closeButtonRef}
            data-slot="adaptive-sheet-close"
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                className="absolute top-3 right-3 text-[#78716C] hover:text-[#141413] hover:bg-[#EBEBE9] min-h-[44px] min-w-[44px]"
              />
            }
          >
            <XIcon className="size-4" />
            <span className="sr-only">关闭</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </AdaptiveSheetPortal>
  );
}

export function AdaptiveSheetHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="adaptive-sheet-header"
      className={cn("flex flex-col gap-1 pb-3 border-b border-[#E2E2DF]/60 touch-none md:touch-auto", className)}
      {...props}
    />
  );
}

export function AdaptiveSheetTitle({
  className,
  ...props
}: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="adaptive-sheet-title"
      className={cn(
        "text-[20px] text-[#141413] tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

export function AdaptiveSheetDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="adaptive-sheet-description"
      className={cn("text-[14px] text-[#1F1E1D] leading-relaxed", className)}
      {...props}
    />
  );
}

export function AdaptiveSheetBody({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="adaptive-sheet-body"
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain py-3 space-y-3", className)}
      {...props}
    />
  );
}

export function AdaptiveSheetFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="adaptive-sheet-footer"
      className={cn(
        "flex flex-col-reverse gap-2 pt-3 border-t border-[#E2E2DF]/60 sm:flex-row sm:justify-end sm:gap-3",
        className,
      )}
      {...props}
    />
  );
}
