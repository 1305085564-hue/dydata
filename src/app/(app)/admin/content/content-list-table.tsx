import React from "react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { DEFAULT_EVALUATION_STANDARDS, type EvaluationStandards } from "@/lib/evaluation-standards";
import type { SortField } from "@/lib/content/domain/content-list";
import {
  HIGHLIGHT_CELL_CLASS,
  isCellHighlighted,
  type HighlightFieldKey,
  type HighlightRuleMap,
} from "@/lib/content/domain/content-list-highlight";
import type { ProcessedContentRow } from "@/lib/content/data/content-list";
import {
  DurationCell,
  Highlightable,
  InteractionRateTooltipCell,
  RatioCell,
  RetentionAchievementTooltipCell,
  formatCount,
} from "./content-list-cell-content";
import { ContentListTableHeader } from "./content-list-table-header";
import { ROW_HOVER, ROW_SELECTED } from "@/components/ui/selection";
import {
  SORTED_COL_BG,
  SORTED_STICKY_COL_BG,
  contentColumnPadClass,
  contentColumnWidth,
  visibleContentColumns,
  type ContentColumn,
} from "./content-list-columns";
import { ContentListMobile } from "./content-list-mobile";
import { GradeMark, StatusMark, TitleButton, WorkMetaLine } from "./content-list-row-parts";
import { shouldHandleInPlaceLinkClick } from "@/lib/navigation/link-click";
import { TABLE_STANDARD_RAIL_WIDTH } from "@/lib/table-view-mode";

type ContentListTableProps = {
  metricViewMode: "full" | "spacious";
  visibleRows: ProcessedContentRow[];
  tableContainerRef: React.RefObject<HTMLDivElement | null>;
  emptyTitle: string;
  emptyDescription: string;
  sortField: SortField;
  sortDir: "asc" | "desc";
  handleSort: (field: SortField) => void;
  isSingleDay: boolean;
  selectedVideoId?: string | null;
  onSelectVideoId: (id: string | null) => void;
  ownerNames?: Record<string, string>;
  onSelectAuthor?: (authorId: string, authorName: string, sourceVideoId?: string | null) => void;
  buildVideoHref?: (videoId: string) => string;
  buildAuthorHref?: (authorId: string) => string;
  highlightRules: HighlightRuleMap;
  evaluationStandards?: EvaluationStandards;
};

type CellContext = {
  item: ProcessedContentRow;
  isSingleDay: boolean;
  isSelected: boolean;
  isTitleSorted: boolean;
  standards: EvaluationStandards;
  hit: (key: HighlightFieldKey) => boolean;
  ownerNames?: Record<string, string>;
  onSelectAuthor?: (authorId: string, authorName: string, sourceVideoId?: string | null) => void;
  buildVideoHref?: (videoId: string) => string;
  buildAuthorHref?: (authorId: string) => string;
  onOpen: () => void;
};

/** 数字列：右对齐、等宽数字；辅助列说明墨，核心列在列定义里单独提墨。 */
const NUMBER_TD = "py-2.5 text-right tabular-nums whitespace-nowrap";

