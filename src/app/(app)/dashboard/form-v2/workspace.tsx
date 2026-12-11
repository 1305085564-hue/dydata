"use client";

import { useState, type RefObject } from "react";
import { motion } from "framer-motion";
import { 截图槽位区 } from "@/components/submission/截图槽位区";
import type { SubmissionSlotRole } from "@/components/submission/提交状态机";
import { cn } from "@/lib/utils";
import { SUBMIT_STEPS, resolveSubmitStep } from "@/lib/video-submit/domain/submit-gaps";
import type { SlotViewState } from "@/lib/video-submit/domain/video-submit-form-model";
import { FormV2ResultsSection, type FormV2ResultsSectionProps } from "./results-section";
import { FormV2ContentSection, type FormV2ContentSectionProps } from "./content-section";
import { FormV2MoreSection, type FormV2MoreSectionProps } from "./more-section";

type SlotsUpdater = (
  updater:
    | Record<SubmissionSlotRole, SlotViewState>
    | ((current: Record<SubmissionSlotRole, SlotViewState>) => Record<SubmissionSlotRole, SlotViewState>),
) => void;

export type FormV2WorkspaceProps = Omit<FormV2ResultsSectionProps, "slotProcessing" | "inputsOpen"> &
  Omit<FormV2ContentSectionProps, "contentMissing"> &
  Omit<FormV2MoreSectionProps, "open" | "onToggle" | "topicTagMissing"> & {
    slots: Record<SubmissionSlotRole, SlotViewState>;
    slotsSectionRef: RefObject<HTMLDivElement | null>;
    handleSlotUpload: (role: SubmissionSlotRole, file: File) => void;
    handleUnifiedUpload: (files: File[]) => void;
    setDeleteTargetRole: (role: SubmissionSlotRole | null) => void;
    handleSlotRetry: (role: SubmissionSlotRole) => void;
    updateSlotsState: SlotsUpdater;
    screenshotsRequired: boolean;
    focusedRole: SubmissionSlotRole | null;
    /** 宽屏有对照栏时：点截图小图让对照栏切到这张 */
    onPreviewSlot?: (role: SubmissionSlotRole) => void;
    pulseSlots: boolean;
    isMoreOpen: boolean;
    setIsMoreOpen: (open: boolean | ((current: boolean) => boolean)) => void;
  };

const SLOT_ROLES: SubmissionSlotRole[] = ["screenshot_1", "screenshot_2"];

/**
 * 单栏自上而下：截图 → 识别结果 → 文案 → 更多。视线顺序 = 做事顺序。
 * 日常新交作业时：两张截图没齐前保持 136px 大粘贴框不塌缩（第 1 张进来后框内展示首张缩略图与替换/删除，并给「只有一张图，直接展开手填」）；
 * 第 2 张进入（或点手填）后截图区转为双卡，下方指标核对与文案区做 200ms 柔和淡入展开。
 * 历史编辑态与“作品被限流或删了”免图态保持直接展开不变。
 */
