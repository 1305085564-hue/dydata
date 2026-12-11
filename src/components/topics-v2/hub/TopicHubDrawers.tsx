"use client";

import dynamic from "next/dynamic";
import { useState, type Dispatch, type SetStateAction } from "react";
import type {
  BatchImportParsedRow,
  BatchImportSummary,
  SubTopicItem,
  TopicMoreFiltersState,
  TopicOption,
  TopicPoolItem,
} from "../types";

// 按需动态加载重型弹窗与抽屉，避免选题库首屏为尚未使用的弹窗承担体积
const TopicWorkBreakdownDrawer = dynamic(
  () =>
    import("../TopicWorkBreakdownDrawer").then((mod) => mod.TopicWorkBreakdownDrawer),
  { ssr: false },
);

const TopicMoreFiltersDrawer = dynamic(
  () =>
    import("../TopicMoreFiltersDrawer").then((mod) => mod.TopicMoreFiltersDrawer),
  { ssr: false },
);

const TopicCreateModal = dynamic(
  () => import("../TopicCreateModal").then((mod) => mod.TopicCreateModal),
  { ssr: false },
);

interface TopicCreateModalProps {
  isOpen: boolean;
  topics: TopicOption[];
  topicsError?: string | null;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
  canManageTopicLibrary?: boolean;
  onParseFile?: (file: File) => Promise<{
    rows: BatchImportParsedRow[];
    summary: BatchImportSummary;
  }>;
  onConfirmImport?: (rows: BatchImportParsedRow[], fileName?: string | null) => Promise<{
    successCount: number;
    skippedCount: number;
    failedCount: number;
    errors?: Array<{ rowNumber: number; title: string; reason: string }>;
  }>;
}

