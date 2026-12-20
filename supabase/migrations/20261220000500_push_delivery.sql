-- Uma tentativa por dispositivo, origem e minuto do calendário local.
-- Sem conteúdo, URL de push ou chaves na tabela. A reposição do Perfil e a
-- eliminação de conta apagam as subscrições e, por cascata, estas reservas.
create table public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  source_kind text not null check (source_kind in ('reminder', 'event', 'habit')),
  source_id uuid not null,
  local_day date not null,
  local_time time not null check (extract(second from local_time) = 0),
  state text not null default 'reserved'
    check (state in ('reserved', 'accepted', 'rejected', 'unknown', 'expired')),
  reserved_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (subscription_id, source_kind, source_id, local_day, local_time)
);
alter table public.push_deliveries enable row level security;
revoke all on public.push_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.push_deliveries to service_role;

-- Verificar novamente a subscrição e a origem antes de devolver os dados de
-- transporte. Concorrentes que perderem a disputa não recebem autorização.
create function public.claim_push_delivery(
  p_owner uuid, p_subscription uuid, p_kind text, p_source uuid,
  p_day date, p_time time
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  device public.push_subscriptions%rowtype;
  claim_id uuid;
begin
  select * into device from public.push_subscriptions
    where id = p_subscription and user_id = p_owner for share;
  if not found then return null; end if;

  if p_kind = 'reminder' then
    perform 1 from public.reminders where id = p_source and user_id = p_owner
      and active and completed_at is null and left(time,5) = to_char(p_time,'HH24:MI')
      and (date = p_day or (date is null and extract(dow from p_day)::int::text = any(days)));
  elsif p_kind = 'event' then
    perform 1 from public.agenda_events where id = p_source and user_id = p_owner
      and date = p_day and (all_day or to_char(time,'HH24:MI') = to_char(p_time,'HH24:MI'));
  elsif p_kind = 'habit' then
    perform 1 from public.habits h where h.id = p_source and h.user_id = p_owner
      and h.active and (coalesce(cardinality(h.days),0) = 0 or extract(dow from p_day)::int = any(h.days))
      and lpad(substring(h.time_window from '[0-9]{1,2}:[0-9]{2}'),5,'0') = to_char(p_time,'HH24:MI')
      and not exists (select 1 from public.habit_logs l where l.habit_id = h.id
        and l.user_id = p_owner and l.date = p_day and l.completed);
  else
    raise exception 'Origem inválida';
  end if;
  if not found then return null; end if;

  delete from public.push_deliveries where subscription_id = p_subscription
    and reserved_at < now() - interval '7 days';
  insert into public.push_deliveries(subscription_id, source_kind, source_id, local_day, local_time)
    values (p_subscription, p_kind, p_source, p_day, p_time)
    on conflict (subscription_id, source_kind, source_id, local_day, local_time) do nothing
    returning id into claim_id;
  if not found then return null; end if;

  return jsonb_build_object('id',claim_id, 'endpoint',device.endpoint,
    'p256dh',device.p256dh, 'auth',device.auth);
end;
$$;

-- O recibo e o marcador são confirmados na mesma transação. Não manter uma
-- transação aberta durante o pedido ao fornecedor. Uma resposta incerta
-- conserva a reserva, mesmo que a função seja chamada de novo no mesmo minuto.
create function public.finish_push_delivery(
  p_owner uuid, p_claim uuid, p_state text, p_expired_endpoint text default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  receipt public.push_deliveries%rowtype;
begin
  if p_state is null or p_state not in ('accepted','rejected','unknown','expired') then
    raise exception 'Resultado inválido';
  end if;
  update public.push_deliveries d set state = p_state, finished_at = now()
    from public.push_subscriptions s where d.id = p_claim and d.state = 'reserved'
      and d.subscription_id = s.id and s.user_id = p_owner
    returning d.* into receipt;
  if not found then return false; end if;

  if p_state = 'expired' then
    delete from public.push_subscriptions where id = receipt.subscription_id
      and user_id = p_owner and endpoint = p_expired_endpoint;
  elsif p_state = 'accepted' then
    if receipt.source_kind = 'reminder' then
      update public.reminders set last_sent_at = greatest(last_sent_at, receipt.finished_at)
        where id = receipt.source_id and user_id = p_owner;
    elsif receipt.source_kind = 'event' then
      update public.agenda_events set notified_at = coalesce(notified_at, receipt.finished_at)
        where id = receipt.source_id and user_id = p_owner;
    else
      update public.habits set last_notified_at = greatest(last_notified_at, receipt.finished_at)
        where id = receipt.source_id and user_id = p_owner;
    end if;
  end if;
  return true;
end;
$$;

revoke all on function public.claim_push_delivery(uuid,uuid,text,uuid,date,time),
  public.finish_push_delivery(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.claim_push_delivery(uuid,uuid,text,uuid,date,time),
  public.finish_push_delivery(uuid,uuid,text,text) to service_role;
