-- Só numa base descartável com as migrações aplicadas. Sem dados reais.
begin;
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000001','a@example.invalid'),
 ('00000000-0000-4000-8000-000000000002','b@example.invalid');
update public.profiles set fin_savings_base=100, weight_kg=72, onboarded=true
 where id in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
do $$
declare
  u uuid;
  assessment uuid;
  program uuid;
begin
  foreach u in array array['00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid] loop
    insert into public.projections(user_id,direction,person,amount) values(u,'receber','Exemplo',100);
    insert into public.recurring_rules(user_id,type,category,amount) values(u,'saida','Exemplo',45);
    insert into public.weekly_league_snapshots(user_id,week_start,week_end,tier)
      values(u,current_date,current_date+6,'Bronze');
    insert into public.user_assessments(user_id,responses) values(u,'{}') returning id into assessment;
    insert into public.programs(user_id,assessment_id,started_at,ends_at)
      values(u,assessment,current_date,current_date+30) returning id into program;
    update public.profiles set program_id=program where id=u;
  end loop;
end $$;

-- Falhar depois das escritas financeiras deve reverter a transação inteira.
create function pg_temp.fail_reset() returns trigger language plpgsql as $$
begin raise exception 'falha induzida'; end $$;
create trigger test_failure before delete on public.programs for each row execute function pg_temp.fail_reset();
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
begin
  begin
    perform public.reset_my_progress(auth.uid(), '00000000-0000-4000-8000-000000000003', null);
    raise exception 'devia falhar';
  exception when others then
    if sqlerrm <> 'falha induzida' then raise; end if;
  end;
  assert (select count(*)=1 from public.projections where user_id=auth.uid());
  assert (select fin_savings_base=100 and reset_id is null from public.profiles where id=auth.uid());
end $$;
reset role;
drop trigger test_failure on public.programs;
set local role authenticated;
do $$
declare
  request_id uuid := '00000000-0000-4000-8000-000000000003';
begin
  perform public.reset_my_progress(auth.uid(), request_id, null);
  assert (select count(*)=0 from public.projections where user_id=auth.uid());
  assert (select count(*)=0 from public.recurring_rules where user_id=auth.uid());
  assert (select count(*)=0 from public.weekly_league_snapshots where user_id=auth.uid());
  assert (select count(*)=0 from public.user_assessments where user_id=auth.uid());
  assert (select fin_savings_base=0 and weight_kg is null and not onboarded and
          username='a' and reset_id=request_id from public.profiles where id=auth.uid());
  insert into public.projections(user_id,direction,person,amount) values(auth.uid(),'receber','Novo',20);
  perform public.reset_my_progress(auth.uid(), request_id, null);
  assert (select sum(amount)=20 from public.projections where user_id=auth.uid());
end $$;
reset role;
do $$
declare
  b uuid := '00000000-0000-4000-8000-000000000002';
begin
  assert (select count(*)=2 from auth.users where id in (auth.uid(),b));
  assert (select sum(amount)=100 from public.projections where user_id=b);
  assert (select sum(amount)=45 from public.recurring_rules where user_id=b);
  assert (select count(*)=1 from public.weekly_league_snapshots where user_id=b);
  assert (select fin_savings_base=100 and weight_kg=72 and program_id is not null from public.profiles where id=b);
end $$;
rollback;
