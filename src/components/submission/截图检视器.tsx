"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, X, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { ScreenshotImage } from "@/components/screenshot/screenshot-image";
import {
  clampInspectorPan,
  clampInspectorWindowPosition,
  INSPECTOR_MIN_SCALE,
  stepInspectorWheelScale,
  toggleInspectorClickScale,
  type InspectorPoint,
  type InspectorWindowPosition,
} from "./screenshot-inspector-logic";

const emptySubscribe = () => () => {};

export interface ScreenshotInspectorTab {
  key: string;
  label: string;
  disabled?: boolean;
}

/**
 * 同屏免遮挡画中画检视器（窄屏 < 1330px 升级版）：
 * - 顶栏内置「互动 / 留存」一键切换分段；
 * - 支持点击图片或滚轮进行两倍放大 + 拖拽平移看清细小留存百分比；
 * - 支持按住顶栏自由拖拽窗口位置（严格限制在可视窗口内不跑出屏幕），彻底解决遮挡右侧输入框问题；
 * - 点击 input/textarea/select/label/button/a 等交互元素不视为"图外"，表单全程可敲字。
 */
export function ScreenshotInspector({
  url,
  label,
  onClose,
  onReturnFocus,
  tabs,
  activeTabKey,
  onSelectTab,
  extraActions,
  testId = "pip-inspector",
}: {
  url: string;
  label: string;
  onClose: () => void;
  onReturnFocus: () => void;
  tabs?: readonly ScreenshotInspectorTab[];
  activeTabKey?: string;
  onSelectTab?: (key: string) => void;
  extraActions?: ReactNode;
  testId?: string;
}) {
  const inspectorRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({ onClose, onReturnFocus });
  useEffect(() => {
    callbacksRef.current = { onClose, onReturnFocus };
  });

  const [scale, setScale] = useState<number>(INSPECTOR_MIN_SCALE);
  const [pan, setPan] = useState<InspectorPoint>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [windowPos, setWindowPos] = useState<InspectorWindowPosition | null>(null);
  const suppressNextClickZoomRef = useRef(false);

  // 切换互动/留存截图时自动复位放大与平移偏移
  const [prevViewKey, setPrevViewKey] = useState(`${activeTabKey ?? ""}:${url}`);
  const currentViewKey = `${activeTabKey ?? ""}:${url}`;
  if (prevViewKey !== currentViewKey) {
    setPrevViewKey(currentViewKey);
    setScale(INSPECTOR_MIN_SCALE);
    setPan({ x: 0, y: 0 });
  }

  useEffect(() => {
    function closeAndRestore() {
      callbacksRef.current.onClose();
      callbacksRef.current.onReturnFocus();
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeAndRestore();
      }
    }

    function handleClickOutside(e: MouseEvent) {
      if (!inspectorRef.current) return;
      if (inspectorRef.current.contains(e.target as Node)) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest(
          "input, textarea, select, label, button, a, [role='combobox'], [role='listbox']",
        )
      ) {
        return;
      }
      closeAndRestore();
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // 滚轮缩放（阻止背景页面跟着滚）
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      setScale((prevScale) => {
        const nextScale = stepInspectorWheelScale(prevScale, event.deltaY);
        if (nextScale <= INSPECTOR_MIN_SCALE) {
          setPan({ x: 0, y: 0 });
        } else {
          setPan((prevPan) =>
            clampInspectorPan({
              pan: prevPan,
              scale: nextScale,
              stageWidth: rect.width,
              stageHeight: rect.height,
            }),
          );
        }
        return nextScale;
      });
    };
    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => stage.removeEventListener("wheel", handleWheel);
  }, []);

  // 视口尺寸变化时重新限位，保证已拖拽窗口不跑出屏幕
  useEffect(() => {
    if (!windowPos) return;
    const handleResize = () => {
      const box = inspectorRef.current?.getBoundingClientRect();
      if (!box) return;
      setWindowPos((current) =>
        current
          ? clampInspectorWindowPosition({
              left: current.left,
              top: current.top,
              width: box.width,
              height: box.height,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
            })
          : null,
      );
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [windowPos]);

  const handleHeaderMouseDown = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, [role='tab']")) return;
    const el = inspectorRef.current;
    if (!el || typeof window === "undefined") return;

    event.preventDefault();
    const rect = el.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const originLeft = rect.left;
    const originTop = rect.top;

    const handleMove = (moveEvent: MouseEvent) => {
      const next = clampInspectorWindowPosition({
        left: originLeft + (moveEvent.clientX - startX),
        top: originTop + (moveEvent.clientY - startY),
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
      setWindowPos(next);
    };

    const handleUp = () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  }, []);

  const handleStageMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.button !== 0 || scale <= INSPECTOR_MIN_SCALE) return;
      const stage = stageRef.current;
      if (!stage) return;

      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const originPan = pan;
      let moved = false;
      setIsPanning(true);

      const handleMove = (moveEvent: MouseEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
          moved = true;
        }
        setPan(
          clampInspectorPan({
            pan: { x: originPan.x + dx, y: originPan.y + dy },
            scale,
            stageWidth: rect.width,
            stageHeight: rect.height,
          }),
        );
      };

      const handleUp = () => {
        setIsPanning(false);
        if (moved) {
          suppressNextClickZoomRef.current = true;
        }
        window.removeEventListener("mousemove", handleMove);
        window.removeEventListener("mouseup", handleUp);
      };

      window.addEventListener("mousemove", handleMove);
      window.addEventListener("mouseup", handleUp);
    },
    [pan, scale],
  );

  const toggleZoom = useCallback(() => {
    setScale((current) => {
      const next = toggleInspectorClickScale(current);
      if (next <= INSPECTOR_MIN_SCALE) {
        setPan({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  const handleStageClick = useCallback(() => {
    if (suppressNextClickZoomRef.current) {
      suppressNextClickZoomRef.current = false;
      return;
    }
    toggleZoom();
  }, [toggleZoom]);

  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const closeAndRestore = () => {
    onClose();
    onReturnFocus();
  };

  if (!mounted) return null;

  const isZoomed = scale > INSPECTOR_MIN_SCALE;

  return createPortal(
    <>
      {/* 移动端遮罩：点击空白区关闭浮窗，防止误触底部 Tab 栏 */}
      <div
        className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[0.5px] md:hidden animate-in fade-in duration-150"
        aria-hidden="true"
        onClick={closeAndRestore}
      />
      <div
        ref={inspectorRef}
        data-testid={testId}
        data-zoom-scale={String(scale)}
        role="region"
        aria-label="截图同屏对照视窗"
        style={
          windowPos
            ? {
                left: `${windowPos.left}px`,
                top: `${windowPos.top}px`,
                right: "auto",
                bottom: "auto",
              }
            : undefined
        }
        className="fixed inset-x-3 bottom-3 top-auto z-50 flex h-[52vh] max-h-[calc(100dvh-4rem)] flex-col overflow-hidden rounded-2xl border border-[#E2E2DF] bg-white shadow-claude-float ring-1 ring-[#141413]/5 animate-in fade-in duration-150 md:inset-auto md:right-6 md:top-20 md:h-auto md:max-h-[calc(100dvh-6rem)] md:w-[410px] md:rounded-xl"
      >
        {/* 顶栏：按住自由拖拽位置 + 互动/留存一键分段 + 缩放切换 + 关闭 */}
        <div
          data-slot="inspector-drag-handle"
          onMouseDown={handleHeaderMouseDown}
          title="按住顶栏可自由拖动位置"
          className="flex cursor-move items-center justify-between gap-2 border-b border-[#E2E2DF] bg-[#F1F1F0] px-3 py-2 select-none touch-none"
        >
          <div className="flex min-w-0 items-center gap-2">
            <GripHorizontal className="size-3.5 shrink-0 text-[#78716C]" aria-hidden="true" />
            <span className="truncate text-[12px] text-[#141413]">{label}</span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {tabs && tabs.length > 0 && onSelectTab ? (
              <div
                role="tablist"
                aria-label="切换对照截图"
                className="inline-flex items-center rounded-md bg-[#E4E4E1] p-0.5 text-[12px]"
              >
                {tabs.map((tab) => {
                  const active = tab.key === activeTabKey;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      disabled={tab.disabled}
                      onClick={() => !tab.disabled && onSelectTab(tab.key)}
                      className={cn(
                        "h-6 rounded-md px-2 text-[12px] transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed disabled:text-[#A8A29E]",
                        active
                          ? "bg-white text-[#141413] shadow-input"
                          : "text-[#78716C] hover:text-[#141413]",
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {extraActions}

            <button
              type="button"
              onClick={toggleZoom}
              data-slot="inspector-zoom-toggle"
              aria-label={isZoomed ? "还原一倍视图" : "两倍放大查看细节"}
              title={isZoomed ? "还原 1x" : "放大 2x 看清细小数字"}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-[#E2E2DF] bg-white px-2 text-[12px] tabular-nums text-[#1F1E1D] shadow-input transition-colors duration-150 hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
            >
              {isZoomed ? <ZoomOut className="size-3" /> : <ZoomIn className="size-3" />}
              <span>{isZoomed ? "2x" : "1x"}</span>
            </button>

            <button
              type="button"
              onClick={closeAndRestore}
              className="flex size-6 items-center justify-center rounded-md text-[#78716C] hover:bg-[#EBEBE9] hover:text-[#141413] transition-colors cursor-pointer"
              title="关闭检视器 (Esc)"
              aria-label="关闭同屏检视器"
            >
              <X className="size-3.5 stroke-[2]" />
            </button>
          </div>
        </div>

        {/* 原图检视区：支持点击或滚轮 2x 放大，放大后按住拖拽平移 */}
        <div
          ref={stageRef}
          data-slot="inspector-stage"
          onMouseDown={handleStageMouseDown}
          onClick={handleStageClick}
          className={cn(
            "relative flex min-h-[200px] flex-1 items-center justify-center overflow-hidden bg-[#141413]/[0.02] p-2 sm:p-3 select-none",
            isZoomed ? (isPanning ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in",
          )}
        >
          <div
            data-slot="inspector-transform-layer"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
              transformOrigin: "center center",
              transition: isPanning ? "none" : "transform 150ms var(--ease-smooth)",
            }}
            className="flex items-center justify-center"
          >
            <ScreenshotImage
              src={url}
              alt="放大预览"
              variant="stage"
              draggable={false}
              className="max-h-[calc(100dvh-12rem)] max-w-full w-auto h-auto rounded-md object-contain select-none"
              placeholderClassName="min-h-[200px] w-[min(100%,420px)]"
            />
          </div>
        </div>

        {/* 底部微提示 */}
        <div className="flex items-center justify-between border-t border-[#E2E2DF]/60 bg-[#FCFCFB] px-3 py-1.5 font-sans text-[12px] text-[#78716C]">
          <span>
            {isZoomed ? "拖拽画面平移查看细节 · 再点还原" : "点图片或滚轮 2 倍放大 · 拖顶栏移位"}
          </span>
          <button
            type="button"
            onClick={closeAndRestore}
            className="text-[12px] text-[#78716C] hover:text-[#141413] underline cursor-pointer"
          >
            完成核对
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
