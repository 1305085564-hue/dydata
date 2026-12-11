import assert from "node:assert/strict";
import { act, useRef, useState } from "react";
import test from "node:test";
import { FormV2ResultsSection } from "@/app/(app)/dashboard/form-v2/results-section";
import { FormV2Workspace } from "@/app/(app)/dashboard/form-v2/workspace";
import { createInitialSubmissionState, REQUIRED_METRIC_KEYS, type EditableMetricKey } from "@/components/submission/提交状态机";
import { summarizeSubmissionIssues, toManualFieldState, type EditableFieldState } from "@/components/submission/填报表单状态";
import { ScreenshotInspector } from "@/components/submission/截图检视器";
import {
  clampInspectorPan,
  clampInspectorScale,
  clampInspectorWindowPosition,
  stepInspectorWheelScale,
  toggleInspectorClickScale,
} from "@/components/submission/screenshot-inspector-logic";
import type { MetricGroupHandle } from "@/components/submission/指标分组区";
import { createEditableSlots, createInitialMeta, type EditableMetricField } from "@/lib/video-submit/domain/video-submit-form-model";
import { FakeElement, FakeEvent, FakeMouseEvent, setupDomTestEnv } from "@/lib/testing/dom-harness";

function fireNativeInputChange(el: unknown, nextValue: string) {
  const fakeEl = el as FakeElement & Record<string, unknown>;
  const protoSetter = Object.getOwnPropertyDescriptor(FakeElement.prototype, "value")?.set;
  protoSetter?.call(fakeEl, nextValue);
  const reactPropsKey = Object.keys(fakeEl).find((k) => k.startsWith("__reactProps$"));
  const reactProps = reactPropsKey ? (fakeEl[reactPropsKey] as { onChange?: (e: unknown) => void } | undefined) : undefined;
  if (typeof reactProps?.onChange === "function") {
    reactProps.onChange({
      target: fakeEl,
      currentTarget: fakeEl,
      defaultPrevented: false,
      nativeEvent: { defaultPrevented: false },
      preventDefault() {},
    });
  } else {
    fakeEl.dispatchEvent(new FakeEvent("input", { bubbles: true }));
    fakeEl.dispatchEvent(new FakeEvent("change", { bubbles: true }));
  }
}

function buildAllSettledFields(): Record<EditableMetricKey, EditableMetricField> {
  const base = createInitialSubmissionState().fields;
  const next = {} as Record<EditableMetricKey, EditableMetricField>;
  for (const key of Object.keys(base) as EditableMetricKey[]) {
    const val = key === "play_count" ? "5000" : REQUIRED_METRIC_KEYS.includes(key) ? "100" : "10";
    next[key] = {
      ...base[key],
      value: val,
      ocrValue: val,
      source: "ocr",
      confirmed: true,
      confidenceLevel: "high",
      ocrConfidenceLevel: "high",
    };
  }
  return next;
}