function renderCell(
  column: ContentColumn,
  ctx: CellContext,
  isSpacious: boolean,
  isLast: boolean,
): { className: string; content: React.ReactNode } {
  const { item, standards, hit } = ctx;
  const pad = contentColumnPadClass(column, isSpacious, isLast);
  switch (column.key) {
    case "title":
      return {
        className: cn(
          "sticky left-0 z-20 py-2 shadow-[1px_0_0_0_#E2E2DF] transition-colors",
          pad,
          ctx.isSelected
            ? "bg-[#E4E4E1] group-hover:bg-[#E4E4E1]"
            : ctx.isTitleSorted
              ? `${SORTED_STICKY_COL_BG} group-hover:bg-[#F7F7F6] group-active:bg-[#EBEBE9] group-has-[a:focus-visible]:bg-[#F7F7F6] has-[button:focus-visible]:bg-[#F7F7F6]`
              : "bg-white group-hover:bg-[#F7F7F6] group-active:bg-[#EBEBE9] group-has-[a:focus-visible]:bg-[#F7F7F6] group-has-[button:focus-visible]:bg-[#F7F7F6]",
        ),
        content: (
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 items-center gap-2">
              <StatusMark video={item.video} />
              <TitleButton video={item.video} href={ctx.buildVideoHref?.(item.video.id)} onOpen={ctx.onOpen} className="truncate" />
            </div>
            <WorkMetaLine
              video={item.video}
              isSingleDay={ctx.isSingleDay}
              ownerNames={ctx.ownerNames}
              onSelectAuthor={ctx.onSelectAuthor}
              buildAuthorHref={ctx.buildAuthorHref}
            />
          </div>
        ),
      };
    case "overall_grade":
      return { className: cn("py-2.5 text-left text-[14px]", pad), content: <GradeMark grade={item.quality?.overallGrade} /> };
    case "play_count":
      return {
        className: cn(NUMBER_TD, pad, "text-[14px] text-[#141413]"),
        content: <Highlightable hit={hit("playCount")}>{formatCount(item.playCount)}</Highlightable>,
      };
    case "interaction_rate":
      return {
        className: "p-0 text-right tabular-nums whitespace-nowrap text-[#1F1E1D]",
        content: (
          <InteractionRateTooltipCell
            value={item.interactionRate}
            quality={item.quality}
            playCount={item.playCount}
            lowSample={item.lowSample}
            standards={standards}
            cellClassName={pad}
            highlightClass={hit("interactionRate") ? HIGHLIGHT_CELL_CLASS : ""}
          />
        ),
      };
    case "retention_achievement":
      return {
        className: "p-0 text-right tabular-nums whitespace-nowrap text-[#1F1E1D]",
        content: <RetentionAchievementTooltipCell quality={item.quality} standards={standards} cellClassName={pad} />,
      };
    case "follower_gain":
      return {
        className: cn(NUMBER_TD, pad, "text-[#1F1E1D]"),
        content: <Highlightable hit={hit("followerGain")}>{formatCount(item.followerGain)}</Highlightable>,
      };
    case "likes":
    case "comments":
    case "shares":
    case "favorites": {
      const field = column.key;
      return {
        className: cn(NUMBER_TD, pad, "text-[#78716C]"),
        content: <Highlightable hit={hit(field)}>{formatCount(item[field])}</Highlightable>,
      };
    }
    case "bounce_rate_2s":
      return {
        className: "p-0 text-right tabular-nums whitespace-nowrap text-[#78716C]",
        content: <RatioCell fullCell cellClassName={pad} standards={standards} value={item.bounceRate2s} lowSample={item.lowSample} metricType="bounce_rate_2s" className={hit("bounceRate2s") ? HIGHLIGHT_CELL_CLASS : ""} />,
      };
    case "completion_rate_5s":
      return {
        className: "p-0 text-right tabular-nums whitespace-nowrap text-[#78716C]",
        content: <RatioCell fullCell cellClassName={pad} standards={standards} value={item.completionRate5s} lowSample={item.lowSample} metricType="completion_rate_5s" className={hit("completionRate5s") ? HIGHLIGHT_CELL_CLASS : ""} />,
      };
    case "avg_play_duration":
      return {
        className: "p-0 text-right tabular-nums whitespace-nowrap text-[#78716C]",
        content: <DurationCell fullCell cellClassName={pad} standards={standards} value={item.avgPlayDuration} lowSample={item.lowSample} className={hit("avgPlayDuration") ? HIGHLIGHT_CELL_CLASS : ""} />,
      };
    case "avg_play_ratio":
      return {
        className: "p-0 text-right tabular-nums whitespace-nowrap text-[#78716C]",
        content: <RatioCell fullCell cellClassName={pad} standards={standards} value={item.avgPlayRatio} lowSample={item.lowSample} metricType="avg_play_ratio" />,
      };
    case "completion_rate":
      return {
        className: "p-0 text-right tabular-nums whitespace-nowrap text-[#78716C]",
        content: <RatioCell fullCell cellClassName={pad} standards={standards} value={item.completionRate} lowSample={item.lowSample} metricType="completion_rate" className={hit("completionRate") ? HIGHLIGHT_CELL_CLASS : ""} />,
      };
  }
}

