import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { WorkGroupListTab } from "./work-group-list-tab";
import type { WorkGroupSummaryRow, WorkGroupViews } from "@/lib/collaboration/domain/types";

/**
 * 小队列表用真实渲染出的 DOM 断言：列头、组长分组名与副文案、数值格式、冷启动、未分组区及权限隔离。
 */

const noop = () => {};

function stripTags(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function tableHeaderLabels(html: string) {
  return [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((match) => stripTags(match[1]));
}

function group(overrides: Partial<WorkGroupSummaryRow> = {}): WorkGroupSummaryRow {
  return {
    id: "leader-1",
    leaderId: "leader-1",
    name: "雷洋组",
    kind: "leader",
    teamId: "team-1",
    memberCount: 3,
    aggregate: {
      reportCount: 0,
      snapshotCount: 0,
      totalPlay: 0,
      avgPlay: 0,
      followerConversionRate: null,
      interactionRate: null,
      likeRate: null,
      commentRate: null,
      shareRate: null,
      favoriteRate: null,
    },
    contentQuality: null,
    ...overrides,
  };
}

type UngroupedRow = NonNullable<WorkGroupViews["ungrouped"]>[number];

function ungroupedMember(
  userId: string,
  name: string,
  roleLabels: UngroupedRow["roleLabels"] = [],
  leaderId: string | null = null,
): UngroupedRow {
  return { userId, name, teamId: "team-1", leaderId, roleLabels };
}

function renderList(
  groups: WorkGroupSummaryRow[],
  options: {
    canManage?: boolean;
    ready?: boolean;
    ungrouped?: UngroupedRow[];
    onOpenManageDrawer?: () => void;
  } = {},
) {
  return renderToStaticMarkup(
    <WorkGroupListTab
      groups={groups}
      ready={options.ready}
      canManage={options.canManage}
      ungrouped={options.ungrouped}
      onOpenManageDrawer={options.onOpenManageDrawer}
      onSelectGroup={noop}
    />,
  );
}

test("列表列头：无质量数据时展示基础与互动明细 10 列", () => {
  const html = renderList([group()]);
  assert.deepEqual(tableHeaderLabels(html), [
    "小队",
    "本月作品",
    "总播放",
    "条均播放",
    "转粉率",
    "互动率",
    "点赞率",
    "评论率",
    "分享率",
    "收藏率",
  ]);
});

test("每行显示「某某组」与自然组长分组说明，不含旧工种小队及建组字样", () => {
  const html = renderList([
    group({ id: "leader-1", name: "雷洋组", memberCount: 4 }),
    group({ id: "leader-2", name: "胡航组", memberCount: 2 }),
  ]);
  const text = stripTags(html);
  assert.ok(text.includes("雷洋组"));
  assert.ok(text.includes("4 人 · 含组长"));
  assert.ok(text.includes("胡航组"));
  assert.ok(text.includes("2 人 · 含组长"));
  assert.doesNotMatch(text, /组长小队|文案小队|达人小队|运营小队|新建小队|重命名小队|删除小队/);
  assert.equal(html.includes("leader小队"), false);
});

test("绩效列按数值格式化：比率保留 1 位小数", () => {
  const html = renderList([
    group({
      aggregate: {
        reportCount: 3,
        snapshotCount: 2,
        totalPlay: 60000,
        avgPlay: 30000,
        followerConversionRate: 700 / 60000,
        interactionRate: 2700 / 60000,
        likeRate: 1500 / 60000,
        commentRate: 300 / 60000,
        shareRate: 150 / 60000,
        favoriteRate: 750 / 60000,
      },
    }),
  ]);
  const text = stripTags(html);
  assert.ok(text.includes("6.0万"), "总播放 60000 格式化为 6.0万");
  assert.ok(text.includes("3.0万"), "条均 30000 格式化为 3.0万");
  assert.ok(text.includes("1.2%"), "转粉率 700/60000 ≈ 1.2%");
  assert.ok(text.includes("4.5%"), "互动率 2700/60000 = 4.5%");
});

test("无快照的组：比率列显示 —，不显示 0.0%", () => {
  const html = renderList([group({ memberCount: 2 })]);
  const table = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
  assert.equal(table.includes("0.0%"), false, "没有快照时不得显示 0.0%");
  assert.equal((stripTags(table).match(/—/g) ?? []).length, 6, "转粉率/互动率及四项互动明细空值用 — 兜底");
});

test("进入详情靠名字格里的真按钮，整行不冒充 button，表下不压脚注", () => {
  const html = renderList([group({ name: "雷洋组" })]);
  assert.match(html, /<button[^>]*aria-label="进入雷洋组详情"/);
  assert.equal(html.includes('role="button"'), false, "不为整行 <tr> 添加 button 角色");
  assert.match(html, /<tr[^>]*cursor-pointer/, "整行仍可点击进入");
  assert.equal(html.includes("与数据复盘抽屉同源"), false, "口径收进列头悬停，不在表下压脚注");
});

test("未就绪态保持上线中空态；冷启动无分组但有未分组人时管理者可见调整分组入口，组员不可见", () => {
  const notReady = renderList([], { ready: false, ungrouped: [ungroupedMember("u-1", "王剪辑", ["剪辑"])] });
  assert.ok(notReady.includes("小队功能还在上线中"));
  assert.equal(notReady.includes("<table"), false);
  assert.equal(notReady.includes("未分组"), false, "未就绪时不渲染未分组区块");

  const ungrouped = [
    ungroupedMember("u-1", "雷洋", ["达人"]),
    ungroupedMember("u-2", "胡航", ["文案"]),
  ];
  const coldManage = renderList([], { canManage: true, ungrouped, onOpenManageDrawer: noop });
  assert.ok(coldManage.includes("本月还没有分组"));
  assert.ok(coldManage.includes("调整分组"), "冷启动时管理者可直接点开分组面板");
  assert.ok(coldManage.includes("未分组"), "冷启动时下方同时展示未分组成员");
  assert.match(coldManage, /aria-label="为雷洋指定组长"/, "管理者可在未分组区直接点选补挂");

  const coldReadonly = renderList([], { canManage: false, ungrouped, onOpenManageDrawer: noop });
  assert.equal(coldReadonly.includes("调整分组"), false, "普通组员看不到调整分组入口");
  assert.equal(coldReadonly.includes("划给组长"), false, "普通组员在未分组区只看不操作");
  assert.ok(coldReadonly.includes("未分组") && coldReadonly.includes("雷洋"));
});

test("未分组区块展示剪辑、辅助运营及原组长离职回流的成员和岗位标签", () => {
  const ungrouped = [
    ungroupedMember("u-edit", "陈剪辑", ["剪辑"]),
    ungroupedMember("u-op", "周运营", ["运营"]),
    ungroupedMember("u-orphan", "赵回流", ["达人", "文案"], "archived-leader"),
    ungroupedMember("u-none", "钱新人", []),
  ];
  const html = renderList([group({ id: "leader-1", name: "雷洋组" })], {
    canManage: true,
    ungrouped,
    onOpenManageDrawer: noop,
  });
  const text = stripTags(html);
  assert.ok(text.includes("未分组"));
  assert.ok(text.includes("4 人"));
  assert.ok(text.includes("陈剪辑") && text.includes("剪辑"));
  assert.ok(text.includes("周运营") && text.includes("运营"));
  assert.ok(text.includes("赵回流") && text.includes("达人") && text.includes("文案"));
  assert.ok(text.includes("钱新人"));
});

test("含质量数据时：默认全展开 18 列（含互动明细、评级、留存明细）", () => {
  const withQuality = group({
    id: "leader-1",
    name: "雷洋组",
    contentQuality: {
      totalCount: 10,
      achievementSampleCount: 8,
      interactionSampleCount: 9,
      ratedCount: 8,
      goodExcellentRate: 0.75,
      overallGradeCounts: { excellent: 3, good: 3, fair: 1 },
      unratedReasons: {
        unlinked: 1,
        pendingSnapshot: 1,
        invalidPlay: 0,
        missingMetrics: 0,
        topicUnavailable: 0,
      },
      avgInteractionAchievement: 90,
      avgContentAchievement: 87.5,
      retentionAverages: null,
    },
  });

  const html = renderList([withQuality, group({ id: "leader-2", name: "胡航组" })]);
  assert.deepEqual(tableHeaderLabels(html), [
    "小队",
    "本月作品",
    "总播放",
    "条均播放",
    "转粉率",
    "互动率",
    "点赞率",
    "评论率",
    "分享率",
    "收藏率",
    "互动达成",
    "留存达成",
    "良优率",
    "2秒跳出率",
    "5秒完播率",
    "均播时长",
    "播放占比",
    "整体完播率",
  ]);
  const text = stripTags(html);
  assert.ok(text.includes("90%"));
  assert.ok(text.includes("88%"));
  assert.ok(text.includes("75%"));
});
