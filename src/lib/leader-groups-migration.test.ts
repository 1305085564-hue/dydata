import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrations = [
  "20261129120000_leader_based_work_groups.sql",
  "20261130032000_fix_work_leader_cloudbase_identity.sql",
].map((filename) => readFileSync(new URL(`../../supabase/migrations/${filename}`, import.meta.url), "utf8"));
const actor = "10000000-0000-4000-8000-000000000001";
const leader = "20000000-0000-4000-8000-000000000002";
const member = "30000000-0000-4000-8000-000000000003";
const secondMember = "40000000-0000-4000-8000-000000000004";
const otherCompanyMember = "50000000-0000-4000-8000-000000000005";

async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns text language sql stable as $$
      select nullif(current_setting('app.user_id', true), '')
    $$;
    create table public.profiles (
      id uuid primary key,
      name text,
      team_id uuid,
      membership_status text,
      role text,
      company_role text
    );
    insert into public.profiles (id, name, team_id, membership_status, role, company_role) values
      ('${actor}', '管理员', '60000000-0000-4000-8000-000000000006', 'active', 'admin', 'admin'),
      ('${leader}', '组长', '60000000-0000-4000-8000-000000000006', 'active', 'member', 'member'),
      ('${member}', '成员甲', '60000000-0000-4000-8000-000000000006', 'active', 'member', 'member'),
      ('${secondMember}', '成员乙', '60000000-0000-4000-8000-000000000006', 'active', 'member', 'member'),
      ('${otherCompanyMember}', '外公司成员', '70000000-0000-4000-8000-000000000007', 'active', 'member', 'member');
    select set_config('app.user_id', '${actor}', false);
  `);
  for (const migration of migrations) await db.exec(migration);
  return db;
}

test("组长分组 migration 的单人校验拒绝跨公司与两层关系", async () => {
  const db = await database();
  const cross = await db.query<{ result: { ok: boolean; reason: string } }>(
    `select public.set_work_leader($1, $2) as result`, [otherCompanyMember, leader],
  );
  assert.deepEqual(cross.rows[0].result, { ok: false, reason: "cross_company" });

  await db.query(`select public.set_work_leader($1, $2)`, [member, leader]);
  const nestedLeader = await db.query<{ result: { ok: boolean; reason: string } }>(
    `select public.set_work_leader($1, $2) as result`, [leader, actor],
  );
  assert.deepEqual(nestedLeader.rows[0].result, { ok: false, reason: "member_is_leader" });
  const assignedLeader = await db.query<{ result: { ok: boolean; reason: string } }>(
    `select public.set_work_leader($1, $2) as result`, [secondMember, leader],
  );
  assert.deepEqual(assignedLeader.rows[0].result, { ok: true, changed: true, previous_leader_id: null });
  await db.close();
});

test("批量写入校验失败时整批零写入，且上限为 20", async () => {
  const db = await database();
  const result = await db.query<{ result: { ok: boolean; reason: string } }>(
    `select public.set_work_leaders(array[$1::uuid, $2::uuid], $3::uuid) as result`,
    [member, otherCompanyMember, leader],
  );
  assert.deepEqual(result.rows[0].result, { ok: false, reason: "cross_company" });
  const stored = await db.query<{ work_leader_id: string | null }>(
    `select work_leader_id from public.profiles where id = $1`, [member],
  );
  assert.equal(stored.rows[0].work_leader_id, null);

  const overLimit = await db.query<{ result: { ok: boolean; reason: string } }>(
    `select public.set_work_leaders(array_fill($1::uuid, array[21]), $2::uuid) as result`,
    [member, leader],
  );
  assert.deepEqual(overLimit.rows[0].result, { ok: false, reason: "batch_limit" });
  await db.close();
});

test("单人和批量成功改挂、重复提交幂等，组长和成员都须在职", async () => {
  const db = await database();
  try {
    const assign = async (ids: string[], target: string | null) => (await db.query<{ result: Record<string, unknown> }>(
      `select public.set_work_leaders($1::uuid[], $2::uuid) as result`, [ids, target],
    )).rows[0].result;
    assert.deepEqual(await assign([member, secondMember], leader), { ok: true, changed: 2, previous_leader_ids: [null, null] });
    assert.deepEqual(await assign([member, secondMember], leader), { ok: true, changed: 0, previous_leader_ids: [leader, leader] });
    const moved = await db.query<{ result: Record<string, unknown> }>(`select public.set_work_leader($1, $2) as result`, [member, actor]);
    assert.deepEqual(moved.rows[0].result, { ok: true, changed: true, previous_leader_id: leader });
    assert.deepEqual(await assign([leader], actor), { ok: false, reason: "member_is_leader" });
    assert.deepEqual(await assign([member], member), { ok: false, reason: "leader_has_leader" });
    assert.deepEqual(await assign([member, member], leader), { ok: false, reason: "invalid_input" });
    await db.query(`update public.profiles set membership_status = 'archived' where id = $1`, [leader]);
    assert.deepEqual(await assign([member], leader), { ok: false, reason: "leader_not_active" });
    await db.query(`update public.profiles set membership_status = 'archived' where id = $1`, [secondMember]);
    assert.deepEqual(await assign([secondMember], actor), { ok: false, reason: "member_not_active" });
    assert.deepEqual(await assign([member], otherCompanyMember), { ok: false, reason: "cross_company" });
  } finally { await db.close(); }
});

test("批量包含缺失成员、空编号或中途数据库失败，均不留下部分写入", async () => {
  const db = await database();
  try {
    for (const ids of [[member, "99999999-0000-4000-8000-000000000009"], [member, null]]) {
      const result = await db.query<{ result: { ok: boolean } }>(`select public.set_work_leaders($1::uuid[], $2) as result`, [ids, leader]);
      assert.equal(result.rows[0].result.ok, false);
    }
    await db.exec(`create function reject_second_member() returns trigger language plpgsql as $$
      begin if new.id = '${secondMember}' then raise exception 'injected write failure'; end if; return new; end;
      $$; create trigger reject_second before update on profiles for each row execute function reject_second_member();`);
    await assert.rejects(db.query(`select public.set_work_leaders($1::uuid[], $2)`, [[member, secondMember], leader]), /injected write failure/);
    const stored = await db.query<{ work_leader_id: string | null }>(`select work_leader_id from profiles where id = any($1::uuid[])`, [[member, secondMember]]);
    assert.deepEqual(stored.rows.map((row) => row.work_leader_id), [null, null]);
  } finally { await db.close(); }
});

test("数据库独立拒绝未登录、普通成员和无公司操作人", async () => {
  const db = await database();
  try {
    for (const [id, reason] of [["", "unauthenticated"], [member, "forbidden"], [actor, "forbidden"]]) {
      if (id === actor) await db.query(`update public.profiles set team_id = null where id = $1`, [actor]);
      await db.query(`select set_config('app.user_id', $1, false)`, [id]);
      const result = await db.query<{ result: Record<string, unknown> }>(`select public.set_work_leader($1, $2) as result`, [secondMember, leader]);
      assert.deepEqual(result.rows[0].result, { ok: false, reason });
    }
  } finally { await db.close(); }
});

test("失效上级不阻止成员成为新组长，且事务内清掉残留上级", async () => {
  const db = await database();
  try {
    for (const invalidation of ["membership_status = 'archived'", "membership_status = 'inactive'", "team_id = null", `team_id = '${otherCompanyMember}'`]) {
      await db.exec(`update profiles set work_leader_id = null;
        update profiles set team_id = '60000000-0000-4000-8000-000000000006', membership_status = 'active' where id = '${leader}';
        update profiles set work_leader_id = '${leader}' where id = '${member}';
        update profiles set ${invalidation} where id = '${leader}';`);
      const result = await db.query<{ result: { ok: boolean } }>(`select set_work_leader($1, $2) result`, [secondMember, member]);
      assert.equal(result.rows[0].result.ok, true, invalidation);
      const parent = await db.query<{ work_leader_id: string | null }>(`select work_leader_id from profiles where id = $1`, [member]);
      assert.equal(parent.rows[0].work_leader_id, null);
      await db.exec(`update profiles set membership_status = 'active', team_id = '60000000-0000-4000-8000-000000000006' where id = '${leader}';`);
      const nested = await db.query(`select m.id from profiles m join profiles l on l.id = m.work_leader_id where l.work_leader_id is not null`);
      assert.equal(nested.rows.length, 0);
    }
    const validParent = await db.query<{ result: { reason: string } }>(`select set_work_leader($1, $2) result`, [leader, secondMember]);
    assert.equal(validParent.rows[0].result.reason, "leader_has_leader");
  } finally { await db.close(); }
});

test("下属全失效后原组长可改挂，清掉残留下属且恢复入职不出现两层", async () => {
  const db = await database();
  try {
    for (const invalidation of ["membership_status = 'archived'", "membership_status = 'inactive'", "team_id = null", `team_id = '${otherCompanyMember}'`]) {
      await db.exec(`update profiles set work_leader_id = null;
        update profiles set team_id = '60000000-0000-4000-8000-000000000006', membership_status = 'active' where id = '${secondMember}';
        update profiles set work_leader_id = '${member}', ${invalidation} where id = '${secondMember}';`);
      const result = await db.query<{ result: { ok: boolean } }>(`select set_work_leader($1, $2) result`, [member, leader]);
      assert.equal(result.rows[0].result.ok, true, invalidation);
      const stale = await db.query<{ work_leader_id: string | null }>(`select work_leader_id from profiles where id = $1`, [secondMember]);
      assert.equal(stale.rows[0].work_leader_id, null);
      await db.exec(`update profiles set membership_status = 'active', team_id = '60000000-0000-4000-8000-000000000006' where id = '${secondMember}';`);
      const nested = await db.query(`select m.id from profiles m join profiles l on l.id = m.work_leader_id where l.work_leader_id is not null`);
      assert.equal(nested.rows.length, 0);
    }
  } finally { await db.close(); }
});

test("整批拒绝或中途异常时，失效上级和残留下属的清理同样零写入/回滚", async () => {
  const db = await database();
  try {
    await db.exec(`update profiles set membership_status = 'archived' where id = '${secondMember}';
      update profiles set work_leader_id = '${secondMember}' where id = '${leader}';
      update profiles set work_leader_id = '${member}' where id = '${otherCompanyMember}';`);
    const rejected = await db.query<{ result: { reason: string } }>(`select set_work_leaders($1::uuid[], $2) result`, [[member, otherCompanyMember], leader]);
    assert.equal(rejected.rows[0].result.reason, "cross_company");
    const stored = () => db.query<{ id: string; work_leader_id: string | null }>(`select id, work_leader_id from profiles order by id`);
    const before = (await stored()).rows;
    assert.equal(before.find(row => row.id === leader)?.work_leader_id, secondMember);
    assert.equal(before.find(row => row.id === otherCompanyMember)?.work_leader_id, member);
    await db.exec(`create function reject_member_move() returns trigger language plpgsql as $$
      begin if new.id = '${member}' then raise exception 'injected move failure'; end if; return new; end;
      $$; create trigger reject_move before update on profiles for each row execute function reject_member_move();`);
    await assert.rejects(db.query(`select set_work_leader($1, $2)`, [member, leader]), /injected move failure/);
    assert.deepEqual((await stored()).rows, before);
  } finally { await db.close(); }
});
