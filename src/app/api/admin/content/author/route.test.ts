import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { buildAuthorWorksResponse } from "./route";

const userId = "11111111-1111-4111-8111-111111111111";
function dependencies(visibleUserIds = [userId]) {
  let calls = 0;
  const deps = {
    requireAdminActor: async () => ({ actor: { userId: "actor", role: "member", teamId: "team", permissions: {view_video_review:true}, dataScope: "team" } }),
    buildPermissionContext: async () => ({ permissionInfo: {}, scope: { userId: "actor", teamId: "team", visibleUserIds } }),
    resolveReadScope: async (_client: unknown, scope: unknown) => scope,
    createClient: () => ({ from: (table: string) => {
      const state: { rows: Record<string, unknown>[] } = { rows: table === "profiles" ? [{ name: "作者" }] : [] };
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = () => builder;
      builder.in = () => builder;
      builder.gte = () => builder;
      builder.lte = () => builder;
      builder.or = () => builder;
      builder.order = () => builder;
      builder.range = async () => ({ data: state.rows, error: null });
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: state.rows, error: null }).then(resolve);
      builder.maybeSingle = async () => ({ data: table === "profiles" ? { name: "作者" } : null, error: null });
      return builder;
    } }),
    loadWorks: async () => { calls++; return { total: 0, works: [], summary: {userId,name:"作者"} }; },
  };
  return {deps: deps as never, calls: () => calls};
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

test("作者岗位从作品署名和名下账号事实取，不再读取小队类型", async () => {
  const d = dependencies();
  let received: unknown;
  const deps = { ...(d.deps as object),
    createClient: () => ({ from: (table: string) => {
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = () => builder;
      builder.in = () => builder;
      builder.gte = () => builder;
      builder.lte = () => builder;
      builder.or = () => builder;
      builder.order = () => builder;
      builder.range = async () => table === "daily_reports"
        ? { data: [{ id: "r1", report_date: "2026-09-01", account_id: "other-account", script_author_user_id: userId, video_editor_user_id: null, operator_user_id: null, is_void: false }], error: null }
        : { data: [], error: null };
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
      builder.maybeSingle = async () => ({ data: table === "profiles" ? { name: "作者" } : null, error: null });
      return builder;
    } }),
    loadWorks: async (args: { author: unknown }) => { received = args.author; return { works: [] }; },
  };
  const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?userId=${userId}`), deps as never);
  assert.equal(res.status, 200);
  assert.deepEqual(received, { userId, name: "作者", roles: ["writer"] });
});

test("文案、达人、运营的岗位事实分别得到原岗位值，兼任保留多岗位", async () => {
  for (const roles of [["writer"], ["talent"], ["operator"], ["writer", "talent", "operator"]]) {
    let received: unknown;
    const signed = [{ id: "r1", report_date: "2026-09-01", account_id: "other-account",
      script_author_user_id: roles.includes("writer") ? userId : null,
      operator_user_id: roles.includes("operator") ? userId : null }];
    const ownAccounts = roles.includes("talent") ? [{ id: "own-account", profile_id: userId }] : [];
    const base = dependencies();
    const res = await buildAuthorWorksResponse(new NextRequest(`https://dydata.cc/api/admin/content/author?userId=${userId}`), {
      ...(base.deps as object),
      createClient: () => ({ from(table: string) {
        assert.ok(["profiles", "accounts", "daily_reports"].includes(table));
        let ownedQuery = false;
        const builder: Record<string, unknown> = {};
        for (const name of ["select", "eq", "gte", "lte", "or", "order"]) builder[name] = () => builder;
        builder.in = (field: string) => { if (field === "account_id") ownedQuery = true; return builder; };
        builder.range = async () => ({ data: ownedQuery ? [{ id: "r2", account_id: "own-account" }] : signed, error: null });
        builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: ownAccounts, error: null }).then(resolve);
        builder.maybeSingle = async () => ({ data: { name: "作者" }, error: null });
        return builder;
      } }),
      loadWorks: async (args: { author: { roles: string[] } }) => { received = args.author.roles; return { works: [] }; },
    } as never);
    assert.equal(res.status, 200);
    assert.deepEqual(received, roles);
  }
});
