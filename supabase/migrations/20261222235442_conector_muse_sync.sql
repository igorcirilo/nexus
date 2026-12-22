-- Apenas ações existentes e explicitamente permitidas podem executar em modo autónomo.
-- Não altera preferências, autorizações de ligações existentes nem credenciais OAuth.
create or replace function nexus_mcp.permission(g jsonb, op text, scope_name text, writing boolean)
returns text language sql immutable strict set search_path=pg_catalog,pg_temp as $$
 select case
   when not (g?'nivel') then
     case when not writing and g->>scope_name in ('busy','read','ask')
            then case when g->>scope_name='busy' then 'busy' else 'read' end
          when writing and g->>scope_name='ask' then
            case when op in ('registar_habito','concluir_lembrete') and g->>op='auto' then 'auto' else 'ask' end end
   when not writing and g->>'nivel' in ('consulta','assistente','autonoma')
     and (g->>op='read' or (op='listar_agenda' and g->>op='busy')) then g->>op
   when writing and g->>'nivel' in ('assistente','autonoma') and g->>op='ask' then 'ask'
   when writing and g->>'nivel'='autonoma' and g->>op='auto' then 'auto'
 end
 from (values
   ('listar_agenda', 'agenda', false),
   ('listar_habitos', 'habitos', false),
   ('listar_lembretes', 'lembretes', false),
   ('registar_habito', 'habitos', true),
   ('criar_lembrete', 'lembretes', true),
   ('concluir_lembrete', 'lembretes', true),
   ('criar_evento', 'agenda', true),
   ('rever_semana', 'habitos', false),
   ('horarios_livres', 'agenda', false),
   ('reagendar_evento', 'agenda', true),
   ('criar_recorrencia', 'lembretes', true),
   ('editar_lembrete', 'lembretes', true),
   ('pausar_lembrete', 'lembretes', true),
   ('criar_habito', 'habitos', true),
   ('ajustar_frequencia', 'habitos', true),
   ('listar_foco', 'foco', false),
   ('registar_foco', 'foco', true),
   ('listar_objetivos', 'objetivos', false),
   ('criar_objetivo', 'objetivos', true),
   ('criar_marco', 'objetivos', true),
   ('concluir_marco', 'objetivos', true),
   ('listar_programa', 'programa', false),
   ('concluir_tarefa', 'programa', true),
   ('resumir_financas', 'financas', false),
   ('definir_orcamento', 'financas', true),
   ('listar_movimentos', 'movimentos', false),
   ('registar_movimento', 'movimentos', true),
   ('corrigir_movimento', 'movimentos', true),
   ('criar_despesa_fixa', 'movimentos', true),
   ('listar_projecoes', 'projetado', false),
   ('criar_projecao', 'projetado', true),
   ('abater_projecao', 'projetado', true),
   ('listar_treinos', 'treino', false),
   ('listar_refeicoes', 'dieta', false),
   ('listar_medidas', 'peso', false),
   ('listar_checkins', 'checkin', false),
   ('listar_largar', 'largar', false),
   ('listar_livros', 'leitura', false),
   ('listar_notas', 'notas', false),
   ('registar_treino', 'treino', true),
   ('registar_refeicao', 'dieta', true),
   ('registar_peso', 'peso', true),
   ('registar_checkin', 'checkin', true),
   ('registar_recaida', 'largar', true),
   ('atualizar_leitura', 'leitura', true),
   ('registar_leitura', 'leitura', true),
   ('guardar_nota', 'notas', true),
   ('guardar_destaque', 'notas', true)
 ) as catalog(name,area,mutates)
 where name=op and area=scope_name and mutates=writing
$$;
revoke all on function nexus_mcp.permission(jsonb,text,text,boolean) from public,anon,authenticated;

