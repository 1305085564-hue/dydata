-- CloudBase auth.uid() 返回 text，统一转换为成员表使用的 UUID。
-- 保留原函数签名、权限和分组事务，兼容已上线的单人及批量入口。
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
  v_actor_id uuid := auth.uid()::uuid;
  v_actor public.profiles%rowtype;
  v_leader public.profiles%rowtype;
  v_member public.profiles%rowtype;
  v_team_id uuid;
  v_requested integer;
  v_found integer := 0;
  v_changed integer := 0;
  v_previous jsonb;
begin
  if v_actor_id is null then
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

  select * into v_actor from public.profiles where id = v_actor_id;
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
    where id = v_actor_id or id = p_leader_id or id = any(p_member_ids)
      or id = (select work_leader_id from public.profiles where id = p_leader_id)
      or work_leader_id = any(p_member_ids)
    order by id for update;
  select * into v_actor from public.profiles where id = v_actor_id;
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
