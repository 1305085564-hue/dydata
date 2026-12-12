import assert from "node:assert/strict";
import { act, startTransition, useState } from "react";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

import type { AiConfigBundle } from "@/app/(app)/admin/ai-config/hooks/use-ai-config";
import type { TopicPoolItem } from "@/components/topics-v2/types";
import type { ActionCenterSummary } from "@/lib/action-center/types";
import { computeAvailability } from "@/lib/ai-config/availability";
import { DEFAULT_EVALUATION_STANDARDS } from "@/lib/evaluation-standards";
import { archiveMemberGroups } from "@/lib/modules/domain/batch-archive";
import { FakeElement, FakeEvent, FakeMouseEvent, setupDomTestEnv } from "@/lib/testing/dom-harness";
import { createInitialMeta } from "@/lib/video-submit/domain/video-submit-form-model";
import type { SubmissionUiState } from "@/lib/video-submit-workflow/ui-state";

function enhanceWindowForBrowserTests(pathname = "/admin/caliber") {
  const win = globalThis.window as unknown as Record<string, unknown>;
  win.setInterval = (...args: Parameters<typeof setInterval>) => globalThis.setInterval(...args);
  win.clearInterval = (id?: ReturnType<typeof setInterval>) => globalThis.clearInterval(id);
  win.getComputedStyle = (el?: { style?: Record<string, string> }) => ({
    overflow: el?.style?.overflow ?? "visible",
    overflowX: el?.style?.overflowX ?? "visible",
    overflowY: el?.style?.overflowY ?? "visible",
    paddingRight: el?.style?.paddingRight ?? "0px",
    getPropertyValue: (k: string) => el?.style?.[k] ?? "",
  });
  win.location = {
    href: `http://localhost:3000${pathname}`,
    origin: "http://localhost:3000",
    protocol: "http:",
    pathname,
    search: "",
    hash: "",
  };
  win.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  });
  Object.defineProperty(globalThis, "self", {
    value: globalThis.window,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "CSS", {
    value: { escape: (s: string) => s },
    configurable: true,
    writable: true,
  });
  return () => {
    delete (globalThis as Record<string, unknown>).self;
    delete (globalThis as Record<string, unknown>).CSS;
  };
}

