import type { EditableMetricKey } from "@/components/submission/提交状态机";

export const METRIC_TAB_ORDER: readonly EditableMetricKey[] = [
  "play_count",
  "follower_gain",
  "follower_convert",
  "avg_play_ratio",
  "likes",
  "comments",
  "shares",
  "favorites",
  "avg_play_duration",
  "bounce_rate_2s",
  "completion_rate_5s",
  "completion_rate",
] as const;

export type MetricFocusTarget = EditableMetricKey | "video_title" | "content";

export interface ConfirmFocusCandidate {
  key: EditableMetricKey;
  needsAttention: boolean;
  disabled?: boolean;
}

/**
 * 计算当在指定指标输入框按下回车时的下一个焦点目标。
 * 顺序从 play_count 依次遍历到 completion_rate；
 * 当在最后一项（completion_rate）按下回车时，返回 "video_title"，指示聚焦到标题输入区。
 */
export function getNextMetricFocusTarget(
  currentKey: EditableMetricKey,
  tabOrder: readonly EditableMetricKey[] = METRIC_TAB_ORDER,
): MetricFocusTarget | null {
  const idx = tabOrder.indexOf(currentKey);
  if (idx < 0) return null;
  if (idx === tabOrder.length - 1) {
    return "video_title";
  }
  return tabOrder[idx + 1];
}

/**
 * 计算当在指定指标输入框按下 Shift+Enter 时的上一个焦点目标。
 * 若为第一项（play_count），返回 null。
 */
export function getPrevMetricFocusTarget(
  currentKey: EditableMetricKey,
  tabOrder: readonly EditableMetricKey[] = METRIC_TAB_ORDER,
): EditableMetricKey | null {
  const idx = tabOrder.indexOf(currentKey);
  if (idx <= 0) return null;
  return tabOrder[idx - 1];
}

/**
 * 存疑数字点击「没问题」确认后，计算自动连跳的下一个输入焦点目标：
 * - 从当前已确认格之后依次扫描（末尾回绕到开头），找到下一个仍需核对或必填缺漏的未禁用指标格；
 * - 若所有待核对/缺漏指标均已处理完毕，返回 `"content"`，自动将焦点移入「文案」输入框。
 */
export function resolveNextConfirmFocusTarget(
  currentKey: EditableMetricKey,
  candidates: readonly ConfirmFocusCandidate[],
): EditableMetricKey | "content" {
  if (candidates.length === 0) return "content";
  const currentIdx = candidates.findIndex((item) => item.key === currentKey);
  const startOffset = currentIdx >= 0 ? currentIdx + 1 : 0;

  for (let step = 0; step < candidates.length; step += 1) {
    const candidate = candidates[(startOffset + step) % candidates.length];
    if (candidate.key === currentKey || candidate.disabled) continue;
    if (candidate.needsAttention) {
      return candidate.key;
    }
  }

  return "content";
}
