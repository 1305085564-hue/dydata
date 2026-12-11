"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2, Eye, RefreshCw, Loader2, Image as ImageIcon, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePlatformShortcuts } from "@/lib/platform-shortcut";
import { ScreenshotImage } from "@/components/screenshot/screenshot-image";
import type { SubmissionSlotRole, SubmissionSlotState } from "./提交状态机";
import { extractClipboardImageFiles } from "./截图粘贴";
import { ScreenshotInspector } from "./截图检视器";
import { getUploadProgress } from "@/lib/video-submit-workflow/upload-progress";
import {
  isCloudRestoredSlotImage,
  markCloudSlotImageFailed,
  markCloudSlotImageLoaded,
  resolveCloudSlotImageEntry,
  retryCloudSlotImageLoad,
  type CloudSlotImageStateMap,
} from "./cloud-slot-image-state";

interface SubmissionSlotsProps {
  slots: Record<
    SubmissionSlotRole,
    SubmissionSlotState & {
      file?: File | null;
      fileName?: string;
      error?: string | null;
      assetUrl?: string | null;
      previewUrl?: string | null;
      ocrSummary?: string[];
      errorCode?: string | null;
      ocrFallback?: boolean;
      startedAt?: number;
      phaseStartedAt?: number;
      finishedAt?: number;
      batchStartedAt?: number;
      itemId?: string;
      screenshotType?: "data" | "curve" | "retention" | null;
    }
  >;
  onSelectFile: (role: SubmissionSlotRole, file: File) => void;
  onUploadFiles: (files: File[]) => void;
  onDelete: (role: SubmissionSlotRole) => void;
  onRetry?: (role: SubmissionSlotRole) => void;
  onManualFill?: (role: SubmissionSlotRole) => void;
  /** 首张图已收到、第二张未上传时，框底小字「只有一张图，直接展开手填」回调 */
  onExpandSingleImageManualFill?: () => void;
  /** true 时显示两张卡片；false 时显示 136px 大粘贴区（两张没齐前不塌缩） */
  showCards: boolean;
  screenshotsRequired?: boolean;
  focusedRole?: SubmissionSlotRole | null;
  pulseEmptySlots?: boolean;
  /** 宽屏有对照栏时传入：点小图让对照栏切到这张，不开检视器；不传则开检视器 */
  onPreviewSlot?: (role: SubmissionSlotRole) => void;
  /** 可由外层受控的检视槽位 */
  inspectingRole?: SubmissionSlotRole | null;
  onInspectRole?: (role: SubmissionSlotRole | null) => void;
}

const SLOT_META: Array<{ role: SubmissionSlotRole; title: string; shortTitle: string }> = [
  { role: "screenshot_1", title: "互动数据", shortTitle: "互动截图" },
  { role: "screenshot_2", title: "完播留存", shortTitle: "完播截图" },
];

const ACCEPT = ".jpg,.jpeg,.png,.webp";

function extractImageFiles(fileList: FileList | null): File[] {
  if (!fileList) return [];
  return Array.from(fileList).filter((file) => file.type.startsWith("image/"));
}

/**
 * 截图区：全页唯一的大入口，固定 136px 高度不塌缩。
 * 两张没齐时保持 136px 大粘贴框：
 * - 空 →「把互动截图粘贴或拖进来」；
 * - 仅收到第 1 张互动截图 → 框内左侧展示首张缩略图（支持单张替换/删除），主提示语切换为「互动截图已收到，请继续粘贴完播留存截图」，框底提供「只有一张图，直接展开手填」；
 * - 第 2 张进入（或点小字手填）后转为两张固定高度卡片。
 */
