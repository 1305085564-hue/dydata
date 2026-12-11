import type { AdminContentVideoDetail } from "@/lib/loaders/admin-content-page";
import type { VideoMetricsSnapshot } from "@/types";
import type { VideoRow } from "@/lib/content/domain/detail";

export function resolveActiveContentDetailView(input: {
  selectedVideoId: string;
  selectedLoadedDetail?: AdminContentVideoDetail;
  directVideoDetail: AdminContentVideoDetail | null;
  listVideo?: VideoRow;
  listSnapshot?: VideoMetricsSnapshot;
  crossPagePreview: { video: VideoRow; snapshot: VideoMetricsSnapshot | null } | null;
}): {
  selectedDetail: AdminContentVideoDetail | null;
  previewVideo: VideoRow | null;
  previewSnapshot: VideoMetricsSnapshot | null;
  detailLoading: boolean;
} {
  const {
    selectedVideoId,
    selectedLoadedDetail,
    directVideoDetail,
    listVideo,
    listSnapshot,
    crossPagePreview,
  } = input;

  if (selectedLoadedDetail && selectedLoadedDetail.video.id === selectedVideoId) {
    return {
      selectedDetail: selectedLoadedDetail,
      previewVideo: selectedLoadedDetail.video,
      previewSnapshot: selectedLoadedDetail.snapshot,
      detailLoading: false,
    };
  }

  if (directVideoDetail?.video.id === selectedVideoId) {
    return {
      selectedDetail: directVideoDetail,
      previewVideo: directVideoDetail.video,
      previewSnapshot: directVideoDetail.snapshot,
      detailLoading: false,
    };
  }

  const previewVideo =
    listVideo ??
    (crossPagePreview?.video.id === selectedVideoId ? crossPagePreview.video : null);
  const previewSnapshot =
    listSnapshot ??
    (crossPagePreview?.video.id === selectedVideoId ? crossPagePreview.snapshot : null) ??
    null;

  return {
    selectedDetail: null,
    previewVideo,
    previewSnapshot,
    detailLoading: true,
  };
}
