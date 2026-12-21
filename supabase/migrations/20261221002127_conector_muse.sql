-- O cliente MCP nunca recebe uma sessão Supabase. O segredo do gateway é
-- independente do JWT da aplicação e não permite escolher o dono de uma ligação.
create schema nexus_mcp;
revoke all on schema nexus_mcp from public, anon, authenticated;
create table nexus_mcp.config(key_hash text primary key, enabled boolean not null default false,
 pilot boolean not null default true);
create table nexus_mcp.invites(
 hash text primary key, owner_id uuid unique references auth.users on delete cascade,
 expires timestamptz not null default now()+interval '14 days'
);
alter table nexus_mcp.invites enable row level security;
create table nexus_mcp.links(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users on delete cascade,
 client text not null, callback text not null, tz text not null, grants jsonb not null,
 code text unique, challenge text, code_until timestamptz default now()+interval '3 minutes',
 access_hash text unique, refresh_hash text unique, access_until timestamptz,
 expires timestamptz not null default now()+interval '30 days', revoked timestamptz,
 last_seen timestamptz, calls int not null default 0, created_at timestamptz not null default now()
);
create index on nexus_mcp.links(owner_id);
create table nexus_mcp.requests(
 id uuid primary key default gen_random_uuid(), link uuid not null references nexus_mcp.links on delete cascade,
 key text not null, action text not null, area text not null, args jsonb, before_state jsonb, fingerprint text not null,
 state text not null default 'pendente', created_at timestamptz not null default now(),
 expires timestamptz not null default now()+interval '15 minutes', unique(link,key)
);
create table nexus_mcp.log(
 link uuid not null references nexus_mcp.links on delete cascade, action text not null,
 at timestamptz not null default now(), outcome text not null
);
create index on nexus_mcp.log(link,at desc);
alter table nexus_mcp.config enable row level security;
alter table nexus_mcp.links enable row level security;
alter table nexus_mcp.log enable row level security;
alter table nexus_mcp.requests enable row level security;

create function nexus_mcp.read_data(u uuid, op text, a jsonb, g jsonb, today date)
returns jsonb language plpgsql stable set search_path = pg_catalog, public, pg_temp as $$
declare
 d date:=coalesce((a->>'data')::date,today);
 s date:=coalesce((a->>'inicio')::date,d);
 e date:=coalesce((a->>'fim')::date,s);
 pos int:=coalesce((a->>'cursor')::int,0);
 r jsonb; outp jsonb:='{}';
