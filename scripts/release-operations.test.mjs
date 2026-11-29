import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import test from "node:test";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
function run(script, args = []) {
  return execFileSync(process.execPath, [path.join(root, "scripts", script), ...args], { cwd: root, encoding: "utf8" });
}

test("预发布脚本 dry-run 固化全部门禁顺序", () => {
  const result = JSON.parse(run("preflight-release.mjs", ["--dry-run"]));
  assert.deepEqual(result.steps.map((step) => step.id), [
    "gate-environment", "migration-scope", "screenshot-storage-boundary", "scripts-tests", "unit-tests", "migration-replay", "typecheck", "lint", "build",
    "roles", "browser",
  ]);
});

test("角色和浏览器配置能加载 CloudBase 门禁并发现用例", (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "dydata-playwright-config-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd });
  const environmentId = "dydata-test-isolated-env";
  const env = {
    PATH: process.env.PATH,
    DYDATA_GATE_BACKEND: "cloudbase",
    DYDATA_CLOUDBASE_GATE_ENV_ID: environmentId,
    DYDATA_BACKEND: "cloudbase",
    NEXT_PUBLIC_DYDATA_BACKEND: "cloudbase",
    CLOUDBASE_ENV_ID: environmentId,
    NEXT_PUBLIC_CLOUDBASE_ENV_ID: environmentId,
    CLOUDBASE_SERVICE_API_KEY: "offline-test-only",
  };
  for (const config of ["playwright.role.config.mts", "playwright.config.mts"]) {
    const output = execFileSync(process.execPath, [path.join(root, "node_modules/@playwright/test/cli.js"), "test", "--config", path.join(root, config), "--list", "--reporter=list"], { cwd, encoding: "utf8", env });
    assert.match(output, /CloudBase权限回归\.spec\.ts/);
    assert.match(output, /Total: [1-9]\d* tests?/);
  }
});
