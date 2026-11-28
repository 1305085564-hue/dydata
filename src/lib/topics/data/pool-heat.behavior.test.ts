import assert from "node:assert/strict";
import test from "node:test";
import type { DataAccessScope } from "@/lib/data-access-scope";

import { loadTopicPool } from "./pool";

const scope: DataAccessScope = {
  userId: "user-1",
  role: "member",
  permissions: {},
  teamId: null,
  kind: "team",
  visibleUserIds: ["user-1"],
  activeVisibleUserIds: ["user-1"],
};

for (const view of ["all", "high_potential"] as const) {
  test(`${view} 选题池保留缺省、真实零和非零热度`, async () => {
    const rows = ["missing", "zero", "active"].map((id) => ({ id, title: id, sub_topic_claims: [] }));
    if (view === "all") rows.push({ id: "no-entry", title: "no-entry", sub_topic_claims: [] });
    const response = Promise.resolve({ data: rows, error: null });
    const query = {
      select() { return this; },
      eq() { return this; },
      in() { return this; },
      order() { return this; },
      then: response.then.bind(response),
    };
    const work = { latestPublishedAt: "2000-01-01T00:00:00Z", workCount: 1 };
    const result = await loadTopicPool({
      from(table: string) {
        assert.equal(table, "sub_topics");
        return query;
      },
      rpc: async () => ({
        data: {
          missing: work,
          zero: { ...work, completedCount: 0, inProgressCount: 0, participants: 0, currentWritingCount: 0 },
          active: { ...work, completedCount: 2, inProgressCount: 3, participants: 4, currentWritingCount: 5 },
        },
        error: null,
      }),
    } as never, "user-1", scope, { view, timeRange: "all", page: 1, pageSize: 20, topicIds: [] });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    const { items } = result.value as { items: Array<{
      id: string;
      recent7dCompletedCount: number;
      recent7dInProgressCount: number;
      recent7dParticipants: number;
      currentWritingCount: number;
    }> };
    assert.deepEqual(Object.fromEntries(items.map((item) => [
      item.id,
      [item.recent7dCompletedCount, item.recent7dInProgressCount, item.recent7dParticipants, item.currentWritingCount],
    ])), {
      missing: [0, 0, 0, 0],
      zero: [0, 0, 0, 0],
      active: [2, 3, 4, 5],
      ...(view === "all" ? { "no-entry": [0, 0, 0, 0] } : {}),
    });
  });
}
