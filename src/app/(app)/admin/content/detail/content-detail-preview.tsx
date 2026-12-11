import { ChevronLeft, ChevronRight, Monitor, Smartphone, X } from "lucide-react";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useScreenshotGrant } from "@/components/screenshot-grant";
import { ScreenshotImage } from "@/components/screenshot/screenshot-image";
import {
  applyLightboxDragPan, applyLightboxWheelZoom, buildLightboxMicroHint,
  formatLightboxPage, INITIAL_LIGHTBOX_ZOOM, LIGHTBOX_DRAG_THRESHOLD_PX,
  stepLightboxIndex, toggleLightboxClickZoom,
} from "./content-detail-preview-zoom";

export interface ContentDetailPreviewProps {
  previewIndex: number | null;
  activeScreenshots: { label: string; url: string }[];
  aspectRatios: Record<string, number>;
  setPreviewIndex: Dispatch<SetStateAction<number | null>>;
  handleImageLoad: (url: string, ratio: number) => void;
}

function LightboxImage({ image, wide, page, total, onLoad }: {
  image: { label: string; url: string };
  wide: boolean;
  page: number;
  total: number;
  onLoad: (url: string, ratio: number) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [zoom, setZoom] = useState(INITIAL_LIGHTBOX_ZOOM);
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const moved = useRef(false);
  const zoomed = zoom.scale > 1;
  const frameSize = () => ({ width: frameRef.current?.clientWidth ?? 0, height: frameRef.current?.clientHeight ?? 0 });
  return (
    <div className="relative flex max-w-[calc(100vw-2.5rem)] flex-col items-center" onClick={(event) => event.stopPropagation()}>
      <div ref={frameRef} className="group relative overflow-hidden rounded-xl">
        {!loaded && (
          <span className="pointer-events-none absolute inset-0 grid place-items-center text-[12px] text-white/80 group-has-[[data-screenshot-placeholder]]:hidden group-has-[[data-screenshot-probing]]:hidden">
            正在加载大图…
          </span>
        )}
        <div style={{ transform: `translate(${zoom.offsetX}px, ${zoom.offsetY}px) scale(${zoom.scale})` }}>
          <ScreenshotImage
            src={image.url}
            alt={image.label}
            variant="stage"
            draggable={false}
            placeholderClassName="h-[240px] w-[min(80vw,380px)] rounded-xl border border-white/15 bg-white/10 text-white/80"
            onLoad={(event) => {
              const img = event.currentTarget;
              setLoaded(true);
              if (img.naturalWidth && img.naturalHeight) onLoad(image.url, img.naturalWidth / img.naturalHeight);
            }}
            className={`rounded-xl border border-white/15 bg-black object-contain shadow-claude-dialog ${loaded ? "" : "min-h-[240px] min-w-[min(80vw,380px)]"} ${wide
              ? "max-h-[calc(100dvh-9rem)] max-w-[calc(100vw-3.5rem)] w-auto h-auto"
              : "max-h-[calc(100dvh-9rem)] max-w-[min(90vw,560px)] w-auto h-auto"}`}
          />
        </div>
        {loaded && (
          <button
            type="button"
            aria-label={zoomed ? "还原截图" : "放大截图"}
            className={`absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white ${zoomed ? "cursor-grab touch-none active:cursor-grabbing" : "cursor-zoom-in"}`}
            onWheel={(event) => {
              if (event.ctrlKey) return;
              const size = frameSize();
              setZoom((current) => applyLightboxWheelZoom(current, event.deltaY, size));
            }}
            onClick={() => {
              if (!moved.current) setZoom(toggleLightboxClickZoom);
              moved.current = false;
            }}
            onPointerDown={(event) => {
              moved.current = false;
              if (!zoomed || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                pointer: event.pointerId, x: event.clientX, y: event.clientY,
                offsetX: zoom.offsetX, offsetY: zoom.offsetY,
              };
            }}
            onPointerMove={(event) => {
              const origin = drag.current;
              if (!origin || origin.pointer !== event.pointerId) return;
              const dx = event.clientX - origin.x;
              const dy = event.clientY - origin.y;
              if (!moved.current && Math.hypot(dx, dy) < LIGHTBOX_DRAG_THRESHOLD_PX) return;
              moved.current = true;
              const size = frameSize();
              setZoom((current) => ({ ...current, ...applyLightboxDragPan(origin, dx, dy, current.scale, size) }));
            }}
            onPointerUp={() => { drag.current = null; }}
            onLostPointerCapture={() => { drag.current = null; }}
          />
        )}
      </div>
      <div className="mt-3 flex max-w-full flex-wrap items-center justify-center gap-2 rounded-md bg-white/15 px-4 py-1.5 text-[12px] text-white">
        {wide ? <Monitor className="size-3.5" aria-hidden="true" /> : <Smartphone className="size-3.5" aria-hidden="true" />}
        <span>{image.label}</span>
        <span className="tabular-nums">{formatLightboxPage(page, total)}</span>
        <span className="text-white/80">{buildLightboxMicroHint({ total, zoomed })}</span>
      </div>
    </div>
  );
}

export function ContentDetailPreview({ previewIndex, activeScreenshots, aspectRatios, setPreviewIndex, handleImageLoad }: ContentDetailPreviewProps) {
  const { ready: screenshotGrantReady } = useScreenshotGrant();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  if (previewIndex === null || !activeScreenshots[previewIndex] || !screenshotGrantReady || typeof document === "undefined") return null;
  const image = activeScreenshots[previewIndex];
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) setPreviewIndex(null); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop data-slot="content-detail-overlay" forceRender className="fixed inset-0 z-[100] bg-[#141413]/85 backdrop-blur-md" />
      <DialogPrimitive.Popup
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-[100] flex flex-col items-center justify-center p-4 outline-none animate-in fade-in-0 duration-150 select-none"
        onClick={() => setPreviewIndex(null)}
        initialFocus={closeButtonRef}
        finalFocus
        onKeyDown={(event) => {
          if (activeScreenshots.length < 2 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === "ArrowLeft" ? -1 : 1;
          setPreviewIndex((index) => stepLightboxIndex(index, activeScreenshots.length, delta));
        }}
        aria-label="截图大图预览"
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <DialogPrimitive.Close
                ref={closeButtonRef}
                aria-label="关闭截图预览"
                type="button"
                className="absolute z-10 right-5 top-5 inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
              />
            }
          >
            <X className="size-5" />
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end">关闭预览 (Esc)</TooltipContent>
        </Tooltip>

        {activeScreenshots.length > 1 && (
          <>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="上一张"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewIndex((i) => stepLightboxIndex(i, activeScreenshots.length, -1));
                    }}
                    className="absolute z-10 left-4 top-1/2 -translate-y-1/2 inline-flex size-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25 transition-colors cursor-pointer"
                  />
                }
              >
                <ChevronLeft className="size-6" />
              </TooltipTrigger>
              <TooltipContent side="right">上一张 (←)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="下一张"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewIndex((i) => stepLightboxIndex(i, activeScreenshots.length, 1));
                    }}
                    className="absolute z-10 right-4 top-1/2 -translate-y-1/2 inline-flex size-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25 transition-colors cursor-pointer"
                  />
                }
              >
                <ChevronRight className="size-6" />
              </TooltipTrigger>
              <TooltipContent side="left">下一张 (→)</TooltipContent>
            </Tooltip>
          </>
        )}

        <LightboxImage
          key={`${previewIndex}:${image.url}`}
          image={image}
          wide={(aspectRatios[image.url] ?? 0.5) > 1.15}
          page={previewIndex}
          total={activeScreenshots.length}
          onLoad={handleImageLoad}
        />
      </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