begin
 if e<s or e-s>30 then raise exception 'period'; end if;
 if op='listar_agenda' then
   select jsonb_agg(x) into r from (
     select case when g->>'agenda'<>'busy' then ev.id end id,
       case when g->>'agenda'='busy' then 'Ocupado' else title end title,date,time,end_time,all_day
     from agenda_events ev where user_id=u and date between s and e order by date,time,ev.id limit 26 offset pos
   ) x;
 elsif op='listar_habitos' then
   select jsonb_agg(x) into r from (
     select h.id,h.name,h.area,h.difficulty,h.time_window,h.days,coalesce(l.completed,false) done
     from habits h left join habit_logs l on l.habit_id=h.id and l.user_id=u and l.date=d
     where h.user_id=u and h.active and (coalesce(cardinality(h.days),0)=0 or extract(dow from d)::int=any(h.days))
     order by h.name,h.id limit 100) x;
 elsif op='rever_semana' then
   select jsonb_agg(x) into r from (
    select date, count(*) previstos, count(*) filter(where done) feitos from (
      select d-i date,l.completed done from generate_series(0,13) i
      join habits h on h.user_id=u and h.active and h.created_at::date<=d-i and
        (coalesce(cardinality(h.days),0)=0 or extract(dow from d-i)::int=any(h.days))
      left join habit_logs l on l.user_id=u and l.habit_id=h.id and l.date=d-i
    ) daily group by date order by date desc) x;
 elsif op='listar_lembretes' then
   select jsonb_agg(x) into r from (
    select m.id,m.title,m.date,m.time,m.days,coalesce(c.completed,false) done from reminders m
    left join day_item_checks c on c.user_id=u and c.item_type='reminder' and c.item_id=m.id and c.date=d
    where m.user_id=u and m.active and
     ((m.date<=d and (m.completed_at is null or c.completed)) or
      (m.date is null and extract(dow from d)::int::text=any(m.days)))
     and (not (a?'estado') or coalesce(c.completed,false)=(a->>'estado'='feito'))
    order by m.time,m.id limit 26 offset pos) x;
 elsif op='listar_foco' then
   select jsonb_agg(jsonb_build_object('minutos',duration,'tarefa',task)) into r from focus_sessions where user_id=u and date=d;
 elsif op='listar_objetivos' then
   select jsonb_agg(x) into r from (select o.id,o.title,o.area,o.start_date,o.end_date,o.progress,o.status,
    (select jsonb_agg(jsonb_build_object('id',m.id,'titulo',m.title,'feito',m.done,'prazo',m.due_date))
     from goal_milestones m where m.user_id=u and m.goal_id=o.id) marcos
    from goals_90 o where o.user_id=u order by o.end_date desc limit 50) x;
 elsif op='listar_programa' then
   select jsonb_agg(jsonb_build_object('id',t.id,'titulo',t.title,'estado',t.status)) into r
    from program_tasks t join program_days p on p.id=t.day_id join programs b on b.id=p.program_id
    where t.user_id=u and b.user_id=u and p.date=d;
 elsif op='resumir_financas' then
   return jsonb_build_object('orcamentos',(select fin_budgets from profiles where id=u),
     'base',(select fin_savings_base from profiles where id=u),
     'totais',(select jsonb_agg(x) from (select type,category,from_reserve,sum(amount) amount,
      case when date<date_trunc('month',d) then 'anterior' else 'mes' end periodo
      from transactions where user_id=u and date<date_trunc('month',d)+interval '1 month'
      group by 1,2,3,5) x));
 elsif op='listar_movimentos' then
   select jsonb_agg(x) into r from (select id,date,type,category,amount,description,from_reserve,projection_id,recurring_id
    from transactions where user_id=u and date between s and e and (not a?'busca' or
    strpos(lower(concat_ws(' ',description,category)),lower(a->>'busca'))>0)
    order by date desc,id limit 26 offset pos) x;
   select jsonb_build_object('recorrencias',jsonb_agg(x)) into outp from (select id,category,description,amount,day_of_month,type
     from recurring_rules where user_id=u and active limit 50) x;
 elsif op='listar_projecoes' then
   select jsonb_agg(x) into r from (select p.id,p.person,p.direction,p.date,p.due_date,p.amount,p.description,
    p.amount-coalesce((select sum(amount) from transactions where user_id=u and projection_id=p.id
      and type=case when p.direction='receber' then 'entrada' else 'saida' end),0) saldo
    from projections p where p.user_id=u order by p.date desc,p.id limit 100) x;
 elsif op='listar_treinos' then
   select jsonb_agg(jsonb_build_object('id',p.id,'titulo',p.title,'feito',coalesce(t.completed,false))) into r
    from training_plans p left join training_entries t on t.user_id=u and t.training_plan_id=p.id and t.date=d where p.user_id=u;
 elsif op='listar_refeicoes' then
   select jsonb_agg(jsonb_build_object('id',p.id,'titulo',p.title,'refeicoes',
    (select jsonb_object_agg(meal_key,completed) from diet_meals where diet_plan_id=p.id and user_id=u and date=d)))
    into r from diet_plans p where p.user_id=u;
 elsif op='listar_medidas' then
   select jsonb_agg(jsonb_build_object('data',date,'kg',weight_kg) order by date desc) into r from body_measurements
    where user_id=u and date between d-29 and d;
 elsif op='listar_checkins' then
   select jsonb_agg(jsonb_build_object('fase',phase,'energia',energy,'humor',mood)) into r from checkins where user_id=u and date=d;
 elsif op='listar_largar' then
   select jsonb_agg(jsonb_build_object('id',h.id,'nome',h.name,'dias',greatest(d-h.quit_date,0),'recorde',h.best_streak,
    'recaidas',(select count(*) from quit_relapses where user_id=u and quit_habit_id=h.id))) into r from quit_habits h where user_id=u and active;
 elsif op='listar_livros' then
   select jsonb_agg(x) into r from (select b.id,b.title,b.author,p.current_page,p.progress_pct,p.furthest_page,
     (select sum(duration_minutes) from reading_sessions where user_id=u and book_id=b.id and date=d) minutos
    from books b left join book_progress p on p.user_id=u and p.book_id=b.id where b.user_id=u order by b.title,b.id limit 26 offset pos) x;
 elsif op='listar_notas' then
   select jsonb_agg(x) into r from (
    select 'nota' tipo,book_id,page,left(note,1000) texto,created_at from book_notes where user_id=u
    union all select 'destaque',book_id,page,left(excerpt,400),created_at from book_highlights where user_id=u
    order by created_at desc limit 26 offset pos) x;
 else raise exception 'operation'; end if;
 r:=coalesce(r,'[]');
 if op in ('listar_agenda','listar_lembretes','listar_livros','listar_notas','listar_movimentos') and jsonb_array_length(r)>25 then
   outp:=outp||jsonb_build_object('cursor',pos+25); r:=r-25;
 end if;
 return outp||jsonb_build_object('itens',r);
