import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  parseArgs, parseStandardScreenshotKey, extractReferencedPaths, classifyCosObjects,
  runCleanup, fetchDbContext, createCosClient, loadCosConfig, SHANGHAI_BUCKET, SHANGHAI_REGION,
} from './cleanup-orphan-screenshots.mjs';

const OWNER = '12345678-abcd-abcd-abcd-123456789abc';
const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const OLD = `${OWNER}/account/screenshot_1/2026-11-01T00-00-00-000Z-old.png`;
const REF = `${OWNER}/account/overview/2026-11-01T00-00-00-000Z-ref.png`;
const OTHER = `${OWNER}/account/other/2026-11-01T00-00-00-000Z-other.png`;
const config = { bucket: SHANGHAI_BUCKET, region: SHANGHAI_REGION, secretId: 'fake-id', secretKey: 'fake-key' };
const tables = [
  { name: 'video_metrics_snapshots', rowSecurityActive: false },
  { name: 'fulfillment_appeals', rowSecurityActive: false },
];
const dbContext = () => ({ transactionReadOnly: 'on', tables, referencedPaths: new Set([REF]) });

async function fixture(t) {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cos-orphan-test-'));
  t.after(() => fs.rm(outputDir, { force: true, recursive: true }));
  const deleted = [];
  const options = { ...parseArgs([]), minDbRefs: 1, outputDir };
  const dependencies = {
    config, now: () => NOW, fetchDbContext: async () => dbContext(),
    listObjects: async () => [{ key: OLD, size: 20 }, { key: REF, size: 30 }],
    deleteObject: async (key) => { deleted.push(key); },
  };
  return { outputDir, deleted, options, dependencies };
}

test('参数默认只读、14 天、1000 引用、1000 删除与并发 6', () => {
  const args = parseArgs([]);
  assert.equal(args.apply, false);
  assert.equal(args.allowNonShanghai, false);
  assert.equal(args.minAgeDays, 14);
  assert.equal(args.minDbRefs, 1000);
  assert.equal(args.maxDelete, 1000);
  assert.equal(args.concurrency, 6);
  assert.equal(args.outputDir, path.join(os.homedir(), '.local/share/dydata/cos-orphan-cleanup'));
});

test('接受等号及空格参数，只有显式 --apply 开启删除', () => {
  const args = parseArgs(['--apply', '--min-age-days=20', '--min-db-refs', '2000', '--max-delete=3',
    '--concurrency', '16', '--output-dir=/tmp/check', '--allow-non-shanghai', '--help']);
  assert.deepEqual(args, {
    apply: true, minAgeDays: 20, minDbRefs: 2000, maxDelete: 3, concurrency: 16,
    outputDir: '/tmp/check', allowNonShanghai: true, help: true,
  });
  assert.equal(parseArgs(['--concurrency=1']).concurrency, 1);
});

test('拒绝零、负数、小数、无穷、非数字、缺值、未知选项与越界并发', () => {
  for (const option of ['--min-age-days', '--min-db-refs', '--max-delete', '--concurrency']) {
    for (const value of ['0', '-1', '1.5', 'NaN', 'Infinity', 'abc', '9007199254740992', '1e2', '']) {
      assert.throws(() => parseArgs([`${option}=${value}`]));
    }
    assert.throws(() => parseArgs([option]));
    assert.throws(() => parseArgs([option, '--apply']));
  }
  for (const args of [['--concurrency=17'], ['--apply=false'], ['--output-dir='], ['--output-dir= '], ['--unknown']]) {
    assert.throws(() => parseArgs(args));
  }
});

test('严格解析全部标准截图角色与两种时间戳分隔，拒绝非法日期、层级与前缀', () => {
  for (const role of ['screenshot_1', 'screenshot_2', 'screenshot_3', 'overview', 'traffic_curve', 'retention_curve', 'engagement_extra', 'other']) {
    const parsed = parseStandardScreenshotKey(`${OWNER}/account/${role}/2026-11-01T00-00-00-000Z.png`);
    assert.equal(parsed.uploadedAt, '2026-11-01T00:00:00.000Z');
  }
  assert.equal(parseStandardScreenshotKey(OLD).uploadedAtMs, 1793491200000);
  for (const key of [
    `_supabase-legacy/${OLD}`, `prefix/${OLD}`, OLD.replace(OWNER, 'user-1'),
    OLD.replace('screenshot_1', 'screenshot_4'), OLD.replace('account/', 'account/nested/'),
    OLD.replace('2026-11-01', '2026-02-30'), OLD.replace('2026-11-01', '2026-13-01'),
    OLD.replace('T00-', 'T24-'), OLD.replace('-000Z-', '-000Z'),
    OLD.replace('2026-11-01T00-00-00-000Z', 'invalid'),
  ]) assert.equal(parseStandardScreenshotKey(key), null, key);
});

