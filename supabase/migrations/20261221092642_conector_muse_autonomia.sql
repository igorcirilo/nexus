-- As preferências são propostas no próximo consentimento. Não criam ligações.
create table nexus_mcp.preferences (
 owner_id uuid primary key references auth.users on delete cascade,
 grants jsonb not null
);
alter table nexus_mcp.preferences enable row level security;
revoke all on nexus_mcp.preferences from public,anon,authenticated;

-- Verificar o catálogo também no servidor de dados. Uma ferramenta desconhecida
-- ou uma operação fora do seu nível de autonomia fica sem acesso.
create function nexus_mcp.permission(g jsonb, op text, scope_name text, writing boolean)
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
   when writing and safe and g->>'nivel'='autonoma' and g->>op='auto' then 'auto'
 end
 from (values
   ('listar_agenda', 'agenda', false, false),
   ('listar_habitos', 'habitos', false, false),
   ('listar_lembretes', 'lembretes', false, false),
   ('registar_habito', 'habitos', true, true),
   ('criar_lembrete', 'lembretes', true, true),
   ('concluir_lembrete', 'lembretes', true, true),
   ('criar_evento', 'agenda', true, true),
   ('rever_semana', 'habitos', false, false),
   ('horarios_livres', 'agenda', false, false),
   ('reagendar_evento', 'agenda', true, true),
   ('criar_recorrencia', 'lembretes', true, true),
   ('editar_lembrete', 'lembretes', true, true),
   ('pausar_lembrete', 'lembretes', true, true),
   ('criar_habito', 'habitos', true, true),
   ('ajustar_frequencia', 'habitos', true, true),
   ('listar_foco', 'foco', false, false),
   ('registar_foco', 'foco', true, true),
   ('listar_objetivos', 'objetivos', false, false),
   ('criar_objetivo', 'objetivos', true, true),
   ('criar_marco', 'objetivos', true, true),
   ('concluir_marco', 'objetivos', true, true),
   ('listar_programa', 'programa', false, false),
   ('concluir_tarefa', 'programa', true, true),
   ('resumir_financas', 'financas', false, false),
   ('definir_orcamento', 'financas', true, false),
   ('listar_movimentos', 'movimentos', false, false),
   ('registar_movimento', 'movimentos', true, false),
   ('corrigir_movimento', 'movimentos', true, false),
   ('criar_despesa_fixa', 'movimentos', true, false),
   ('listar_projecoes', 'projetado', false, false),
   ('criar_projecao', 'projetado', true, false),
   ('abater_projecao', 'projetado', true, false),
   ('listar_treinos', 'treino', false, false),
   ('listar_refeicoes', 'dieta', false, false),
   ('listar_medidas', 'peso', false, false),
   ('listar_checkins', 'checkin', false, false),
   ('listar_largar', 'largar', false, false),
   ('listar_livros', 'leitura', false, false),
   ('listar_notas', 'notas', false, false),
   ('registar_treino', 'treino', true, false),
   ('registar_refeicao', 'dieta', true, false),
   ('registar_peso', 'peso', true, false),
   ('registar_checkin', 'checkin', true, false),
   ('registar_recaida', 'largar', true, false),
   ('atualizar_leitura', 'leitura', true, true),
   ('registar_leitura', 'leitura', true, true),
   ('guardar_nota', 'notas', true, false),
   ('guardar_destaque', 'notas', true, false)
 ) as catalog(name,area,mutates,safe)
 where name=op and area=scope_name and mutates=writing
$$;
revoke all on function nexus_mcp.permission(jsonb,text,text,boolean) from public,anon,authenticated;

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
      a,jsonb_build_object('agenda',case when op='horarios_livres' then 'busy' else mode end),today);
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
   if (select count(*) from nexus_mcp.requests where link=l.id and state='pendente' and expires>now())>=5 then return '{"error":"limite_pendentes"}'; end if;
   preview:=nexus_mcp.change_data(u,op,a,today,false,null);
   if preview?'error' then return preview; end if;
   insert into nexus_mcp.requests(link,key,action,area,args,fingerprint,before_state) values(l.id,a->>'pedido',op,scope_name,a,fp,preview)
    returning * into q;
   if preview->>'igual'='true' then q.state:='sem_alteracao';
   elsif mode<>'auto' or coalesce((preview->>'duplicados')::int,0)>0
      or coalesce((preview->>'conflitos')::int,0)>0 then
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
