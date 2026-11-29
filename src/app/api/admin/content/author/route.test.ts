import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { buildAuthorWorksResponse } from "./route";

const userId = "11111111-1111-4111-8111-111111111111";
type Tables = Record<string, Record<string, unknown>[]>;
function dependencies(visibleUserIds = [userId], tables: Tables = {}) {
  let calls = 0;
  let received: { primaryRole: string | null } | undefined;
  const deps = {
    requireAdminActor: async () => ({ actor: { userId: "actor", role: "member", teamId: "team", permissions: {view_video_review:true}, dataScope: "team" } }),
    buildPermissionContext: async () => ({ permissionInfo: {}, scope: { userId: "actor", teamId: "team", visibleUserIds } }),
    resolveReadScope: async (_client: unknown, scope: unknown) => scope,
    createClient: () => ({ from: (table: string) => {
      assert.ok(["profiles", "accounts", "daily_reports", "writer_certifications"].includes(table));
      let rows = tables[table] ?? (table === "profiles" ? [{ id: userId, name: "作者" }] : []);
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = (key: string, value: unknown) => { rows = rows.filter(r => r[key] === value); return builder; };
      builder.in = (key: string, values: unknown[]) => { rows = rows.filter(r => values.includes(r[key])); return builder; };
      builder.gte = (key: string, value: string) => { rows = rows.filter(r => String(r[key]) >= value); return builder; };
      builder.lte = (key: string, value: string) => { rows = rows.filter(r => String(r[key]) <= value); return builder; };
      builder.or = (query: string) => {
        const clauses = query.split(",").map(clause => clause.split(".eq."));
        rows = rows.filter(r => clauses.some(([key, value]) => r[key] === value)); return builder;
      };
      builder.order = () => builder;
      builder.range = (start: number, end: number) => { rows = rows.slice(start, end + 1); return builder; };
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve);
      builder.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
      return builder;
    } }),
    loadWorks: async (args: { author: { primaryRole: string | null } }) => {
      calls++; received = args.author; return { total: 0, works: [], summary: {userId,name:"作者"} };
    },
  };
  return {deps: deps as never, calls: () => calls, author: () => received};
}
function report(id: string, fields: Record<string, unknown> = {}) {
  return { id, video_id: `v-${id}`, user_id: userId, report_date: "2026-09-01", account_id: "other-account",
    script_author_user_id: null, operator_user_id: null, video_editor_user_id: null, is_void: false, ...fields };
}
test("作者接口失败路径：鉴权、路径权限、资料读取失败与加载异常都有明确响应", async () => {
  const url = `https://dydata.cc/api/admin/content/author?userId=${userId}`;
  const base = dependencies().deps as unknown as Record<string, unknown>;
  const unauth = await buildAuthorWorksResponse(new NextRequest(url), {
    ...base,
    requireAdminActor: async () => ({ error: "未登录", status: 401 }),
  } as never);
  assert.equal(unauth.status, 401);

  const noPathPermission = await buildAuthorWorksResponse(new NextRequest(url), {
    ...base,
    requireAdminActor: async () => ({ actor: { userId: "actor", role: "member", teamId: "team", permissions: {}, dataScope: "team" } }),
  } as never);
  assert.equal(noPathPermission.status, 403);

  const profileFailure = await buildAuthorWorksResponse(new NextRequest(url), {
    ...base,
    createClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "db down" } }) }) }) }) }),
  } as never);
  assert.equal(profileFailure.status, 502);

  const loaderFailure = await buildAuthorWorksResponse(new NextRequest(url), {
    ...base,
    loadWorks: async () => { throw new Error("boom"); },
  } as never);
  assert.equal(loaderFailure.status, 500);
});

