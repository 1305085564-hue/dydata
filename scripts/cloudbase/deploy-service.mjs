#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertOnlineEnvReady, formatReconcileReport, loadCloudBaseManagerFactory } from './check-env-vars.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function injectPublicBuildArgs(dockerfile, env) {
  return dockerfile.replace(/^ARG (NEXT_PUBLIC_[A-Z_]+)$/gm, (_, key) => {
    const value = env[key];
    if (value === undefined || value === 'undefined' || /[\r\n]/.test(value)) {
      throw new Error(`构建参数缺失或无效：${key}`);
    }
    return `ARG ${key}=${JSON.stringify(value)}`;
  });
}

export function removeBackedUpEnvKeys(repo, env, keys, backupPath) {
  if (!keys.length || new Set(keys).size !== keys.length || keys.some(key => !/^[A-Z][A-Z0-9_]*$/.test(key))
    || !backupPath || !path.isAbsolute(backupPath)) {
    throw new Error('清理线上设置须指定互不重复的变量名及备份文件绝对路径');
  }
  const { unusedOnline } = assertOnlineEnvReady(repo, Object.keys(env));
  for (const key of keys) {
    if (!unusedOnline.includes(key)) throw new Error(`变量未在线上配置，或仍登记在环境变量清单中：${key}`);
  }
  const backupStat = statSync(backupPath);
  if (!backupStat.isFile() || (backupStat.mode & 0o777) !== 0o600) {
    throw new Error('设置备份须为权限 600 的文件');
  }
  let backup;
  try {
    backup = JSON.parse(readFileSync(backupPath, 'utf8'));
  } catch {
    throw new Error('无法读取设置备份');
  }
  for (const key of keys) {
    if (!backup || !Object.hasOwn(backup, key) || backup[key] !== env[key]) {
      throw new Error(`设置备份缺少指定变量，或当前线上配置已变化：${key}`);
    }
  }
  const updatedEnv = { ...env };
  for (const key of keys) delete updatedEnv[key];
  return updatedEnv;
}

export function prepareDeployment(repo, env) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 100 * 1024 * 1024 });
  if (git('status', '--porcelain').length) throw new Error('先提交本轮改动，再从干净 main 发版');
  if (git('branch', '--show-current').toString().trim() !== 'main') throw new Error('只发布 main');
  const commit = git('rev-parse', 'HEAD').toString().trim();
  if (commit !== git('rev-parse', 'origin/main').toString().trim()) throw new Error('HEAD 必须等于 origin/main');
  const gatePassPath = path.resolve(repo, git('rev-parse', '--git-path', 'dydata-gate-pass').toString().trim());
  if (!existsSync(gatePassPath) || readFileSync(gatePassPath, 'utf8').trim() !== commit) {
    throw new Error('先正常 git push（不带 --no-verify）让门禁跑完');
  }
  if (existsSync(path.join(repo, '.env.example'))) {
    const envCheck = assertOnlineEnvReady(repo, Object.keys(env));
    console.error(formatReconcileReport(envCheck));
  }
  const directory = mkdtempSync(path.join(tmpdir(), 'dydata-release-'));
  const archive = path.join(directory, 'source.zip');
  const source = path.join(directory, 'source');
  execFileSync('mkdir', ['-p', source]);
  execFileSync('tar', ['-xf', '-', '-C', source], { input: git('archive', '--format=tar', 'HEAD'), maxBuffer: 100 * 1024 * 1024 });
  const dockerfile = path.join(source, 'Dockerfile');
  writeFileSync(dockerfile, injectPublicBuildArgs(readFileSync(dockerfile, 'utf8'), env));
  writeFileSync(path.join(source, 'public/deployment.json'), JSON.stringify({ commit, backend: 'cloudbase' }) + '\n');
  // git archive --format=zip 把中文路径转成 #Uxxxx；系统 zip 保留 UTF-8 文件名。
  execFileSync('zip', ['-qr', archive, '.'], { cwd: source });
  return { directory, archive, commit };
}

async function main() {
  process.umask(0o077);
  const modulePath = process.env.CLOUDBASE_MCP_MODULE;
  if (!modulePath) throw new Error('请设置已安装的 @cloudbase/cloudbase-mcp 模块路径 CLOUDBASE_MCP_MODULE');
  const { envId } = JSON.parse(readFileSync(path.join(root, 'cloudbaserc.json'), 'utf8'));
  const keyPath = path.join(homedir(), '.local/share/dydata/keys/腾讯云CloudBase.txt');
  if (statSync(keyPath).mode & 0o077) throw new Error('凭据文件权限必须为 600');
  process.env.CLOUDBASE_API_KEY = readFileSync(keyPath, 'utf8').trim();
  process.env.CLOUDBASE_ENV_ID = envId;
  const factory = await loadCloudBaseManagerFactory(modulePath);
  const manager = await factory({ cloudBaseOptions: { envId, region: 'ap-shanghai' } });
  const service = manager.environmentManager.currentEnv.cloudRunService;
  const detail = await service.detail({ serverName: 'dydata' });
  const currentEnv = JSON.parse(detail.ServerConfig.EnvParams);
  const removeKeys = process.env.DYDATA_RELEASE_REMOVE_ENV;
  const backupPath = process.env.DYDATA_RELEASE_ENV_BACKUP;
  const env = removeKeys !== undefined || backupPath !== undefined
    ? removeBackedUpEnvKeys(root, currentEnv, removeKeys?.split(',') ?? [], backupPath)
    : currentEnv;
  const prepared = prepareDeployment(root, env);
  try {
    const build = await service.tcbService.request('DescribeCloudBaseBuildService', { EnvId: envId, ServiceName: 'dydata' });
    const zip = readFileSync(prepared.archive);
    const headers = Object.fromEntries((build.UploadHeaders || []).map(item => [item.Key, item.Value]));
    const upload = await fetch(build.UploadUrl, { method: 'PUT', headers, body: zip });
    if (!upload.ok) throw new Error(`上传失败 HTTP ${upload.status}`);
    const result = await service.tcbrService.request('UpdateCloudRunServer', {
      EnvId: envId, ServerName: 'dydata',
      DeployInfo: { DeployType: 'package', PackageName: build.PackageName, PackageVersion: build.PackageVersion, ReleaseType: 'FULL' },
      Items: [{ Key: 'EnvParam', Value: JSON.stringify(env) }],
    });
    console.log(JSON.stringify({ commit: prepared.commit, packageVersion: build.PackageVersion, zipSha256: createHash('sha256').update(zip).digest('hex'), requestId: result.RequestId }));
  } finally {
    rmSync(prepared.directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
