import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  computeEffectiveTodoCount,
  sumOptimisticCounts,
} from "@/lib/command-hub/domain/optimistic-count";
import {
  computeAdaptiveSheetMoveOffset,
  evaluateAdaptiveSheetRelease,
  getAdaptiveSheetInlineStyle,
} from "@/components/ui/adaptive-sheet";
import { buildDashboardTopicHref } from "@/lib/topics/dashboard-context";
import { BreakdownDetailFooter } from "@/components/topics-v2/breakdown/BreakdownDetailFooter";
import { PoolGrid } from "@/components/topics-v2/pool/PoolGrid";
import { PoolTable } from "@/components/topics-v2/pool/PoolTable";
import { shouldTriggerSearchSlashShortcut } from "@/app/(app)/admin/content/expandable-search";
import { resolveActiveContentDetailView } from "@/app/(app)/admin/content/content-page-client";
import { ContentDetailDialog } from "@/app/(app)/admin/content/content-detail-dialog";
import { ContentListTable } from "@/app/(app)/admin/content/content-list-table";
import { CollaborationRoleTableSkeleton } from "@/app/(app)/admin/collaboration/collaboration-workbench-content";
import { summarizeRetentionWeightsDraft } from "@/app/(app)/admin/caliber/evaluation-standards-tabs";
import type { VideoRow } from "@/lib/content/domain/detail";
import type { VideoMetricsSnapshot } from "@/types";
import type { ProcessedContentRow } from "@/lib/content/data/content-list";
import type { TopicPoolItem } from "@/components/topics-v2/types";

const readSource = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), "utf8");

test("清单 17 + 20：行动中枢待办数乐观减 1、撤回加回 1、提前关面板落定零回跳、失败回滚，且每 60s 静默刷新相对时间", () => {
  assert.equal(computeEffectiveTodoCount(5, sumOptimisticCounts([], [])), 5);

  const queued = [{ id: "u1", optimisticCount: 1 }];
  assert.equal(computeEffectiveTodoCount(5, sumOptimisticCounts(queued, [])), 4);

  assert.equal(computeEffectiveTodoCount(5, sumOptimisticCounts([], [])), 5);

  const inFlight = [{ id: "u1", optimisticCount: 1 }];
  assert.equal(computeEffectiveTodoCount(5, sumOptimisticCounts([], inFlight)), 4);

  assert.equal(computeEffectiveTodoCount(4, sumOptimisticCounts([], [])), 4);
  assert.equal(computeEffectiveTodoCount(5, sumOptimisticCounts([], [])), 5);

  const undoQueueSrc = readSource("src/components/approval-workbench/use-approval-undo-queue.ts");
  const workbenchSrc = readSource("src/components/approval-workbench/approval-workbench.tsx");
  assert.match(undoQueueSrc, /flushToImmediateCommit/);
  assert.match(workbenchSrc, /60_000/);
});

test("清单 22 + 23：复盘诊断抽屉 J/K 翻条 0 延迟先行渲染新作品标题/作者/核心指标，仅截图与长文案局部展示等高骨架；桌面端开抽屉左表平滑分屏收窄", () => {
  const listVideo2 = {
    id: "video-2",
    account_id: "acc-2",
    user_id: "user-2",
    video_url: "https://www.douyin.com/video/456",
    video_title: "第二条新作品标题",
    content: null,
    published_at: "2026-11-27T10:00:00Z",
    uploaded_at: "2026-11-27T10:30:00Z",
    anomaly_status: "normal",
    lifecycle_state: "active",
    created_at: "2026-11-27T10:30:00Z",
    accounts: { name: "财经二号", profile_id: "user-2" },
    profiles: { name: "李四" },
  } as unknown as VideoRow;

  const listSnap2 = {
    id: "snap-2",
    video_id: "video-2",
    snapshot_type: "24h",
    captured_at: "2026-11-28T10:00:00Z",
    play_count: 68_000,
    likes: 2100,
    comments: 140,
    shares: 90,
    favorites: 560,
    follower_gain: 310,
    completion_rate: 26.4,
    bounce_rate_2s: 16.2,
    completion_rate_5s: 64.0,
    avg_play_duration: 34,
    avg_play_ratio: 0.48,
    curve_screenshot_url: null,
    retention_screenshot_url: null,
  } as unknown as VideoMetricsSnapshot;

  const resolved = resolveActiveContentDetailView({
    selectedVideoId: "video-2",
    selectedLoadedDetail: undefined,
    directVideoDetail: null,
    listVideoMap: new Map([["video-2", listVideo2]]),
    listSnapshotMap: new Map([["video-2", listSnap2]]),
    crossPagePreview: null,
  });

  assert.equal(resolved.detailLoading, true);
  assert.equal(resolved.previewVideo?.video_title, "第二条新作品标题");
  assert.equal(resolved.previewVideo?.profiles?.name, "李四");
  assert.equal(resolved.previewSnapshot?.play_count, 68_000);

  const html = renderToStaticMarkup(
    <ContentDetailDialog
      open
      renderMode="inline"
      onOpenChange={() => {}}
      video={resolved.previewVideo}
      snapshot={resolved.previewSnapshot}
      detailLoading={resolved.detailLoading}
      currentIndex={1}
      totalCount={10}
      onStepVideo={() => {}}
      onLifecycleChanged={() => {}}
    />,
  );

  assert.match(html, /第二条新作品标题/);
  assert.match(html, /李四/);
  assert.match(html, /2 \/ 10/);
  assert.doesNotMatch(html, /opacity-50/);
  assert.match(html, /data-slot="content-evidence-skeleton"/);
  assert.match(html, /data-slot="content-copy-skeleton"/);

  const row = {
    video: listVideo2,
    snapshot: listSnap2,
    playCount: 68000,
    followerGain: 310,
    likes: 2100,
    comments: 140,
    shares: 90,
    favorites: 560,
    completionRate: 26.4,
    interactionRate: 4.2,
    lowSample: false,
    quality: null,
  } as unknown as ProcessedContentRow;

  const splitTableHtml = renderToStaticMarkup(
    <ContentListTable
      metricViewMode="full"
      visibleRows={[row]}
      tableContainerRef={{ current: null }}
      emptyTitle="空"
      emptyDescription="空"
      sortField="play_count"
      sortDir="desc"
      handleSort={() => {}}
      isSingleDay
      selectedVideoId="video-2"
      onSelectVideoId={() => {}}
      highlightRules={{}}
    />,
  );
  assert.match(splitTableHtml, /data-split-open="true"/);
});

