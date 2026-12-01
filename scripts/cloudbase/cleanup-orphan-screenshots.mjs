#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseEnv } from 'dotenv';
import {
  createCloudBaseReadOnlyExecutor, parsePgRows, parseSingleJsonResult,
  qualifiedName, quoteLiteral,
} from './db-backup-core.mjs';
import {
  buildCosAuthorization, cosPathname, encodeCosComponent, parseListObjectsV2Xml,
} from '../sync-cos-sg-to-sh.mjs';

export const SHANGHAI_BUCKET = 'dydata-screenshot-sh-1409482292';
export const SHANGHAI_REGION = 'ap-shanghai';
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DAY_MS = 86_400_000;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ROLES = '(?:screenshot_[123]|overview|traffic_curve|retention_curve|engagement_extra|other)';
const WHOLE_PATH_PREFIX = `${UUID}/[^/]+/${ROLES}/`;
const PATH_PREFIX = `${UUID}/[^/\\s"'<>?&#]+/${ROLES}/`;
const STANDARD_KEY = new RegExp(`^${UUID}/[^/]+/${ROLES}/(\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z)(?:-|\\.)`);
class CleanupError extends Error {}

const REQUIRED_TABLES = ['video_metrics_snapshots', 'fulfillment_appeals'];
// 同时命中原始路径、旧 URL 与 encodeURIComponent 编码路径。
const DB_REFERENCE_PATTERN = `submission-screenshots|(/|%2f)${ROLES}(/|%2f)`;

export function parseArgs(argv = process.argv.slice(2)) {
  const options = {
    apply: false, allowNonShanghai: false, minAgeDays: 14, minDbRefs: 1000,
    maxDelete: 1000, concurrency: 6,
    outputDir: path.join(os.homedir(), '.local/share/dydata/cos-orphan-cleanup'),
    help: false,
  };
  const names = {
    '--min-age-days': 'minAgeDays', '--min-db-refs': 'minDbRefs',
    '--max-delete': 'maxDelete', '--concurrency': 'concurrency', '--output-dir': 'outputDir',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--allow-non-shanghai') options.allowNonShanghai = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else {
      const name = arg.split('=')[0];
      const field = names[name];
      if (!field) throw new CleanupError('未知参数，请使用 --help');
      const raw = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      if (!raw || raw.startsWith('--')) throw new CleanupError(`${name} 缺少值`);
      if (field === 'outputDir') {
        if (!raw.trim()) throw new CleanupError('--output-dir 不能为空');
        options.outputDir = raw;
      } else {
        const value = Number(raw);
        if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 ||
            (field === 'concurrency' && value > 16)) {
          throw new CleanupError(`${name} 必须是${field === 'concurrency' ? ' 1..16 的' : ''}正整数`);
        }
        options[field] = value;
      }
    }
  }
  return options;
}

/** 与读图接口一样转换文件名时间，额外 round-trip 拒绝 2 月 30 日等日期归一化。 */
export function parseStandardScreenshotKey(key) {
  if (typeof key !== 'string' || key.startsWith('_supabase-legacy/')) return null;
  const match = key.match(STANDARD_KEY);
  if (!match) return null;
  const iso = match[1].replace(/T(\d{2})-(\d{2})-(\d{2})-/, 'T$1:$2:$3.');
  const uploadedAtMs = Date.parse(iso);
  if (!Number.isFinite(uploadedAtMs) || new Date(uploadedAtMs).toISOString() !== iso) return null;
  return { key, uploadedAt: iso, uploadedAtMs };
}

