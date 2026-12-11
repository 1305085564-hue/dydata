import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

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
import { resolveActiveContentDetailView } from "@/app/(app)/admin/content/content-detail-view";
import { ContentDetailDialog } from "@/app/(app)/admin/content/content-detail-dialog";
import { ContentListTable } from "@/app/(app)/admin/content/content-list-table";
import { CollaborationRoleTableSkeleton } from "@/app/(app)/admin/collaboration/collaboration-workbench-content";
import { summarizeRetentionWeightsDraft } from "@/app/(app)/admin/caliber/evaluation-standards-draft";
import type { VideoRow } from "@/lib/content/domain/detail";
import type { VideoMetricsSnapshot } from "@/types";
import type { ProcessedContentRow } from "@/lib/content/data/content-list";
import type { TopicPoolItem } from "@/components/topics-v2/types";

test("复盘详情加载时展示当前作品摘要、待加载区域和分屏状态", () => {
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
    listVideo: listVideo2,
    listSnapshot: listSnap2,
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

test("数据复盘的斜杠快捷键避开可编辑区域", () => {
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

test("留存数据权重区分满额、不足和超出", () => {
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


});

test("底部抽屉的拖拽阈值与协作表格的加载占位", () => {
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

  const skeletonHtml = renderToStaticMarkup(<CollaborationRoleTableSkeleton rowCount={6} />);
  assert.match(skeletonHtml, /data-slot="collaboration-tab-skeleton"/);
  assert.equal((skeletonHtml.match(/size-6 shrink-0 rounded-full/g) ?? []).length, 6);
});