test("清单 21：数据复盘搜索框 150ms 平滑伸缩与 / 快捷键判定", () => {
  assert.equal(
    shouldTriggerSearchSlashShortcut({ key: "/", target: { tagName: "DIV" } as unknown as EventTarget }),
    true,
  );
  assert.equal(
    shouldTriggerSearchSlashShortcut({ key: "/", target: { tagName: "INPUT" } as unknown as EventTarget }),
    false,
  );
  assert.equal(
    shouldTriggerSearchSlashShortcut({ key: "/", metaKey: true, target: { tagName: "DIV" } as unknown as EventTarget }),
    false,
  );
  assert.equal(
    shouldTriggerSearchSlashShortcut({ key: "/", hasOpenModalDialog: true, target: { tagName: "DIV" } as unknown as EventTarget }),
    false,
  );

  const searchSrc = readSource("src/app/(app)/admin/content/expandable-search.tsx");
  assert.match(searchSrc, /transition-\[width\] duration-150 ease-smooth/);
  assert.match(searchSrc, /e\.key === "Escape"/);
});

test("清单 30-②：选题库认领后卡片、列表与拆解抽屉底栏原地切换为「创作中」并提供「去交这条作业」带入工作台预填", () => {
  const topicUuid = "123e4567-e89b-12d3-a456-426614174099";
  const href = buildDashboardTopicHref(topicUuid, "主力洗盘分时图识别");
  assert.equal(
    href,
    `/dashboard?topic_id=${topicUuid}&topic_title=${encodeURIComponent("主力洗盘分时图识别")}`,
  );

  const poolItem = {
    id: topicUuid,
    title: "主力洗盘分时图识别",
    hook: "三分钟看懂真假出货",
    isWritingByMe: true,
    topics: { id: "t1", name: "技术形态" },
    summary: null,
  } as unknown as TopicPoolItem;

  const gridHtml = renderToStaticMarkup(
    <PoolGrid items={[poolItem]} loading={false} onGoToFeishu={() => {}} onSelectTopic={() => {}} />,
  );
  const tableHtml = renderToStaticMarkup(
    <PoolTable items={[poolItem]} loading={false} onGoToFeishu={() => {}} onSelectTopic={() => {}} />,
  );
  const footerHtml = renderToStaticMarkup(
    <BreakdownDetailFooter
      subTopicId={topicUuid}
      subTopicInfo={{ id: topicUuid, title: "主力洗盘分时图识别" } as never}
      isWritingByCurrentUser
      drawerMode="detail"
    />,
  );

  for (const html of [gridHtml, tableHtml, footerHtml]) {
    assert.match(html, /创作中/);
    assert.match(html, /去交这条作业/);
    assert.match(html, new RegExp(`/dashboard\\?topic_id=${topicUuid}`));
  }
});