test("清单 03 + 清单 05：点击存疑格「没问题」撤除警告态变已核对并平滑连跳下一待核对/缺漏格，全清后自动聚焦文案框；非法输入顶栏提示零跳动", async () => {
  const env = setupDomTestEnv();

  function Harness() {
    const [fields, setFields] = useState<Record<EditableMetricKey, EditableMetricField>>(() => {
      const f = buildAllSettledFields();
      f.follower_gain = { ...f.follower_gain, confidenceLevel: "low", ocrConfidenceLevel: "low" };
      f.shares = { ...f.shares, value: "", ocrValue: null };
      f.favorites = { ...f.favorites, confidenceLevel: "medium", ocrConfidenceLevel: "medium" };
      return f;
    });
    const [meta, setMeta] = useState(() => ({
      ...createInitialMeta("2026-12-11", "u1", "2026-12-11", null),
      videoTitle: "测试标题",
      publishedAt: "2026-12-11T10:30",
      publishedAtText: "2026-12-11 10:30",
      ocrPublishedAt: "2026-12-11T10:30",
    }));
    const metricsSectionRef = useRef<HTMLDivElement | null>(null);
    const publishedAtSectionRef = useRef<HTMLDivElement | null>(null);
    const metaVideoTitleRef = useRef<HTMLInputElement | null>(null);
    const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const metricsGroupRef = useRef<MetricGroupHandle | null>(null);

    const state = {
      ...createInitialSubmissionState(),
      fields: fields as Record<EditableMetricKey, EditableFieldState>,
    };
    const issueSummary = summarizeSubmissionIssues(state, {
      videoTitle: meta.videoTitle,
      content: meta.content,
      publishedAtConfirmed: true,
      screenshotsRequired: false,
    });

    return (
      <div>
        <FormV2ResultsSection
          metricsSectionRef={metricsSectionRef}
          publishedAtSectionRef={publishedAtSectionRef}
          metaVideoTitleRef={metaVideoTitleRef}
          contentTextareaRef={contentTextareaRef}
          metricsGroupRef={metricsGroupRef}
          fields={fields}
          meta={meta}
          issueSummary={issueSummary}
          slotProcessing={{ screenshot_1: false, screenshot_2: false }}
          inputsOpen={{ screenshot_1: true, screenshot_2: true }}
          hasAttemptedSubmit={false}
          publishedAtUnconfirmedReason="请确认发布时间"
          updateField={(key, value) =>
            setFields((curr) => ({ ...curr, [key]: toManualFieldState({ ...curr[key], value }) }))
          }
          restoreOcrValue={() => {}}
          handleFieldFocus={() => {}}
          handleFieldBlur={() => {}}
          updateMeta={(k, v) => setMeta((curr) => ({ ...curr, [k]: v }))}
        />
        <textarea id="content" ref={contentTextareaRef} defaultValue="" />
      </div>
    );
  }

  const mounted = await env.mount(<Harness />);
  try {
    const confirmPills = mounted.container.querySelectorAll('[data-slot="confirm-doubt-pill"]');
    assert.equal(confirmPills.length, 2, "初始应有涨粉数与收藏数两个存疑胶囊按钮");
    assert.match(confirmPills[0].className, /\bh-6\b/);
    assert.match(confirmPills[0].className, /min-h-\[24px\]/);
    assert.match(confirmPills[0].className, /\brounded-full\b/);

    // 1. 点击涨粉数的「没问题」→ 焦点自动跳到下一个必填缺漏格（分享数 #metric-shares）
    await act(async () => {
      confirmPills[0].dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(env.document.activeElement?.getAttribute("id"), "metric-shares");
    assert.match(mounted.container.textContent ?? "", /已核对/);

    // 补填分享数后，点击最后一个存疑格（收藏数）的「没问题」→ 焦点自动落入「文案」输入框 #content
    const sharesInput = mounted.container.querySelector("#metric-shares");
    assert.ok(sharesInput);
    await act(async () => {
      fireNativeInputChange(sharesInput, "12");
    });

    const remainingPills = mounted.container.querySelectorAll('[data-slot="confirm-doubt-pill"]');
    assert.equal(remainingPills.length, 1);
    await act(async () => {
      remainingPills[0].dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(env.document.activeElement?.getAttribute("id"), "content", "所有待核对/缺漏数字处理完后焦点应落入文案框");

    // 2. 非法字符输入时，红色「请输入有效数字」只出现在顶栏固定槽位，不在输入框下方新增段落撑高卡片
    const playInput = mounted.container.querySelector("#metric-play_count");
    assert.ok(playInput);
    await act(async () => {
      fireNativeInputChange(playInput, "12abc");
    });
    const alertEl = mounted.container.querySelector('[role="alert"]');
    assert.ok(alertEl);
    assert.equal(alertEl.textContent, "请输入有效数字");
    assert.equal(alertEl.tagName, "SPAN", "非法数字提示应位于顶栏行内槽位而非下方新增块级段落");
  } finally {
    await mounted.unmount();
    env.cleanup();
  }
});

test("清单 02：日常填报识别出合法发布时间时默认纯文字静默展示，点击才可编辑，手改原样触发 manual 风控来源标记", async () => {
  const env = setupDomTestEnv();
  const metaChanges: Array<{ key: string; value: unknown }> = [];

  function Harness({ confirmed }: { confirmed: boolean }) {
    const [meta, setMeta] = useState(() => ({
      ...createInitialMeta("2026-12-11", "u1", "2026-12-11", null),
      publishedAt: confirmed ? "2026-12-11T09:15" : "",
      publishedAtText: confirmed ? "2026-12-11 09:15" : "",
      ocrPublishedAt: confirmed ? "2026-12-11T09:15" : "",
      publishedAtSource: confirmed ? ("ocr" as const) : null,
    }));
    const fields = buildAllSettledFields();
    const ref = useRef<HTMLDivElement | null>(null);
    const titleRef = useRef<HTMLInputElement | null>(null);
    const contentRef = useRef<HTMLTextAreaElement | null>(null);
    const groupRef = useRef<MetricGroupHandle | null>(null);
    const issueSummary = summarizeSubmissionIssues(
      { ...createInitialSubmissionState(), fields: fields as Record<EditableMetricKey, EditableFieldState> },
      { publishedAtConfirmed: confirmed, screenshotsRequired: false },
    );

    return (
      <FormV2ResultsSection
        metricsSectionRef={ref}
        publishedAtSectionRef={ref}
        metaVideoTitleRef={titleRef}
        contentTextareaRef={contentRef}
        metricsGroupRef={groupRef}
        fields={fields}
        meta={meta}
        issueSummary={issueSummary}
        slotProcessing={{ screenshot_1: false, screenshot_2: false }}
        inputsOpen={{ screenshot_1: true, screenshot_2: true }}
        hasAttemptedSubmit={false}
        publishedAtUnconfirmedReason="请确认发布时间"
        updateField={() => {}}
        restoreOcrValue={() => {}}
        handleFieldFocus={() => {}}
        handleFieldBlur={() => {}}
        updateMeta={(key, value) => {
          metaChanges.push({ key, value });
          setMeta((curr) => ({ ...curr, [key]: value }));
        }}
      />
    );
  }

  // 1) 已识别出合法发布时间 → 默认纯文字按钮、无 datetime-local 黄框
  const mounted = await env.mount(<Harness confirmed />);
  try {
    assert.equal(mounted.container.querySelector('input[type="datetime-local"]'), null);
    const plainBtn = mounted.container.querySelector('[data-slot="published-at-plain-trigger"]');
    assert.ok(plainBtn);
    assert.equal(plainBtn.textContent, "2026-12-11 09:15");
    assert.doesNotMatch(plainBtn.className, /border-status-warning/);

    // 点击纯文字后切换为可编辑时间框（非警告黄框），手改后触发 publishedAtSource = "manual"
    await act(async () => {
      plainBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    const dtInput = mounted.container.querySelector('input[type="datetime-local"]') as HTMLInputElement | null;
    assert.ok(dtInput);
    assert.doesNotMatch(dtInput.className, /border-status-warning/);

    await act(async () => {
      fireNativeInputChange(dtInput, "2026-12-10T20:00");
    });
    assert.ok(
      metaChanges.some((item) => item.key === "publishedAtSource" && item.value === "manual"),
      "手动修改发布时间必须原样标记 publishedAtSource 为 manual 以触发补交审批与事后核查风控",
    );
  } finally {
    await mounted.unmount();
  }

  // 2) 未识别出合法发布时间 → 直接亮黄框提示补填
  const unconfirmedMount = await env.mount(<Harness confirmed={false} />);
  try {
    const dtInput = unconfirmedMount.container.querySelector('input[type="datetime-local"]');
    assert.ok(dtInput);
    assert.match(dtInput.className, /border-status-warning\/50/);
  } finally {
    await unconfirmedMount.unmount();
    env.cleanup();
  }
});

test("清单 01：日常交作业仅传第 1 张截图时保持 136px 大粘贴框不塌缩，点「只有一张图，直接展开手填」或第 2 张进入后转双卡并展开", async () => {
  const env = setupDomTestEnv();

  function WorkspaceHarness({ editing = false, screenshotsRequired = true, retentionArrived = false }: {
    editing?: boolean;
    screenshotsRequired?: boolean;
    retentionArrived?: boolean;
  }) {
    const slots = createEditableSlots();
    slots.screenshot_1 = {
      ...slots.screenshot_1,
      status: "confirmed",
      confirmed: true,
      assetUrl: "https://example.com/1.png",
      previewUrl: "https://example.com/1.png",
    };
    if (retentionArrived) {
      slots.screenshot_2 = {
        ...slots.screenshot_2,
        status: "confirmed",
        confirmed: true,
        assetUrl: "https://example.com/2.png",
        previewUrl: "https://example.com/2.png",
      };
    }
    const fields = buildAllSettledFields();
    const meta = createInitialMeta("2026-12-11", "u1", "2026-12-11", null);
    const divRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const groupRef = useRef<MetricGroupHandle | null>(null);
    const issueSummary = summarizeSubmissionIssues(
      { ...createInitialSubmissionState(), slots, fields: fields as Record<EditableMetricKey, EditableFieldState> },
      { screenshotsRequired },
    );

    return (
      <FormV2Workspace
        editing={editing}
        slots={slots}
        slotsSectionRef={divRef}
        metricsSectionRef={divRef}
        publishedAtSectionRef={divRef}
        metaSectionRef={divRef}
        topicTagSectionRef={divRef}
        metaVideoTitleRef={inputRef}
        contentTextareaRef={textareaRef}
        metricsGroupRef={groupRef}
        fields={fields}
        meta={meta}
        issueSummary={issueSummary}
        hasAttemptedSubmit={false}
        publishedAtUnconfirmedReason="请确认发布时间"
        handleSlotUpload={() => {}}
        handleUnifiedUpload={() => {}}
        setDeleteTargetRole={() => {}}
        handleSlotRetry={() => {}}
        updateSlotsState={() => {}}
        screenshotsRequired={screenshotsRequired}
        focusedRole={null}
        pulseSlots={false}
        isMoreOpen={false}
        setIsMoreOpen={() => {}}
        updateField={() => {}}
        restoreOcrValue={() => {}}
        handleFieldFocus={() => {}}
        handleFieldBlur={() => {}}
        updateMeta={() => {}}
        roleVisible={{ script_author: true, video_editor: true, operator: true }}
        hasAnyVisibleRole
        hiddenRoleRestoreLabel={null}
        showAllRoles={() => {}}
        resolveRoleDisplay={() => ({ text: "我", external: false, inactive: false, historical: false })}
        loadOperatorMembers={() => {}}
        setSelectingRole={() => {}}
        hideRole={() => {}}
        selectedTopicId={null}
        selectedTopicTitle={null}
        handleSelectTopic={() => {}}
        handlePasteContent={() => {}}
        isPastedFeedback={false}
      />
    );
  }

  const dailyMount = await env.mount(<WorkspaceHarness />);
  try {
    const twoStepBox = dailyMount.container.querySelector('[data-slot="two-step-paste-box"]');
    assert.ok(twoStepBox, "仅上传第 1 张图时应保持 136px 大粘贴框不塌缩");
    assert.match(twoStepBox.textContent ?? "", /互动截图已收到，请继续粘贴完播留存截图/);
    assert.ok(dailyMount.container.querySelector('button[aria-label="替换互动截图"]'));
    assert.ok(dailyMount.container.querySelector('button[aria-label="删除互动截图"]'));
    assert.equal(dailyMount.container.querySelector('[data-slot="workspace-details-panel"]'), null);

    // 点击框底小字「只有一张图，直接展开手填」→ 转为双卡并展开下方核对与文案区
    const manualBtn = dailyMount.container.querySelector('[data-slot="single-image-manual-entry"]');
    assert.ok(manualBtn);
    await act(async () => {
      manualBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(dailyMount.container.querySelector('[data-slot="two-step-paste-box"]'), null);
    assert.ok(dailyMount.container.querySelector('[data-slot="workspace-details-panel"]'));
  } finally {
    await dailyMount.unmount();
  }

  const twoImageMount = await env.mount(<WorkspaceHarness retentionArrived />);
  try {
    assert.equal(twoImageMount.container.querySelector('[data-slot="two-step-paste-box"]'), null);
    assert.ok(twoImageMount.container.querySelector('[data-slot="workspace-details-panel"]'));
  } finally {
    await twoImageMount.unmount();
  }

  // 历史编辑态与异常免图态保持直接展开不变
  const editMount = await env.mount(<WorkspaceHarness editing />);
  const abnormalMount = await env.mount(<WorkspaceHarness screenshotsRequired={false} />);
  try {
    assert.ok(editMount.container.querySelector('[data-slot="workspace-details-panel"]'));
    assert.ok(abnormalMount.container.querySelector('[data-slot="workspace-details-panel"]'));
  } finally {
    await editMount.unmount();
    await abnormalMount.unmount();
    env.cleanup();
  }
});

test("清单 06：窄屏画中画截图检视器支持互动/留存分段切换、两倍放大平移限位与顶栏自由拖拽视口边界保护", async () => {
  assert.equal(clampInspectorScale(0.4), 1);
  assert.equal(clampInspectorScale(3.5), 2);
  assert.equal(toggleInspectorClickScale(1), 2);
  assert.equal(toggleInspectorClickScale(2), 1);
  assert.equal(stepInspectorWheelScale(1, -100), 1.25);
  assert.equal(stepInspectorWheelScale(2, -100), 2);
  assert.deepEqual(
    clampInspectorPan({ pan: { x: 999, y: -999 }, scale: 1, stageWidth: 360, stageHeight: 300 }),
    { x: 0, y: 0 },
  );
  assert.deepEqual(
    clampInspectorWindowPosition({
      left: -120,
      top: 980,
      width: 410,
      height: 460,
      viewportWidth: 1024,
      viewportHeight: 768,
      margin: 8,
    }),
    { left: 8, top: 300 },
  );

  const env = setupDomTestEnv();
  const selectedTabs: string[] = [];
  const mounted = await env.mount(
    <ScreenshotInspector
      url="https://example.com/1.png"
      label="互动截图 · 同屏核对"
      tabs={[
        { key: "screenshot_1", label: "互动" },
        { key: "screenshot_2", label: "留存" },
      ]}
      activeTabKey="screenshot_1"
      onSelectTab={(key) => selectedTabs.push(key)}
      onClose={() => {}}
      onReturnFocus={() => {}}
    />,
  );

  try {
    const inspector = env.document.body.querySelector('[data-testid="pip-inspector"]');
    assert.ok(inspector);
    assert.equal(inspector.getAttribute("data-zoom-scale"), "1");

    const tabButtons = Array.from(inspector.querySelectorAll('[role="tab"]'));
    assert.deepEqual(tabButtons.map((b) => b.textContent), ["互动", "留存"]);
    await act(async () => {
      tabButtons[1].dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.deepEqual(selectedTabs, ["screenshot_2"]);

    // 点击图片或缩放按钮进入 2 倍放大
    const stage = inspector.querySelector('[data-slot="inspector-stage"]');
    assert.ok(stage);
    await act(async () => {
      stage.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(inspector.getAttribute("data-zoom-scale"), "2");
  } finally {
    await mounted.unmount();
    env.cleanup();
  }
});
