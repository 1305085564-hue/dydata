"use client";

import { useState, type RefObject } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 指标分组区, type MetricGroupHandle } from "@/components/submission/指标分组区";
import type { EditableMetricKey, SubmissionSlotRole } from "@/components/submission/提交状态机";
import type { ExtendedSubmissionIssueSummary } from "@/components/submission/填报表单状态";
import { isPublishedAtConfirmed } from "@/lib/video-submit-deadline";
import { normalizePublishedAtInputValue } from "@/lib/日报";
import { resolvePublishedAtSource } from "@/lib/published-at-source";
import { cn } from "@/lib/utils";
import type { EditableMetricField, FormMetaState } from "@/lib/video-submit/domain/video-submit-form-model";

export interface FormV2ResultsSectionProps {
  editing?: boolean;
  metricsSectionRef: RefObject<HTMLDivElement | null>;
  publishedAtSectionRef: RefObject<HTMLDivElement | null>;
  metaVideoTitleRef: RefObject<HTMLInputElement | null>;
  contentTextareaRef: RefObject<HTMLTextAreaElement | null>;
  metricsGroupRef: RefObject<MetricGroupHandle | null>;
  fields: Record<EditableMetricKey, EditableMetricField>;
  meta: FormMetaState;
  issueSummary: ExtendedSubmissionIssueSummary;
  slotProcessing: Record<SubmissionSlotRole, boolean>;
  inputsOpen: Record<SubmissionSlotRole, boolean>;
  hasAttemptedSubmit: boolean;
  publishedAtUnconfirmedReason: string;
  updateField: (key: EditableMetricKey, value: string) => void;
  restoreOcrValue: (key: EditableMetricKey) => void;
  handleFieldFocus: (key: EditableMetricKey) => void;
  handleFieldBlur: (key: EditableMetricKey) => void;
  updateMeta: <Key extends keyof FormMetaState>(key: Key, value: FormMetaState[Key]) => void;
  onInspectScreenshot?: () => void;
  disabledMetricKeys?: EditableMetricKey[];
}