test('14 天阈值含恰好 14 天，少 1 毫秒跳过，LastModified 不影响图龄', () => {
  const boundary = `${OWNER}/account/screenshot_2/2026-11-17T00-00-00-000Z.png`;
  const young = `${OWNER}/account/screenshot_2/2026-11-17T00-00-00-001Z.png`;
  const older = `${OWNER}/account/screenshot_2/2026-11-16T23-59-59-999Z.png`;
  const result = classifyCosObjects([
    { key: boundary, lastModified: '2026-11-22T00:00:00Z' },
    { key: young, lastModified: '2020-01-01T00:00:00Z' }, { key: older },
  ], new Set(), { now: NOW });
  assert.deepEqual(result.candidates.map((item) => item.key), [boundary, older]);
  assert.equal(result.skipped[0].key, young);
  assert.equal(result.skipped[0].reason, 'too-young');
  assert.equal(classifyCosObjects([{ key: boundary }], new Set(), { now: NOW, minAgeDays: 15 }).candidates.length, 0);
});

test('legacy、非标准/非法时间、未来时间和新图一律跳过', () => {
  const objects = [
    { key: `_supabase-legacy/${OLD}` }, { key: 'unrelated/file.png' },
    { key: OLD.replace('2026-11-01', '2026-02-30') },
    { key: OLD.replace('2026-11-01', '2027-01-01') },
    { key: OLD.replace('2026-11-01', '2026-12-01') },
  ];
  const result = classifyCosObjects(objects, new Set(), { now: NOW });
  assert.equal(result.candidates.length, 0);
  assert.deepEqual(result.skipped.map((item) => item.reason), [
    'legacy', 'non-standard-or-invalid-timestamp', 'non-standard-or-invalid-timestamp', 'future-timestamp', 'too-young',
  ]);
});

test('从嵌套 JSON、原始路径、完整 URL、编码及 path 查询中合并唯一引用', () => {
  const references = extractReferencedPaths({
    direct: OLD,
    encoded: encodeURIComponent(REF),
    nested: [{ screenshot: `/api/submission-screenshots/file?videoId=v&path=${encodeURIComponent(OTHER)}&token=SECRET` }],
    oldUrl: `https://example.invalid/submission-screenshots/${OLD}?token=SECRET`,
    jsonString: JSON.stringify({ screenshots: [REF, OTHER.replaceAll('/', '\\/')] }),
    malformed: '%ZZ',
    ignored: null,
  });
  assert.deepEqual([...references].sort(), [OLD, REF, OTHER].sort());
  assert.ok(![...references].some((ref) => ref.includes('SECRET')));
  assert.equal(classifyCosObjects([{ key: OLD }, { key: REF }, { key: OTHER }], references, { now: NOW }).candidates.length, 0);
});

test('URL 编码空格、+ 和中文文件名均保护原始 COS key', () => {
  const key = OLD.replace('old.png', '测试 a+b.png');
  assert.ok(extractReferencedPaths(key).has(key));
  assert.ok(extractReferencedPaths(`?path=${encodeURIComponent(key)}`).has(key));
  assert.ok(extractReferencedPaths(`?path=${encodeURIComponent(key).replaceAll('%20', '+')}`).has(key));
  const encodedUrl = `https://example.invalid/submission-screenshots/${key.replace('测试 a+b', '%E6%B5%8B%E8%AF%95%20a%2Bb')}`;
  assert.deepEqual([...extractReferencedPaths(encodedUrl)], [key]);
});

test('标准范围内含空格的账号目录、JSON 对象键中的路径也受保护', () => {
  const key = OLD.replace('account', '账号 account');
  assert.ok(extractReferencedPaths({ [key]: 'analysis' }).has(key));
  assert.ok(extractReferencedPaths(`?path=${encodeURIComponent(key)}`).has(key));
  assert.equal(classifyCosObjects([{ key }], extractReferencedPaths({ [key]: null }), { now: NOW }).candidates.length, 0);
});

