import assert from "node:assert/strict";
import { act } from "react";
import test from "node:test";
import { OverflowFreezeTableCard } from "@/components/ui/overflow-freeze-table-card";
import { FakeElement, FakeEvent, FakeMouseEvent, setupDomTestEnv } from "@/lib/testing/dom-harness";
import { FulfillmentMatrixRoster } from "./fulfillment-matrix-roster";

function makeMember() {
  return {
    userId: "u1",
    userName: "测试成员",
    teamId: "t1",
    teamName: "内容组",
    publishedCount: 10,
    requiredCount: 12,
    totalDays: 30,
    publishedDays: 10,
    absentDays: 0,
    unconfirmedDays: 2,
    remainingCount: 2,
    fulfillmentRate: 83,
    leaveDays: 0,
    waivedDays: 0,
    consecutiveMissing: 0,
    days: {
      "2026-11-05": {
        userId: "u1",
        userName: "测试成员",
        teamId: "t1",
        teamName: "内容组",
        date: "2026-11-05",
        status: "leave" as const,
        reason: "事假",
        markedAt: "",
        markedByName: "管理员",
        publishedCount: 0,
        consecutiveMissing: 0,
      },
    },
  };
}

test("OverflowFreezeTableCard 在不溢出与溢出两种容器下仅于横向溢出时标记并启用首列冻结", async () => {
  const env = setupDomTestEnv();

  const renderSampleTable = () => (
    <OverflowFreezeTableCard freezeFirstCol>
      <table className="w-full min-w-[520px] table-fixed">
        <thead>
          <tr>
            <th>账号 / 作品标题</th>
            <th>日期</th>
            <th>播放量</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>测试作品</td>
            <td>2026-11-25</td>
            <td>1.2万</td>
          </tr>
        </tbody>
      </table>
    </OverflowFreezeTableCard>
  );

  // 1) 不溢出容器（宽屏 800px 放得下 520px 表格）
  const wideMount = await env.mount(renderSampleTable(), (host) => {
    const origAppend = host.appendChild.bind(host);
    host.appendChild = (child) => {
      const appended = origAppend(child);
      if (child instanceof FakeElement) {
        child.clientWidth = 800;
        child.scrollWidth = 520;
      }
      return appended;
    };
  });

  // 2) 溢出容器（窄屏 360px 放不下 520px 表格）
  const narrowMount = await env.mount(renderSampleTable(), (host) => {
    const origAppend = host.appendChild.bind(host);
    host.appendChild = (child) => {
      const appended = origAppend(child);
      if (child instanceof FakeElement) {
        child.clientWidth = 360;
        child.scrollWidth = 520;
      }
      return appended;
    };
  });

  try {
    const wideCard = wideMount.container.firstElementChild;
    const narrowCard = narrowMount.container.firstElementChild;
    assert.ok(wideCard && narrowCard);

    assert.equal(wideCard.getAttribute("data-overflow-x"), null, "未溢出容器不应打 data-overflow-x 标记");
    assert.equal(narrowCard.getAttribute("data-overflow-x"), "true", "溢出容器应标记 data-overflow-x=true");

    // 冻结样式仅通过 data-overflow-x=true 条件选择器激活，宽屏不强行 sticky
    assert.match(narrowCard.className, /\[&\[data-overflow-x=true\]_th:first-child\]:sticky/);
    assert.match(narrowCard.className, /\[&\[data-overflow-x=true\]_td:first-child\]:sticky/);
    assert.match(narrowCard.className, /\[&\[data-overflow-x=true\]_td:first-child\]:bg-white/);

    // 3) 动态缩放：宽容器缩窄后触发 ResizeObserver，自动冻结；重新放宽后解除冻结
    wideCard.clientWidth = 360;
    await act(async () => {
      env.triggerResizeObserver(wideCard);
    });
    assert.equal(wideCard.getAttribute("data-overflow-x"), "true", "容器变窄溢出后应开启首列冻结");

    wideCard.clientWidth = 800;
    await act(async () => {
      env.dispatchWindowEvent(new FakeEvent("resize"));
    });
    assert.equal(wideCard.getAttribute("data-overflow-x"), null, "容器恢复宽屏后应撤除首列冻结");
  } finally {
    await wideMount.unmount();
    await narrowMount.unmount();
    env.cleanup();
  }
});