create or replace function nexus_mcp.read_data(u uuid, op text, a jsonb, g jsonb, today date)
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
       case when g->>'agenda'='busy' then 'Ocupado' else title end title,date,time,end_time,all_day,
       case when g->>'agenda'='busy'
         then encode(sha256(convert_to(concat_ws('/',g->>'link',ev.id),'UTF8')),'hex')
         else ev.id::text end sync_id,
       case when g->>'agenda'<>'busy' then exists(select from day_item_checks c where c.user_id=u
         and c.item_type='event' and c.item_id=ev.id and c.date=ev.date and c.completed) end done
     from agenda_events ev where user_id=u and date between s and e order by date,time,ev.id limit 26 offset pos
   ) x;
 elsif op='listar_habitos' then
   select jsonb_agg(x) into r from (
     select h.id,d data,l.id registo_id,h.name,h.area,h.difficulty,h.time_window,h.days,coalesce(l.completed,false) done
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
    select m.id,m.title,m.date,coalesce(m.date,d) data,c.id registo_id,m.time,m.days,coalesce(c.completed,false) done from reminders m
    left join day_item_checks c on c.user_id=u and c.item_type='reminder' and c.item_id=m.id and c.date=d
    where m.user_id=u and m.active and
     ((m.date<=d and (m.completed_at is null or c.completed)) or
      (m.date is null and extract(dow from d)::int::text=any(m.days)))
     and (not (a?'estado') or coalesce(c.completed,false)=(a->>'estado'='feito'))
    order by m.time,m.id limit 26 offset pos) x;
 elsif op='listar_foco' then
   select jsonb_agg(jsonb_build_object('id',id,'data',date,'estado','feito','minutos',duration,'tarefa',task)) into r from focus_sessions where user_id=u and date=d;
 elsif op='listar_objetivos' then
   select jsonb_agg(x) into r from (select o.id,o.title,o.area,o.start_date,o.start_date data,o.end_date,o.progress,o.status,o.status estado,
    (select jsonb_agg(jsonb_build_object('id',m.id,'titulo',m.title,'feito',m.done,'estado',case when m.done then 'feito' else 'pendente' end,
      'data',coalesce(m.due_date,m.created_at::date),'prazo',m.due_date))
     from goal_milestones m where m.user_id=u and m.goal_id=o.id) marcos
    from goals_90 o where o.user_id=u order by o.end_date desc limit 50) x;
 elsif op='listar_programa' then
   select jsonb_agg(jsonb_build_object('id',t.id,'titulo',t.title,'estado',t.status,'data',p.date,'feito',t.status='completed')) into r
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
   select jsonb_agg(x) into r from (select id,date,date data,'registado' estado,type,category,amount,description,from_reserve,projection_id,recurring_id
    from transactions where user_id=u and date between s and e and (not a?'busca' or
    strpos(lower(concat_ws(' ',description,category)),lower(a->>'busca'))>0)
    order by date desc,id limit 26 offset pos) x;
   select jsonb_build_object('recorrencias',jsonb_agg(x)) into outp from (select id,created_at::date data,'ativa' estado,category,description,amount,day_of_month,type
     from recurring_rules where user_id=u and active order by id limit 50) x;
 elsif op='listar_projecoes' then
   select jsonb_agg(x) into r from (select p.id,p.person,p.direction,p.date,p.date data,p.due_date,p.amount,p.description,
    p.amount-coalesce((select sum(amount) from transactions where user_id=u and projection_id=p.id
      and type=case when p.direction='receber' then 'entrada' else 'saida' end),0) saldo
    from projections p where p.user_id=u order by p.date desc,p.id limit 100) x;
 elsif op='listar_treinos' then
   select jsonb_agg(jsonb_build_object('id',p.id,'data',d,'registo_id',t.id,'titulo',p.title,'feito',coalesce(t.completed,false))) into r
    from training_plans p left join training_entries t on t.user_id=u and t.training_plan_id=p.id and t.date=d where p.user_id=u;
 elsif op='listar_refeicoes' then
   select jsonb_agg(jsonb_build_object('id',p.id,'data',d,'titulo',p.title,
    'registos',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'data',m.date,'refeicao',m.meal_key,
      'feito',m.completed,'estado',case when m.completed then 'feito' else 'pendente' end) order by m.meal_key)
      from diet_meals m where m.diet_plan_id=p.id and m.user_id=u and m.date=d),'[]'),
    'refeicoes',
    (select jsonb_object_agg(meal_key,completed) from diet_meals where diet_plan_id=p.id and user_id=u and date=d)))
    into r from diet_plans p where p.user_id=u;
 elsif op='listar_medidas' then
   select jsonb_agg(jsonb_build_object('id',id,'data',date,'estado','registado','kg',weight_kg) order by date desc) into r from body_measurements
    where user_id=u and date between d-29 and d;
 elsif op='listar_checkins' then
   select jsonb_agg(jsonb_build_object('id',id,'data',date,'estado','registado','fase',phase,'energia',energy,'humor',mood)) into r from checkins where user_id=u and date=d;
 elsif op='listar_largar' then
   select jsonb_agg(jsonb_build_object('id',h.id,'data',d,'inicio',h.quit_date,'nome',h.name,
    'registos',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'data',q.date,'estado','registado') order by q.id)
     from quit_relapses q where q.user_id=u and q.quit_habit_id=h.id and q.date=d),'[]'),'dias',greatest(d-h.quit_date,0),'recorde',h.best_streak,
    'recaidas',(select count(*) from quit_relapses where user_id=u and quit_habit_id=h.id))) into r from quit_habits h where user_id=u and active;
 elsif op='listar_livros' then
   select jsonb_agg(x) into r from (select b.id,d data,b.title,b.author,p.current_page,p.progress_pct,p.furthest_page,
     coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'data',s.date,'estado','feito',
      'minutos',s.duration_minutes,'paginas',s.pages_read) order by s.id)
      from reading_sessions s where s.user_id=u and s.book_id=b.id and s.date=d),'[]') sessoes,
     (select sum(duration_minutes) from reading_sessions where user_id=u and book_id=b.id and date=d) minutos
    from books b left join book_progress p on p.user_id=u and p.book_id=b.id where b.user_id=u order by b.title,b.id limit 26 offset pos) x;
 elsif op='listar_notas' then
   select jsonb_agg(x) into r from (
    select 'nota' tipo,id,book_id,page,left(note,1000) texto,created_at from book_notes where user_id=u
    union all select 'destaque',id,book_id,page,left(excerpt,400),created_at from book_highlights where user_id=u
    order by created_at desc,id limit 26 offset pos) x;
 else raise exception 'operation'; end if;
 r:=coalesce(r,'[]');
 if op in ('listar_agenda','listar_lembretes','listar_livros','listar_notas','listar_movimentos') and jsonb_array_length(r)>25 then
   outp:=outp||jsonb_build_object('cursor',pos+25); r:=r-25;
 end if;
 -- Campos aditivos. Mantêm-se os nomes antigos e os IDs dos alvos de escrita.
 if op='listar_notas' then
   select coalesce(jsonb_agg(v||jsonb_build_object('data',((v->>'created_at')::timestamptz at time zone
    coalesce(g->>'tz','UTC'))::date,'estado','registado') order by n),'[]') into r
    from jsonb_array_elements(r) with ordinality as items(v,n);
 elsif op in ('listar_agenda','listar_habitos','listar_lembretes','listar_treinos','listar_livros',
              'listar_refeicoes','listar_largar','listar_projecoes') then
   select coalesce(jsonb_agg(v||jsonb_build_object('data',coalesce(v->'data',v->'date'),
    'estado',case
     when op='listar_agenda' and g->>'agenda'='busy' then 'ocupado'
     when op='listar_projecoes' then case when (v->>'saldo')::numeric<=0 then 'liquidada' else 'pendente' end
     when op='listar_livros' then case when jsonb_array_length(v->'sessoes')>0 then 'feito' else 'pendente' end
     when op='listar_largar' then case when jsonb_array_length(v->'registos')>0 then 'recaida' else 'ativo' end
     when op='listar_refeicoes' then case when jsonb_array_length(v->'registos')>0 then 'com_registos' else 'pendente' end
     when coalesce((v->>'done')::boolean,(v->>'feito')::boolean,false) then 'feito'
     else 'pendente' end) order by n),'[]') into r
    from jsonb_array_elements(r) with ordinality as items(v,n);
 end if;
 return outp||jsonb_build_object('itens',r);