test('dry-run 零删除且完整落盘回读，目录 700、文件 600', async (t) => {
  const f = await fixture(t);
  await fs.chmod(f.outputDir, 0o755);
  const { summary, manifestPath, results } = await runCleanup(f.options, f.dependencies);
  assert.deepEqual(f.deleted, []);
  assert.deepEqual(results, []);
  assert.deepEqual(summary, {
    mode: 'dry-run', objects: 2, dbRefs: 1, candidates: 1, protected: 1, skipped: 0,
    candidateBytes: 20, deleted: 0, failed: 0,
  });
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  assert.equal(manifest.candidates[0].key, OLD);
  assert.equal(manifest.protectedObjects[0].key, REF);
  assert.equal((await fs.stat(f.outputDir)).mode & 0o777, 0o700);
  assert.equal((await fs.stat(manifestPath)).mode & 0o777, 0o600);
  assert.deepEqual(await fs.readdir(f.outputDir), [path.basename(manifestPath)]);
});

for (const [name, change] of [
  ['A（只读未启用）', (f) => { f.dependencies.fetchDbContext = async () => ({ ...dbContext(), transactionReadOnly: 'off' }); }],
  ['A（无只读证明）', (f) => { f.dependencies.fetchDbContext = async () => ({ ...dbContext(), transactionReadOnly: undefined }); }],
  ['B（快照表 RLS）', (f) => { f.dependencies.fetchDbContext = async () => ({ ...dbContext(), tables: [{ ...tables[0], rowSecurityActive: true }, tables[1]] }); }],
  ['B（申诉表 RLS）', (f) => { f.dependencies.fetchDbContext = async () => ({ ...dbContext(), tables: [tables[0], { ...tables[1], rowSecurityActive: true }] }); }],
  ['B（必需表缺失）', (f) => { f.dependencies.fetchDbContext = async () => ({ ...dbContext(), tables: [] }); }],
  ['B（其他表 RLS）', (f) => { f.dependencies.fetchDbContext = async () => ({ ...dbContext(), tables: [...tables, { name: 'history', rowSecurityActive: true }] }); }],
  ['C（引用不足）', (f) => { f.options.minDbRefs = 2; }],
  ['D（超过删除上限）', (f) => { f.options.maxDelete = 1; f.dependencies.listObjects = async () => [{ key: OLD }, { key: OTHER }]; }],
  ['E（目录写入失败）', async (f) => { const file = path.join(f.outputDir, 'file'); await fs.writeFile(file, 'x'); f.options.outputDir = file; }],
  ['E（回读非法 JSON）', (f) => { f.dependencies.readManifest = async () => '{bad'; }],
  ['E（回读清单条数不符）', (f) => { f.dependencies.readManifest = async (file) => { const manifest = JSON.parse(await fs.readFile(file, 'utf8')); manifest.candidates = []; return JSON.stringify(manifest); }; }],
  ['E（回读条数相同但路径变化）', (f) => { f.dependencies.readManifest = async (file) => (await fs.readFile(file, 'utf8')).replace('old.png', 'bad.png'); }],
]) {
  test(`--apply 护栏 ${name} 中止且零删除`, async (t) => {
    const f = await fixture(t);
    f.options.apply = true;
    await change(f);
    await assert.rejects(runCleanup(f.options, f.dependencies), new RegExp(`护栏 ${name[0]}`));
    assert.deepEqual(f.deleted, []);
  });
}

test('查库或 COS 列举失败立即停止且零删除', async (t) => {
  const f = await fixture(t);
  f.options.apply = true;
  f.dependencies.fetchDbContext = async () => { throw new Error('query unavailable'); };
  await assert.rejects(runCleanup(f.options, f.dependencies));
  f.dependencies.fetchDbContext = async () => dbContext();
  f.dependencies.listObjects = async () => { throw new Error('list unavailable'); };
  await assert.rejects(runCleanup(f.options, f.dependencies));
  assert.deepEqual(f.deleted, []);
});

