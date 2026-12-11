import assert from "node:assert/strict";
import { act, useState } from "react";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";
import type { FulfillmentCalendarData, FulfillmentMemberSummary } from "@/types/fulfillment";
import { setupDomTestEnv } from "@/lib/testing/dom-harness";
import { useFulfillmentWorkbenchActions } from "./fulfillment-workbench-actions";
import type { FulfillmentWorkbenchState } from "./fulfillment-workbench-state";

function feishuAction(enabled: boolean[], updating: boolean[]) {
  let actions: ReturnType<typeof useFulfillmentWorkbenchActions> | undefined;
  function Probe() {
    // SSR 测试探针仅向测试暴露回调，不渲染或更新界面；回调在渲染完成后才执行。
    // eslint-disable-next-line react-hooks/globals
    actions = useFulfillmentWorkbenchActions({
      state: {
        today: "2026-11-23",
        calendarData: { year: 2026, month: 11, members: [] },
        setFeishuEnabled: (value: boolean) => { enabled.push(value); },
        setIsUpdatingSettings: (value: boolean) => { updating.push(value); },
      } as unknown as FulfillmentWorkbenchState,
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  assert.ok(actions);
  return actions.handleFeishuChange;
}

for (const [label, fetcher, expected] of [
  ["无权限", async () => Response.json({ error: "只有老板能设置催交" }, { status: 403 }), "只有老板能设置催交"],
  ["后台失败", async () => Response.json({ error: "服务暂不可用（编号：req-feishu）" }, { status: 500 }), "服务暂不可用（编号：req-feishu）"],
  ["网络失败", async () => { throw new TypeError("private network details"); }, "网络连接异常，请检查网络后重试。"],
] as const) {
  test(`飞书开关${label}时回滚、展示真实原因并解除忙碌状态`, async (t) => {
    const enabled: boolean[] = [];
    const updating: boolean[] = [];
    const messages: string[] = [];
    t.mock.method(globalThis, "fetch", fetcher);
    t.mock.method(toast, "error", (message: string) => { messages.push(message); return 1; });
    await feishuAction(enabled, updating)(true);
    assert.deepEqual(enabled, [true, false]);
    assert.deepEqual(updating, [true, false]);
    assert.deepEqual(messages, [`${expected}（已恢复原样）`]);
  });
}

test("飞书开关在请求返回前立即更新，成功后保留新值", async (t) => {
  const enabled: boolean[] = [];
  const updating: boolean[] = [];
  const messages: string[] = [];
  let complete!: (response: Response) => void;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/admin/system/settings");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body as string), { feishuFulfillmentReminderEnabled: false });
    return new Promise<Response>((resolve) => { complete = resolve; });
  });
  t.mock.method(toast, "error", (message: string) => { messages.push(message); return 1; });
  const pending = feishuAction(enabled, updating)(false);
  assert.deepEqual(enabled, [false]);
  assert.deepEqual(updating, [true]);
  complete(Response.json({ ok: true }));
  await pending;
  assert.deepEqual(enabled, [false]);
  assert.deepEqual(updating, [true, false]);
  assert.deepEqual(messages, []);
});

function buildSampleMember(status: FulfillmentMemberSummary["days"][string]["status"], publishedCount = 0): FulfillmentMemberSummary {
  return {
    userId: "u-1",
    userName: "李明",
    teamId: "t-1",
    teamName: "A组",
    totalDays: 1,
    publishedDays: publishedCount > 0 ? 1 : 0,
    leaveDays: status === "leave" ? 1 : 0,
    waivedDays: 0,
    absentDays: status === "absent" ? 1 : 0,
    unconfirmedDays: status === "unconfirmed" ? 1 : 0,
    consecutiveMissing: 0,
    fulfillmentRate: 0,
    publishedCount,
    requiredCount: 1,
    remainingCount: 1,
    days: {
      "2026-11-20": {
        userId: "u-1",
        userName: "李明",
        teamId: "t-1",
        teamName: "A组",
        date: "2026-11-20",
        status,
        reason: status === "leave" ? "病假" : "",
        markedAt: "",
        markedByName: status === "leave" ? "王主管" : "",
        publishedCount,
        consecutiveMissing: 0,
      },
    },
  };
}

test("清单 25-②：月历点格改判与撤掉人工标记均当场乐观秒改、拦截连点重复请求，失败自动回退原状态并用全局报错说明原因", async (t) => {
  const env = setupDomTestEnv();
  const errorMessages: string[] = [];
  t.mock.method(toast, "error", (message: string) => {
    errorMessages.push(message);
    return 1;
  });

  let calendarRefreshes = 0;
  let latestCalendar!: FulfillmentCalendarData;
  let capturedActions!: ReturnType<typeof useFulfillmentWorkbenchActions>;

  function Probe({ initialMember }: { initialMember: FulfillmentMemberSummary }) {
    const [calendarData, setCalendarData] = useState<FulfillmentCalendarData>({
      year: 2026,
      month: 11,
      range: { preset: "month", startDate: "2026-11-01", endDate: "2026-11-23", label: "本月" },
      scope: { teamId: null, label: "全部" },
      filterOptions: { teams: [] },
      members: [initialMember],
      todayExceptions: [],
      rangeExceptions: [],
      stats: {
        totalMembers: 1,
        publishedToday: 0,
        pendingToday: 0,
        leaveToday: 0,
        waivedToday: 0,
        absentToday: 0,
        consecutiveMissingMembers: 0,
        periodFulfillmentRate: 0,
        publishedCount: 0,
        requiredCount: 1,
        pendingExemptionRequests: 0,
      },
    });
    // eslint-disable-next-line react-hooks/globals
    latestCalendar = calendarData;
    // eslint-disable-next-line react-hooks/globals
    capturedActions = useFulfillmentWorkbenchActions({
      state: {
        today: "2026-11-23",
        calendarData,
        setCalendarData,
        fetchAppeals: async () => {},
        refreshVisibleCalendar: async () => { calendarRefreshes += 1; },
      } as unknown as FulfillmentWorkbenchState,
    });
    return null;
  }

  const resolveMark = new Map<string, (res: Response) => void>();
  let markFetchCalls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/admin/fulfillment/mark") {
      markFetchCalls += 1;
      const { recordDate } = JSON.parse(init.body as string);
      return new Promise<Response>((resolve) => {
        resolveMark.set(recordDate, resolve);
      });
    }
    return Response.json({ ok: true });
  });

  const mounted = await env.mount(<Probe initialMember={{ ...buildSampleMember("unconfirmed", 0), consecutiveMissing: 3 }} />);
  try {
    let firstTask!: Promise<void>;
    let duplicateTask!: Promise<void>;
    let differentTask!: Promise<void>;
    await act(async () => {
      firstTask = capturedActions.handleQuickMarkCell("u-1", "2026-11-20", "leave");
      duplicateTask = capturedActions.handleQuickMarkCell("u-1", "2026-11-20", "leave");
      differentTask = capturedActions.handleQuickMarkCell("u-1", "2026-11-20", "absent");
    });

    assert.equal(latestCalendar.members[0].days["2026-11-20"].status, "leave", "点击菜单后应立即乐观变为目标状态");
    assert.equal(markFetchCalls, 1, "同格的相同或不同动作都不重复发请求");

    let otherDateTask!: Promise<void>;
    await act(async () => {
      otherDateTask = capturedActions.handleQuickMarkCell("u-1", "2026-11-21", "absent");
    });
    await act(async () => {
      resolveMark.get("2026-11-21")!(Response.json({ ok: true }));
      await otherDateTask;
    });
    assert.equal(calendarRefreshes, 0, "其他日期仍在保存时不能先用全量刷新盖掉乐观状态");

    await act(async () => {
      resolveMark.get("2026-11-20")!(Response.json({ error: "考勤账期已锁定，不能改判" }, { status: 409 }));
      await firstTask;
      await duplicateTask;
      await differentTask;
    });

    assert.equal(latestCalendar.members[0].days["2026-11-20"].status, "unconfirmed", "接口失败后应自动回退为原状态");
    assert.equal(latestCalendar.members[0].consecutiveMissing, 3);
    assert.equal(calendarRefreshes, 1);
    assert.deepEqual(errorMessages, ["考勤账期已锁定，不能改判"]);
  } finally {
    await mounted.unmount();
  }

  errorMessages.length = 0;
  let resolveRemove!: (res: Response) => void;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "/api/admin/fulfillment/remove") {
      return new Promise<Response>((resolve) => {
        resolveRemove = resolve;
      });
    }
    return Response.json({ ok: true });
  });

  const clearMount = await env.mount(<Probe initialMember={buildSampleMember("leave", 1)} />);
  try {
    let clearTask!: Promise<void>;
    await act(async () => {
      clearTask = capturedActions.handleClearManualOverrideCell("u-1", "2026-11-20");
    });

    assert.equal(
      latestCalendar.members[0].days["2026-11-20"].status,
      "published",
      "撤掉人工标记后应立即按系统判定乐观恢复为已发",
    );

    await act(async () => {
      resolveRemove(Response.json({ error: "数据库连接超时（编号：req-rm）" }, { status: 500 }));
      await clearTask;
    });

    assert.equal(latestCalendar.members[0].days["2026-11-20"].status, "leave", "撤掉标记失败后应自动回退原人工标记状态");
    assert.equal(latestCalendar.members[0].days["2026-11-20"].reason, "病假");
    assert.deepEqual(errorMessages, ["数据库连接超时（编号：req-rm）"]);
  } finally {
    await clearMount.unmount();
    env.cleanup();
  }
});
