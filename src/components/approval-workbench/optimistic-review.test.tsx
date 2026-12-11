import assert from "node:assert/strict";
import test from "node:test";
import { act, useState } from "react";
import { toast } from "sonner";
import type { ActionCenterSummary } from "@/lib/action-center/types";
import { computeEffectiveTodoCount } from "@/lib/command-hub/domain/optimistic-count";
import type { ExemptionRequest } from "@/lib/exemption-approvals";
import { setupDomTestEnv } from "@/lib/testing/dom-harness";
import { useApprovalReview } from "./use-approval-review";

const approval: ExemptionRequest = {
  id: "00000000-0000-4000-8000-000000000001",
  request_id: "00000000-0000-4000-8000-000000000001",
  applicant_user_id: "member",
  applicant_name: "张三",
  team_id: "team-a",
  team_name: "一组",
  exemption_type: "temporary",
  exemption_category: "leave",
  start_date: "2026-12-12",
  end_date: "2026-12-12",
  reason: "事假",
  request_status: "pending",
  reviewed_by: null,
  reviewed_by_name: null,
  reviewed_at: null,
  created_at: "2026-12-11T02:00:00Z",
};

const summary: ActionCenterSummary = {
  urgentCount: 0, todoCount: 5, approvalCount: 1, topItems: [], updatedAt: "2026-12-11T03:00:00Z",
};

for (const ok of [true, false]) {
  test(ok ? "关面板后审批成功，即使摘要请求失败也保留扣减，后来同步时只扣一次" : "撤回立即恢复计数，关面板后审批提交失败才回滚并提示", async (t) => {
    const env = setupDomTestEnv();
    let settleReview!: (response: Response) => void;
    let writes = 0;
    const errors: string[] = [];
    t.mock.method(toast, "error", (message: string) => { errors.push(message); return 0; });
    t.mock.method(globalThis, "fetch", async (url: string) => {
      if (url === "/api/exemptions/pending") return Response.json({ data: [approval] });
      assert.equal(url, "/api/exemptions/review");
      writes++;
      return new Promise<Response>((resolve) => { settleReview = resolve; });
    });

    function Probe() {
      const [open, setOpen] = useState(true);
      const [current, setCurrent] = useState(summary);
      const review = useApprovalReview({ open, isAdmin: true, view: "queue", summary: current, onRefreshSummary: async () => null });
      const first = review.queue[0];
      return (
        <>
          <output>{computeEffectiveTodoCount(current.todoCount, review.optimisticPendingDelta)}</output>
          <button id="approve" type="button" onClick={() => first && review.approveItems([first])}>同意</button>
          <button id="undo" type="button" onClick={() => review.undo(review.undoList[0].id)}>撤回</button>
          <button id="close" type="button" onClick={() => setOpen(false)}>关闭</button>
          <button id="sync" type="button" onClick={() => setCurrent({ ...summary, todoCount: 4, updatedAt: "2026-12-12T03:00:00Z" })}>同步</button>
        </>
      );
    }
    const mounted = await env.mount(<Probe />);
    try {
      const click = (name: string) => act(async () => { mounted.container.querySelector(name)?.click(); });
      const count = () => mounted.container.querySelector("output")?.textContent;
      assert.equal(count(), "5");
      await click("#approve");
      assert.equal(count(), "4");
      await click("#undo");
      assert.equal(count(), "5");
      assert.equal(writes, 0);
      await click("#approve");
      await click("#close");
      assert.equal(writes, 1);
      assert.equal(count(), "4");
      await act(async () => settleReview(ok ? Response.json({}) : Response.json({ error: "审批已锁定" }, { status: 409 })));
      assert.equal(count(), ok ? "4" : "5");
      assert.deepEqual(errors, ok ? [] : ["审批没能保存，已放回待批"]);
      if (ok) {
        await click("#sync");
        assert.equal(count(), "4");
      }
    } finally {
      await mounted.unmount();
      env.cleanup();
    }
  });
}