end $$;

create or replace function public.nexus_connector(gateway text, cmd text, p jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 u uuid:=auth.uid(); l nexus_mcp.links; q nexus_mcp.requests;
 op text:=p->>'op'; scope_name text:=p->>'area'; a jsonb:=p->'args';
 mode text; preview jsonb; ans jsonb; today date; fp text; n int;
begin
 if not exists(select 1 from nexus_mcp.config where enabled and key_hash=encode(sha256(convert_to(gateway,'UTF8')),'hex'))
 then raise insufficient_privilege; end if;
 if cmd in ('panel','allow','revoke','permissions','decision','defaults','pending_count') then
   if u is null then raise insufficient_privilege; end if;
   if cmd='defaults' then
    insert into nexus_mcp.preferences(owner_id,grants) values(u,p->'grants')
     on conflict(owner_id) do update set grants=excluded.grants;
    return '{"ok":true}';
   elsif cmd='pending_count' then
    return jsonb_build_object('count',(select count(*) from nexus_mcp.requests r
     join nexus_mcp.links c on r.link=c.id where c.owner_id=u and c.revoked is null and c.expires>now()
     and r.state='pendente' and r.expires>now()));
   elsif cmd='allow' then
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
     and link in(select id from nexus_mcp.links where owner_id=u and
       (expires<=now() or revoked is not null or nexus_mcp.requests.expires<=now()));
    return jsonb_build_object(
      'defaults',(select grants from nexus_mcp.preferences where owner_id=u),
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
   mode:=nexus_mcp.permission(l.grants,op,scope_name,cmd='prepare');
   if l.grants is distinct from p->'grants' or mode is null then return '{"error":"permissao"}'; end if;
   today:=(now() at time zone l.tz)::date;
   if cmd='read' then
    ans:=nexus_mcp.read_data(u,case when op='horarios_livres' then 'listar_agenda' else op end,
      a,jsonb_build_object('link',l.id,'tz',l.tz,'agenda',case when op='horarios_livres' then 'busy' else mode end),today);
    insert into nexus_mcp.log values(l.id,op,now(),'leitura');
    return ans;
   end if;
   if mode not in ('ask','auto') then return '{"error":"permissao"}'; end if;
   fp:=encode(sha256(convert_to(a::text,'UTF8')),'hex');
   select * into q from nexus_mcp.requests where link=l.id and key=a->>'pedido';
   if found then
    if q.action<>op or q.fingerprint<>fp then return '{"error":"pedido_reutilizado"}'; end if;
    return jsonb_build_object('estado',case when q.state='pendente' and q.expires<=now() then 'expirado' else q.state end,'id',q.id);
   end if;
   if mode='ask' and (select count(*) from nexus_mcp.requests where link=l.id and state='pendente' and expires>now())>=5 then return '{"error":"limite_pendentes"}'; end if;
   preview:=nexus_mcp.change_data(u,op,a,today,false,null);
   if preview?'error' then return preview; end if;
   insert into nexus_mcp.requests(link,key,action,area,args,fingerprint,before_state) values(l.id,a->>'pedido',op,scope_name,a,fp,preview)
    returning * into q;
   if preview->>'igual'='true' then q.state:='sem_alteracao';
   elsif mode='auto' and coalesce((preview->>'duplicados')::int,0)>0 then q.state:='possivel_duplicado';
   elsif mode='auto' and coalesce((preview->>'conflitos')::int,0)>0 then q.state:='conflito';
   elsif mode='ask' then
    insert into nexus_mcp.log values(l.id,op,now(),'pendente');
    return jsonb_build_object('estado','pendente','id',q.id,'expira',q.expires,'previa',preview,'alteracao',a);
   end if;
 else raise insufficient_privilege; end if;

 -- Esta secção só é alcançada pela decisão do titular ou por uma ação automática autorizada.
 today:=(now() at time zone l.tz)::date;
 if q.expires<=now() then q.state:='expirado'; end if;
 if q.state='pendente' then
   if nexus_mcp.permission(l.grants,q.action,q.area,true) is null then return '{"error":"permissao"}'; end if;
   perform pg_advisory_xact_lock(hashtextextended(u::text,0));
   preview:=nexus_mcp.change_data(u,q.action,q.args,today,false,q.id);
   if preview is distinct from q.before_state then q.state:='desatualizado';
   else
    -- As RPCs da aplicação exigem uma sessão do utilizador. No fluxo automático
    -- o titular provém exclusivamente da ligação OAuth já validada. A prévia
    -- acima bloqueou a projeção e voltou a conferir saldo e titular.
    if cmd='prepare' and q.action in ('criar_projecao','abater_projecao') then
      if mode is distinct from 'auto' or (q.args->>'valor')::numeric is null
         or (q.args->>'valor')::numeric not between 0.01 and 99999999.99
         or (q.args->>'valor')::numeric<>round((q.args->>'valor')::numeric,2)
      then raise exception 'valor inválido'; end if;
      if q.action='criar_projecao' then
        insert into public.projections(id,user_id,direction,person,reason,amount,date,due_date)
          values(q.id,u,q.args->>'direcao',q.args->>'pessoa','outro',(q.args->>'valor')::numeric,
            (q.args->>'data')::date,(q.args->>'vencimento')::date);
      else
        insert into public.transactions(id,user_id,projection_id,type,category,description,amount,date)
          select q.id,u,pr.id,case when pr.direction='receber' then 'entrada' else 'saida' end,
            'Projetado',pr.person||case when pr.direction='receber' then ' · recebido' else ' · pago' end,
            (q.args->>'valor')::numeric,(q.args->>'data')::date
          from public.projections pr where pr.id=(q.args->>'id')::uuid and pr.user_id=u
           and (preview->>'novo_saldo')::numeric>=0;
        if not found then raise exception 'saldo alterado'; end if;
      end if;
    elsif nexus_mcp.change_data(u,q.action,q.args,today,true,q.id) is distinct from preview then
      raise exception 'stale preview';
    end if;
    q.state:='executado';
   end if;
 end if;
 update nexus_mcp.requests set args=null,before_state=null,state=q.state where id=q.id;
 insert into nexus_mcp.log values(l.id,q.action,now(),q.state);
 return jsonb_build_object('estado',q.state,'id',q.id);
end $$;
