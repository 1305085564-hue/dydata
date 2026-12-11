import type { RefCallback } from "react";
import { Eye, Image as ImageIcon, Loader2 } from "lucide-react";
import { ScreenshotImage } from "@/components/screenshot/screenshot-image";
import { cn } from "@/lib/utils";

interface SingleImagePasteBoxProps {
  imageSrc?: string | null;
  processing: boolean;
  highlighted: boolean;
  previewRef: RefCallback<HTMLButtonElement>;
  previewTitle: string;
  pasteTitle: string;
  pasteShortcut: string;
  onPreview: () => void;
  onPick: () => void;
  onReplace: () => void;
  onDelete: () => void;
  onManualFill?: () => void;
}

export function SingleImagePasteBox({
  imageSrc, processing, highlighted, previewRef, previewTitle, pasteTitle, pasteShortcut,
  onPreview, onPick, onReplace, onDelete, onManualFill,
}: SingleImagePasteBoxProps) {
  return (
    <div
      data-slot="two-step-paste-box"
      className={cn(
        "flex h-full items-center gap-4 rounded-xl border border-dashed px-4 py-2.5 transition-colors",
        highlighted
          ? "border-[#D97757]/60 bg-[#D97757]/[0.04] ring-2 ring-status-warning ring-offset-1"
          : "border-[#D6D3D1] bg-white hover:border-[#78716C]/60",
      )}
    >
      {/* 左侧：已收到的第 1 张互动截图缩略图 + 单张替换/删除 */}
      <div className="flex shrink-0 flex-col items-center gap-1">
        {imageSrc ? (
          <button
            ref={previewRef}
            type="button"
            onClick={onPreview}
            aria-label="同屏核对互动数据原图"
            title={previewTitle}
            className="group/preview relative size-16 cursor-zoom-in overflow-hidden rounded-md border border-[#E2E2DF] bg-[#F1F1F0] outline-none focus-visible:ring-1 focus-visible:ring-[#141413]/20"
          >
            <ScreenshotImage
              src={imageSrc}
              alt="互动数据"
              variant="thumb"
              className="h-full w-full object-cover"
            />
            {processing ? (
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
            {processing ? <Loader2 className="size-4 animate-spin" /> : <ImageIcon className="size-4" />}
          </span>
        )}
        <div className="flex items-center gap-1 text-[12px] text-[#78716C]">
          <button
            type="button"
            aria-label="替换互动截图"
            onClick={onReplace}
            className="rounded-md px-1.5 py-0.5 hover:bg-[#EBEBE9] hover:text-[#141413] cursor-pointer"
          >
            替换
          </button>
          <button
            type="button"
            aria-label="删除互动截图"
            onClick={onDelete}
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
          title={pasteTitle}
          onClick={onPick}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onPick();
            }
          }}
          className="flex w-full flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-[#141413]/20"
        >
          <div className="font-serif text-[20px] leading-tight tracking-tight text-[#141413]">
            互动截图已收到，请继续粘贴完播留存截图
          </div>
          <div className="text-[12px] text-[#78716C] truncate hidden sm:block">
            直接按 {pasteShortcut} 粘贴，或点击此处选择第 2 张截图
          </div>
        </div>
        {onManualFill ? (
          <button
            type="button"
            data-slot="single-image-manual-entry"
            onClick={onManualFill}
            className="text-[12px] text-[#78716C] underline-offset-2 transition-colors hover:text-[#141413] hover:underline cursor-pointer"
          >
            只有一张图，直接展开手填
          </button>
        ) : null}
      </div>
    </div>
  );
}
