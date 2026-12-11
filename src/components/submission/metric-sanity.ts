import { cleanMetricInputValue, parseStrictMetricNumber } from "@/lib/dashboard-logic/metric-input-cleaner";
import { getMetricAbovePlayCountReason } from "./填报表单状态";
import type { EditableMetricKey } from "./提交状态机";

const BOUNDED_RATE_METRICS = new Set<EditableMetricKey>([
  "bounce_rate_2s", "completion_rate_5s", "completion_rate",
]);

export function getMetricSanityWarning(
  key: EditableMetricKey,
  value: string,
  playCount: string,
): string | null {
  if (BOUNDED_RATE_METRICS.has(key)) {
    const rate = parseStrictMetricNumber(cleanMetricInputValue(value, "rate"));
    return rate !== null && rate > 100 ? "比例高于 100%" : null;
  }

  return getMetricAbovePlayCountReason(key, {
    play_count: { value: cleanMetricInputValue(playCount) },
    [key]: { value: cleanMetricInputValue(value) },
  });
}