test("清单 32-①②③：留存数据权重 100% 实时算盘、未保存站内弹窗拦截与底部状态圆点", () => {
  assert.deepEqual(
    summarizeRetentionWeightsDraft({
      bounceRate2s: "40",
      completionRate5s: "25",
      avgPlayBundle: "20",
      completionRate: "15",
    }),
    { total: 100, formattedTotal: "100", status: "exact", hintText: null },
  );

  const shortResult = summarizeRetentionWeightsDraft({
    bounceRate2s: "30",
    completionRate5s: "25",
    avgPlayBundle: "20",
    completionRate: "15",
  });
  assert.equal(shortResult.status, "short");
  assert.equal(shortResult.formattedTotal, "90");
  assert.equal(shortResult.hintText, "还差 10%");

  const excessResult = summarizeRetentionWeightsDraft({
    bounceRate2s: "45.5",
    completionRate5s: "25",
    avgPlayBundle: "20",
    completionRate: "15",
  });
  assert.equal(excessResult.status, "excess");
  assert.equal(excessResult.formattedTotal, "105.5");
  assert.equal(excessResult.hintText, "超出 5.5%");

  const evalSrc = readSource("src/app/(app)/admin/caliber/evaluation-standards-tabs.tsx");
  assert.doesNotMatch(evalSrc, /window\.confirm/);
  assert.match(evalSrc, /<ConfirmDialog/);
  assert.match(evalSrc, /data-status-dot="success"/);
  assert.match(evalSrc, /data-status-dot="danger"/);
});

test("清单 11、14、15、18、26、28、29：全站浮层动效收口、底部抽屉手势顺滑关闭与布局零跳动契约", () => {
  const animCss = readSource("src/styles/animations.css");
  const routeEnterBlock = animCss.match(/@keyframes app-route-enter \{[\s\S]*?\}/)?.[0] ?? "";
  assert.doesNotMatch(routeEnterBlock, /translateY/);
  assert.match(animCss, /animation: app-route-enter 150ms var\(--ease-smooth\)/);

  const overThreshold = evaluateAdaptiveSheetRelease(110);
  assert.deepEqual(overThreshold, { shouldClose: true, nextPhase: "closing", nextOffset: 110 });
  assert.deepEqual(getAdaptiveSheetInlineStyle("closing", 110), {
    transform: "translateY(100%)",
    transition: "transform 180ms var(--ease-smooth)",
  });

  const underThreshold = evaluateAdaptiveSheetRelease(40);
  assert.deepEqual(underThreshold, { shouldClose: false, nextPhase: "snapping", nextOffset: 0 });
  assert.deepEqual(getAdaptiveSheetInlineStyle("snapping", 0), {
    transform: "translateY(0px)",
    transition: "transform 150ms var(--ease-smooth)",
  });

  const bodyScrollingMove = computeAdaptiveSheetMoveOffset({
    zone: "body",
    startY: 100,
    startX: 50,
    currentY: 160,
    currentX: 50,
    bodyScrollTop: 24,
    alreadyDragging: false,
  });
  assert.equal(bodyScrollingMove.shouldEngage, false);

  const bodyAtTopMove = computeAdaptiveSheetMoveOffset({
    zone: "body",
    startY: 100,
    startX: 50,
    currentY: 140,
    currentX: 50,
    bodyScrollTop: 0,
    alreadyDragging: false,
  });
  assert.equal(bodyAtTopMove.shouldEngage, true);
  assert.equal(bodyAtTopMove.offset, 40);

  const sheetSrc = readSource("src/components/ui/sheet.tsx");
  const dialogSrc = readSource("src/components/ui/dialog.tsx");
  const topicBreakdownSrc = readSource("src/components/topics-v2/TopicWorkBreakdownDrawer.tsx");
  assert.match(sheetSrc, /rounded-l-2xl/);
  assert.match(sheetSrc, /data-open:duration-240 data-closed:duration-180/);
  assert.match(dialogSrc, /duration-200 ease-smooth/);
  assert.match(dialogSrc, /bg-\[#141413\]\/20/);
  assert.match(topicBreakdownSrc, /<Sheet[\s>]/);
  assert.doesNotMatch(topicBreakdownSrc, /backdrop-blur/);

  const traySrc = readSource("src/components/inline-feedback-tray.tsx");
  assert.match(traySrc, /e\.key === "Escape"/);
  assert.doesNotMatch(traySrc, /<p className="text-\[12px\] text-status-danger pt-0\.5">/);

  const fulfillmentSrc = readSource("src/app/(app)/admin/fulfillment/fulfillment-workbench-view.tsx");
  assert.match(fulfillmentSrc, /duration: 0\.2/);
  assert.match(fulfillmentSrc, /aria-label="上个月"[\s\S]*?disabled=\{isLoadingCalendar\}/);
  assert.match(fulfillmentSrc, /aria-label="下个月"[\s\S]*?disabled=\{isFutureMonth \|\| isLoadingCalendar\}/);

  const collabContentSrc = readSource("src/app/(app)/admin/collaboration/collaboration-workbench-content.tsx");
  assert.doesNotMatch(collabContentSrc, /bg-black\/40/);
  const skeletonHtml = renderToStaticMarkup(<CollaborationRoleTableSkeleton rowCount={6} />);
  assert.match(skeletonHtml, /data-slot="collaboration-tab-skeleton"/);
  assert.equal((skeletonHtml.match(/size-6 shrink-0 rounded-full/g) ?? []).length, 6);
});
