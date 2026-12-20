-- Executar apenas numa base descartável depois das migrações.
begin;
do $$
begin
  assert not has_function_privilege('anon','public.update_streak(uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','public.handle_new_user()','EXECUTE');
  assert not has_function_privilege('anon','public.reset_my_progress(uuid,uuid,uuid)','EXECUTE');
  assert not has_function_privilege('anon','public.projection_ledger(uuid)','EXECUTE');
  assert not has_table_privilege('anon','public.projections','SELECT');
  assert not exists (
    select from pg_class where oid=to_regclass('public.weekly_summary')
      and not coalesce('security_invoker=true'=any(reloptions),false)
  );
end;
$$;
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000081','first@example.invalid'),
 ('00000000-0000-4000-8000-000000000082','second@example.invalid');
update public.profiles set streak_current=0,streak_best=0,streak_last_date=null
 where id='00000000-0000-4000-8000-000000000081';
update public.profiles set streak_current=15,streak_best=15,level=1,streak_last_date=null
 where id='00000000-0000-4000-8000-000000000082';
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000081';
do $$
begin
  assert public.update_streak(auth.uid())=1;
  perform public.update_streak('00000000-0000-4000-8000-000000000082');
  perform public.recompute_level('00000000-0000-4000-8000-000000000082');
end;
$$;
reset role;
do $$
begin
  assert (select streak_current=1 from public.profiles where id='00000000-0000-4000-8000-000000000081');
  assert (select streak_current=15 and level=1 from public.profiles where id='00000000-0000-4000-8000-000000000082');
end;
$$;
rollback;