end $$;

-- Comparar novamente a prévia sob bloqueio antes de escrever.
create function nexus_mcp.change_data(u uuid, op text, a jsonb, today date, apply_change boolean, rid uuid)
returns jsonb language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
 k uuid:=(a->>'id')::uuid; t text:=a->>'titulo'; d date:=coalesce((a->>'data')::date,today);
 h time:=(a->>'hora')::time; f time:=(a->>'fim')::time; whole boolean:=coalesce((a->>'dia_inteiro')::boolean,false);
 done boolean:=(a->>'feito')::boolean; at_time timestamptz:=case when done then now() end;
 amount_eur numeric:=(a->>'valor')::numeric; cat text:=a->>'categoria'; descr text:=a->>'descricao';
 pg int:=(a->>'pagina')::int; minutes int:=(a->>'minutos')::int; bal numeric; item jsonb; info jsonb:='{}';
begin
 if op in ('criar_evento','reagendar_evento') then
   if k is not null then
     select jsonb_build_object('titulo',title,'data',date,'hora',time,'fim',end_time) into item
       from agenda_events where user_id=u and id=k for update;
   end if;
   select jsonb_build_object('conflitos',count(*)) into info from agenda_events
    where user_id=u and date=d and id is distinct from k and
     (whole or all_day or time is null or end_time is null or (time<f and end_time>h));
   if apply_change then
     if k is null then insert into agenda_events(user_id,title,date,time,end_time,all_day) values(u,t,d,h,f,whole);
     else update agenda_events set title=t,date=d,time=h,end_time=f,all_day=whole,notified_at=null where user_id=u and id=k; end if;
   end if;
 elsif op in ('criar_lembrete','criar_recorrencia') then
   select jsonb_build_object('duplicados',count(*)) into info from reminders where user_id=u and active and
    lower(title)=lower(t) and date is not distinct from (a->>'data')::date and time is not distinct from a->>'hora' and completed_at is null;
   if apply_change then
     insert into reminders(user_id,title,date,time,days) values(u,t,(a->>'data')::date,a->>'hora',coalesce(string_to_array(a->>'dias',','),'{}'));
   end if;
 elsif op in ('concluir_lembrete','editar_lembrete','pausar_lembrete') then
   select jsonb_build_object('titulo',title,'data',date,'hora',time,'dias',days) into item from reminders
    where user_id=u and id=k and active and completed_at is null and
     (op<>'concluir_lembrete' or date<=today) and (op<>'pausar_lembrete' or date is null) for update;
   if apply_change then
    if op='concluir_lembrete' then
      insert into day_item_checks(user_id,item_id,item_type,date,completed,completed_at) values(u,k,'reminder',today,true,now())
       on conflict(user_id,item_type,item_id,date) do update set completed=true,completed_at=now();
      update reminders set completed_at=now() where user_id=u and id=k;
    elsif op='pausar_lembrete' then update reminders set active=false where user_id=u and id=k;
    else update reminders set title=t,time=a->>'hora',last_sent_at=null where user_id=u and id=k; end if;
   end if;
 elsif op='criar_habito' then
   select jsonb_build_object('duplicados',count(*)) into info from habits where user_id=u and active and lower(name)=lower(t);
   if apply_change then insert into habits(user_id,name,area,days) values(u,t,a->>'area',string_to_array(a->>'dias',',')::int[]); end if;
 elsif op in ('registar_habito','ajustar_frequencia') then
   select jsonb_build_object('nome',name,'dias',days,'feito',coalesce((select completed from habit_logs
    where user_id=u and habit_id=k and date=d for update),false)) into item
    from habits where id=k and user_id=u and active and (op='ajustar_frequencia' or
      (d<=today and (coalesce(cardinality(days),0)=0 or extract(dow from d)::int=any(days)))) for update;
   if op='registar_habito' and (item->>'feito')::boolean=done then info:='{"igual":true}'; end if;
   if apply_change then
     if op='registar_habito' then
       insert into habit_logs(user_id,habit_id,date,completed,completed_at) values(u,k,d,done,at_time)
        on conflict(user_id,habit_id,date) do update set completed=done,completed_at=at_time where habit_logs.completed is distinct from done;
     else update habits set days=string_to_array(a->>'dias',',')::int[] where id=k and user_id=u; end if;
   end if;
 elsif op='registar_foco' then
   if apply_change then insert into focus_sessions(user_id,date,duration,task) values(u,d,minutes,t); end if;
 elsif op='criar_objetivo' then
   if apply_change then insert into goals_90(user_id,title,area,start_date,end_date) values(u,t,a->>'area',d,d+90); end if;
 elsif op='criar_marco' then
   select to_jsonb(title) into item from goals_90 where user_id=u and id=k and status='active' for update;
   if apply_change then insert into goal_milestones(user_id,goal_id,title,due_date) values(u,k,t,d); end if;
 elsif op='concluir_marco' then
   select jsonb_build_object('titulo',title,'feito',m.done) into item from goal_milestones m where user_id=u and id=k for update;
   if apply_change then update goal_milestones set done=(a->>'feito')::boolean where user_id=u and id=k; end if;
 elsif op='concluir_tarefa' then
   select to_jsonb(title) into item from program_tasks where user_id=u and id=k and status='pending' for update;
   if apply_change then update program_tasks set status='completed',completed_at=now() where user_id=u and id=k; end if;
 elsif op='definir_orcamento' then
   select jsonb_build_object('limite',fin_budgets->cat) into info from profiles where id=u for update;
   if apply_change then update profiles set fin_budgets=coalesce(fin_budgets,'{}')||jsonb_build_object(cat,amount_eur) where id=u; end if;
 elsif op in ('registar_movimento','corrigir_movimento') then
   if k is not null then
    select jsonb_build_object('tipo',type,'valor',amount,'categoria',category,'data',date,'descricao',description)
      into item from transactions where id=k and user_id=u and projection_id is null and recurring_id is null
      and category<>'Projetado' and not coalesce(from_reserve,false) for update;
   end if;
   select jsonb_build_object('duplicados',count(*)) into info from transactions
    where user_id=u and date=d and type=a->>'tipo' and amount=amount_eur and category=cat and id is distinct from k;
   if apply_change then
    if k is null then insert into transactions(user_id,date,type,category,amount,description) values(u,d,a->>'tipo',cat,amount_eur,descr);
    else update transactions set date=d,type=a->>'tipo',category=cat,amount=amount_eur,description=descr where user_id=u and id=k; end if;
   end if;
 elsif op='criar_despesa_fixa' then
   if apply_change then insert into recurring_rules(user_id,type,category,amount,description,day_of_month)
    values(u,'saida',cat,amount_eur,descr,(a->>'dia')::int); end if;
 elsif op='criar_projecao' then
   if apply_change then perform public.save_projection(u,rid,false,a->>'direcao',a->>'pessoa','outro',null,amount_eur,d,(a->>'vencimento')::date,false); end if;
 elsif op='abater_projecao' then
   select jsonb_build_object('pessoa',p.person,'direcao',p.direction),
    p.amount-coalesce((select sum(amount) from transactions where projection_id=p.id and user_id=u
     and type=case when p.direction='receber' then 'entrada' else 'saida' end),0)
    into item,bal from projections p where user_id=u and p.id=k for update;
   if bal<amount_eur then return '{"error":"saldo_insuficiente"}'; end if;
   info:=jsonb_build_object('saldo',bal,'novo_saldo',bal-amount_eur);
   if apply_change then perform public.settle_projection(u,k,rid,amount_eur,d,bal); end if;
 elsif op='registar_peso' then
   select jsonb_build_object('kg',weight_kg) into info from body_measurements where user_id=u and date=d for update;
   if apply_change then insert into body_measurements(user_id,date,weight_kg) values(u,d,(a->>'kg')::numeric)
    on conflict(user_id,date) do update set weight_kg=excluded.weight_kg; end if;
 elsif op='registar_checkin' then
   select jsonb_build_object('energia',energy,'humor',mood) into info from checkins where user_id=u and date=d and phase=a->>'fase' for update;
   if apply_change then insert into checkins(user_id,date,phase,energy,mood) values(u,d,a->>'fase',(a->>'energia')::int,(a->>'humor')::int)
    on conflict(user_id,date,phase) do update set energy=excluded.energy,mood=excluded.mood; end if;
 elsif op='registar_treino' then
   select jsonb_build_object('plano',title,'feito',(select completed from training_entries where user_id=u and training_plan_id=k and date=d for update))
    into item from training_plans where user_id=u and id=k for update;
   if apply_change then insert into training_entries(user_id,training_plan_id,date,completed,completed_at) values(u,k,d,done,at_time)
    on conflict(user_id,training_plan_id,date) do update set completed=excluded.completed,completed_at=excluded.completed_at; end if;
 elsif op='registar_refeicao' then
   select jsonb_build_object('plano',title,'feito',(select completed from diet_meals where user_id=u and diet_plan_id=k and date=d and meal_key=a->>'refeicao' for update))
    into item from diet_plans where user_id=u and id=k for update;
   if apply_change then insert into diet_meals(user_id,diet_plan_id,date,meal_key,completed,completed_at) values(u,k,d,a->>'refeicao',done,at_time)
    on conflict(user_id,diet_plan_id,date,meal_key) do update set completed=excluded.completed,completed_at=excluded.completed_at; end if;
 elsif op='registar_recaida' then
   select jsonb_build_object('nome',name,'inicio',quit_date,'data',today) into item from quit_habits where user_id=u and id=k and active for update;
   if apply_change then
     insert into quit_relapses(user_id,quit_habit_id,date,note) values(u,k,today,descr);
     update quit_habits set best_streak=greatest(best_streak,today-quit_date),quit_date=today where user_id=u and id=k;
   end if;
 elsif op in ('atualizar_leitura','registar_leitura','guardar_nota','guardar_destaque') then
   select to_jsonb(title) into item from books where user_id=u and id=k for update;
   if op='atualizar_leitura' then
    select jsonb_build_object('pagina',current_page,'maxima',furthest_page) into info from book_progress where user_id=u and book_id=k for update;
   end if;
   if apply_change then
    if op='atualizar_leitura' then
      insert into book_progress(user_id,book_id,current_page,progress_pct,furthest_page) values(u,k,pg,round(100.0*pg/(a->>'total')::int,2),pg)
       on conflict(user_id,book_id) do update set current_page=pg,progress_pct=excluded.progress_pct,
       furthest_page=greatest(book_progress.furthest_page,book_progress.current_page,pg),updated_at=now();
    elsif op='registar_leitura' then
      insert into reading_sessions(user_id,book_id,date,duration_minutes,pages_read) values(u,k,d,minutes,(a->>'paginas')::int);
    elsif op='guardar_nota' then insert into book_notes(user_id,book_id,page,note) values(u,k,pg,a->>'texto');
    else insert into book_highlights(user_id,book_id,page,excerpt) values(u,k,pg,a->>'texto'); end if;
   end if;
 else raise exception 'operation'; end if;
 if k is not null and item is null then
   if apply_change then raise exception 'target'; end if;
   return '{"error":"indisponivel"}';
 end if;
 return coalesce(info,'{}') || jsonb_strip_nulls(jsonb_build_object('anterior',item));
