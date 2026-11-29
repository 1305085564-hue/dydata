import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { assertApplicationTreeClean } from "./gate-lock.mjs";

/**
 * 角色/浏览器门禁的环境预检。
 *
 * 存在理由（2026-10-03 两条真实事故）：
 * 1) 在门禁之外用生产 env 构建过一次，`NEXT_PUBLIC_*` 被编进浏览器包，
 *    3100 上的服务端于是拿测试密钥查本地库 —— 整轮角色门禁 4/4 假红；
 * 2) 只要设了 `DYDATA_E2E_BASE_URL`，Playwright 就不启动任何本地服务端，
 *    门禁可以在"指向生产的构建 + 外部地址"下照常全绿跑完 —— 绿灯完全不代表测的是本地。
 *
 * 规则：门禁默认只允许本地隔离环境；确需指向外部地址时，必须显式
 * `DYDATA_GATE_ALLOW_EXTERNAL=1`（并自带凭据与风险提示），否则直接失败。
 */

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const CLOUDBASE_PRODUCTION_ENV_ID = JSON.parse(
  readFileSync(new URL("../cloudbaserc.json", import.meta.url), "utf8"),
).envId;
export function assertCloudBaseGateEnvironment(
  env = process.env,
  { gateEnvId = env.DYDATA_CLOUDBASE_GATE_ENV_ID, productionEnvId = CLOUDBASE_PRODUCTION_ENV_ID } = {},
) {
  if (env.DYDATA_GATE_BACKEND !== "cloudbase") throw new Error("未启用 CloudBase 隔离门禁模式");
  if (
    gateEnvId === productionEnvId ||
    env.CLOUDBASE_ENV_ID === productionEnvId ||
    env.NEXT_PUBLIC_CLOUDBASE_ENV_ID === productionEnvId
  ) {
    throw new Error("正式 CloudBase 环境禁止跑角色及浏览器门禁");
  }
  if (!/^[a-z0-9][a-z0-9-]+$/.test(gateEnvId ?? "")) {
    throw new Error("请在 .env.ai-test.local 的 DYDATA_CLOUDBASE_GATE_ENV_ID 配置已核验的独立 CloudBase 测试环境编号");
  }
  if (["DYDATA_E2E_BASE_URL", "DYDATA_GATE_ALLOW_EXTERNAL", "DYDATA_GATE_ALLOW_PRODUCTION_READ_ONLY", "DYDATA_GATE_REUSE"].some((name) => env[name]?.trim())) {
    throw new Error("CloudBase 门禁必须自行启动本地服务，禁止外部地址、外部放行和复用服务开关");
  }
  for (const name of ["DYDATA_BACKEND", "NEXT_PUBLIC_DYDATA_BACKEND"]) {
    if (env[name] !== "cloudbase") throw new Error(`CloudBase 门禁要求 ${name}=cloudbase；构建与运行后端必须一致`);
  }
  for (const name of ["CLOUDBASE_ENV_ID", "NEXT_PUBLIC_CLOUDBASE_ENV_ID"]) {
    if (env[name] !== gateEnvId) throw new Error(`CloudBase 门禁要求 ${name} 为固定隔离环境，拒绝其他环境`);
  }
  if (!env.CLOUDBASE_SERVICE_API_KEY?.trim()) throw new Error("CloudBase 门禁缺少 CLOUDBASE_SERVICE_API_KEY");
  if (env.PORT && env.PORT !== "3100") throw new Error("CloudBase 门禁固定使用本地 3100 端口");
  return { mode: "cloudbase", environmentId: gateEnvId };
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export function assertGateEnvironment(env = process.env, cwd = process.cwd(), options) {
  if (env.DYDATA_GATE_BACKEND === "cloudbase") {
    const result = assertCloudBaseGateEnvironment(env, options);
    assertApplicationTreeClean(cwd);
    return result;
  }
  if (env.DYDATA_GATE_BACKEND && env.DYDATA_GATE_BACKEND !== "supabase") throw new Error("未知门禁后端模式");
  if (env.DYDATA_BACKEND === "cloudbase" || env.NEXT_PUBLIC_DYDATA_BACKEND === "cloudbase") {
    throw new Error("CloudBase 后端必须显式使用 DYDATA_GATE_BACKEND=cloudbase，禁止套用 Supabase 本地检查");
  }
  const externalBase = env.DYDATA_E2E_BASE_URL?.trim();
  if (externalBase) {
    // 允许外部地址的显式开关：本文件的 DYDATA_GATE_ALLOW_EXTERNAL，
    // 以及生产只读验收约定的 DYDATA_GATE_ALLOW_PRODUCTION_READ_ONLY（两条线共用，避免各叫各的）。
    const allowed = env.DYDATA_GATE_ALLOW_EXTERNAL === "1"
      || env.DYDATA_GATE_ALLOW_PRODUCTION_READ_ONLY === "1";
    if (allowed) {
      assertApplicationTreeClean(cwd);
      return { mode: "external", notice: `已显式允许外部地址 ${externalBase}：本门禁结果不构成上线证据。` };
    }
    throw new Error(
      `检测到 DYDATA_E2E_BASE_URL=${externalBase}，门禁不会启动本地服务端、会直接对外部地址跑用例。\n` +
      `确认这是你要测的环境时加 DYDATA_GATE_ALLOW_EXTERNAL=1；否则请取消该变量（unset DYDATA_E2E_BASE_URL）。`,
    );
  }

  const fixtureEnv = resolve(cwd, ".env.ai-test.local");
  if (!existsSync(fixtureEnv)) {
    throw new Error(`缺少 ${fixtureEnv}：角色/浏览器门禁只能在本地隔离环境运行。`);
  }
  const fileEnv = Object.fromEntries(
    readFileSync(fixtureEnv, "utf8")
      .split(/\r?\n/)
      .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, "")]),
  );
  const pick = (name) => env[name]?.trim() || fileEnv[name]?.trim() || "";
  const targets = {
    api: pick("NEXT_PUBLIC_SUPABASE_URL"),
    db: pick("SUPABASE_DB_URL"),
  };
  const apiHost = hostOf(targets.api);
  const dbHost = hostOf(targets.db);
  if (!apiHost || !dbHost) {
    throw new Error("门禁环境缺少可解析的 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_DB_URL");
  }
  if (!LOCAL_HOSTS.has(apiHost) || !LOCAL_HOSTS.has(dbHost)) {
    throw new Error(`门禁只允许本地隔离库：api=${apiHost}, db=${dbHost}。生产库禁止作为门禁环境。`);
  }
  assertApplicationTreeClean(cwd);
  return { mode: "local", apiHost, dbHost };
}

if (process.argv[1] && process.argv[1].endsWith("assert-local-gate-env.mjs")) {
  try {
    const result = assertGateEnvironment();
    console.log(result.mode === "local"
      ? `[gate-env] 本地隔离环境核对通过：api=${result.apiHost}, db=${result.dbHost}`
      : result.mode === "cloudbase" ? `[gate-env] CloudBase 固定隔离环境核对通过：${result.environmentId}`
      : `[gate-env] ${result.notice}`);
  } catch (error) {
    console.error(`[gate-env] ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
