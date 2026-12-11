import assert from "node:assert/strict";
import { act } from "react";
import test from "node:test";
import { InlineFeedbackTray } from "@/components/inline-feedback-tray";
import { FormV2SubmitFooter } from "@/app/(app)/dashboard/form-v2/submit-footer";
import { SubmissionSlotsSection } from "@/components/submission/截图槽位区";
import { createInitialSubmissionState } from "@/components/submission/提交状态机";
import { summarizeSubmissionIssues } from "@/components/submission/填报表单状态";
import { formatSubmitGapButtonLabel } from "@/lib/video-submit/domain/submit-gaps";
import { getPlatformShortcutLabels, isApplePlatform } from "@/lib/platform-shortcut";
import { setupDomTestEnv, type FakeElement } from "@/lib/testing/dom-harness";

function collectVisibleAndAttrText(root: FakeElement): string {
  const chunks: string[] = [root.textContent];
  const all = root.querySelectorAll("div, span, button, input, textarea, label, p");
  for (const el of all) {
    for (const val of Object.values(el.attributes)) {
      chunks.push(val);
    }
  }
  return chunks.join("\n");
}

test("isApplePlatform 与 getPlatformShortcutLabels：Windows/服务端严格返回 Ctrl+V / Ctrl+Enter，macOS 返回 ⌘V / ⌘Enter", () => {
  assert.equal(isApplePlatform(null), false);
  assert.equal(isApplePlatform({ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }), false);
  assert.equal(isApplePlatform({ platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }), false);
  assert.equal(isApplePlatform({ platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)" }), true);
  assert.equal(isApplePlatform({ platform: "iPad", userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0)" }), true);

  assert.deepEqual(getPlatformShortcutLabels(false), { paste: "Ctrl+V", submit: "Ctrl+Enter" });
  assert.deepEqual(getPlatformShortcutLabels(true), { paste: "⌘V", submit: "⌘Enter" });
});

test("formatSubmitGapButtonLabel：未填齐时文案为「去补齐：XXX」且多项最多列前两项", () => {
  assert.equal(formatSubmitGapButtonLabel([{ label: "文案" }]), "去补齐：文案");
  assert.equal(
    formatSubmitGapButtonLabel([{ label: "互动截图" }, { label: "完播截图" }, { label: "文案" }, { label: "题材" }]),
    "去补齐：互动截图、完播截图",
  );
});

test("全站可见快捷键提示在 Windows 环境下统一显示 Ctrl+V / Ctrl+Enter（绝不出现 ⌘），在 macOS 下显示 ⌘V / ⌘Enter", async () => {
  const baseState = createInitialSubmissionState();
  const summary = summarizeSubmissionIssues(baseState, {
    topicTag: "",
    videoTitle: "",
    content: "",
    publishedAtConfirmed: false,
    screenshotsRequired: true,
  });

  // 1) Windows 环境
  {
    const env = setupDomTestEnv({
      navigatorPlatform: "Win32",
      navigatorUserAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    });
    const mounted = await env.mount(
      <div>
        <SubmissionSlotsSection
          slots={baseState.slots}
          onSelectFile={() => {}}
          onUploadFiles={() => {}}
          onDelete={() => {}}
          showCards={false}
        />
        <FormV2SubmitFooter
          canActuallySubmit={false}
          issueSummary={summary}
          isSubmitted={false}
          lastSavedAt={null}
          appealRequired={false}
          appealStatus="idle"
          appealResultReason={null}
          appealPrecheckRequired={false}
          requestLateSubmission={() => {}}
          retryAppealResume={() => {}}
          isAppealResuming={false}
          isAppealSubmitting={false}
          isBackfillMode={false}
          submittedViewActive={false}
          triggerSubmit={() => {}}
          isSubmitting={false}
          submitButtonLabel="提交日报"
        />
        <InlineFeedbackTray
          initialAction="rejected"
          required
          title="驳回原因"
          scopeHint="仅申请人可见"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </div>,
    );
    try {
      await act(async () => {});
      const pasteTrigger = mounted.container.querySelector('[data-slot="global-paste-trigger"]');
      const footerButtons = Array.from(mounted.container.querySelectorAll("button"));
      const submitBtn = footerButtons.find((btn) => btn.textContent?.includes("去补齐："));
      const rejectTextarea = mounted.container.querySelector("textarea");

      assert.ok(pasteTrigger && submitBtn && rejectTextarea);
      assert.equal(pasteTrigger.getAttribute("title"), "点击选择，或直接粘贴截图（Ctrl+V）");
      assert.equal(submitBtn.getAttribute("title"), "Ctrl+Enter 提交");
      assert.equal(rejectTextarea.getAttribute("placeholder"), "输入驳回原因（必填，Ctrl+Enter 发送）...");
      assert.equal(collectVisibleAndAttrText(mounted.container).includes("⌘"), false, "Windows 环境下绝不允许出现 ⌘ 符号");
    } finally {
      await mounted.unmount();
      env.cleanup();
    }
  }

  // 2) macOS 环境
  {
    const env = setupDomTestEnv({
      navigatorPlatform: "MacIntel",
      navigatorUserAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
    });
    const mounted = await env.mount(
      <div>
        <SubmissionSlotsSection
          slots={baseState.slots}
          onSelectFile={() => {}}
          onUploadFiles={() => {}}
          onDelete={() => {}}
          showCards={false}
        />
        <FormV2SubmitFooter
          canActuallySubmit={true}
          issueSummary={{ ...summary, canSubmit: true }}
          isSubmitted={false}
          lastSavedAt={null}
          appealRequired={false}
          appealStatus="idle"
          appealResultReason={null}
          appealPrecheckRequired={false}
          requestLateSubmission={() => {}}
          retryAppealResume={() => {}}
          isAppealResuming={false}
          isAppealSubmitting={false}
          isBackfillMode={false}
          submittedViewActive={false}
          triggerSubmit={() => {}}
          isSubmitting={false}
          submitButtonLabel="提交日报"
        />
        <InlineFeedbackTray
          initialAction="approved"
          title="同意批注"
          scopeHint="通知申请人"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </div>,
    );
    try {
      await act(async () => {});
      const pasteTrigger = mounted.container.querySelector('[data-slot="global-paste-trigger"]');
      const footerButtons = Array.from(mounted.container.querySelectorAll("button"));
      const submitBtn = footerButtons.find((btn) => btn.textContent?.includes("提交日报"));
      const approveTextarea = mounted.container.querySelector("textarea");

      assert.ok(pasteTrigger && submitBtn && approveTextarea);
      assert.equal(pasteTrigger.getAttribute("title"), "点击选择，或直接粘贴截图（⌘V）");
      assert.equal(submitBtn.getAttribute("title"), "⌘Enter 提交");
      assert.equal(approveTextarea.getAttribute("placeholder"), "输入同行批注或提醒（选填，按 ⌘Enter 发送）...");
    } finally {
      await mounted.unmount();
      env.cleanup();
    }
  }
});