end $$;

create function public.nexus_connector(gateway text, cmd text, p jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 u uuid:=auth.uid(); l nexus_mcp.links; q nexus_mcp.requests;
 op text:=p->>'op'; scope_name text:=p->>'area'; a jsonb:=p->'args';
 preview jsonb; ans jsonb; today date; fp text; n int;
begin
 if not exists(select 1 from nexus_mcp.config where enabled and key_hash=encode(sha256(convert_to(gateway,'UTF8')),'hex'))
 then raise insufficient_privilege; end if;
 if cmd in ('panel','allow','revoke','permissions','decision') then
   if u is null then raise insufficient_privilege; end if;
   if cmd='allow' then
    if exists(select from nexus_mcp.config where pilot and enabled) and
       not exists(select from nexus_mcp.invites where owner_id=u) then
      update nexus_mcp.invites set owner_id=u where owner_id is null and expires>now() and hash=p->>'invite';
      if not found then return '{"error":"convite"}'; end if;
    end if;
    insert into nexus_mcp.links(owner_id,client,callback,tz,grants,code,challenge)
     values(u,p->>'client',p->>'callback',p->>'tz',p->'grants',p->>'code',p->>'challenge');
    return '{"ok":true}';
   elsif cmd='panel' then
    update nexus_mcp.requests set state='expirado',args=null,before_state=null where state='pendente'
     and expires<=now() and link in(select id from nexus_mcp.links where owner_id=u);
    return jsonb_build_object(
      'invite',exists(select from nexus_mcp.config where pilot and enabled) and
        not exists(select from nexus_mcp.invites where owner_id=u),
      'links',coalesce((select jsonb_agg(x) from (select id,callback,tz,grants,last_seen,expires from nexus_mcp.links
       where owner_id=u and revoked is null and expires>now() and (code is null or code_until>now()) order by created_at desc) x),'[]'),
      'requests',coalesce((select jsonb_agg(x) from (select r.id,r.action,r.area,r.link,r.args-'pedido' args,r.before_state,r.state,r.created_at,r.expires
        from nexus_mcp.requests r join nexus_mcp.links c on r.link=c.id where c.owner_id=u
        order by (r.state='pendente') desc,r.created_at desc limit 80) x),'[]'),
      'log',coalesce((select jsonb_agg(x) from (select z.action,z.at,z.link,z.outcome from nexus_mcp.log z join nexus_mcp.links c on z.link=c.id
         where c.owner_id=u order by z.at desc limit 40) x),'[]'));
   end if;
   select * into l from nexus_mcp.links where id=(p->>'link')::uuid and owner_id=u and revoked is null and expires>now() for update;
   if not found then return '{"error":"indisponivel"}'; end if;
   if cmd in ('revoke','permissions') then
     if cmd='revoke' then
       update nexus_mcp.links set revoked=now(),access_hash=null,refresh_hash=null,code=null where id=l.id;
     else update nexus_mcp.links set grants=p->'grants' where id=l.id; end if;
     update nexus_mcp.requests set args=null,before_state=null,state='cancelado' where link=l.id and state='pendente';
     return '{"ok":true}';
   end if;
   select * into q from nexus_mcp.requests where id=(p->>'id')::uuid and link=l.id for update;
   if not found then return '{"error":"indisponivel"}'; end if;
   if q.state<>'pendente' then return jsonb_build_object('estado',q.state); end if;
   if (p->>'approve')::boolean is not true then q.state:='recusado';
   elsif (p->'disabled')?q.area then return '{"error":"permissao"}'; end if;
 elsif cmd in ('exchange','refresh') then
   update nexus_mcp.links set access_hash=p->>'new_access',refresh_hash=p->>'new_refresh',
    access_until=now()+interval '30 minutes', code=null,challenge=null
    where revoked is null and expires>now() and client=p->>'client' and
    ((cmd='exchange' and code=p->>'code' and code_until>now() and challenge=p->>'challenge' and callback=p->>'callback')
     or (cmd='refresh' and refresh_hash=p->>'refresh'));
   return jsonb_build_object('ok',found);
 elsif cmd in ('session','read','prepare','status') then
   select * into l from nexus_mcp.links where access_hash=p->>'access' and access_until>now()
    and expires>now() and revoked is null for update;
   if not found then return '{"error":"invalid_token"}'; end if;
   u:=l.owner_id;
   if cmd='session' then
    n:=case when date_trunc('minute',l.last_seen)=date_trunc('minute',now()) then l.calls+1 else 1 end;
    if n>60 then return '{"error":"rate_limit"}'; end if;
    update nexus_mcp.links set last_seen=now(),calls=n where id=l.id;
    return jsonb_build_object('grants',l.grants,'tz',l.tz,'today',(now() at time zone l.tz)::date);
   end if;
   if cmd='status' then
    select * into q from nexus_mcp.requests where link=l.id and key=a->>'pedido';
    if not found then return '{"error":"indisponivel"}'; end if;
    return jsonb_build_object('estado',case when q.state='pendente' and q.expires<=now() then 'expirado' else q.state end,'id',q.id);
   end if;
   if l.grants is distinct from p->'grants' or (scope_name<>'rotina' and not l.grants?scope_name) then return '{"error":"permissao"}'; end if;
   today:=(now() at time zone l.tz)::date;
   if cmd='read' then
    ans:=nexus_mcp.read_data(u,op,a,l.grants,today);
    insert into nexus_mcp.log values(l.id,op,now(),'leitura');
    return ans;
   end if;
   if (l.grants->>scope_name) is distinct from 'ask' then return '{"error":"permissao"}'; end if;
   fp:=encode(sha256(convert_to(a::text,'UTF8')),'hex');
   select * into q from nexus_mcp.requests where link=l.id and key=a->>'pedido';
   if found then
    if q.action<>op or q.fingerprint<>fp then return '{"error":"pedido_reutilizado"}'; end if;
    return jsonb_build_object('estado',case when q.state='pendente' and q.expires<=now() then 'expirado' else q.state end,'id',q.id);
   end if;
   if (select count(*) from nexus_mcp.requests where link=l.id and state='pendente' and expires>now())>=5 then return '{"error":"limite_pendentes"}'; end if;
   preview:=nexus_mcp.change_data(u,op,a,today,false,null);
   if preview?'error' then return preview; end if;
   insert into nexus_mcp.requests(link,key,action,area,args,fingerprint,before_state) values(l.id,a->>'pedido',op,scope_name,a,fp,preview)
    returning * into q;
   if preview->>'igual'='true' then q.state:='sem_alteracao';
   elsif not (op in ('registar_habito','concluir_lembrete') and coalesce(l.grants->>op,'')='auto') then
    insert into nexus_mcp.log values(l.id,op,now(),'pendente');
    return jsonb_build_object('estado','pendente','id',q.id,'expira',q.expires,'previa',preview,'alteracao',a);
   end if;
 else raise insufficient_privilege; end if;

 -- Esta secção só é alcançada pela decisão do titular ou pelas duas ações automáticas.
 today:=(now() at time zone l.tz)::date;
 if q.expires<=now() then q.state:='expirado'; end if;
 if q.state='pendente' then
   if (l.grants->>q.area) is distinct from 'ask' then return '{"error":"permissao"}'; end if;
   perform pg_advisory_xact_lock(hashtextextended(u::text,0));
   preview:=nexus_mcp.change_data(u,q.action,q.args,today,false,q.id);
   if preview is distinct from q.before_state then q.state:='desatualizado';
   else
    if nexus_mcp.change_data(u,q.action,q.args,today,true,q.id) is distinct from preview then
      raise exception 'stale preview';
    end if;
    q.state:='executado';
   end if;
 end if;
 update nexus_mcp.requests set args=null,before_state=null,state=q.state where id=q.id;
 insert into nexus_mcp.log values(l.id,q.action,now(),q.state);
 return jsonb_build_object('estado',q.state,'id',q.id);
end $$;

revoke all on all functions in schema nexus_mcp from public,anon,authenticated;
revoke all on function public.nexus_connector(text,text,jsonb) from public;
grant execute on function public.nexus_connector(text,text,jsonb) to anon,authenticated;
create function nexus_mcp.cleanup() returns void language sql set search_path='' as $$
 update nexus_mcp.requests set state='expirado',args=null,before_state=null where state='pendente' and expires<=now();
 delete from nexus_mcp.links where (code is not null and code_until<=now()) or coalesce(revoked,expires)<now()-interval '30 days';
 delete from nexus_mcp.log where at<now()-interval '30 days';
$$;
revoke all on function nexus_mcp.cleanup() from public,anon,authenticated;
do $$ begin
 if exists(select from pg_extension where extname='pg_cron') then
  perform cron.schedule('nexus-mcp-retencao','*/5 * * * *','select nexus_mcp.cleanup()');
 end if;
end $$;
