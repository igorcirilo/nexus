-- Base local descartável com as migrações aplicadas. Sem rede ou dados reais.
begin;
do $$
begin
  assert not has_table_privilege('authenticated','public.push_deliveries','SELECT');
  assert not has_function_privilege('authenticated',
    'public.claim_push_delivery(uuid,uuid,text,uuid,date,time)','EXECUTE');
  assert not has_function_privilege('anon',
    'public.finish_push_delivery(uuid,uuid,text,text)','EXECUTE');
end;
$$;
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000051','a05@example.invalid'),
 ('00000000-0000-4000-8000-000000000052','b05@example.invalid');
set local role service_role;
do $$
declare
  a uuid := '00000000-0000-4000-8000-000000000051';
  b uuid := '00000000-0000-4000-8000-000000000052';
  s uuid := gen_random_uuid();
  t uuid := gen_random_uuid();
  u uuid := gen_random_uuid();
  r uuid := gen_random_uuid();
  e uuid := gen_random_uuid();
  h uuid := gen_random_uuid();
  d date := '2026-03-29';
  slot time := '10:00';
  c jsonb;
  cid uuid;
begin
  insert into public.push_subscriptions(id,user_id,endpoint,p256dh,auth) values
    (s,a,'https://example.invalid/s','test','test'),
    (t,a,'https://example.invalid/t','test','test'),
    (u,b,'https://example.invalid/u','test','test');
  insert into public.reminders(id,user_id,title,time,days) values (r,a,'R','10:00','{0}');
  insert into public.agenda_events(id,user_id,title,date,time) values (e,a,'E',d,slot);
  insert into public.habits(id,user_id,name,area,time_window,days)
    values (h,a,'H','saude','10:00-11:00','{}');

  assert public.claim_push_delivery(b,u,'reminder',r,d,slot) is null;
  assert public.claim_push_delivery(a,u,'reminder',r,d,slot) is null;
  assert public.claim_push_delivery(a,s,'reminder',r,d+1,slot) is null;
  assert public.claim_push_delivery(a,s,'reminder',r,d,'10:01') is null;
  c := public.claim_push_delivery(a,s,'reminder',r,d,slot);
  assert c->>'endpoint' = 'https://example.invalid/s';
  cid := (c->>'id')::uuid;
  assert public.claim_push_delivery(a,s,'reminder',r,d,slot) is null;
  assert not public.finish_push_delivery(b,cid,'accepted');
  assert public.finish_push_delivery(a,cid,'rejected');
  assert not public.finish_push_delivery(a,cid,'accepted');
  assert public.claim_push_delivery(a,s,'reminder',r,d,slot) is null;
  assert (select last_sent_at is null from public.reminders where id=r);
  cid := (public.claim_push_delivery(a,t,'reminder',r,d,slot)->>'id')::uuid;
  assert public.finish_push_delivery(a,cid,'accepted');
  assert (select last_sent_at is not null from public.reminders where id=r);
  update public.reminders set date=d+1,completed_at=now() where id=r;
  assert public.claim_push_delivery(a,s,'reminder',r,d+1,slot) is null;
  update public.reminders set completed_at=null where id=r;
  assert public.claim_push_delivery(a,s,'reminder',r,d+1,slot) is not null;

  cid := (public.claim_push_delivery(a,t,'event',e,d,slot)->>'id')::uuid;
  assert public.finish_push_delivery(a,cid,'unknown');
  assert (select notified_at is null from public.agenda_events where id=e);
  assert public.claim_push_delivery(a,t,'event',e,d,slot) is null;
  cid := (public.claim_push_delivery(a,s,'event',e,d,slot)->>'id')::uuid;
  assert public.finish_push_delivery(a,cid,'accepted');
  assert (select notified_at is not null from public.agenda_events where id=e);

  insert into public.habit_logs(user_id,habit_id,date,completed) values(a,h,d,true);
  assert public.claim_push_delivery(a,s,'habit',h,d,slot) is null;
  cid := (public.claim_push_delivery(a,t,'habit',h,d+1,slot)->>'id')::uuid;
  assert public.finish_push_delivery(a,cid,'expired','https://example.invalid/old');
  assert exists(select 1 from public.push_subscriptions where id=t);
  assert (select last_notified_at is null from public.habits where id=h);
  cid := (public.claim_push_delivery(a,s,'habit',h,d+1,slot)->>'id')::uuid;
  assert public.finish_push_delivery(a,cid,'accepted');
  assert (select last_notified_at is not null from public.habits where id=h);
  cid := (public.claim_push_delivery(a,t,'habit',h,d+2,slot)->>'id')::uuid;
  assert public.finish_push_delivery(a,cid,'expired','https://example.invalid/t');
  assert not exists(select 1 from public.push_subscriptions where id=t);
  assert not exists(select 1 from public.push_deliveries where subscription_id=t);
  assert public.claim_push_delivery(a,t,'habit',h,d+3,slot) is null;
  assert exists(select 1 from public.push_subscriptions where id=s);
end;
$$;
rollback;