test('默认拒绝非上海桶或错误地域，显式放行后才可盘点', async (t) => {
  const f = await fixture(t);
  f.options.apply = true;
  for (const changed of [{ bucket: 'other-123456' }, { region: 'ap-singapore' }]) {
    f.dependencies.config = { ...config, ...changed };
    await assert.rejects(runCleanup(f.options, f.dependencies), /上海/);
  }
  assert.deepEqual(f.deleted, []);
  f.options.apply = false;
  f.options.allowNonShanghai = true;
  assert.equal((await runCleanup(f.options, f.dependencies)).summary.mode, 'dry-run');
  assert.deepEqual(f.deleted, []);
});

test('--apply 恰好达到删除上限可执行，首次删除前清单已存在且校验过', async (t) => {
  const f = await fixture(t);
  f.options = { ...f.options, apply: true, maxDelete: 1 };
  let verified = false;
  f.dependencies.readManifest = async (file) => { verified = true; return fs.readFile(file, 'utf8'); };
  f.dependencies.deleteObject = async (key) => {
    assert.equal(verified, true);
    const [name] = await fs.readdir(f.outputDir);
    const manifest = JSON.parse(await fs.readFile(path.join(f.outputDir, name), 'utf8'));
    assert.equal(manifest.candidates[0].key, key);
    f.deleted.push(key);
  };
  const { summary, manifestPath } = await runCleanup(f.options, f.dependencies);
  assert.deepEqual(f.deleted, [OLD]);
  assert.equal(summary.deleted, 1);
  assert.equal(summary.failed, 0);
  const resultPath = manifestPath.replace(/\.json$/, '.results.json');
  assert.equal((await fs.stat(resultPath)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(await fs.readFile(resultPath, 'utf8')).results, [{ key: OLD, status: 'deleted' }]);
});

test('--apply 部分删除失败继续处理其余候选，统计准确且错误不泄露凭据', async (t) => {
  const f = await fixture(t);
  f.options.apply = true;
  f.dependencies.listObjects = async () => [{ key: OLD }, { key: OTHER }, { key: REF }];
  f.dependencies.deleteObject = async (key) => {
    f.deleted.push(key);
    if (key === OLD) throw new Error('Authorization: SECRET-CREDENTIAL');
  };
  const result = await runCleanup(f.options, f.dependencies);
  assert.deepEqual(f.deleted.sort(), [OLD, OTHER].sort());
  assert.equal(result.summary.deleted, 1);
  assert.equal(result.summary.failed, 1);
  assert.ok(!JSON.stringify(result).includes('SECRET-CREDENTIAL'));
  const persisted = await fs.readFile(result.manifestPath.replace(/\.json$/, '.results.json'), 'utf8');
  assert.ok(!persisted.includes('SECRET-CREDENTIAL'));
  assert.equal(JSON.parse(persisted).summary.failed, 1);
});

test('删除并发受配置限制，候选各处理一次', async (t) => {
  const f = await fixture(t);
  f.options = { ...f.options, apply: true, concurrency: 2 };
  const keys = Array.from({ length: 7 }, (_, index) => OLD.replace('old.png', `${index}.png`));
  f.dependencies.listObjects = async () => keys.map((key) => ({ key }));
  let active = 0;
  let peak = 0;
  f.dependencies.deleteObject = async (key) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setImmediate(resolve));
    f.deleted.push(key);
    active--;
  };
  assert.equal((await runCleanup(f.options, f.dependencies)).summary.deleted, 7);
  assert.equal(peak, 2);
  assert.deepEqual(f.deleted.sort(), keys.sort());
});

test('无候选时正常输出零删除结果', async (t) => {
  const f = await fixture(t);
  f.options.apply = true;
  f.dependencies.listObjects = async () => [{ key: REF }];
  const result = await runCleanup(f.options, f.dependencies);
  assert.equal(result.summary.candidates, 0);
  assert.deepEqual(f.deleted, []);
});

test('程序调用同样拒绝非法并发、非法图龄与隐式 apply，且零删除', async (t) => {
  const f = await fixture(t);
  for (const overrides of [{ concurrency: 0 }, { concurrency: 17 }, { minAgeDays: -1 }, { apply: 'true' }]) {
    await assert.rejects(runCleanup({ ...f.options, ...overrides }, f.dependencies));
  }
  assert.deepEqual(f.deleted, []);
});

test('默认引用底线 1000 不能被重复引用满足，dry-run 也拒绝异常基线', async (t) => {
  const f = await fixture(t);
  delete f.options.minDbRefs;
  f.dependencies.fetchDbContext = async () => ({ ...dbContext(), referencedPaths: extractReferencedPaths(Array(1001).fill(REF)) });
  await assert.rejects(runCleanup(f.options, f.dependencies), /护栏 C/);
  assert.deepEqual(f.deleted, []);
});