export function ContentListTable({
  metricViewMode,
  visibleRows,
  tableContainerRef,
  emptyTitle,
  emptyDescription,
  sortField,
  sortDir,
  handleSort,
  isSingleDay,
  selectedVideoId,
  onSelectVideoId,
  onSelectAuthor,
  buildVideoHref,
  buildAuthorHref,
  ownerNames,
  highlightRules,
  evaluationStandards = DEFAULT_EVALUATION_STANDARDS,
}: ContentListTableProps) {
  const isSpacious = metricViewMode === "spacious";
  const columns = visibleContentColumns(isSpacious);
  const totalWidth = columns.reduce((sum, column) => sum + contentColumnWidth(column, isSpacious), 0);
  const exceedsStandardRail = !isSpacious && totalWidth > TABLE_STANDARD_RAIL_WIDTH;

  // 打开的作品不在视口内时滚到中间。手机卡片和桌面行各有一份 DOM，
  // 只挑真正有渲染盒子（getClientRects 非空）的那一份。
  React.useEffect(() => {
    if (!selectedVideoId || !tableContainerRef?.current) return;
    const candidates = tableContainerRef.current.querySelectorAll<HTMLElement>(
      `[data-video-id="${CSS.escape(selectedVideoId)}"]`,
    );
    const rowEl = Array.from(candidates).find((el) => el.getClientRects().length > 0);
    if (!rowEl) return;
    const rect = rowEl.getBoundingClientRect();
    // 顶部留出 96px（吸顶工具栏与表头）
    if (rect.top < 96 || rect.bottom > window.innerHeight) {
      rowEl.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [selectedVideoId, tableContainerRef]);

  const tableInner = (
    <>
      <colgroup>
        {columns.map((column) => (
          <col key={column.key} style={{ width: contentColumnWidth(column, isSpacious) }} />
        ))}
      </colgroup>
      <ContentListTableHeader
        columns={columns}
        isSpacious={isSpacious}
        sortField={sortField}
        sortDir={sortDir}
        handleSort={handleSort}
        evaluationStandards={evaluationStandards}
      />
      <tbody className="divide-y divide-[#E2E2DF]/60 text-[13px] text-[#1F1E1D]">
        {visibleRows.length === 0 ? (
          <tr>
            <td colSpan={columns.length} className="py-8 text-[#1F1E1D]">
              <EmptyState variant="compact" title={emptyTitle} description={emptyDescription} />
            </td>
          </tr>
        ) : (
          visibleRows.map((item) => {
            const isSelected = selectedVideoId === item.video.id;
            const ctx: CellContext = {
              item,
              isSingleDay,
              isSelected,
              isTitleSorted: sortField === "published_at",
              standards: evaluationStandards,
              hit: (key) => isCellHighlighted(item, key, highlightRules),
              ownerNames,
              onSelectAuthor,
              buildVideoHref,
              buildAuthorHref,
              onOpen: () => onSelectVideoId(item.video.id),
            };
            return (
              <tr
                key={item.video.id}
                data-video-id={item.video.id}
                data-selected={isSelected ? "true" : undefined}
                aria-selected={isSelected || undefined}
                onClick={(event) => {
                  if (!shouldHandleInPlaceLinkClick(event)) return;
                  onSelectVideoId(item.video.id);
                }}
                className={cn(
                  "group transition-colors duration-150 cursor-pointer has-[button:focus-visible]:bg-[#F7F7F6]",
                  isSelected ? ROW_SELECTED : `${ROW_HOVER} active:bg-[#EBEBE9]`,
                )}
              >
                {columns.map((column, index) => {
                  const cell = renderCell(column, ctx, isSpacious, index === columns.length - 1);
                  const isSorted = column.sortField !== undefined && column.sortField === sortField;
                  return (
                    <td
                      key={column.key}
                      data-col-key={column.key}
                      className={cn(cell.className, !isSelected && isSorted && column.key !== "title" && SORTED_COL_BG)}
                    >
                      {cell.content}
                    </td>
                  );
                })}
              </tr>
            );
          })
        )}
      </tbody>
    </>
  );

  return (
    <div ref={tableContainerRef} className="flex-1 w-full min-h-0">
      <ContentListMobile
        visibleRows={visibleRows}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        isSingleDay={isSingleDay}
        selectedVideoId={selectedVideoId}
        onSelectVideoId={onSelectVideoId}
        onSelectAuthor={onSelectAuthor}
        buildVideoHref={buildVideoHref}
        buildAuthorHref={buildAuthorHref}
        ownerNames={ownerNames}
        highlightRules={highlightRules}
      />

      {/* 桌面与平板（≥768px）：完整视图未开抽屉时居中破栏；打开右侧非模态诊断抽屉时左表容器平滑收窄并排，完整露出左表横向滚动条 */}
      {exceedsStandardRail ? (
        <div
          data-wide-breakout="true"
          data-split-open={selectedVideoId ? "true" : undefined}
          className={cn(
            "hidden md:flex box-border transition-[width,margin,padding] duration-240 ease-smooth",
            selectedVideoId
              ? "justify-start w-full mx-0 px-0"
              : "justify-center w-[100cqw] mx-[calc(50%-50cqw)] px-4 sm:px-6",
          )}
        >
          <Card
            data-wide-table="true"
            className={cn(
              "hidden md:block overflow-hidden p-0 gap-0",
              selectedVideoId ? "w-full max-w-full" : "w-fit min-w-[min(100%,77rem)] max-w-full",
            )}
          >
            <Table className="w-auto text-left border-collapse table-fixed" style={{ width: totalWidth, minWidth: "100%" }}>
              {tableInner}
            </Table>
          </Card>
        </div>
      ) : (
        <Card className="hidden md:block flex-1 w-full overflow-hidden p-0 gap-0">
          <Table className="w-full text-left border-collapse table-fixed min-w-[960px] lg:min-w-[1160px] xl:min-w-full">
            {tableInner}
          </Table>
        </Card>
      )}
    </div>
  );
}