export function FormV2Workspace(props: FormV2WorkspaceProps) {
  const {
    slots,
    slotsSectionRef,
    metricsSectionRef,
    handleSlotUpload,
    handleUnifiedUpload,
    setDeleteTargetRole,
    handleSlotRetry,
    updateSlotsState,
    screenshotsRequired,
    focusedRole,
    onPreviewSlot,
    pulseSlots,
    isMoreOpen,
    setIsMoreOpen,
    editing = false,
    issueSummary,
    hasAttemptedSubmit,
    meta,
    updateMeta,
    videoFieldsEnabled,
  } = props;
  const [manualEntry, setManualEntry] = useState(false);
  const bothSlotsFilled = SLOT_ROLES.every((role) => slots[role].status !== "empty");
  // 只看槽位里有没有图，不等识别结果；一旦两槽齐过就保持展开
  const [slotsExpanded, setSlotsExpanded] = useState(bothSlotsFilled);
  if (bothSlotsFilled && !slotsExpanded) setSlotsExpanded(true);
  // 记录初始是否直接展开（历史编辑态、免图态或恢复出双图草稿），仅日常从折叠态展开时做 200ms 柔和淡入
  const [startedCollapsed] = useState(() => !(editing || bothSlotsFilled || !screenshotsRequired));

  const slotProcessing = Object.fromEntries(
    SLOT_ROLES.map((role) => [role, slots[role].status === "uploading" || slots[role].status === "recognizing"]),
  ) as Record<SubmissionSlotRole, boolean>;
  const inputsOpen = Object.fromEntries(
    SLOT_ROLES.map((role) => [
      role,
      manualEntry || !screenshotsRequired || Boolean(slots[role].ocrFallback) || (slots[role].status !== "empty" && !slotProcessing[role]),
    ]),
  ) as Record<SubmissionSlotRole, boolean>;
  const showDetails = editing || slotsExpanded || manualEntry || !screenshotsRequired;
  // 仅当两张截图齐过、点击单图/无图直接手填、历史编辑态或异常免图态时才切换为双卡；只传第 1 张时保持 136px 大粘贴框不塌缩
  const anySlotFilled = SLOT_ROLES.some((role) => slots[role].status !== "empty");
  const showSlotCards = showDetails;
  const shouldFadeInDetails = startedCollapsed && !editing && screenshotsRequired;
  const [inspectingRole, setInspectingRole] = useState<SubmissionSlotRole | null>(null);
  const currentStep = resolveSubmitStep(issueSummary);
  const moreOpen = isMoreOpen || (hasAttemptedSubmit && issueSummary.topicTagMissing);

  const handleOpenNarrowInspector = !onPreviewSlot && anySlotFilled
    ? () => {
        const target = (focusedRole && (slots[focusedRole]?.assetUrl || slots[focusedRole]?.previewUrl))
          ? focusedRole
          : (slots.screenshot_1?.assetUrl || slots.screenshot_1?.previewUrl)
            ? "screenshot_1"
            : "screenshot_2";
        setInspectingRole(target);
      }
    : undefined;

  return (
    <div className="space-y-5">
      {videoFieldsEnabled !== false && (
      <div ref={slotsSectionRef} data-submit-anchor="slots" className="space-y-2">
        <截图槽位区
          slots={slots}
          onSelectFile={handleSlotUpload}
          onUploadFiles={handleUnifiedUpload}
          onDelete={(role) => setDeleteTargetRole(role)}
          onRetry={handleSlotRetry}
          showCards={showSlotCards}
          inspectingRole={inspectingRole}
          onInspectRole={setInspectingRole}
          onExpandSingleImageManualFill={() => setManualEntry(true)}
          onManualFill={(role) => {
            updateSlotsState((current) => {
              const hasUploadedScreenshot = Boolean(current[role].assetUrl);
              return {
                ...current,
                [role]: {
                  ...current[role],
                  status: hasUploadedScreenshot ? "confirmed" : "empty",
                  confirmed: hasUploadedScreenshot,
                  requiresManualConfirmation: false,
                  error: null,
                  assetUrl: hasUploadedScreenshot ? current[role].assetUrl : null,
                  previewUrl: hasUploadedScreenshot ? current[role].previewUrl : null,
                  file: hasUploadedScreenshot ? current[role].file : null,
                  fileName: hasUploadedScreenshot ? current[role].fileName : undefined,
                  recognizedFields: null,
                  ocrSummary: undefined,
                  ocrFallback: hasUploadedScreenshot,
                },
              };
            });
            setManualEntry(true);
            metricsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
          screenshotsRequired={screenshotsRequired}
          focusedRole={focusedRole}
          onPreviewSlot={onPreviewSlot}
          pulseEmptySlots={pulseSlots}
        />
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 text-[12px]">
          <ol className="flex min-w-0 items-center gap-2 overflow-hidden text-[#A8A29E]" aria-label="提交步骤">
            {SUBMIT_STEPS.map((step, index) => (
              <li key={step} className="flex shrink-0 items-center gap-2">
                {index > 0 ? <span aria-hidden>→</span> : null}
                <span
                  aria-current={index === currentStep ? "step" : undefined}
                  className={cn(index === currentStep ? "text-[#141413]" : index < currentStep ? "text-[#78716C]" : "")}
                >
                  {step}
                </span>
              </li>
            ))}
          </ol>
          {manualEntry ? (
            <div className="flex shrink-0 items-center gap-2 text-[#78716C]">
              <button
                type="button"
                onClick={() => setManualEntry(false)}
                className="hover:text-[#141413] hover:underline cursor-pointer"
              >
                返回上传截图
              </button>
              <span aria-hidden className="text-[#A8A29E]">·</span>
              <button
                type="button"
                onClick={() => {
                  setManualEntry(false);
                  updateMeta("anomalyStatus", "abnormal");
                  setIsMoreOpen(true);
                }}
                className="hover:text-[#141413] hover:underline cursor-pointer"
              >
                作品被限流或删了
              </button>
            </div>
          ) : !showDetails && (
            <div className="flex shrink-0 items-center gap-2 text-[#78716C]">
              {!anySlotFilled && (
                <>
                  <button type="button" onClick={() => setManualEntry(true)} className="hover:text-[#141413] hover:underline cursor-pointer">
                    没有截图，直接手填
                  </button>
                  <span aria-hidden className="text-[#A8A29E]">·</span>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  updateMeta("anomalyStatus", "abnormal");
                  setIsMoreOpen(true);
                }}
                className="hover:text-[#141413] hover:underline cursor-pointer"
              >
                作品被限流或删了
              </button>
            </div>
          )}
        </div>
      </div>
      )}

      {showDetails && (
        <motion.div
          data-slot="workspace-details-panel"
          initial={shouldFadeInDetails ? { opacity: 0, y: 4 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-5"
        >
          <FormV2ResultsSection
            {...props}
            slotProcessing={slotProcessing}
            inputsOpen={inputsOpen}
            onInspectScreenshot={handleOpenNarrowInspector}
          />
          <FormV2ContentSection {...props} contentMissing={issueSummary.missingRequiredMeta.includes("content")} />
          <FormV2MoreSection
            {...props}
            open={moreOpen}
            onToggle={() => setIsMoreOpen((current) => !current)}
            topicTagMissing={issueSummary.topicTagMissing}
            meta={meta}
            videoFieldsEnabled={videoFieldsEnabled}
          />
        </motion.div>
      )}
    </div>
  );
}