/** 只保留路径，绝不把包含 token 的整行/URL 带进清单。接受嵌套 JSON 和字符串。 */
export function extractReferencedPaths(value) {
  const refs = new Set();
  const decode = (text) => {
    try { return decodeURIComponent(text); } catch { return text; }
  };
  const collect = (text) => {
    const normalized = text.replaceAll('\\/', '/');
    // 整条路径优先处理，避免文件名中的空格被自由文本分隔规则截成另一条引用。
    if (new RegExp(`^${WHOLE_PATH_PREFIX}[^/?#]+$`).test(normalized)) {
      refs.add(decode(normalized));
      return true;
    }
    let found = false;
    for (const match of normalized.matchAll(new RegExp(`${PATH_PREFIX}[^\\s"'<>?&#\\\\,\\]}]+`, 'g'))) {
      refs.add(decode(match[0]));
      found = true;
    }
    return found;
  };
  const visit = (item) => {
    if (typeof item === 'string') {
      for (const match of item.matchAll(/[?&]path=([^&#\s"'<>]+)/g)) {
        collect(decode(match[1].replaceAll('+', ' ')));
      }
      const withoutPathQuery = item.replace(/[?&]path=[^&#\s"'<>]+/g, '');
      if (!collect(withoutPathQuery)) collect(decode(withoutPathQuery));
      // JSON 字符串列可能再次封装数组/对象，递归处理转义及 URL。
      let parsed;
      try { parsed = JSON.parse(item); }
      catch { return; /* 普通字符串不是 JSON，已按路径/URL 提取。 */ }
      if (parsed !== item) visit(parsed);
    } else if (Array.isArray(item)) item.forEach(visit);
    else if (item && typeof item === 'object') {
      for (const [key, entry] of Object.entries(item)) { visit(key); visit(entry); }
    }
  };
  visit(value);
  return refs;
}

export function classifyCosObjects(objects, referencedPaths, { now = Date.now(), minAgeDays = 14 } = {}) {
  const candidates = [];
  const protectedObjects = [];
  const skipped = [];
  for (const object of objects) {
    const key = object.key;
    const parsed = parseStandardScreenshotKey(key);
    let reason;
    if (key.startsWith('_supabase-legacy/')) reason = 'legacy';
    else if (!parsed) reason = 'non-standard-or-invalid-timestamp';
    else if (parsed.uploadedAtMs > Number(now)) reason = 'future-timestamp';
    else if (Number(now) - parsed.uploadedAtMs < minAgeDays * DAY_MS) reason = 'too-young';
    if (reason) skipped.push({ ...object, reason });
    else if (referencedPaths.has(key)) protectedObjects.push(object);
    else candidates.push({ ...object, uploadedAt: parsed.uploadedAt });
  }
  return { candidates, protectedObjects, skipped };
}

function assertDbSafety(context) {
  if (context?.transactionReadOnly !== 'on') throw new CleanupError('护栏 A：只读事务未确认');
  if (!Array.isArray(context.tables) || REQUIRED_TABLES.some((name) =>
    !context.tables.some((table) => table.name === name && table.rowSecurityActive === false)) ||
    context.tables.some((table) => table.rowSecurityActive !== false)) {
    throw new CleanupError('护栏 B：必需表缺失或全库扫描受到行权限限制');
  }
}

/** 所有 SQL 都通过既有 BEGIN READ ONLY 执行器；只读与 RLS 检查失败立即停止。 */
export async function fetchDbContext(options = {}) {
  try { return await scanDbContext(options); }
  catch (error) {
    if (error instanceof CleanupError) throw error;
    throw new CleanupError('数据库只读扫描失败，未进行删除');
  }
}

async function scanDbContext({ executeReadOnly } = {}) {
  if (!executeReadOnly) ({ executeReadOnly } = await createCloudBaseReadOnlyExecutor({ repoRoot: REPO_ROOT }));
  const query = async (sql) => {
    try { return await executeReadOnly(sql); }
    catch { throw new CleanupError('数据库只读查询失败，未进行删除'); }
  };
  const transactionReadOnly = parsePgRows(await query('SHOW transaction_read_only;'))[0]?.[0];
  if (transactionReadOnly !== 'on') throw new CleanupError('护栏 A：只读事务未确认');
  const inventory = parseSingleJsonResult(await query(`SELECT jsonb_build_object(
    'tables', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'name', table_name, 'rowSecurityActive', row_security_active(format('%I.%I', table_schema, table_name)::regclass)
    ) ORDER BY table_name), '[]'::jsonb) FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'),
    'catalogCount', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p'))
  );`));
  const context = { transactionReadOnly, tables: inventory.tables, referencedPaths: new Set(), matchedTables: [] };
  assertDbSafety(context);
  if (inventory.catalogCount !== context.tables.length) throw new CleanupError('护栏 B：public 表清单不完整');

  for (const table of context.tables) {
    const target = qualifiedName('public', table.name);
    const where = `replace(to_jsonb(t)::text, chr(92), '') ~* ${quoteLiteral(DB_REFERENCE_PATTERN)}`;
    const count = parseSingleJsonResult(await query(`SELECT count(*)::integer FROM ${target} t WHERE ${where};`));
    if (!Number.isSafeInteger(count) || count < 0) throw new CleanupError('数据库扫描条数无效');
    if (!count) continue;
    context.matchedTables.push({ name: table.name, rows: count });
    // 单字段 JSON 聚合避免 executePGSql 的返回行数上限静默截断。
    for (let offset = 0; offset < count; offset += 100) {
      const page = parseSingleJsonResult(await query(`SELECT coalesce(jsonb_agg(p.row_data), '[]'::jsonb) FROM (
        SELECT to_jsonb(t) AS row_data FROM ${target} t WHERE ${where}
        ORDER BY t.tableoid, t.ctid LIMIT 100 OFFSET ${offset}
      ) p;`));
      if (!Array.isArray(page) || page.length !== Math.min(100, count - offset)) {
        throw new CleanupError('数据库扫描不完整，未进行删除');
      }
      for (const ref of extractReferencedPaths(page)) context.referencedPaths.add(ref);
    }
    const afterCount = parseSingleJsonResult(await query(`SELECT count(*)::integer FROM ${target} t WHERE ${where};`));
    if (afterCount !== count) throw new CleanupError('数据库扫描期间条数变化，请重试');
  }
  return context;
}

export async function loadCosConfig({ env = process.env, repoRoot = REPO_ROOT } = {}) {
  const names = ['COS_SECRET_ID', 'COS_SECRET_KEY', 'COS_BUCKET', 'COS_REGION'];
  let local = {};
  if (names.some((name) => !env[name])) {
    try { local = parseEnv(await fs.readFile(path.join(repoRoot, '.env.local'), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw new CleanupError('无法补读 COS 配置');
    }
  }
  const values = names.map((name) => env[name] || local[name]);
  if (values.some((value) => !value)) throw new CleanupError('缺少 COS_SECRET_ID / COS_SECRET_KEY / COS_BUCKET / COS_REGION 配置');
  return { secretId: values[0], secretKey: values[1], bucket: values[2], region: values[3] };
}

function assertTarget(config, options) {
  if (!/^[a-z0-9-]+-\d+$/.test(config.bucket ?? '') || !/^[a-z]+-[a-z]+(?:-\d+)?$/.test(config.region ?? '')) {
    throw new CleanupError('COS 桶或地域格式无效');
  }
  if (!options.allowNonShanghai && (config.bucket !== SHANGHAI_BUCKET || config.region !== SHANGHAI_REGION)) {
    throw new CleanupError('默认只允许指定的上海截图桶，其他桶需显式 --allow-non-shanghai');
  }
}

/** 仅 GET 列举与 DELETE 单对象；不返回响应正文、请求头或原始网络异常。 */
export function createCosClient(config, { apply = false, fetchImpl = fetch } = {}) {
  const host = `${config.bucket}.cos.${config.region}.myqcloud.com`;
  const request = async (method, key = '', query = {}) => {
    if (method === 'DELETE' && !apply) throw new CleanupError('dry-run 禁止 COS DELETE');
    const pathname = cosPathname(key);
    try {
      const authorization = buildCosAuthorization(config, { method, pathname, query, headers: { host } });
      const search = Object.entries(query).map(([k, v]) => `${encodeCosComponent(k)}=${encodeCosComponent(v)}`).join('&');
      const response = await fetchImpl(`https://${host}${pathname}${search ? `?${search}` : ''}`, {
        method, headers: { host, Authorization: authorization }, signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new CleanupError();
      }
      if (method === 'DELETE') { await response.body?.cancel(); return; }
      return await response.text();
    } catch { throw new CleanupError(`COS ${method} 请求失败`); }
  };
  return {
    async listObjects() {
      const objects = [];
      const seenTokens = new Set();
      let token;
      do {
        const xml = await request('GET', '', {
          'list-type': '2', 'max-keys': '1000', ...(token ? { 'continuation-token': token } : {}),
        });
        if (!/<ListBucketResult(?:\s|>)/.test(xml) || !/<IsTruncated>(true|false)<\/IsTruncated>/.test(xml)) {
          throw new CleanupError('COS 列举响应不完整');
        }
        const page = parseListObjectsV2Xml(xml);
        if ((xml.match(/<Contents>/g) ?? []).length !== page.objects.length) throw new CleanupError('COS 对象清单解析不完整');
        objects.push(...page.objects);
        if (!page.isTruncated) break;
        token = page.nextContinuationToken;
        if (!token || seenTokens.has(token)) throw new CleanupError('COS 分页游标缺失或重复');
        seenTokens.add(token);
      } while (true);
      return objects;
    },
    deleteObject: (key) => request('DELETE', key),
  };
}

/** 依赖注入只替换外部边界，分类、五道护栏与真实文件落盘在测试中照常执行。 */
export async function runCleanup(options = parseArgs([]), dependencies = {}) {
  options = { ...parseArgs([]), ...options };
  // 即使由程序调用也不能绕过数字范围校验或通过 truthy 字符串开启删除。
  parseArgs(['--min-age-days', String(options.minAgeDays), '--min-db-refs', String(options.minDbRefs),
    '--max-delete', String(options.maxDelete), '--concurrency', String(options.concurrency),
    '--output-dir', options.outputDir]);
  if (typeof options.apply !== 'boolean' || typeof options.allowNonShanghai !== 'boolean') {
    throw new CleanupError('删除及跨地域开关必须为布尔值');
  }
  const config = dependencies.config ?? await loadCosConfig();
  assertTarget(config, options);
  const instant = Number((dependencies.now ?? Date.now)());
  if (!Number.isFinite(instant)) throw new CleanupError('当前时间无效');
  const client = createCosClient(config, options);
  let context;
  try { context = await (dependencies.fetchDbContext ?? fetchDbContext)(); }
  catch (error) {
    if (error instanceof CleanupError) throw error;
    throw new CleanupError('数据库上下文读取失败，未进行删除');
  }
  assertDbSafety(context);
  if (!(context.referencedPaths instanceof Set)) throw new CleanupError('数据库引用集合无效');
  if (context.referencedPaths.size < options.minDbRefs) throw new CleanupError('护栏 C：全库唯一截图引用低于 --min-db-refs');
  let objects;
  try { objects = await (dependencies.listObjects ?? client.listObjects)(); }
  catch (error) {
    if (error instanceof CleanupError) throw error;
    throw new CleanupError('COS 列举失败，未进行删除');
  }
  if (new Set(objects.map((object) => object.key)).size !== objects.length) throw new CleanupError('COS 清单含重复 key');
  const plan = classifyCosObjects(objects, context.referencedPaths, { now: instant, minAgeDays: options.minAgeDays });
  if (options.apply && plan.candidates.length > options.maxDelete) throw new CleanupError('护栏 D：待删对象超过 --max-delete');
  const summary = {
    mode: options.apply ? 'apply' : 'dry-run', objects: objects.length,
    dbRefs: context.referencedPaths.size, candidates: plan.candidates.length,
    protected: plan.protectedObjects.length, skipped: plan.skipped.length,
    candidateBytes: plan.candidates.reduce((sum, object) => sum + (object.size ?? 0), 0),
    deleted: 0, failed: 0,
  };
  const manifest = {
    version: 1, createdAt: new Date(instant).toISOString(), bucket: config.bucket, region: config.region,
    minAgeDays: options.minAgeDays, minDbRefs: options.minDbRefs, maxDelete: options.maxDelete,
    transactionReadOnly: context.transactionReadOnly, tables: context.tables,
    matchedTables: context.matchedTables ?? [], summary: { ...summary }, ...plan,
  };
  let manifestPath;
  try {
    const dir = path.resolve(options.outputDir.replace(/^~(?=\/)/, os.homedir()));
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(dir)).isDirectory()) throw new CleanupError();
    await fs.chmod(dir, 0o700);
    manifestPath = path.join(dir, `manifest-${new Date(instant).toISOString().replaceAll(':', '-')}-${randomUUID()}.json`);
    const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
    await fs.writeFile(manifestPath, serialized, { mode: 0o600, flag: 'wx' });
    const content = await (dependencies.readManifest ?? ((file) => fs.readFile(file, 'utf8')))(manifestPath);
    const verified = JSON.parse(content);
    if (content !== serialized || verified.candidates.length !== plan.candidates.length ||
        verified.candidates.length + verified.protectedObjects.length + verified.skipped.length !== objects.length) {
      throw new CleanupError();
    }
  } catch { throw new CleanupError('护栏 E：清单落盘或回读校验失败，未进行删除'); }
  const results = [];
  if (options.apply) {
    let cursor = 0;
    const worker = async () => {
      while (cursor < plan.candidates.length) {
        const object = plan.candidates[cursor++];
        try {
          await (dependencies.deleteObject ?? client.deleteObject)(object.key);
          summary.deleted++;
          results.push({ key: object.key, status: 'deleted' });
        } catch {
          summary.failed++;
          results.push({ key: object.key, status: 'failed', error: 'COS DELETE failed' });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(options.concurrency, plan.candidates.length) }, worker));
    // 保留删除前清单，结果单独写；即使进程被中断也可按原清单对账。
    try {
      await fs.writeFile(manifestPath.replace(/\.json$/, '.results.json'), `${JSON.stringify({ summary, results }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    } catch { throw new CleanupError(`删除结果落盘失败：已删 ${summary.deleted}，失败 ${summary.failed}，请按原清单对账`); }
  }
  return { summary, manifestPath, results };
}

const HELP = `上海 COS 超过 14 天无主截图清理（默认只读）
用法：node scripts/cloudbase/cleanup-orphan-screenshots.mjs [--apply] [选项]
  --min-age-days N       文件名图龄下限，默认 14
  --min-db-refs N        全库唯一引用底线，默认 1000
  --max-delete N         单次删除上限，默认 1000
  --concurrency N        删除并发 1..16，默认 6
  --output-dir DIR       默认 ~/.local/share/dydata/cos-orphan-cleanup（700/600）
  --allow-non-shanghai   显式允许其他桶
COS 配置缺项从仓库 .env.local 补读；PG 使用现有只读执行器及本机 CloudBase 凭据。
仅 --apply 且五道护栏通过才删除；部分删除失败返回非零退出码。`;

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  (async () => {
    const options = parseArgs();
    if (options.help) { console.log(HELP); return; }
    const result = await runCleanup(options);
    console.log(JSON.stringify({ ...result.summary, manifestPath: result.manifestPath }, null, 2));
    if (result.summary.failed) process.exitCode = 1;
  })().catch((error) => {
    console.error(`[cleanup-orphan-screenshots] ${error instanceof CleanupError ? error.message : '运行失败，原始错误已隐藏以保护凭据'}`);
    process.exitCode = 1;
  });
}