function fireInputChange(el: FakeElement | Element | null, nextValue: string) {
  assert.ok(el, "期望目标输入框存在");
  const fakeEl = el as unknown as FakeElement & Record<string, unknown>;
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

function makeRouter(pushed: string[] = []): AppRouterInstance {
  return {
    back() {},
    forward() {},
    refresh() {},
    push(href: string) {
      pushed.push(href);
    },
    replace() {},
    prefetch() {},
    bfcacheId: "ux-rework-test",
  };
}

test("补证 07：提交完成页点击「AI 检查样本质量」进入加载态并在返回结果后平滑展开诊断卡片", async () => {
  const env = setupDomTestEnv();
  const cleanupSelf = enhanceWindowForBrowserTests("/dashboard");
  const { SubmittedView } = await import("@/app/(app)/dashboard/form-v2/submitted-view");

  function SubmittedProbe() {
    const [, setInteracted] = useState(false);
    const [, setSubmitted] = useState(true);
    const [, setReportId] = useState<string | null>("rep-12345678");
    const [qualityCheck, setQualityCheck] = useState<SubmissionUiState["qualityCheck"]>({
      data: null,
      loading: false,
    });
    const meta = {
      ...createInitialMeta("2026-12-12", "u-1", "2026-12-12", null),
      videoTitle: "主力资金洗盘识别实录",
      publishedAt: "2026-12-12T09:30",
    };

    return (
      <div>
        <SubmittedView
          meta={meta}
          setHasUserInteracted={setInteracted}
          handleGoToTopics={() => {}}
          setIsSubmitted={setSubmitted}
          setSubmittedReportId={setReportId}
          submittedReportId="rep-12345678"
          submittedReportDate="2026-12-12"
          submittedVideoId="vid-1"
          setQualityCheck={setQualityCheck}
          qualityCheck={qualityCheck}
          handleQualityCheck={() => {
            setQualityCheck({ data: null, loading: true });
          }}
          handleFixIssue={() => {}}
        />
        <button
          id="finish-ai-check"
          type="button"
          onClick={() =>
            setQualityCheck({
              loading: false,
              data: {
                reportId: "rep-12345678",
                overallStatus: "warning",
                checkedAt: "2026-12-12T01:35:00.000Z",
                issues: [
                  {
                    severity: "warning",
                    title: "完播率与均播时长轻微偏离",
                    detail: "建议复核完播截图中的整体完播率数字",
                    suggestedFix: "edit_field",
                  },
                ],
              },
            })
          }
        >
          注入结果
        </button>
      </div>
    );
  }

  const mounted = await env.mount(<SubmittedProbe />);
  try {
    const triggerBtn = Array.from(mounted.container.querySelectorAll("button")).find((btn) =>
      (btn.textContent ?? "").includes("AI 检查样本质量"),
    );
    assert.ok(triggerBtn);

    await act(async () => {
      triggerBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.match(mounted.container.textContent ?? "", /AI 分析中…/);

    const finishBtn = mounted.container.querySelector("#finish-ai-check");
    await act(async () => {
      finishBtn?.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.match(mounted.container.textContent ?? "", /警告/);
    assert.match(mounted.container.textContent ?? "", /完播率与均播时长轻微偏离/);
    const animatedWrap = Array.from(mounted.container.querySelectorAll("div")).find((div) =>
      div.className.includes("overflow-hidden") && (div.textContent ?? "").includes("完播率与均播时长轻微偏离"),
    );
    assert.ok(animatedWrap, "AI 样本质量诊断卡应包裹在 overflow-hidden 平滑高度展开容器内");
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }
});

test("补证 20：行动中枢打开期间每 60 秒自动静默推进待办的相对时间文案", async (t) => {
  const env = setupDomTestEnv();
  const cleanupSelf = enhanceWindowForBrowserTests("/dashboard");
  const { ApprovalWorkbench } = await import("@/components/approval-workbench/approval-workbench");
  let fakeNow = Date.parse("2026-12-12T02:00:30.000Z");
  t.mock.method(Date, "now", () => fakeNow);
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "/api/exemptions/pending") return Response.json({ data: [] });
    return Response.json({});
  });

  const capturedIntervals: Array<() => void> = [];
  const win = globalThis.window as unknown as {
    setInterval: (cb: TimerHandler, ms?: number) => number;
    clearInterval: (id?: number) => void;
  };
  win.setInterval = (cb: TimerHandler, ms?: number) => {
    if (ms === 60_000 && typeof cb === "function") {
      capturedIntervals.push(cb as () => void);
    }
    return capturedIntervals.length;
  };
  win.clearInterval = () => {};

  const summary: ActionCenterSummary = {
    urgentCount: 0,
    todoCount: 1,
    approvalCount: 0,
    updatedAt: "2026-12-12T02:00:00.000Z",
    topItems: [
      {
        id: "todo-recent-1",
        source: "notification",
        priority: "P1",
        title: "核对新入队成员权限申请",
        description: "新提交的入队申请等待分配小组",
        actionLabel: "前往处理",
        actionUrl: "/admin/modules",
        action: { type: "navigate", url: "/admin/modules" },
        status: "open",
        createdAt: "2026-12-12T01:01:00.000Z",
        dedupeKey: "notification:todo-recent-1",
        exemption_category: null,
      },
    ],
  };

  const mounted = await env.mount(
    <ApprovalWorkbench
      open
      onOpenChange={() => {}}
      activeTab="todos"
      onTabChange={() => {}}
      isAdmin
      summary={summary}
    />,
  );

  try {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.match(env.document.body.textContent ?? "", /刚刚/);
    assert.ok(capturedIntervals.length >= 1, "面板打开时应注册 60 秒相对时间刷新定时器");

    fakeNow += 60_000;
    await act(async () => {
      for (const tick of capturedIntervals) tick();
    });
    assert.match(env.document.body.textContent ?? "", /1 小时前/);
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }
});

test("补证 31：成员管理批量归档按 3 人一组并发推进并实时展示「归档中 x / y…」进度与拒绝原因", async () => {
  const env = setupDomTestEnv();
  const cleanupSelf = enhanceWindowForBrowserTests("/admin/modules");
  const { MemberBatchActions } = await import("@/components/modules/member-batch-actions");
  let resolveSecondGroup!: (res: Array<{ id: string; error?: string }>) => void;

  function BatchArchiveProbe() {
    const [selectedIds, setSelectedIds] = useState(["u-1", "u-2", "u-3", "u-4"]);
    const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
    const [summaryText, setSummaryText] = useState("");

    const startBatch = async () => {
      const total = selectedIds.length;
      setProgress({ completed: 0, total });
      let callIndex = 0;
      const outcome = await archiveMemberGroups(
        selectedIds,
        async (group) => {
          callIndex++;
          if (callIndex === 1) {
            assert.equal(group.length, 3, "第一批应按 3 人一组并发执行");
            return group.map((id) => ({ id }));
          }
          return new Promise((resolve) => {
            resolveSecondGroup = resolve;
          });
        },
        (completed, all) => setProgress({ completed, total: all }),
      );
      setProgress(null);
      setSelectedIds([]);
      setSummaryText(`成功:${outcome.successIds.length},失败:${outcome.failures[0]?.error ?? "无"}`);
    };

    return (
      <div>
        <button id="run-batch-archive" type="button" onClick={() => void startBatch()}>
          开始归档
        </button>
        <output id="archive-summary">{summaryText}</output>
        <MemberBatchActions
          progress={progress}
          selectedMemberIds={selectedIds}
          canManageMembers={false}
          localTeams={[]}
          handleBatchTransferTeam={() => {}}
          canManageLifecycle
          setBatchArchiveReason={() => {}}
          setBatchArchiveOpen={() => {}}
          setSelectedMemberIds={setSelectedIds}
        />
      </div>
    );
  }

  const mounted = await env.mount(<BatchArchiveProbe />);
  try {
    assert.match(mounted.container.textContent ?? "", /已选 4 人/);
    await act(async () => {
      mounted.container.querySelector("#run-batch-archive")?.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    const statusEl = mounted.container.querySelector('[role="status"]');
    assert.ok(statusEl);
    assert.equal(statusEl.textContent, "归档中 3 / 4…");

    await act(async () => {
      resolveSecondGroup([{ id: "u-4", error: "不能归档团队管理员" }]);
      await Promise.resolve();
    });
    assert.equal(mounted.container.querySelector("#archive-summary")?.textContent, "成功:3,失败:不能归档团队管理员");
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }
});

test("补证 32：负责人可编辑态下留存权重实时计算差额且不重复标题，未保存点击站内导航弹出站内确认窗，保存成败渲染红绿状态圆点", async (t) => {
  const env = setupDomTestEnv();
  const cleanupSelf = enhanceWindowForBrowserTests("/admin/caliber");
  const { EvaluationStandardsTabs } = await import("@/app/(app)/admin/caliber/evaluation-standards-tabs");
  const pushedHrefs: string[] = [];
  let putShouldSucceed = false;

  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.equal(url, "/api/admin/evaluation-standards");
    assert.equal(init?.method, "PUT");
    if (!putShouldSucceed) {
      return Response.json({ error: "并发版本冲突，请刷新重试" }, { status: 409 });
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as { standards: typeof DEFAULT_EVALUATION_STANDARDS };
    return Response.json({
      standards: body.standards,
      updatedAt: "2026-12-12T04:00:00.000Z",
      canEdit: true,
    });
  });

  const mounted = await env.mount(
    <AppRouterContext.Provider value={makeRouter(pushedHrefs)}>
      <div>
        <a id="top-nav-dashboard" href="/dashboard">
          回工作台
        </a>
        <EvaluationStandardsTabs
          calculationContent={<p>计算口径说明</p>}
          initialSettings={{ standards: DEFAULT_EVALUATION_STANDARDS, updatedAt: "2026-12-01T00:00:00.000Z" }}
          canEdit
        />
      </div>
    </AppRouterContext.Provider>,
  );

  try {
    const evalTabBtn = Array.from(mounted.container.querySelectorAll('[role="tab"]')).find((t) =>
      (t.textContent ?? "").includes("评价标准"),
    );
    await act(async () => {
      evalTabBtn?.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });

    const totalCell = mounted.container.querySelector('[data-slot="retention-weight-total"]');
    assert.ok(totalCell);
    assert.equal(totalCell.textContent, "100%");

    // 1) 修改整体完播率权重 15 → 10，表尾实时显示 95%（还差 5%），且同一格不再重复印「当前合计：」
    const completionWeightInput = mounted.container.querySelector('input[aria-label="整体完播率权重"]');
    await act(async () => {
      fireInputChange(completionWeightInput, "10");
    });
    assert.match(totalCell.textContent ?? "", /95%/);
    assert.match(totalCell.textContent ?? "", /还差 5%/);
    assert.doesNotMatch(totalCell.textContent ?? "", /当前合计：/);

    // 2) 未保存状态下点击站内链接 → 拦截默认跳转并弹出站内 ConfirmDialog
    const navLink = mounted.container.querySelector("#top-nav-dashboard");
    assert.ok(navLink);
    const dispatchCapturedDocumentClick = (target: FakeElement) => {
      const evt = new FakeMouseEvent("click", { bubbles: true, cancelable: true, button: 0 }) as FakeMouseEvent & {
        stopImmediatePropagation?: () => void;
        _immediateStopped?: boolean;
      };
      evt.stopImmediatePropagation = () => {
        evt._immediateStopped = true;
        evt.stopPropagation();
      };
      evt.target = target;
      for (const fn of [...(env.document.listeners.click ?? [])]) {
        fn(evt);
        if (evt._immediateStopped) break;
      }
      return evt;
    };
    let clickEvt!: FakeMouseEvent;
    await act(async () => {
      clickEvt = dispatchCapturedDocumentClick(navLink);
      env.flushAnimationFrames();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.equal(clickEvt.defaultPrevented, true);
    assert.deepEqual(pushedHrefs, []);
    assert.match(env.document.documentElement.textContent ?? "", /评价标准尚未保存/);

    // 点「留在当前页」关闭弹窗不跳转
    const stayBtn = Array.from(env.document.body.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("留在当前页"),
    );
    assert.ok(stayBtn);
    await act(async () => {
      stayBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.deepEqual(pushedHrefs, []);

    // 3) 恢复权重至 100%，修改最低播放量制造合法脏状态，验证保存失败红点与保存成功绿点
    await act(async () => {
      fireInputChange(completionWeightInput, "15");
      fireInputChange(mounted.container.querySelector('input[aria-label="最低播放量"]'), "8000");
    });
    assert.equal(totalCell.textContent, "100%");

    const saveBtn = Array.from(mounted.container.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("保存标准"),
    );
    assert.ok(saveBtn);

    await act(async () => {
      saveBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.ok(mounted.container.querySelector('[data-status-dot="danger"]'), "保存失败应渲染红色状态圆点");

    putShouldSucceed = true;
    await act(async () => {
      saveBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.ok(mounted.container.querySelector('[data-status-dot="success"]'), "保存成功应渲染绿色状态圆点");

    // 4) 再次制造未保存修改并确认「放弃并离开」→ router.push 正常跳转
    await act(async () => {
      fireInputChange(mounted.container.querySelector('input[aria-label="最低播放量"]'), "9000");
    });
    await act(async () => {
      dispatchCapturedDocumentClick(navLink);
    });
    const leaveBtn = Array.from(env.document.body.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("放弃并离开"),
    );
    assert.ok(leaveBtn);
    await act(async () => {
      leaveBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.deepEqual(pushedHrefs, ["/dashboard"]);
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }
});

test("补证 33：AI 配置负责人视角点击「刷新配置」图标旋转，点击「去修 →」避开吸顶栏并触发可重复播放的暖橙呼吸高亮", async (t) => {
  const env = setupDomTestEnv();
  const cleanupSelf = enhanceWindowForBrowserTests("/admin/ai-config");
  const { AIConfigShell } = await import("@/app/(app)/admin/ai-config/ai-config-shell");
  const baseInput = {
    providers: [{ id: "p-1", name: "主服务商", protocol: "openai_compatible" as const, is_enabled: true, description: null, base_url: "https://api.example.com" }],
    keys: [
      {
        id: "k-1",
        provider_id: "p-1",
        label: "一号密钥",
        is_enabled: true,
        consecutive_failures: 3,
        unhealthy_until: "2099-01-01T00:00:00.000Z",
        last_failure_at: "2026-12-12T01:00:00.000Z",
        last_success_at: null,
        last_error_message: "401 Unauthorized",
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-12T01:00:00.000Z",
      },
    ],
    models: [
      {
        id: "km-1",
        key_id: "k-1",
        model_id: "claude-haiku-5-5",
        canonical_model_id: "claude-haiku-5-5",
        display_name: "Claude Haiku 5.5",
        is_enabled: true,
        sort_order: 1,
        consecutive_failures: 3,
        unhealthy_until: "2099-01-01T00:00:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
      },
    ],
    featureControls: [
      {
        key: "ocr_screenshot",
        label: "截图识别",
        description: "提取截图指标",
        group: "business" as const,
        routing: "binding" as const,
        bindingId: "b-1",
        modelId: "claude-haiku-5-5",
        systemPrompt: null,
        outputTokenLimit: 1024,
        contextMessageLimit: 4,
        isEnabled: true,
        lifecycleState: "active" as const,
        archivedAt: null,
        archivedReason: null,
      },
    ],
    featureBindings: [
      {
        id: "b-default",
        feature_key: "default",
        label: "全局默认",
        model_id: "claude-haiku-5-5",
        system_prompt: null,
        output_token_limit: 1024,
        context_message_limit: 4,
        is_enabled: true,
        lifecycle_state: "active" as const,
        archived_at: null,
        archived_reason: null,
      },
    ],
  };
  const bundle: AiConfigBundle = {
    ...baseInput,
    availability: computeAvailability({
      providers: baseInput.providers,
      keys: baseInput.keys,
      models: baseInput.models,
      featureControls: baseInput.featureControls,
      defaultBinding: baseInput.featureBindings[0],
    }),
  };

  let holdRefresh = false;
  let resolveRefresh!: (res: Response) => void;
  t.mock.method(globalThis, "fetch", async () => {
    if (holdRefresh) {
      return new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });
    }
    return Response.json(bundle);
  });

  const mounted = await env.mount(
    <SearchParamsContext.Provider value={new URLSearchParams()}>
      <AIConfigShell />
    </SearchParamsContext.Provider>,
  );

  try {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    // 1) 点击「刷新配置」→ 按钮进入 aria-busy 且图标带 animate-spin 旋转，完成后停止
    const refreshBtn = mounted.container.querySelector('button[aria-label="刷新配置"]');
    assert.ok(refreshBtn);
    holdRefresh = true;
    await act(async () => {
      refreshBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(refreshBtn.getAttribute("aria-busy"), "true");
    assert.match(refreshBtn.querySelector("svg")?.getAttribute("class") ?? "", /animate-spin/);

    await act(async () => {
      holdRefresh = false;
      resolveRefresh(Response.json(bundle));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.doesNotMatch(refreshBtn.querySelector("svg")?.getAttribute("class") ?? "", /animate-spin/);

    // 2) 点击功能表「去修 →」→ 目标模型卡预留吸顶栏偏移并挂上可见暖橙呼吸高亮，重复点击可重播
    const repairBtn = Array.from(mounted.container.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("去修"),
    );
    assert.ok(repairBtn, "故障模型应在功能表露出「去修 →」按钮");

    await act(async () => {
      repairBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      env.flushAnimationFrames();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });

    const modelCard = mounted.container.querySelector('[data-model-card="claude-haiku-5-5"]') as HTMLElement | null;
    assert.ok(modelCard);
    assert.match(modelCard.style.scrollMarginTop, /var\(--app-top-offset\)/);
    assert.ok(modelCard.classList.contains("animate-warm-focus-breathe"), "定位到位后应触发暖橙淡底呼吸高亮");

    // 超过 1.05s 自动卸除后，再次点击同一个模型的「去修 →」仍能重新触发呼吸高亮
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100));
    });
    assert.equal(modelCard.classList.contains("animate-warm-focus-breathe"), false);

    await act(async () => {
      repairBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      env.flushAnimationFrames();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.ok(modelCard.classList.contains("animate-warm-focus-breathe"), "再次点击同一模型去修应重新触发暖橙呼吸高亮");
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }
});

test("补证 34 + 红线复核：登录页密码显隐按钮键盘可达且输错密码触发水平轻抖；选题网格卡片悬停只换浅底色不变阴影", async () => {
  const env = setupDomTestEnv();
  const cleanupSelf = enhanceWindowForBrowserTests("/login");
  const [{ LoginForm }, { PoolGrid }] = await Promise.all([
    import("@/app/(auth)/login/login-form"),
    import("@/components/topics-v2/pool/PoolGrid"),
  ]);

  const mounted = await env.mount(
    <AppRouterContext.Provider value={makeRouter()}>
      <SearchParamsContext.Provider value={new URLSearchParams()}>
        <LoginForm
          initialEmail="tester@dydata.cc"
          action={async () => ({ error: "Invalid login credentials", email: "tester@dydata.cc" })}
        />
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>,
  );

  try {
    const pwdInput = mounted.container.querySelector("#password") as HTMLInputElement | null;
    const toggleBtn = mounted.container.querySelector('button[aria-label="显示密码"]');
    assert.ok(pwdInput);
    assert.ok(toggleBtn);
    assert.notEqual(toggleBtn.getAttribute("tabindex"), "-1", "密码显隐按钮不得设置 tabIndex=-1 阻断键盘聚焦");
    assert.equal(pwdInput.getAttribute("type"), "password");

    await act(async () => {
      toggleBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(pwdInput.getAttribute("type"), "text");
    assert.ok(mounted.container.querySelector('button[aria-label="隐藏密码"]'));

    // 输入错误密码并提交表单 → 密码框清空、回焦并挂上 animate-shake-horizontal
    await act(async () => {
      fireInputChange(pwdInput, "wrong-pass");
    });
    const form = mounted.container.querySelector("form") as unknown as FakeElement & Record<string, unknown>;
    const reactPropsKey = Object.keys(form).find((k) => k.startsWith("__reactProps$"));
    const formProps = reactPropsKey ? (form[reactPropsKey] as { action?: (fd: FormData) => unknown }) : undefined;
    await act(async () => {
      if (typeof formProps?.action === "function") {
        const fd = new FormData();
        fd.set("email", "tester@dydata.cc");
        fd.set("password", "wrong-pass");
        startTransition(() => {
          void formProps.action!(fd);
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await act(async () => {
      env.flushAnimationFrames();
    });

    assert.equal(pwdInput.value, "");
    assert.equal(env.document.activeElement?.getAttribute("id"), "password");
    assert.match(pwdInput.className, /animate-shake-horizontal/);
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }

  // 红线复核：选题网格卡片悬停只改浅底色 hover:bg-[#F7F7F6]，不再带 hover:shadow-claude-float
  const topicItem = {
    id: "123e4567-e89b-12d3-a456-426614174011",
    title: "缩量十字星变盘信号",
    hook: "看懂量价背离关键位",
    isWritingByMe: false,
    topics: { id: "t-1", name: "技术形态" },
    summary: null,
  } as unknown as TopicPoolItem;
  const poolMarkup = renderToStaticMarkup(
    <PoolGrid items={[topicItem]} loading={false} onGoToFeishu={() => {}} onSelectTopic={() => {}} />,
  );
  assert.match(poolMarkup, /hover:bg-\[#F7F7F6\]/);
  assert.doesNotMatch(poolMarkup, /hover:shadow-claude-float/);
});
