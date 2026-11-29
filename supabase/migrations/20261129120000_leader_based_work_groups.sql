-- 组长分组：应用代码部署并完成本地验证后，再执行本 migration。
-- 执行顺序：先部署应用读路径与写入口，再执行本文件，最后由界面切换到新接口。
-- 本 migration 只新增结构和函数，不删除旧 work_groups / 旧归属列 / 历史数据。

alter table public.profiles
  add column if not exists work_leader_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_work_leader_id_fkey'
  ) then
    alter table public.profiles
      add constraint profiles_work_leader_id_fkey
      foreign key (work_leader_id)
      references public.profiles (id)
      on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_work_leader_id_self_check'
  ) then
    alter table public.profiles
      add constraint profiles_work_leader_id_self_check
      check (work_leader_id is null or work_leader_id <> id);
  end if;
end $$;

create index if not exists profiles_work_leader_id_idx
  on public.profiles (work_leader_id);

comment on column public.profiles.work_leader_id is
  '协作管理组长归属。每个成员最多一个组长，组名由组长姓名自动生成。';

-- 单人和批量只保留这一处校验与写入，同公司分组事务串行，避免并发形成两层关系。
create or replace function public.set_work_leaders(
  p_member_ids uuid[],
  p_leader_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor public.profiles%rowtype;
  v_leader public.profiles%rowtype;
  v_member public.profiles%rowtype;
  v_team_id uuid;
  v_requested integer;
  v_found integer := 0;
  v_changed integer := 0;
  v_previous jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  v_requested := coalesce(cardinality(p_member_ids), 0);
  if v_requested = 0 or array_position(p_member_ids, null) is not null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  if v_requested > 20 then
    return jsonb_build_object('ok', false, 'reason', 'batch_limit');
  end if;
  if (select count(distinct id) from unnest(p_member_ids) as ids(id)) <> v_requested then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;

  select * into v_actor from public.profiles where id = auth.uid();
  if not found or v_actor.team_id is null or v_actor.membership_status is distinct from 'active'
     or coalesce(v_actor.company_role, case when v_actor.role = 'owner' then 'company_owner' else v_actor.role end, '')
        not in ('admin', 'company_owner') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  v_team_id := v_actor.team_id;
  perform pg_advisory_xact_lock(hashtextextended('work-leaders:' || v_team_id::text, 0));
  -- 连同失效上级、残留下属一起锁定（含外公司），与归档/恢复入职共享行锁。
  -- 全部按 id 排序取锁；公司事务锁串行分组操作，完整校验后才做任何清理/改挂。
  perform id from public.profiles
    where id = auth.uid() or id = p_leader_id or id = any(p_member_ids)
      or id = (select work_leader_id from public.profiles where id = p_leader_id)
      or work_leader_id = any(p_member_ids)
    order by id for update;
  select * into v_actor from public.profiles where id = auth.uid();
  if v_actor.team_id is distinct from v_team_id or v_actor.membership_status is distinct from 'active'
     or coalesce(v_actor.company_role, case when v_actor.role = 'owner' then 'company_owner' else v_actor.role end, '')
        not in ('admin', 'company_owner') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if p_leader_id is not null then
    select * into v_leader from public.profiles where id = p_leader_id;
    if not found then return jsonb_build_object('ok', false, 'reason', 'member_not_found'); end if;
    if v_leader.team_id is distinct from v_team_id then return jsonb_build_object('ok', false, 'reason', 'cross_company'); end if;
    if v_leader.membership_status is distinct from 'active' then return jsonb_build_object('ok', false, 'reason', 'leader_not_active'); end if;
    if exists (select 1 from public.profiles
      where id = v_leader.work_leader_id and team_id = v_team_id and membership_status = 'active') then
      return jsonb_build_object('ok', false, 'reason', 'leader_has_leader');
    end if;
  end if;

  for v_member in
    select * from public.profiles where id = any(p_member_ids) order by id
  loop
    v_found := v_found + 1;
    if v_member.team_id is distinct from v_team_id then return jsonb_build_object('ok', false, 'reason', 'cross_company'); end if;
    if v_member.membership_status is distinct from 'active' then return jsonb_build_object('ok', false, 'reason', 'member_not_active'); end if;
    if p_leader_id = v_member.id then return jsonb_build_object('ok', false, 'reason', 'self_assignment'); end if;
    if p_leader_id is not null and exists (select 1 from public.profiles
      where work_leader_id = v_member.id and team_id = v_team_id and membership_status = 'active') then
      return jsonb_build_object('ok', false, 'reason', 'member_is_leader');
    end if;
  end loop;
  if v_found <> v_requested then
    return jsonb_build_object('ok', false, 'reason', 'member_not_found');
  end if;

  select jsonb_agg(work_leader_id order by id) into v_previous from public.profiles where id = any(p_member_ids);
  if p_leader_id is not null then
    -- 能到这里，上级归属已确认失效；延后到全批校验后清理，拒绝时不留副作用。
    update public.profiles set work_leader_id = null
      where id = p_leader_id and work_leader_id is not null;
    update public.profiles set work_leader_id = null
      where work_leader_id = any(p_member_ids)
        and (team_id is distinct from v_team_id or membership_status is distinct from 'active');
  end if;
  update public.profiles set work_leader_id = p_leader_id
    where id = any(p_member_ids) and work_leader_id is distinct from p_leader_id;
  get diagnostics v_changed = row_count;
  return jsonb_build_object('ok', true, 'changed', v_changed, 'previous_leader_ids', v_previous);
end;
$$;

create or replace function public.set_work_leader(p_member_id uuid, p_leader_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  v_result := public.set_work_leaders(array[p_member_id], p_leader_id);
  if (v_result->>'ok')::boolean is not true then return v_result; end if;
  return (v_result - 'previous_leader_ids') || jsonb_build_object(
    'changed', (v_result->>'changed')::integer > 0,
    'previous_leader_id', v_result->'previous_leader_ids'->0
  );
end;
$$;

revoke all on function public.set_work_leader(uuid, uuid) from public, anon;
revoke all on function public.set_work_leaders(uuid[], uuid) from public, anon;
grant execute on function public.set_work_leader(uuid, uuid) to authenticated;
grant execute on function public.set_work_leaders(uuid[], uuid) to authenticated;