export function TopicHubDrawers({
  inspectTopicId,
  resolvedPoolItems,
  poolItemCount,
  writingTopicIds,
  hasPrevTopic,
  hasNextTopic,
  handleNavigateTopic,
  currentInspectIndex,
  poolPage,
  poolTotalCount,
  setInspectTopicId,
  setPoolItems,
  setPoolTotalCount,
  handleGoToFeishu,
  currentUserId,
  canManageTopicLibrary,
  isMoreFiltersOpen,
  moreFilters,
  beginPoolQueryChange,
  setPoolPage,
  setMoreFilters,
  setIsMoreFiltersOpen,
  isCreateModalOpen,
  setIsCreateModalOpen,
  topicsOptions,
  topicsOptionsError,
  handleParseImportFile,
  handleConfirmImport,
  refreshAll,
  showToast,
}: {
  inspectTopicId: string | null;
  resolvedPoolItems: TopicPoolItem[];
  poolItemCount: number;
  writingTopicIds: ReadonlySet<string>;
  hasPrevTopic: boolean;
  hasNextTopic: boolean;
  handleNavigateTopic: (direction: "prev" | "next") => Promise<void>;
  currentInspectIndex: number;
  poolPage: number;
  poolTotalCount: number;
  setInspectTopicId: (topicId: string | null) => void;
  setPoolItems: Dispatch<SetStateAction<TopicPoolItem[]>>;
  setPoolTotalCount: Dispatch<SetStateAction<number>>;
  handleGoToFeishu: (topic: SubTopicItem) => Promise<void>;
  currentUserId: string | null;
  canManageTopicLibrary: boolean;
  isMoreFiltersOpen: boolean;
  moreFilters: TopicMoreFiltersState;
  beginPoolQueryChange: () => void;
  setPoolPage: (page: number) => void;
  setMoreFilters: (filters: TopicMoreFiltersState) => void;
  setIsMoreFiltersOpen: (open: boolean) => void;
  isCreateModalOpen: boolean;
  setIsCreateModalOpen: (open: boolean) => void;
  topicsOptions: TopicOption[];
  topicsOptionsError: string | null;
  handleParseImportFile: TopicCreateModalProps["onParseFile"];
  handleConfirmImport: TopicCreateModalProps["onConfirmImport"];
  refreshAll: () => Promise<void>;
  showToast: (text: string, type?: "success" | "error") => void;
}) {
  // 首次打开前不挂载（保持首屏零额外 chunk），一旦打开过保持挂载，让 Sheet/Dialog 完整播放 180ms/200ms 退场动画
  const [lastInspectTopicId, setLastInspectTopicId] = useState<string | null>(inspectTopicId);
  const [everOpenedFilters, setEverOpenedFilters] = useState(isMoreFiltersOpen);
  const [everOpenedCreate, setEverOpenedCreate] = useState(isCreateModalOpen);

  if (inspectTopicId && inspectTopicId !== lastInspectTopicId) {
    setLastInspectTopicId(inspectTopicId);
  }
  if (isMoreFiltersOpen && !everOpenedFilters) {
    setEverOpenedFilters(true);
  }
  if (isCreateModalOpen && !everOpenedCreate) {
    setEverOpenedCreate(true);
  }

  const effectiveTopicId = inspectTopicId ?? lastInspectTopicId;
  const matchedPoolItem = effectiveTopicId
    ? resolvedPoolItems.find((item) => item.id === effectiveTopicId)
    : undefined;

  return (
    <>
      {effectiveTopicId && (
        <TopicWorkBreakdownDrawer
          open={Boolean(inspectTopicId)}
          subTopicId={effectiveTopicId}
          initialSubTopic={(matchedPoolItem as unknown as SubTopicItem) ?? null}
          isWritingByCurrentUser={Boolean(
            matchedPoolItem?.isWritingByMe || writingTopicIds.has(effectiveTopicId),
          )}
          hasPrevTopic={hasPrevTopic}
          hasNextTopic={hasNextTopic}
          onNavigateTopic={handleNavigateTopic}
          currentTopicIndex={
            currentInspectIndex >= 0
              ? (poolPage - 1) * 50 + currentInspectIndex
              : undefined
          }
          totalTopicsCount={poolTotalCount > 0 ? poolTotalCount : poolItemCount}
          onClose={() => {
            setInspectTopicId(null);
            if (typeof window !== "undefined" && window.location.search.includes("topic_id=")) {
              window.history.replaceState({}, "", "/topics");
            }
          }}
          onGoToFeishu={(subTopic) => void handleGoToFeishu(subTopic)}
          currentUserId={currentUserId}
          canManageTopicLibrary={canManageTopicLibrary}
          canReviewContent={canManageTopicLibrary}
          onSubTopicUpdated={(updated) => {
            setPoolItems((prev) =>
              prev.map((item) =>
                item.id === updated.id
                  ? {
                      ...item,
                      title: updated.title,
                      hook: updated.hook,
                      emotion_tag: updated.emotion_tag,
                      audience: updated.audience,
                    }
                  : item,
              ),
            );
          }}
          onSubTopicRemoved={(removedId) => {
            setPoolItems((prev) => prev.filter((item) => item.id !== removedId));
            setPoolTotalCount((count) => Math.max(0, count - 1));
            setInspectTopicId(null);
          }}
        />
      )}

      {everOpenedFilters && (
        <TopicMoreFiltersDrawer
          isOpen={isMoreFiltersOpen}
          filters={moreFilters}
          onChange={(newFilters) => {
            beginPoolQueryChange();
            setPoolPage(1);
            setMoreFilters(newFilters);
          }}
          onClose={() => setIsMoreFiltersOpen(false)}
        />
      )}

      {everOpenedCreate && (
        <TopicCreateModal
          isOpen={isCreateModalOpen}
          topics={topicsOptions}
          topicsError={topicsOptionsError}
          canManageTopicLibrary={canManageTopicLibrary}
          onParseFile={handleParseImportFile}
          onConfirmImport={handleConfirmImport}
          onClose={() => setIsCreateModalOpen(false)}
          onSuccess={async () => {
            await refreshAll();
            showToast("选题已成功入卷", "success");
          }}
        />
      )}
    </>
  );
}