test("FulfillmentMatrixRoster 真实渲染粘性表头、同步横滚并响应排序点击", async () => {
  const env = setupDomTestEnv();
  const sortChanges: Array<"asc" | "desc"> = [];

  const { container, unmount } = await env.mount(
    <FulfillmentMatrixRoster
      year={2026}
      month={11}
      today="2026-11-25"
      sortDir="desc"
      onSortDirChange={(dir) => sortChanges.push(dir)}
      emptyText="暂无成员"
      onCellClick={() => {}}
      members={[makeMember()]}
    />,
  );

  try {
    const stickyHeader = container.querySelector('[data-slot="fulfillment-sticky-header"]');
    const rosterBody = container.querySelector('[data-slot="fulfillment-roster-body"]');
    assert.ok(stickyHeader && rosterBody);

    assert.match(stickyHeader.className, /\bsticky\b/);
    assert.match(stickyHeader.className, /top-\[var\(--app-top-offset,64px\)\]/);
    assert.match(rosterBody.className, /\boverflow-x-auto\b/);
    assert.doesNotMatch(rosterBody.className, /max-h-/);
    assert.equal(container.querySelectorAll("colgroup").length, 2, "表头与表体应共用同款 colgroup 对齐列宽");

    // 滚动表体应同步表头 scrollLeft，刷新帧后再滚动表头应同步表体 scrollLeft
    rosterBody.scrollLeft = 180;
    await act(async () => {
      rosterBody.dispatchEvent(new FakeEvent("scroll"));
    });
    assert.equal(stickyHeader.scrollLeft, 180);

    env.flushAnimationFrames();
    stickyHeader.scrollLeft = 45;
    await act(async () => {
      stickyHeader.dispatchEvent(new FakeEvent("scroll"));
    });
    assert.equal(rosterBody.scrollLeft, 45);

    // 点击「本月」排序按钮应翻转排序方向
    const sortBtn = stickyHeader.querySelector("button");
    assert.ok(sortBtn);
    await act(async () => {
      sortBtn.dispatchEvent(new FakeMouseEvent("click"));
    });
    assert.deepEqual(sortChanges, ["asc"]);
  } finally {
    await unmount();
    env.cleanup();
  }
});

test("清单 25-① + 25-②：22px 色块保持原尺寸且外层单元格满热区可点，点改判动作菜单当场收起不等接口返回", async () => {
  const env = setupDomTestEnv();
  let resolveNetwork!: () => void;
  const markCalls: Array<{ userId: string; date: string; action: string }> = [];

  const { container, unmount } = await env.mount(
    <FulfillmentMatrixRoster
      year={2026}
      month={11}
      today="2026-11-25"
      sortDir="desc"
      emptyText="暂无成员"
      onCellClick={() => {}}
      onQuickMarkCell={(userId, date, action) => {
        markCalls.push({ userId, date, action });
        return new Promise<void>((resolve) => {
          resolveNetwork = resolve;
        });
      }}
      onClearManualOverride={() => Promise.resolve()}
      members={[makeMember()]}
    />,
  );

  try {
    const cellTrigger = container.querySelector('button[data-date="2026-11-05"]');
    assert.ok(cellTrigger);
    const parentTd = cellTrigger.parentElement;
    assert.ok(parentTd);
    assert.equal(parentTd.tagName, "TD");
    assert.match(parentTd.className, /\bp-0\b/, "外层 td 应无空白内边距死区");
    assert.match(cellTrigger.className, /\bw-full\b/, "触发按钮应铺满整个单元格宽度");
    assert.match(cellTrigger.className, /min-h-\[38px\]/, "触发按钮应覆盖整个单元格高度");

    const chip = cellTrigger.querySelector('[data-cell-chip="true"]');
    assert.ok(chip);
    assert.match(chip.className, /size-\[22px\]/, "内部色块保持 22×22px 清爽尺寸不变");

    // 点击满热区打开改判菜单
    await act(async () => {
      cellTrigger.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    const dialog = container.querySelector('[role="dialog"]');
    assert.ok(dialog, "点击单元格热区应打开改判菜单");

    // 点击「标为已发」：即使网络请求尚未 resolve，菜单也必须当场立即收起
    const markPublishedBtn = Array.from(dialog.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("标为已发"),
    );
    assert.ok(markPublishedBtn);
    await act(async () => {
      markPublishedBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });

    assert.equal(container.querySelector('[role="dialog"]'), null, "点击改判菜单后应立即收起，不傻等接口");
    assert.deepEqual(markCalls, [{ userId: "u1", date: "2026-11-05", action: "confirmed_published" }]);

    resolveNetwork();
  } finally {
    await unmount();
    env.cleanup();
  }
});
