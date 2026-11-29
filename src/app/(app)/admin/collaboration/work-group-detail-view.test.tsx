import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { WorkGroupDetailView } from "./work-group-detail-view";
import type {
  WorkGroupDetailView as WorkGroupDetailViewType,
  WorkGroupMemberRow,
  WorkGroupSummaryRow,
} from "@/lib/collaboration/domain/types";

/**
 * 小队详情真实 DOM 断言：全队合计置顶、组长固定排第一位且不受列排序或当前用户置顶影响、
 * 混编岗位标签、零产出照常显示、管理按钮权限隔离。
 */

const noop = () => {};

function stripTags(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function tableHeaderLabels(html: string) {
  return [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((match) => stripTags(match[1]));
}

function bodyRowTexts(html: string) {
  const tbody = html.slice(html.indexOf("<tbody"), html.indexOf("</tbody>"));
  return [...tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((match) => stripTags(match[1]));
}

function bodyRowCellCounts(html: string) {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((match) => match[1]);
  return rows.slice(1).map((row) => (row.match(/<td/g) ?? []).length);
}

function member(userId: string, name: string, overrides: Partial<WorkGroupMemberRow> = {}): WorkGroupMemberRow {
  return {
    userId,
    name,
    roleLabels: [],
    isLeader: false,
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
    contentQuality: null,
    ...overrides,
  };
}

function summary(overrides: Partial<WorkGroupSummaryRow> = {}): WorkGroupSummaryRow {
  return {
    id: "leader-1",
    leaderId: "leader-1",
    name: "雷洋组",
    kind: "leader",
    teamId: "team-1",
    memberCount: 1,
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

function renderDetail(
  detail: WorkGroupDetailViewType,
  options: {
    canManage?: boolean;
    currentUserId?: string | null;
    sortKey?: string | null;
    sortOrder?: "asc" | "desc";
    onOpenManageDrawer?: (groupId: string) => void;
  } = {},
) {
  return renderToStaticMarkup(
    <WorkGroupDetailView
      detail={detail}
      canManage={options.canManage ?? true}
      currentUserId={options.currentUserId ?? null}
      sortKey={options.sortKey ?? null}
      sortOrder={options.sortOrder ?? "desc"}
      onSortChange={noop}
      onBack={noop}
      onOpenManageDrawer={options.onOpenManageDrawer}
      onSelectPerson={noop}
    />,
  );
}

test("小队详情默认全展开（含互动四项明细）；全队合计与组员行逐列对齐", () => {
  const html = renderDetail({
    summary: summary(),
    members: [member("leader-1", "雷洋", { isLeader: true, roleLabels: ["达人"] })],
  });
  assert.deepEqual(tableHeaderLabels(html), [
    "姓名",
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
  assert.deepEqual(bodyRowCellCounts(html), [10, 10]);
});

test("标题写组名，副文案写人数含组长与本月篇数，不含旧小队工种字样", () => {
  const html = renderDetail({
    summary: summary({ memberCount: 3, aggregate: { ...summary().aggregate, reportCount: 7 } }),
    members: [
      member("leader-1", "雷洋", { isLeader: true, roleLabels: ["达人"] }),
      member("u-2", "李文案", { roleLabels: ["文案"] }),
    ],
  });
  assert.match(html, /<h2[^>]*>雷洋组<\/h2>/);
  const text = stripTags(html);
  assert.ok(text.includes("3 人 · 含组长 · 本月 7 篇"));
  assert.doesNotMatch(text, /组长小队|文案小队|达人小队|运营小队/);
  assert.ok(html.includes("全部小队"), "有回到小队列表的入口");
});

test("表头下第一行是全队合计，组长固定在组员第一位，列排序只排其余组员且不被当前登录人顶掉", () => {
  const detail: WorkGroupDetailViewType = {
    summary: summary({
      memberCount: 3,
      aggregate: {
        reportCount: 15,
        snapshotCount: 12,
        totalPlay: 90000,
        avgPlay: 7500,
        followerConversionRate: 0.015,
        interactionRate: 0.045,
        likeRate: 0.025,
        commentRate: 0.005,
        shareRate: 0.005,
        favoriteRate: 0.01,
      },
    }),
    members: [
      member("leader-1", "雷洋", { isLeader: true, totalPlay: 1000, reportCount: 1, roleLabels: ["达人"] }),
      member("u-high", "张高播", { totalPlay: 60000, reportCount: 10, roleLabels: ["文案"] }),
      member("u-mid", "李中播", { totalPlay: 29000, reportCount: 4, roleLabels: ["达人", "文案"] }),
    ],
  };

  // 1. 按总播放降序：组长只有 1000 播放，依然排在全队合计后的第一位
  const descRows = bodyRowTexts(renderDetail(detail, { sortKey: "totalPlay", sortOrder: "desc" }));
  assert.ok(descRows[0].startsWith("全队合计"));
  assert.ok(descRows[1].includes("雷洋") && descRows[1].includes("组长"));
  assert.ok(descRows[2].includes("张高播"));
  assert.ok(descRows[3].includes("李中播"));

  // 2. 按本月作品升序：只对组长以外的组员排序，组长仍在第一位
  const ascRows = bodyRowTexts(renderDetail(detail, { sortKey: "reportCount", sortOrder: "asc" }));
  assert.ok(ascRows[1].includes("雷洋"), "升序时组长仍排第一位");
  assert.ok(ascRows[2].includes("李中播"), "4 篇的李中播排在 10 篇的张高播之前");
  assert.ok(ascRows[3].includes("张高播"));

  // 3. 普通组员 u-mid 是当前登录人：pinCurrentUserFirst 不能把 TA 顶到组长前面
  const selfMemberRows = bodyRowTexts(
    renderDetail(detail, { sortKey: "totalPlay", sortOrder: "desc", currentUserId: "u-mid" }),
  );
  assert.ok(selfMemberRows[1].includes("雷洋"), "组长始终排在普通当前登录人之前");
  assert.ok(selfMemberRows[2].includes("李中播") && selfMemberRows[2].includes("我"), "当前登录组员紧随组长之后");
  assert.ok(selfMemberRows[3].includes("张高播"));
});

test("混编成员行标出岗位标签（兼任展示多个），无标签不渲染空白徽章；零产出成员照常出行", () => {
  const html = renderDetail({
    summary: summary({ memberCount: 3 }),
    members: [
      member("leader-1", "雷洋", {
        isLeader: true,
        roleLabels: ["达人", "文案"],
        reportCount: 3,
        snapshotCount: 2,
        totalPlay: 60000,
        avgPlay: 30000,
        followerConversionRate: 700 / 60000,
        interactionRate: 2700 / 60000,
      }),
      member("u-writer", "张文案", { roleLabels: ["文案"] }),
      member("u-plain", "李无标", { roleLabels: [] }),
    ],
  });
  const rows = bodyRowTexts(html);
  assert.ok(rows[1].includes("雷洋") && rows[1].includes("组长") && rows[1].includes("达人") && rows[1].includes("文案"));
  assert.ok(rows[2].includes("张文案") && rows[2].includes("文案") && rows[2].includes("—"));
  assert.ok(rows[3].includes("李无标") && rows[3].includes("—"));
  // 无标签成员不应有空白徽章
  assert.doesNotMatch(html, /rounded-md bg-\[#F1F1F0\][^>]*><\/span>/);
});

test("权限隔离：canManage 且传回调时显示「调整分组」，普通组员不可见", () => {
  const detail = {
    summary: summary(),
    members: [member("leader-1", "雷洋", { isLeader: true })],
  };
  const managerHtml = renderDetail(detail, { canManage: true, onOpenManageDrawer: noop });
  assert.ok(managerHtml.includes("调整分组"));

  const memberHtml = renderDetail(detail, { canManage: false, onOpenManageDrawer: noop });
  assert.equal(memberHtml.includes("调整分组"), false, "普通组员看不到调整分组入口");
  assert.equal(memberHtml.includes("成员管理"), false);
});

test("空小队展示空态文案，不出表格", () => {
  const html = renderDetail({ summary: summary({ memberCount: 0 }), members: [] });
  assert.ok(html.includes("这支小队还没有成员"));
  assert.ok(!html.includes("<table"), "没有成员时不出表格");
});

test("含质量数据时：默认全展开 18 列（基础 + 互动四项 + 评级 + 留存五项），标题行写良优率", () => {
  const quality = {
    totalCount: 5,
    achievementSampleCount: 4,
    interactionSampleCount: 5,
    ratedCount: 4,
    goodExcellentRate: 0.8,
    overallGradeCounts: { excellent: 2, good: 2, fair: 0 },
    unratedReasons: {
      unlinked: 1,
      pendingSnapshot: 0,
      invalidPlay: 0,
      missingMetrics: 0,
      topicUnavailable: 0,
    },
    avgInteractionAchievement: 95,
    avgContentAchievement: 92.5,
    retentionAverages: null,
  };
  const html = renderDetail({
    summary: summary({ contentQuality: quality }),
    members: [member("leader-1", "雷洋", { isLeader: true, contentQuality: quality })],
  });
  assert.deepEqual(tableHeaderLabels(html), [
    "姓名",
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
  assert.deepEqual(bodyRowCellCounts(html), [18, 18]);
  const text = stripTags(html);
  assert.ok(text.includes("95%") && text.includes("93%") && text.includes("80%"));
  assert.ok(text.includes("良优率 80%"), "标题下一行写本月良优率");
});