/** 识别结果：数字、标题、发布时间都以读出来的字呈现；发布时间识别成功时静默纯文字展示，点击才可改；未识别或异常时亮黄框补填。 */
export function FormV2ResultsSection({
  editing = false,
  metricsSectionRef,
  publishedAtSectionRef,
  metaVideoTitleRef,
  contentTextareaRef,
  metricsGroupRef,
  fields,
  meta,
  issueSummary,
  slotProcessing,
  inputsOpen,
  hasAttemptedSubmit,
  publishedAtUnconfirmedReason,
  updateField,
  restoreOcrValue,
  handleFieldFocus,
  handleFieldBlur,
  updateMeta,
  onInspectScreenshot,
  disabledMetricKeys = [],
}: FormV2ResultsSectionProps) {
  const titleRequired = meta.anomalyStatus !== "abnormal";
  const titleMissing = titleRequired && !meta.videoTitle.trim();
  const titleBoxed = titleMissing && (editing || inputsOpen.screenshot_1 || hasAttemptedSubmit);
  const publishedConfirmed = isPublishedAtConfirmed(meta.publishedAtText);
  const publishedText = publishedConfirmed
    ? normalizePublishedAtInputValue(meta.publishedAt).replace("T", " ") || meta.publishedAtText
    : null;
  const editablePublishedAtValue = normalizePublishedAtInputValue(meta.publishedAt);
  const ocrPublishedAtValue = normalizePublishedAtInputValue(meta.ocrPublishedAt);

  // 日常填报下：成功认出合法发布时间时默认静默纯文字展示；点击文字才切换为可编辑时间框
  const [isEditingPublishedAt, setIsEditingPublishedAt] = useState(false);
  const [prevOcrPublishedAt, setPrevOcrPublishedAt] = useState(ocrPublishedAtValue);
  if (prevOcrPublishedAt !== ocrPublishedAtValue) {
    setPrevOcrPublishedAt(ocrPublishedAtValue);
    if (ocrPublishedAtValue && isPublishedAtConfirmed(ocrPublishedAtValue.replace("T", " "))) {
      setIsEditingPublishedAt(false);
    }
  }

  const publishedWarningActive =
    !publishedConfirmed && (inputsOpen.screenshot_2 || hasAttemptedSubmit || isEditingPublishedAt);
  const showDailyEditableInput =
    !editing &&
    (isEditingPublishedAt || (!publishedConfirmed && !slotProcessing.screenshot_2 && (inputsOpen.screenshot_2 || hasAttemptedSubmit)));

  return (
    <div className="space-y-3">
      <div ref={metricsSectionRef} data-submit-anchor="metrics">
        <指标分组区
          ref={metricsGroupRef}
          editing={editing}
          fields={fields}
          slotProcessing={slotProcessing}
          inputsOpen={inputsOpen}
          onFieldChange={updateField}
          onRestoreOcrValue={restoreOcrValue}
          onFocusField={handleFieldFocus}
          onBlurField={handleFieldBlur}
          anomalyStatus={meta.anomalyStatus}
          onInspectScreenshot={onInspectScreenshot}
          disabledKeys={disabledMetricKeys}
          onCompleteMetrics={() => document.getElementById("video_title")?.focus()}
          onAllDoubtsResolved={() => {
            const contentEl = contentTextareaRef.current ?? (typeof document !== "undefined" ? document.getElementById("content") : null);
            contentEl?.scrollIntoView({ behavior: "smooth", block: "center" });
            if (contentEl instanceof HTMLElement) {
              contentEl.focus({ preventScroll: true });
            }
          }}
        />
      </div>

      <div className="space-y-1">
        <div className="flex h-9 items-center gap-3 px-2">
          <Label htmlFor="video_title" className="w-16 shrink-0 text-[12px] font-normal text-[#78716C]">
            视频标题
          </Label>
          <Input
            id="video_title"
            ref={metaVideoTitleRef}
            value={meta.videoTitle}
            onChange={(event) => updateMeta("videoTitle", event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === "Enter") {
                event.preventDefault();
                contentTextareaRef.current?.focus();
              }
            }}
            placeholder={slotProcessing.screenshot_1 ? "识别中…" : "截图里认出标题后会自动带出"}
            className={cn(
              "h-9 min-h-0 flex-1 rounded-md px-2 font-sans text-[14px] text-[#141413] transition-colors placeholder:text-[#A8A29E] focus-visible:border-[#78716C] focus-visible:bg-white focus-visible:ring-1 focus-visible:ring-[#141413]/10",
              titleBoxed
                ? "border border-status-warning/50 bg-white shadow-input"
                : "border border-transparent bg-transparent shadow-none hover:bg-[#F1F1F0]",
            )}
          />
        </div>

        <div ref={publishedAtSectionRef} data-submit-anchor="publishedAt" className="flex h-9 items-center gap-3 px-2">
          <span className="w-16 shrink-0 text-[12px] text-[#78716C]">发布时间</span>
          {!editing ? (
            showDailyEditableInput ? (
              <Input
                aria-label={publishedConfirmed ? "修改发布时间" : "手填发布时间"}
                type="datetime-local"
                autoFocus={isEditingPublishedAt}
                value={editablePublishedAtValue}
                onChange={(event) => {
                  const value = event.target.value;
                  updateMeta("publishedAt", value);
                  updateMeta("publishedAtText", value.replace("T", " "));
                  updateMeta("publishedAtSource", resolvePublishedAtSource(value, ocrPublishedAtValue));
                }}
                onBlur={() => {
                  if (isPublishedAtConfirmed(meta.publishedAtText)) {
                    setIsEditingPublishedAt(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && publishedConfirmed) {
                    event.preventDefault();
                    setIsEditingPublishedAt(false);
                  }
                }}
                className={cn(
                  "h-9 min-h-0 flex-1 rounded-md bg-white px-2 font-sans text-[14px] text-[#141413] shadow-input focus-visible:border-[#78716C] focus-visible:ring-1 focus-visible:ring-[#141413]/10",
                  publishedWarningActive
                    ? "border border-status-warning/50"
                    : "border border-[#E2E2DF]",
                )}
              />
            ) : publishedText ? (
              <button
                type="button"
                data-slot="published-at-plain-trigger"
                aria-label="修改发布时间"
                title="点击修改发布时间"
                onClick={() => setIsEditingPublishedAt(true)}
                className="flex h-9 min-h-0 flex-1 cursor-pointer items-center rounded-md border border-transparent bg-transparent px-2 text-left font-sans text-[14px] tabular-nums text-[#141413] transition-colors hover:bg-[#F1F1F0] focus-visible:border-[#78716C] focus-visible:bg-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#141413]/10"
              >
                {publishedText}
              </button>
            ) : (
              <button
                type="button"
                aria-label="手填发布时间"
                onClick={() => setIsEditingPublishedAt(true)}
                className="flex h-9 min-h-0 flex-1 cursor-pointer items-center rounded-md border border-transparent bg-transparent px-2 text-left font-sans text-[14px] text-[#A8A29E] transition-colors hover:bg-[#F1F1F0]"
              >
                {slotProcessing.screenshot_2 ? "识别中…" : "从完播截图识别（点击可手填）"}
              </button>
            )
          ) : <div
            className={cn(
              "flex h-9 min-h-0 flex-1 items-center rounded-md px-2 font-sans text-[14px] transition-colors",
              publishedText
                ? "tabular-nums text-[#141413]"
                : issueSummary.publishedAtUnconfirmed && (inputsOpen.screenshot_2 || hasAttemptedSubmit)
                  ? "border border-status-warning/50 bg-white text-[12px] text-status-warning-text shadow-input"
                  : "text-[#A8A29E]",
            )}
          >
            {publishedText ? (
              publishedText
            ) : slotProcessing.screenshot_2 ? (
              "识别中…"
            ) : issueSummary.publishedAtUnconfirmed && (inputsOpen.screenshot_2 || hasAttemptedSubmit) ? (
              <span className="truncate" title={publishedAtUnconfirmedReason}>
                {publishedAtUnconfirmedReason}
              </span>
            ) : (
              "从完播截图识别"
            )}
          </div>}
        </div>
      </div>
    </div>
  );
}
