import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import type { MutationObservation } from "@/lib/observed-mutation";
import { handleTopicsLibraryEvaluate } from "./evaluate/route";
import { handleTopicsLibraryFeishuUrlPost } from "./feishu-url/route";
import { handleTopicsLibraryImportConfirm } from "./import/confirm/route";
import { handleTopicsLibraryImportParse } from "./import/parse/route";
import { handleTopicsLibraryToggle } from "./toggle/route";

const ID = "123e4567-e89b-42d3-a456-426614174000";
const REQUEST_ID = "11111111-1111-4111-8111-111111111119";
const URL = "https://feishu.cn/drive/folder/abc";
const requireActor = async () => ({ actor: { userId: "admin-1" } }) as never;
const buildScope = async () => ({ activeVisibleUserIds: ["owner-1"] }) as never;

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost/api/admin/topics-library/${path}`, {
    method: "POST",
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
}

function targetClient() {
  return {
    from(table: string) {
      const rows: Record<string, unknown> = {
        sub_topics: { created_by: "owner-1" },
        videos: { user_id: "owner-1" },
        profiles: { team_id: "team-a" },
      };
      assert.ok(Object.hasOwn(rows, table));
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: rows[table], error: null }),
      };
      return query;
    },
  } as never;
}

type Run = (observation: MutationObservation) => Promise<Response>;
const AUDIT = {
  skipped: { value: null, compensate: false },
  succeeded: { value: true, compensate: false },
  failed: { value: false, compensate: true },
} as const;

async function expectResult(run: Run, expected: {
  status: number;
  payload: Record<string, unknown>;
  succeeded: boolean;
  businessStatus?: string;
  audit?: keyof typeof AUDIT;
  events?: string[];
  stages?: string[];
  denied?: boolean;
  requestIdHeader?: string;
}) {
  const timeline: unknown[] = [];
  const response = await run({
    requestId: REQUEST_ID,
    mark: (stage) => timeline.push(stage),
    setDetail: (detail) => timeline.push(detail),
  });
  const audit = expected.audit ?? "skipped";
  const fields = {
    businessSucceeded: expected.succeeded,
    auditSucceeded: AUDIT[audit].value,
    notificationSucceeded: null,
    todoMarked: null,
    compensationRequired: AUDIT[audit].compensate,
    auditStatus: audit,
    employeeNotificationStatus: "skipped",
    todoStatus: "skipped",
    employeeNotificationSucceeded: null,
    notificationMarked: null,
    permissionChecked: !expected.denied,
    businessStatus: expected.businessStatus ?? null,
    events: expected.events ?? [],
  };
  assert.equal(response.status, expected.status);
  assert.equal(response.headers.get("x-dydata-request-id"), expected.requestIdHeader ?? null);
  assert.equal(await response.text(), JSON.stringify({ ...expected.payload, ...fields }));
  assert.deepEqual(timeline, [
    "auth",
    ...(expected.stages ? [{ permissionChecked: true }, ...expected.stages] : []),
    fields,
  ]);
}

const confirmRequest = () => request("import/confirm", {
  fileName: "topics.csv",
  rows: [{ topicName: "母题A", title: "测试选题" }],
});

for (const failedCount of [0, 1]) {
  test(`import/confirm 保留业务计数和字段覆盖顺序（失败 ${failedCount} 行）`, async () => {
    const result = { successCount: 1, skippedCount: 0, failedCount, errors: [] };
    const executeImport = async () => ({
      ...result, businessSucceeded: false, permissionChecked: false, auditStatus: "failed",
      businessStatus: "stale", events: ["stale"], auditSucceeded: false,
    });
    await expectResult((obs) => handleTopicsLibraryImportConfirm(confirmRequest(), {
      requireActor, createAdmin: () => ({}) as never, executeImport,
    }, obs), {
      status: 200,
      payload: {
        ok: true, ...result, businessSucceeded: true, permissionChecked: true, auditStatus: "skipped",
        businessStatus: null, events: [], auditSucceeded: null,
      },
      succeeded: true,
      businessStatus: failedCount ? "partial" : "completed",
      events: [failedCount ? "topics_library.import.confirm.partial" : "topics_library.import.confirm.succeeded"],
      stages: ["validate", "write-request", "finalize"],
    });
  });
}

test("import/confirm 底层失败回固定文案、编号和空副作用字段", async (t) => {
  t.mock.method(console, "error", () => {});
  await expectResult((obs) => handleTopicsLibraryImportConfirm(confirmRequest(), {
    requireActor, createAdmin: () => ({}) as never,
    executeImport: async () => { throw new Error("test dependency failed"); },
  }, obs), {
    status: 500, payload: { error: `导入执行失败（编号：${REQUEST_ID}）`, requestId: REQUEST_ID },
    requestIdHeader: REQUEST_ID, succeeded: false, stages: ["validate", "write-request"],
    events: ["topics_library.import.confirm.failed"],
  });
});

function parseRequest() {
  const data = new FormData();
  data.set("file", new File(["母题,选题标题\n母题A,测试选题"], "topics.csv", { type: "text/csv" }));
  return request("import/parse", data);
}

test("import/parse 成功保留预览警告、null 和遥测", async () => {
  await expectResult((obs) => handleTopicsLibraryImportParse(parseRequest(), {
    requireActor, createAdmin: () => ({}) as never,
    loadTopics: async () => new Map([["母题A", ID]]),
  }, obs), {
    status: 200,
    payload: {
      fileName: "topics.csv",
      rows: [{
        rowNumber: 2, topicName: "母题A", title: "测试选题", durationText: null, durationSeconds: null,
        historyPlay: null, historyLikes: null, hook: null, outline: null, status: "warning",
        message: "未填写视频时长；未提供任何成绩数据，仅作为选题参考保存",
      }],
      summary: { totalCount: 1, validCount: 0, warningCount: 1, errorCount: 0, errors: [] },
    },
    succeeded: true, businessStatus: "parsed", events: ["topics_library.import.parse.succeeded"],
    stages: ["validate", "read", "finalize"],
  });
});

test("import/parse 底层失败回固定文案、编号和空副作用字段", async (t) => {
  t.mock.method(console, "error", () => {});
  await expectResult((obs) => handleTopicsLibraryImportParse(parseRequest(), {
    requireActor, createAdmin: () => ({}) as never,
    loadTopics: async () => { throw new Error("test dependency failed"); },
  }, obs), {
    status: 500, payload: { error: `解析文件失败（编号：${REQUEST_ID}）`, requestId: REQUEST_ID },
    requestIdHeader: REQUEST_ID, succeeded: false, stages: ["validate", "read"],
    events: ["topics_library.import.parse.failed"],
  });
});

const toggleRequest = () => request("toggle", { subTopicId: ID, action: "remove" });

test("toggle 成功回原选题、操作和审计成功", async () => {
  const topic = { id: ID, library_status: "removed" };
  await expectResult((obs) => handleTopicsLibraryToggle(toggleRequest(), {
    requireActor, createAdmin: targetClient, buildScope, toggle: async () => ({ ok: true, value: topic }),
  }, obs), {
    status: 200, payload: { ok: true, topic }, succeeded: true, audit: "succeeded",
    businessStatus: "remove", events: ["topics_library.toggle.succeeded"],
    stages: ["validate", "scope", "read", "write-request", "finalize"],
  });
});

for (const { status, message, audit, event } of [
  { status: 404, message: "选题不存在", audit: "skipped", event: "topics_library.toggle.failed" },
  { status: 500, message: "选题移出失败，状态已回滚", audit: "failed", event: "topics_library.toggle.audit_failed" },
] as const) {
  test(`toggle 保留 ${status} 回包和 ${audit} 审计记录`, async (t) => {
    t.mock.method(console, "error", () => {});
    await expectResult((obs) => handleTopicsLibraryToggle(toggleRequest(), {
      requireActor, createAdmin: targetClient, buildScope, toggle: async () => ({ ok: false, status, message }),
    }, obs), {
      status, payload: { error: message }, succeeded: false, audit, events: [event],
      stages: ["validate", "scope", "read", "write-request"],
    });
  });
}

function feishuClient(t: import("node:test").TestContext, errorAt?: "upsert" | "audit") {
  const upsert = t.mock.fn(async () => ({ error: errorAt === "upsert" ? { message: "test upsert failed" } : null }));
  const insert = t.mock.fn(async () => ({ error: errorAt === "audit" ? { message: "test audit failed" } : null }));
  const createAdmin = () => ({
    from(table: string) {
      if (table === "system_settings") return { upsert };
      assert.equal(table, "audit_logs");
      return { insert };
    },
  }) as never;
  return { createAdmin, upsert, insert };
}

test("feishu-url 保存成功保留 URL 与审计成功字段", async (t) => {
  const { createAdmin } = feishuClient(t);
  await expectResult((obs) => handleTopicsLibraryFeishuUrlPost(request("feishu-url", { url: URL }), { requireActor, createAdmin }, obs), {
    status: 200, payload: { ok: true, url: URL }, succeeded: true, audit: "succeeded",
    businessStatus: "updated", events: ["topics_library.feishu_workspace.updated"],
    stages: ["validate", "write-request", "finalize"],
  });
});

test("feishu-url 清空后审计失败仍回 200、url:null 和补偿标记", async (t) => {
  t.mock.method(console, "error", () => {});
  const { createAdmin, upsert, insert } = feishuClient(t, "audit");
  await expectResult((obs) => handleTopicsLibraryFeishuUrlPost(request("feishu-url", { url: "" }), { requireActor, createAdmin }, obs), {
    status: 200, payload: { ok: true, url: null }, succeeded: true, audit: "failed",
    businessStatus: "updated", events: ["topics_library.feishu_workspace.updated", "topics_library.feishu_workspace.audit_failed"],
    stages: ["validate", "write-request", "compensate", "finalize"],
  });
  assert.equal(upsert.mock.callCount(), 1);
  assert.equal(insert.mock.callCount(), 1);
});

test("feishu-url 写入失败回固定文案和编号，且未写审计", async (t) => {
  t.mock.method(console, "error", () => {});
  const { createAdmin, insert } = feishuClient(t, "upsert");
  await expectResult((obs) => handleTopicsLibraryFeishuUrlPost(request("feishu-url", { url: URL }), { requireActor, createAdmin }, obs), {
    status: 500, payload: { error: `保存飞书地址失败（编号：${REQUEST_ID}）`, requestId: REQUEST_ID },
    requestIdHeader: REQUEST_ID, succeeded: false, stages: ["validate", "write-request"],
  });
  assert.equal(insert.mock.callCount(), 0);
});

const evaluateRequest = () => request("evaluate", { videoId: ID });

for (const entry of [
  { outcome: "created", subTopicId: ID },
  { outcome: "skipped", reason: "video_not_active" },
] as const) {
  test(`evaluate 保留 ${entry.outcome} 业务结果和对应遥测`, async () => {
    await expectResult((obs) => handleTopicsLibraryEvaluate(evaluateRequest(), {
      requireActor, createAdmin: targetClient, buildScope, ensureEntry: async () => entry,
    }, obs), {
      status: 200, payload: { ok: true, entry }, succeeded: true, businessStatus: entry.outcome,
      events: [`topics_library.evaluate.${entry.outcome}`],
      stages: ["validate", "scope", "read", "scope", "write-request", "finalize"],
    });
  });
}

test("evaluate 底层失败回固定文案、编号和空副作用字段", async (t) => {
  t.mock.method(console, "error", () => {});
  await expectResult((obs) => handleTopicsLibraryEvaluate(evaluateRequest(), {
    requireActor, createAdmin: targetClient, buildScope,
    ensureEntry: async () => { throw new Error("test dependency failed"); },
  }, obs), {
    status: 500, payload: { error: `评估入库失败（编号：${REQUEST_ID}）`, requestId: REQUEST_ID },
    requestIdHeader: REQUEST_ID, succeeded: false, events: ["topics_library.evaluate.failed"],
    stages: ["validate", "scope", "read", "scope", "write-request"],
  });
});

const protectionCases = [
  ["import/confirm", handleTopicsLibraryImportConfirm, "review_content", "请求体格式不正确"],
  ["import/parse", handleTopicsLibraryImportParse, "review_content", "请求必须是 multipart/form-data 格式"],
  ["toggle", handleTopicsLibraryToggle, "review_content", "选题 ID 格式不正确"],
  ["feishu-url", handleTopicsLibraryFeishuUrlPost, "manage_system", "飞书地址必须是合法的 https 链接"],
  ["evaluate", handleTopicsLibraryEvaluate, "review_content", "视频 ID 格式不正确"],
] as const;

for (const [path, handle, permission, validationError] of protectionCases) {
  test(`${path} 先鉴权再校验，401/403/400 保留各自的 permissionChecked`, async () => {
    const createAdmin = (): never => assert.fail("拒绝时不接触数据库");
    const invalidRequest = () => request(path, path === "import/confirm" ? null : { url: 123 });
    for (const denial of [{ status: 401, error: "未登录" }, { status: 403, error: "无权限" }] as const) {
      await expectResult((obs) => handle(invalidRequest(), {
        requireActor: async (options) => {
          assert.deepEqual(options, { requiredPermission: permission });
          return denial;
        },
        createAdmin,
      }, obs), { status: denial.status, payload: { error: denial.error }, succeeded: false, denied: true });
    }
    await expectResult((obs) => handle(invalidRequest(), { requireActor, createAdmin }, obs), {
      status: 400, payload: { error: validationError }, succeeded: false, stages: ["validate"],
    });
  });
}

test("toggle/evaluate 范围加载失败回 403，最终 permissionChecked 为 false", async () => {
  const noScope = async () => null;
  for (const [handle, makeRequest] of [
    [handleTopicsLibraryToggle, toggleRequest],
    [handleTopicsLibraryEvaluate, evaluateRequest],
  ] as const) {
    await expectResult((obs) => handle(makeRequest(), { requireActor, createAdmin: targetClient, buildScope: noScope }, obs), {
      status: 403, payload: { error: "用户权限范围加载失败" }, succeeded: false, denied: true,
      stages: ["validate", "scope"],
    });
  }
});
