import {
  RETENTION_WEIGHT_FIELDS,
  parseEvaluationStandards,
  type EvaluationMetric,
  type EvaluationStandards,
  type RetentionWeightKey,
} from "@/lib/evaluation-standards";

export type TargetKey = keyof EvaluationStandards["targets"];
export type EvaluationStandardsDraft = {
  [Metric in EvaluationMetric]: { good: string; poor: string };
} & {
  minPlayCount: string;
  targets: Partial<Record<TargetKey, string>> & Pick<Record<TargetKey, string>, "interactionRate" | "followerRate">;
  retentionWeights: Record<RetentionWeightKey, string>;
};

export function createEvaluationStandardsDraft(standards: EvaluationStandards): EvaluationStandardsDraft {
  return {
    minPlayCount: String(standards.minPlayCount),
    bounceRate2s: { good: String(standards.bounceRate2s.good), poor: String(standards.bounceRate2s.poor) },
    completionRate5s: { good: String(standards.completionRate5s.good), poor: String(standards.completionRate5s.poor) },
    avgPlayDuration: { good: String(standards.avgPlayDuration.good), poor: String(standards.avgPlayDuration.poor) },
    avgPlayRatio: { good: String(standards.avgPlayRatio.good), poor: String(standards.avgPlayRatio.poor) },
    completionRate: { good: String(standards.completionRate.good), poor: String(standards.completionRate.poor) },
    interactionAchievement: { good: String(standards.interactionAchievement.good), poor: String(standards.interactionAchievement.poor) },
    targets: {
      interactionRate: String(standards.targets.interactionRate),
      followerRate: String(standards.targets.followerRate),
    },
    retentionWeights: {
      bounceRate2s: String(standards.retentionWeights.bounceRate2s),
      completionRate5s: String(standards.retentionWeights.completionRate5s),
      avgPlayBundle: String(standards.retentionWeights.avgPlayBundle),
      completionRate: String(standards.retentionWeights.completionRate),
    },
  };
}

export function draftNumber(value: string): number {
  return value.trim() === "" ? Number.NaN : Number(value);
}

export function parseEvaluationStandardsDraft(draft: EvaluationStandardsDraft) {
  return parseEvaluationStandards({
    minPlayCount: draftNumber(draft.minPlayCount),
    bounceRate2s: { good: draftNumber(draft.bounceRate2s.good), poor: draftNumber(draft.bounceRate2s.poor) },
    completionRate5s: { good: draftNumber(draft.completionRate5s.good), poor: draftNumber(draft.completionRate5s.poor) },
    avgPlayDuration: { good: draftNumber(draft.avgPlayDuration.good), poor: draftNumber(draft.avgPlayDuration.poor) },
    avgPlayRatio: { good: draftNumber(draft.avgPlayRatio.good), poor: draftNumber(draft.avgPlayRatio.poor) },
    completionRate: { good: draftNumber(draft.completionRate.good), poor: draftNumber(draft.completionRate.poor) },
    interactionAchievement: { good: draftNumber(draft.interactionAchievement?.good ?? ""), poor: draftNumber(draft.interactionAchievement?.poor ?? "") },
    targets: {
      interactionRate: draftNumber(draft.targets.interactionRate),
      followerRate: draftNumber(draft.targets.followerRate),
    },
    retentionWeights: {
      bounceRate2s: draftNumber(draft.retentionWeights.bounceRate2s),
      completionRate5s: draftNumber(draft.retentionWeights.completionRate5s),
      avgPlayBundle: draftNumber(draft.retentionWeights.avgPlayBundle),
      completionRate: draftNumber(draft.retentionWeights.completionRate),
    },
  });
}

export type RetentionWeightSummary = {
  total: number;
  formattedTotal: string;
  status: "exact" | "short" | "excess" | "invalid";
  hintText: string | null;
};

function formatWeightNumber(value: number): string {
  const normalized = Math.round(value * 10000) / 10000;
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(normalized);
}

export function summarizeRetentionWeightsDraft(
  weights: Record<RetentionWeightKey, string>,
): RetentionWeightSummary {
  let sum = 0;
  let hasInvalid = false;

  for (const { key } of RETENTION_WEIGHT_FIELDS) {
    const raw = (weights[key] ?? "").trim();
    const num = raw === "" ? Number.NaN : Number(raw);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      hasInvalid = true;
      if (Number.isFinite(num) && num > 0) sum += num;
    } else {
      sum += num;
    }
  }

  const total = Math.round(sum * 10000) / 10000;
  const formattedTotal = formatWeightNumber(total);
  const delta = Math.round((100 - total) * 10000) / 10000;

  if (hasInvalid) {
    const deltaText =
      delta > 1e-6
        ? `还差 ${formatWeightNumber(delta)}%`
        : delta < -1e-6
          ? `超出 ${formatWeightNumber(Math.abs(delta))}%`
          : "请填写 0～100 的数字";
    return {
      total,
      formattedTotal,
      status: "invalid",
      hintText: deltaText,
    };
  }

  if (Math.abs(delta) <= 1e-6) {
    return {
      total: 100,
      formattedTotal: "100",
      status: "exact",
      hintText: null,
    };
  }

  if (delta > 0) {
    return {
      total,
      formattedTotal,
      status: "short",
      hintText: `还差 ${formatWeightNumber(delta)}%`,
    };
  }

  return {
    total,
    formattedTotal,
    status: "excess",
    hintText: `超出 ${formatWeightNumber(Math.abs(delta))}%`,
  };
}
