import assert from "node:assert/strict";
import test from "node:test";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useContentListState, type ContentListState } from "./content-list-state";

const scenarios = [
  {
    name: "单项筛选",
    change: (state: ContentListState) => state.updateFilter("keyword", "new subject"),
    url: "/admin/content?accountId=account-a&other=keep&keyword=new+subject",
    rendered: "1|account-a|new subject|all||",
  },
  {
    name: "组合筛选",
    change: (state: ContentListState) => state.handleDateChange("2026-11-28"),
    url: "/admin/content?accountId=account-a&other=keep&keyword=old&timeRange=custom&startDate=2026-11-28&endDate=2026-11-28",
    rendered: "1|account-a|old|custom|2026-11-28|2026-11-28",
  },
];

for (const { name, change, url, rendered } of scenarios) {
  test(`${name}回到第一页，替换 URL 后平滑回顶`, (t) => {
    const search = "?page=4&cursor=old&accountId=account-a&other=keep&keyword=old";
    const events: unknown[][] = [];
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: { pathname: "/admin/content", search },
        history: { replaceState: (...args: unknown[]) => events.push(["replaceState", ...args]) },
      },
    });
    t.after(() => {
      if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
      else Reflect.deleteProperty(globalThis, "window");
    });

    function applyFilterWithScrollTarget(state: ContentListState) {
      assert.equal(state.currentPage, 4);
      // SSR 不挂载 DOM，这里接入一个可记录滚动的表格替身。
      state.tableContainerRef.current = {
        scrollTo(options?: ScrollToOptions) { events.push(["scrollTo", options]); },
      } as HTMLDivElement;
      change(state);
    }

    function FilterConsumer() {
      const [applied, setApplied] = useState(false);
      const state = useContentListState({
        videos: [], snapshots: [], profiles: [], reviewReadiness: {}, onSelectVideoId() {},
      });
      if (!applied) {
        setApplied(true);
        applyFilterWithScrollTarget(state);
      }
      const { accountId, keyword, timeRange, startDate, endDate } = state.filters;
      return <output>{[state.currentPage, accountId, keyword, timeRange, startDate, endDate].join("|")}</output>;
    }

    const html = renderToStaticMarkup(
      <SearchParamsContext.Provider value={new URLSearchParams(search)}>
        <FilterConsumer />
      </SearchParamsContext.Provider>,
    );
    assert.equal(html, `<output>${rendered}</output>`);
    assert.deepEqual(events, [
      ["replaceState", null, "", url],
      ["scrollTo", { top: 0, behavior: "smooth" }],
    ]);
  });
}