test("作者接口拒绝非法参数与范围外作者，不能调用数据加载", async () => {
  for (const query of ["userId=bad", `userId=${userId}&timeRange=no`, `userId=${userId}&pageSize=10001`, `userId=${userId}&sortDir=no`]) {
    const d = dependencies();
    const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?${query}`), d.deps);
    assert.equal(res.status,400); assert.equal(d.calls(),0);
  }
  const d = dependencies([]);
  const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?userId=${userId}`), d.deps);
  assert.equal(res.status,403); assert.equal(d.calls(),0);
});
test("本公司只读成员可读作者作品，响应禁止HTTP缓存", async () => {
  const d = dependencies();
  const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?userId=${userId}`), d.deps);
  assert.equal(res.status,200); assert.equal(d.calls(),1);
  assert.equal(res.headers.get("cache-control"),"no-store");
});

test("作者主岗位按可见历史产出计算，忽略作废、范围外和起止日外作品，不受当前筛选月份影响", async () => {
  const tables = { daily_reports: [report("writer", { script_author_user_id: userId }),
    report("ed1", { video_editor_user_id: userId }), report("ed2", { video_editor_user_id: userId }),
    ...Array.from({ length: 4 }, (_, i) => report(`void${i}`, { operator_user_id: userId, is_void: true })),
    ...Array.from({ length: 4 }, (_, i) => report(`hidden${i}`, { operator_user_id: userId, user_id: "hidden" })),
    ...Array.from({ length: 4 }, (_, i) => report(`old${i}`, { operator_user_id: userId, report_date: "2026-07-26" })),
    ...Array.from({ length: 4 }, (_, i) => report(`future${i}`, { operator_user_id: userId, report_date: "9999-12-31" })),
  ] };
  for (const timeRange of ["30d", "lastMonth", "all"]) {
    const d = dependencies([userId], tables);
    const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?userId=${userId}&timeRange=${timeRange}`), d.deps);
    assert.equal(res.status, 200);
    assert.deepEqual(d.author(), { userId, name: "作者", primaryRole: "editor" });
  }
});

test("主岗位加载复用认证与账号事实：四岗位、兼任、无作品兜底、空事实", async () => {
  const cases: { tables: Tables; expected: string | null }[] = [
    { tables: { daily_reports: [report("1", { script_author_user_id: userId })] }, expected: "writer" },
    { tables: { daily_reports: [report("1", { operator_user_id: userId })] }, expected: "operator" },
    { tables: { daily_reports: [report("1", { video_editor_user_id: userId })] }, expected: "editor" },
    { tables: { accounts: [{ id: "own", profile_id: userId }], daily_reports: [report("1", { account_id: "own", operator_user_id: userId, video_editor_user_id: userId })] }, expected: "talent" },
    { tables: { daily_reports: [report("1", { script_author_user_id: userId, operator_user_id: userId }), report("2", { operator_user_id: userId })] }, expected: "operator" },
    { tables: { accounts: [{ id: "own", profile_id: userId }], writer_certifications: [{ user_id: userId, certified: true }] }, expected: "writer" },
    { tables: { accounts: [{ id: "own", profile_id: userId }], writer_certifications: [{ user_id: userId, certified: false }] }, expected: "talent" },
    { tables: {}, expected: null },
  ];
  for (const { tables, expected } of cases) {
    const d = dependencies([userId], tables);
    const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?userId=${userId}`), d.deps);
    assert.equal(res.status, 200);
    assert.equal(d.author()?.primaryRole, expected);
  }
});

test("文案认证查询失败返回明确失败，不按缺认证伪装成功", async () => {
  const d = dependencies();
  const base = d.deps as unknown as { createClient: () => { from: (table: string) => unknown } };
  const client = base.createClient();
  const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?userId=${userId}`), {
    ...(d.deps as object), createClient: () => ({ from: (table: string) => table === "writer_certifications"
      ? { select: () => ({ in: async () => ({ data: null, error: { message: "certification unavailable" } }) }) }
      : client.from(table) }),
  } as never);
  assert.equal(res.status, 500);
  assert.equal(d.calls(), 0);
});