test('dry-run 超过删除上限仍可输出完整待删清单，重复 COS key 则中止', async (t) => {
  const f = await fixture(t);
  f.options.maxDelete = 1;
  f.dependencies.listObjects = async () => [{ key: OLD }, { key: OTHER }];
  assert.equal((await runCleanup(f.options, f.dependencies)).summary.candidates, 2);
  f.dependencies.listObjects = async () => [{ key: OLD }, { key: OLD }];
  await assert.rejects(runCleanup(f.options, f.dependencies), /重复/);
  assert.deepEqual(f.deleted, []);
});

test('COS 配置缺项从 .env.local 补读，已有环境变量优先且不改进程环境', async (t) => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.outputDir, '.env.local'), 'COS_SECRET_ID="local-id"\nCOS_SECRET_KEY=local-key\nCOS_BUCKET=local-123\nCOS_REGION=ap-shanghai\n');
  const env = { COS_SECRET_ID: 'env-id' };
  assert.deepEqual(await loadCosConfig({ env, repoRoot: f.outputDir }), {
    secretId: 'env-id', secretKey: 'local-key', bucket: 'local-123', region: 'ap-shanghai',
  });
  assert.deepEqual(env, { COS_SECRET_ID: 'env-id' });
  assert.deepEqual(await loadCosConfig({ env: {
    COS_SECRET_ID: 'id', COS_SECRET_KEY: 'key', COS_BUCKET: 'bucket-123', COS_REGION: 'ap-shanghai',
  }, repoRoot: '/nonexistent' }), { secretId: 'id', secretKey: 'key', bucket: 'bucket-123', region: 'ap-shanghai' });
  await assert.rejects(loadCosConfig({ env: {}, repoRoot: path.join(f.outputDir, 'missing') }), /缺少 COS/);
});

const listXml = (key, more = false, token = '') => `<ListBucketResult><Contents><Key>${key}</Key><Size>1</Size></Contents><IsTruncated>${more}</IsTruncated>${token ? `<NextContinuationToken>${token}</NextContinuationToken>` : ''}</ListBucketResult>`;

test('COS ListObjectsV2 遍历全部页面，签名使用目标桶且 dry-run 在请求前拦截 DELETE', async () => {
  const calls = [];
  const client = createCosClient(config, { fetchImpl: async (url, init) => {
    calls.push({ url, init });
    return new Response(calls.length === 1 ? listXml(OLD, true, 'next&amp;token') : listXml(REF));
  } });
  assert.deepEqual((await client.listObjects()).map((item) => item.key), [OLD, REF]);
  assert.match(calls[0].url, /list-type=2/);
  assert.equal(new URL(calls[1].url).searchParams.get('continuation-token'), 'next&token');
  assert.match(calls[0].init.headers.Authorization, /^q-sign-algorithm=sha1/);
  await assert.rejects(client.deleteObject(OLD), /dry-run/);
  assert.equal(calls.length, 2);
});

test('COS 分页缺失/重复游标、残缺 XML 与漏解析对象全部报错', async () => {
  for (const xml of [listXml(OLD, true), 'broken', listXml(OLD).replace('<Size>1</Size>', ''), listXml(OLD, true, 'repeated')]) {
    const client = createCosClient(config, { fetchImpl: async () => new Response(xml) });
    await assert.rejects(client.listObjects(), /COS/);
  }
});

test('COS apply 发送单对象 DELETE，网络异常及响应正文不会泄露凭据', async () => {
  const calls = [];
  const client = createCosClient(config, { apply: true, fetchImpl: async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  } });
  await client.deleteObject(OLD);
  assert.equal(calls[0].init.method, 'DELETE');
  assert.equal(new URL(calls[0].url).pathname, `/${OLD}`);
  for (const fetchImpl of [
    async () => { throw new Error('Authorization: secret'); },
    async () => new Response('Authorization: secret', { status: 403 }),
  ]) {
    await assert.rejects(createCosClient(config, { apply: true, fetchImpl }).deleteObject(OLD), (error) => {
      assert.equal(error.message, 'COS DELETE 请求失败');
      return true;
    });
  }
});

