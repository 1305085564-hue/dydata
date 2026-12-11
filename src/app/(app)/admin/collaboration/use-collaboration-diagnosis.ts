"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import type { CollaborationDiagnosisDetail, WorkReviewPreviewInfo } from "@/components/admin/collaboration-work-review-link";

export function useCollaborationDiagnosis() {
  // 视频诊断大抽屉状态：支持就地直出，不发生路由跳转与页面卸载
  const [diagnosisDetail, setDiagnosisDetail] = useState<CollaborationDiagnosisDetail | null>(null);
  const [openingReportId, setOpeningReportId] = useState<string | null>(null);
  const [openingDiagnosisPreview, setOpeningDiagnosisPreview] = useState<WorkReviewPreviewInfo | null>(null);
  const diagnosisRequestSeqRef = useRef(0);

  const closeDiagnosis = useCallback(() => {
    diagnosisRequestSeqRef.current += 1;
    setOpeningReportId(null);
    setOpeningDiagnosisPreview(null);
    setDiagnosisDetail(null);
  }, []);

  const openDiagnosisByReportId = useCallback(async (reportId: string, preview?: WorkReviewPreviewInfo) => {
    if (openingReportId === reportId) return;
    const reqSeq = ++diagnosisRequestSeqRef.current;
    setDiagnosisDetail(null);
    setOpeningReportId(reportId);
    setOpeningDiagnosisPreview(preview ?? { title: "正在载入作品诊断…" });
    try {
      const response = await fetch(
        `/api/admin/collaboration/work-video?reportId=${encodeURIComponent(reportId)}`,
      );
      if (reqSeq !== diagnosisRequestSeqRef.current) return;
      const payload = (await response.json().catch(() => ({}))) as {
        videoId?: string;
        video?: CollaborationDiagnosisDetail["video"] | null;
        snapshot?: CollaborationDiagnosisDetail["snapshot"] | null;
        reviewReadiness?: CollaborationDiagnosisDetail["reviewReadiness"] | null;
        topicKind?: CollaborationDiagnosisDetail["topicKind"];
        contentQuality?: CollaborationDiagnosisDetail["contentQuality"];
        error?: string;
      };
      if (reqSeq !== diagnosisRequestSeqRef.current) return;
      if (!response.ok || !payload.videoId) {
        setOpeningDiagnosisPreview(null);
        toast.error(payload.error || "没能打开视频诊断");
        return;
      }
      if (payload.video) {
        setDiagnosisDetail({
          video: payload.video,
          snapshot: payload.snapshot ?? null,
          reviewReadiness: payload.reviewReadiness ?? null,
          topicKind: payload.topicKind ?? null,
          contentQuality: payload.contentQuality ?? null,
        });
      } else {
        setOpeningDiagnosisPreview(null);
        toast.error("没拿到这件作品的详细诊断数据");
      }
    } catch {
      if (reqSeq === diagnosisRequestSeqRef.current) {
        setOpeningDiagnosisPreview(null);
        toast.error("刚才没能打开视频诊断，重试一下");
      }
    } finally {
      if (reqSeq === diagnosisRequestSeqRef.current) {
        setOpeningReportId(null);
        setOpeningDiagnosisPreview(null);
      }
    }
  }, [openingReportId]);

  return { diagnosisDetail, openingReportId, openingDiagnosisPreview, openDiagnosisByReportId, closeDiagnosis };
}