export function SubmissionSlotsSection({
  slots,
  onSelectFile,
  onUploadFiles,
  onDelete,
  onRetry,
  onManualFill,
  onExpandSingleImageManualFill,
  showCards,
  screenshotsRequired = true,
  focusedRole = null,
  pulseEmptySlots = false,
  onPreviewSlot,
  inspectingRole: controlledInspectingRole,
  onInspectRole,
}: SubmissionSlotsProps) {
  const shortcuts = usePlatformShortcuts();
  const [isDragOverGlobal, setIsDragOverGlobal] = useState(false);
  const [dragOverRole, setDragOverRole] = useState<SubmissionSlotRole | null>(null);
  const globalFileInputRef = useRef<HTMLInputElement>(null);
  const singleReplaceInputRef = useRef<HTMLInputElement>(null);
  const slotInputRefs = useRef<Record<SubmissionSlotRole, HTMLInputElement | null>>({
    screenshot_1: null,
    screenshot_2: null,
  });
  const [internalInspectingRole, setInternalInspectingRole] = useState<SubmissionSlotRole | null>(null);
  const inspectingRole = controlledInspectingRole !== undefined ? controlledInspectingRole : internalInspectingRole;
  const setInspectingRole = onInspectRole || setInternalInspectingRole;
  const triggerRefs = useRef<Record<SubmissionSlotRole, HTMLButtonElement | null>>({
    screenshot_1: null,
    screenshot_2: null,
  });
  const [cloudImageStates, setCloudImageStates] = useState<CloudSlotImageStateMap>({
    screenshot_1: null,
    screenshot_2: null,
  });

  const [now, setNow] = useState(() => Date.now());
  const hasActiveSlots = Object.values(slots).some(
    (s) => s.status === "uploading" || s.status === "recognizing",
  );
  useEffect(() => {
    if (!hasActiveSlots) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [hasActiveSlots]);
  const uploadProgress = getUploadProgress(slots, now);

  useEffect(() => {
    const handleDocumentPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const files = extractClipboardImageFiles(event.clipboardData?.items);
      if (files.length === 0) return;
      event.preventDefault();
      onUploadFiles(files);
    };
    document.addEventListener("paste", handleDocumentPaste);
    return () => document.removeEventListener("paste", handleDocumentPaste);
  }, [onUploadFiles]);

  const dataReceived = slots.screenshot_1.status !== "empty";
  const firstSlot = slots.screenshot_1;
  const firstSlotSrc = firstSlot.assetUrl || firstSlot.previewUrl;
  const firstSlotProcessing = firstSlot.status === "uploading" || firstSlot.status === "recognizing";
  const openGlobalPicker = () => globalFileInputRef.current?.click();
  const pasteShortcutTitle = `点击选择，或直接粘贴截图（${shortcuts.paste}）`;
  const emptyCardShortcutTitle = `点击上传，或直接粘贴截图（${shortcuts.paste}）`;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOverGlobal(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOverGlobal(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOverGlobal(false);
        setDragOverRole(null);
        const files = extractImageFiles(e.dataTransfer.files);
        if (files.length > 0) onUploadFiles(files);
      }}
      className="flex h-[136px] flex-col"
    >
      <input
        ref={globalFileInputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const files = extractImageFiles(e.target.files);
          if (files.length > 0) onUploadFiles(files);
          e.target.value = "";
        }}
      />
      <input
        ref={singleReplaceInputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const files = extractImageFiles(e.target.files);
          if (files.length > 0) onSelectFile("screenshot_1", files[0]);
          e.target.value = "";
        }}
      />

      {!showCards ? (
        dataReceived && screenshotsRequired ? (
          <div
            data-slot="two-step-paste-box"
            className={cn(
              "flex h-full items-center gap-4 rounded-xl border border-dashed px-4 py-2.5 transition-colors",
              isDragOverGlobal || pulseEmptySlots
                ? "border-[#D97757]/60 bg-[#D97757]/[0.04] ring-2 ring-status-warning ring-offset-1"
                : "border-[#D6D3D1] bg-white hover:border-[#78716C]/60",
            )}
          >
            {/* 左侧：已收到的第 1 张互动截图缩略图 + 单张替换/删除 */}
            <div className="flex shrink-0 flex-col items-center gap-1">
              {firstSlotSrc ? (
                <button
                  ref={(el) => {
                    triggerRefs.current.screenshot_1 = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (onPreviewSlot) onPreviewSlot("screenshot_1");
                    else setInspectingRole("screenshot_1");
                  }}
                  aria-label="同屏核对互动数据原图"
                  title={onPreviewSlot ? "在右侧对照栏看这张" : "点击同屏核对原图"}
                  className="group/preview relative size-16 cursor-zoom-in overflow-hidden rounded-md border border-[#E2E2DF] bg-[#F1F1F0] outline-none focus-visible:ring-1 focus-visible:ring-[#141413]/20"
                >
                  <ScreenshotImage
                    src={firstSlotSrc}
                    alt="互动数据"
                    variant="thumb"
                    className="h-full w-full object-cover"
                  />
                  {firstSlotProcessing ? (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                      <Loader2 className="size-4 animate-spin text-white" />
                    </span>
                  ) : (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover/preview:opacity-100">
                      <Eye className="size-3.5 text-white" />
                    </span>
                  )}
                </button>
              ) : (
                <span className="flex size-16 items-center justify-center rounded-md border border-[#E2E2DF] bg-[#F1F1F0] text-[#78716C]">
                  {firstSlotProcessing ? <Loader2 className="size-4 animate-spin" /> : <ImageIcon className="size-4" />}
                </span>
              )}
              <div className="flex items-center gap-1 text-[12px] text-[#78716C]">
                <button
                  type="button"
                  aria-label="替换互动截图"
                  onClick={() => singleReplaceInputRef.current?.click()}
                  className="rounded-md px-1.5 py-0.5 hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
                >
                  替换
                </button>
                <button
                  type="button"
                  aria-label="删除互动截图"
                  onClick={() => onDelete("screenshot_1")}
                  className="rounded-md px-1.5 py-0.5 hover:bg-[#EBEBE9] hover:text-status-danger cursor-pointer"
                >
                  删除
                </button>
              </div>
            </div>

            {/* 右侧主引导区 + 底部单图直接手填小字入口 */}
            <div className="flex min-w-0 flex-1 flex-col items-center justify-between self-stretch py-0.5 text-center">
              <div
                role="button"
                tabIndex={0}
                data-slot="global-paste-trigger"
                aria-label="粘贴或选择截图"
                title={pasteShortcutTitle}
                onClick={openGlobalPicker}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openGlobalPicker();
                  }
                }}
                className="flex w-full flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-[#141413]/20"
              >
                <div className="font-serif text-[20px] leading-tight tracking-tight text-[#141413]">
                  互动截图已收到，请继续粘贴完播留存截图
                </div>
                <div className="text-[12px] text-[#78716C] truncate hidden sm:block">
                  直接按 {shortcuts.paste} 粘贴，或点击此处选择第 2 张截图
                </div>
              </div>
              {onExpandSingleImageManualFill ? (
                <button
                  type="button"
                  data-slot="single-image-manual-entry"
                  onClick={onExpandSingleImageManualFill}
                  className="text-[12px] text-[#78716C] underline-offset-2 transition-colors hover:text-[#141413] hover:underline cursor-pointer"
                >
                  只有一张图，直接展开手填
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            data-slot="global-paste-trigger"
            aria-label="粘贴或选择截图"
            title={pasteShortcutTitle}
            onClick={openGlobalPicker}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openGlobalPicker();
              }
            }}
            className={cn(
              "flex h-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 text-center transition-colors",
              isDragOverGlobal || pulseEmptySlots
                ? "border-[#D97757]/60 bg-[#D97757]/[0.04] ring-2 ring-status-warning ring-offset-1"
                : "border-[#D6D3D1] bg-white hover:border-[#78716C]/60",
            )}
          >
            <div className="font-serif text-[20px] leading-tight tracking-tight text-[#141413]">
              {!screenshotsRequired ? "作品异常时截图可以不交" : "把互动截图粘贴或拖进来"}
            </div>
            <div className="text-[12px] text-[#78716C] truncate hidden sm:block">
              一次传两张时，请按互动、留存的顺序上传
            </div>
            <span className="inline-flex min-h-[44px] sm:min-h-0 h-8 items-center rounded-md bg-[#D97757] px-4 text-[14px] text-white">
              选择截图
            </span>
          </div>
        )
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {SLOT_META.map((item) => {
            const slot = slots[item.role];
            const isEmpty = slot.status === "empty";
            const isUploading = slot.status === "uploading";
            const isRecognizing = slot.status === "recognizing";
            const isProcessing = isUploading || isRecognizing;
            const hasImage = Boolean(slot.assetUrl || slot.previewUrl);
            const isError = slot.status === "failed" && !slot.assetUrl;
            const isWarning =
              hasImage &&
              (slot.status === "pending_confirm" ||
                Boolean(slot.ocrFallback) ||
                ((slot.confidenceScore ?? 1) < 0.7 && slot.status !== "failed"));
            const needsAction = isError || Boolean(slot.ocrFallback) || slot.status === "pending_confirm" || slot.status === "failed";
            const canRetry =
              Boolean(onRetry) &&
              (Boolean(slot.assetUrl) || Boolean(slot.file)) &&
              !isProcessing &&
              needsAction;
            const elapsed = Math.max(1, Math.round((uploadProgress[item.role]?.elapsedMs ?? 0) / 1000));
            const isLongWaiting = Boolean(uploadProgress[item.role]?.isLongWaiting);
            const isCloudRestored = isCloudRestoredSlotImage(slot);
            const cloudSrc = isCloudRestored ? slot.assetUrl! : null;
            const cloudEntry = isCloudRestored ? resolveCloudSlotImageEntry(cloudImageStates[item.role], cloudSrc) : null;
            const isCloudLoading = Boolean(cloudEntry && cloudEntry.phase === "loading");
            const isCloudFailed = Boolean(cloudEntry && cloudEntry.phase === "failed");

            const baseStatusText = isUploading
              ? "上传中…"
              : isRecognizing
                ? isLongWaiting
                  ? `识别中，已等 ${elapsed} 秒，可以先填文案`
                  : `正在提取数字（已等 ${elapsed} 秒）…`
                : isError
                  ? slot.error || "未识别到图片内容，请点击重新上传"
                  : slot.ocrFallback
                    ? slot.error ? `${slot.error} · 数字请手填` : "这张没认出来，数字请手填"
                    : isWarning
                      ? slot.error ? `${slot.error} · 请核对下方数字` : "已识别，有几项请核对"
                      : "已识别";
            const statusText = isCloudFailed
              ? "来自云端 · 加载失败，请重试或重新上传"
              : isCloudLoading
                ? "来自云端 · 正在加载截图…"
                : baseStatusText;

            return (
              <div
                key={item.role}
                role="button"
                tabIndex={0}
                aria-label={isEmpty ? `${item.title}截图，点击选择文件` : `${item.title}截图，点击换一张`}
                title={isEmpty ? emptyCardShortcutTitle : "点击换一张；点小图看大图"}
                onClick={() => slotInputRefs.current[item.role]?.click()}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    slotInputRefs.current[item.role]?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverRole(item.role);
                }}
                onDragLeave={(e) => {
                  e.stopPropagation();
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverRole(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverRole(null);
                  const files = extractImageFiles(e.dataTransfer.files);
                  if (files.length === 1) onSelectFile(item.role, files[0]);
                  else if (files.length > 1) onUploadFiles(files);
                }}
                className={cn(
                  "group relative flex min-h-0 flex-1 cursor-pointer items-center gap-3 rounded-xl border px-3 transition-colors",
                  isEmpty
                    ? pulseEmptySlots
                      ? "border-dashed border-[#D97757]/60 bg-[#D97757]/[0.04] ring-2 ring-status-warning ring-offset-1"
                      : "border-dashed border-[#D6D3D1] bg-white hover:border-[#78716C]/60"
                    : "border-[#E2E2DF] bg-white hover:border-[#78716C]/60",
                  dragOverRole === item.role && "border-[#78716C] bg-[#EBEBE9]",
                  focusedRole === item.role && "border-[#78716C]/80 bg-[#F7F7F6]",
                  (isError || isCloudFailed) && "border-status-danger/40 bg-status-danger/[0.04]",
                )}
                data-cloud-image-loading={isCloudLoading ? "1" : undefined}
                data-cloud-image-failed={isCloudFailed ? "1" : undefined}
              >
                <input
                  ref={(el) => {
                    slotInputRefs.current[item.role] = el;
                  }}
                  type="file"
                  accept={ACCEPT}
                  className="hidden"
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const files = extractImageFiles(e.target.files);
                    if (files.length > 0) onSelectFile(item.role, files[0]);
                    e.target.value = "";
                  }}
                />

                {slot.assetUrl || slot.previewUrl ? (
                  <button
                    ref={(el) => {
                      triggerRefs.current[item.role] = el;
                    }}
                    type="button"
                    data-slot-trigger={item.role}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onPreviewSlot) onPreviewSlot(item.role);
                      else setInspectingRole(item.role);
                    }}
                    className="group/preview relative size-10 shrink-0 cursor-zoom-in overflow-hidden rounded-md border border-[#E2E2DF] bg-[#F1F1F0] outline-none focus-visible:ring-1 focus-visible:ring-[#141413]/20"
                    title={onPreviewSlot ? "在右侧对照栏看这张" : "点击同屏核对原图"}
                    aria-label={`同屏核对${item.title}原图`}
                  >
                    <ScreenshotImage
                      key={cloudEntry ? `${cloudEntry.src}:${cloudEntry.reloadSeq}` : (slot.assetUrl || slot.previewUrl)!}
                      src={(slot.assetUrl || slot.previewUrl)!}
                      alt={item.title}
                      variant="thumb"
                      className="h-full w-full object-cover"
                      onLoad={() => {
                        if (cloudSrc) {
                          setCloudImageStates((current) => markCloudSlotImageLoaded(current, item.role, cloudSrc));
                        }
                      }}
                      onError={() => {
                        if (cloudSrc) {
                          setCloudImageStates((current) => markCloudSlotImageFailed(current, item.role, cloudSrc));
                        }
                      }}
                    />
                    {isProcessing || isCloudLoading ? (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/30 backdrop-blur-[0.5px]">
                        <Loader2 className="size-4 animate-spin text-white" />
                      </span>
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover/preview:opacity-100">
                        <Eye className="size-3 text-white" />
                      </span>
                    )}
                  </button>
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-[#F1F1F0] text-[#78716C]">
                    {isProcessing ? <Loader2 className="size-4 animate-spin" /> : <ImageIcon className="size-4 stroke-[1.5]" />}
                  </span>
                )}

                <div className="min-w-0 flex-1" aria-live="polite">
                  <div className="text-[14px] text-[#1F1E1D] truncate">{item.shortTitle}</div>
                  <div
                    className={cn(
                      "text-[12px] truncate",
                      isError || isCloudFailed ? "text-status-danger" : isWarning || slot.ocrFallback ? "text-status-warning-text" : "text-[#78716C]",
                    )}
                    title={slot.error ?? undefined}
                  >
                    {isEmpty
                      ? screenshotsRequired
                        ? "还差这张 · 点击选择，或直接粘贴"
                        : "作品异常时可以不交"
                      : statusText}
                  </div>
                </div>

                {!isEmpty && (
                  <div
                    className={cn(
                      "flex shrink-0 items-center gap-1 transition-opacity",
                      !(needsAction || isCloudFailed) && "sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100",
                    )}
                  >
                    {isCloudFailed && cloudSrc && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCloudImageStates((current) => retryCloudSlotImageLoad(current, item.role, cloudSrc));
                          }}
                          aria-label={`重试加载${item.shortTitle}`}
                          className="inline-flex min-h-[44px] sm:min-h-0 h-7 items-center gap-1 rounded-md px-2 text-[12px] text-[#1F1E1D] hover:bg-[#EBEBE9] cursor-pointer"
                        >
                          <RefreshCw className="size-3" />
                          重试加载
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            slotInputRefs.current[item.role]?.click();
                          }}
                          aria-label={`重新上传${item.shortTitle}`}
                          className="inline-flex min-h-[44px] sm:min-h-0 h-7 items-center gap-1 rounded-md px-2 text-[12px] text-[#1F1E1D] hover:bg-[#EBEBE9] cursor-pointer"
                        >
                          <Upload className="size-3" />
                          重传
                        </button>
                      </>
                    )}
                    {canRetry && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRetry?.(item.role);
                        }}
                        aria-label={`重新识别${item.shortTitle}`}
                        title="重新识别"
                        className="inline-flex size-9 sm:size-7 items-center justify-center rounded-md text-[#78716C] hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
                      >
                        <RefreshCw className="size-3.5" />
                      </button>
                    )}
                    {onManualFill && needsAction && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onManualFill(item.role);
                        }}
                        aria-label={`手动填写${item.shortTitle}指标`}
                        className="inline-flex min-h-[44px] sm:min-h-0 h-7 items-center rounded-md px-2 text-[12px] text-[#1F1E1D] hover:bg-[#EBEBE9] cursor-pointer"
                      >
                        手填
                      </button>
                    )}
                    {!isProcessing && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(item.role);
                        }}
                        aria-label={`删除${item.shortTitle}`}
                        title="删除截图"
                        className="inline-flex size-9 sm:size-7 items-center justify-center rounded-md text-[#78716C] hover:bg-[#EBEBE9] hover:text-status-danger cursor-pointer"
                      >
                        <Trash2 className="size-3.5 stroke-[1.6]" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {inspectingRole && (slots[inspectingRole]?.assetUrl || slots[inspectingRole]?.previewUrl) && (
        <ScreenshotInspector
          url={(slots[inspectingRole]!.assetUrl || slots[inspectingRole]!.previewUrl)!}
          label={`${SLOT_META.find((s) => s.role === inspectingRole)?.shortTitle || "截图"} · 同屏核对`}
          tabs={[
            {
              key: "screenshot_1",
              label: "互动",
              disabled: !Boolean(slots.screenshot_1?.assetUrl || slots.screenshot_1?.previewUrl),
            },
            {
              key: "screenshot_2",
              label: "留存",
              disabled: !Boolean(slots.screenshot_2?.assetUrl || slots.screenshot_2?.previewUrl),
            },
          ]}
          activeTabKey={inspectingRole}
          onSelectTab={(key) => setInspectingRole(key as SubmissionSlotRole)}
          onClose={() => setInspectingRole(null)}
          onReturnFocus={() => triggerRefs.current[inspectingRole]?.focus()}
        />
      )}
    </div>
  );
}

export { SubmissionSlotsSection as 截图槽位区 };