test('真实本地 PostgreSQL 动态发现新增表、跨页扫描全部引用，保护历史/AI 数据', async (t) => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`CREATE TABLE video_metrics_snapshots (body jsonb);
    CREATE TABLE fulfillment_appeals (body jsonb);
    CREATE TABLE video_screenshot_replacement_history (body jsonb);
    CREATE TABLE ai_input_bundle (body jsonb);
    CREATE TABLE "new-table" (body jsonb);
    CREATE TABLE unrelated (body jsonb);`);
  await db.query('INSERT INTO video_metrics_snapshots VALUES ($1)', [JSON.stringify({ screenshot: OLD })]);
  await db.query('INSERT INTO fulfillment_appeals VALUES ($1)', [JSON.stringify({ screenshot: `?path=${encodeURIComponent(REF)}` })]);
  await db.query('INSERT INTO video_screenshot_replacement_history VALUES ($1)', [JSON.stringify({ screenshot: OTHER })]);
  await db.query('INSERT INTO ai_input_bundle VALUES ($1)', [JSON.stringify({ screenshot: `submission-screenshots/${OLD}` })]);
  const escapedRef = OTHER.replace('other.png', 'escaped.png');
  await db.query('INSERT INTO ai_input_bundle VALUES ($1)', [JSON.stringify({ screenshot: JSON.stringify({ path: escapedRef.replaceAll('/', '\\/') }) })]);
  await db.query('INSERT INTO unrelated VALUES ($1)', [JSON.stringify({ data: 'no screenshot here' })]);
  await db.query(`INSERT INTO "new-table" SELECT jsonb_build_object('path', $1::text || i || '.png') FROM generate_series(1, 215) i`, [OLD.replace('old.png', '')]);
  let pageQueries = 0;
  const context = await fetchDbContext({ executeReadOnly: async (sql) => {
    if (sql.includes('LIMIT 100')) pageQueries++;
    const results = await db.exec(`BEGIN READ ONLY; ${sql} COMMIT;`);
    const result = results.find((item) => item.fields.length > 0);
    return { Rows: result.rows.map((row) => JSON.stringify(result.fields.map((field) => row[field.name]))) };
  } });
  assert.equal(context.transactionReadOnly, 'on');
  assert.equal(context.tables.length, 6);
  assert.equal(context.matchedTables.length, 5);
  assert.equal(context.referencedPaths.size, 219);
  assert.ok(context.referencedPaths.has(OLD));
  assert.ok(context.referencedPaths.has(REF));
  assert.ok(context.referencedPaths.has(OTHER));
  assert.ok(context.referencedPaths.has(escapedRef));
  assert.equal(pageQueries, 7);
});

test('数据库 SHOW 非 on 时不扫描业务数据；底层错误不回显', async () => {
  let queries = 0;
  await assert.rejects(fetchDbContext({ executeReadOnly: async () => {
    queries++;
    return { Rows: ['["off"]'] };
  } }), /护栏 A/);
  assert.equal(queries, 1);
  await assert.rejects(fetchDbContext({ executeReadOnly: async () => { throw new Error('SECRET'); } }), (error) => {
    assert.ok(!error.message.includes('SECRET'));
    return true;
  });
  await assert.rejects(fetchDbContext({ executeReadOnly: async () => ({ Rows: ['[SECRET-CREDENTIAL'] }) }), (error) => {
    assert.ok(!error.message.includes('SECRET-CREDENTIAL'));
    return true;
  });
});

test('数据库 RLS、不可见表、页截断与扫描期间条数变化均中止', async () => {
  for (const fault of ['rls', 'missing-table', 'truncated', 'changed-count']) {
    let counts = 0;
    await assert.rejects(fetchDbContext({ executeReadOnly: async (sql) => {
      let value;
      if (sql.startsWith('SHOW')) return { Rows: ['["on"]'] };
      if (sql.includes('information_schema.tables')) value = {
        tables: fault === 'rls' ? [{ ...tables[0], rowSecurityActive: true }, tables[1]] : tables,
        catalogCount: fault === 'missing-table' ? 3 : 2,
      };
      else if (sql.includes('count(*)')) value = fault === 'changed-count' && counts++ > 0 ? 2 : 1;
      else value = fault === 'truncated' ? [] : [{ path: OLD }];
      return { Rows: [JSON.stringify([value])] };
    } }));
  }
});
