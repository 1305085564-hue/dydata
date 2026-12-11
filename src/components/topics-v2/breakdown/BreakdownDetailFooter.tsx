import Link from "next/link";
import { Button } from "@/components/ui/button";
import { buildDashboardTopicHref } from "@/lib/topics/dashboard-context";
import type { SubTopicItem } from "../types";

export function BreakdownDetailFooter({
  subTopicId,
  subTopicInfo,
  isWritingByCurrentUser,
  onGoToFeishu,
  drawerMode,
}: {
  subTopicId: string;
  subTopicInfo: SubTopicItem | null;
  isWritingByCurrentUser: boolean;
  onGoToFeishu?: (topic: SubTopicItem) => void;
  drawerMode: "detail" | "edit" | "confirm_delete";
}) {
  const isMyWriting =
    isWritingByCurrentUser ||
    subTopicInfo?.isWritingByMe === true ||
    subTopicInfo?.myClaim?.status === "writing";
  const submitHref = buildDashboardTopicHref(subTopicId, subTopicInfo?.title);

  return (
    <>
      {/* 详情模式固定底栏 */}
      {drawerMode === "detail" && (
        <div className="shrink-0 pt-3 border-t border-[#E2E2DF] mt-auto flex flex-wrap items-center justify-between gap-3">
          {isMyWriting ? (
            <>
              <span className="inline-flex items-center gap-1 text-[12px] text-[#1F1E1D]">
                <span className="size-1.5 rounded-full bg-status-info shrink-0" aria-hidden="true" />
                <span>创作中</span>
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (subTopicInfo && onGoToFeishu) {
                      onGoToFeishu(subTopicInfo);
                    }
                  }}
                >
                  <span>{isMyWriting ? "继续创作" : "去飞书创作"}</span>
                </Button>
                <Link
                  href={submitHref}
                  prefetch={false}
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-md bg-[#D97757] hover:bg-[#C46A4D] px-3.5 text-[14px] font-normal text-white shadow-input transition-colors cursor-pointer"
                >
                  <span>去交这条作业</span>
                </Link>
              </div>
            </>
          ) : (
            <>
              <Link
                href={submitHref}
                prefetch={false}
                className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[#E2E2DF] bg-[#F1F1F0] hover:bg-[#EBEBE9] px-3.5 text-[12px] font-normal text-[#1F1E1D] transition active:scale-[0.99] active:duration-120 cursor-pointer"
              >
                <span>在工作台录入</span>
              </Link>

              <Button
                size="sm"
                onClick={() => {
                  if (subTopicInfo && onGoToFeishu) {
                    onGoToFeishu(subTopicInfo);
                  }
                }}
              >
                <span>{isMyWriting ? "继续创作" : "去飞书创作"}</span>
              </Button>
            </>
          )}
        </div>
      )}
    </>
  );
}
