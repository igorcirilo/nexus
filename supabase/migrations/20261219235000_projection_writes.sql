-- Projetado. As chaves primárias são também os identificadores de pedido.
-- Sem reescrita de dados ou alteração das políticas existentes.
create or replace function public.projection_ledger(p_user_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when auth.uid() = p_user_id then jsonb_build_object(
    'projections', coalesce((
      select jsonb_agg(p order by p.date desc, p.id)
      from public.projections p where p.user_id = p_user_id
    ), '[]'),
    'movements', coalesce((
      select jsonb_agg(t order by t.date desc, t.id) from (
        select id, date, type, amount, description, projection_id
        from public.transactions where user_id = p_user_id and projection_id is not null
      ) t
    ), '[]')
  ) end;
$$;

create or replace function public.save_projection(
  p_user_id uuid, p_id uuid, p_edit boolean, p_direction text, p_person text,
  p_reason text, p_description text, p_amount numeric, p_date date,
  p_due_date date, p_open_account boolean
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  opening_type text := case when p_direction = 'receber' then 'saida' else 'entrada' end;
  label text := concat_ws(' · ', p_person, p_description);
  existing public.projections%rowtype;
  affected integer;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception 'Sessão inválida';
  end if;
  if p_id is null or p_edit is null or p_open_account is null or
     p_amount is null or p_amount <= 0 or p_amount > 99999999.99 or p_amount <> round(p_amount, 2) then
    raise exception 'Pedido inválido';
  end if;

  if not p_edit then
    insert into public.projections(id, user_id, direction, person, reason, description, amount, date, due_date)
    values (p_id, owner_id, p_direction, p_person, p_reason, p_description, p_amount, p_date, p_due_date)
    on conflict (id) do nothing;
    if found then
      if p_open_account then
        insert into public.transactions(user_id, projection_id, type, category, description, amount, date)
        values (owner_id, p_id, opening_type, 'Projetado', label, p_amount, p_date);
      end if;
      return p_id;
    end if;
  end if;

  select * into strict existing from public.projections
    where id = p_id and user_id = owner_id for update;

  -- Uma repetição só confirma o mesmo pedido. Nunca converte criação em edição.
  if not p_edit then
    if (existing.direction, existing.person, existing.reason, existing.description,
        existing.amount, existing.date, existing.due_date)
       is distinct from (p_direction, p_person, p_reason, p_description, p_amount, p_date, p_due_date)
       or p_open_account is distinct from exists (
         select 1 from public.transactions where user_id = owner_id and projection_id = p_id
           and type = opening_type and amount = p_amount and date = p_date and category = 'Projetado'
       ) then
      raise exception 'Pedido já registado com outros dados' using errcode = 'P0409';
    end if;
    return p_id;
  end if;

  if existing.direction is distinct from p_direction then raise exception 'Direção inválida'; end if;
  update public.projections set person = p_person, reason = p_reason, description = p_description,
    amount = p_amount, date = p_date, due_date = p_due_date
    where id = p_id and user_id = owner_id;
  if not found then raise exception 'Projeção indisponível'; end if;

  -- Uma conta dividida sem abertura deve continuar sem movimento associado.
  update public.transactions set amount = p_amount, date = p_date, description = label
    where user_id = owner_id and projection_id = p_id and type = opening_type;
  get diagnostics affected = row_count;
  if affected > 1 then raise exception 'Aberturas ambíguas'; end if;
  return p_id;
end;
$$;

create or replace function public.settle_projection(
  p_user_id uuid, p_projection_id uuid, p_id uuid, p_amount numeric, p_date date,
  p_expected_balance numeric
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  item public.projections%rowtype;
  movement_type text;
  balance numeric;
begin
  if owner_id is null or owner_id is distinct from p_user_id then raise exception 'Sessão inválida'; end if;
  if p_id is null or p_date is null or p_amount is null or p_amount <= 0
     or p_amount <> round(p_amount, 2) then raise exception 'Abatimento inválido'; end if;

  -- Serializa abatimentos da mesma dívida. Confirmar uma repetição antes de
  -- comparar o saldo, pois o primeiro pedido já o terá alterado.
  select * into strict item from public.projections
    where id = p_projection_id and user_id = owner_id for update;
  movement_type := case when item.direction = 'receber' then 'entrada' else 'saida' end;
  if exists (select 1 from public.transactions where id = p_id and user_id = owner_id
      and projection_id = p_projection_id and type = movement_type and amount = p_amount and date = p_date) then
    return p_id;
  end if;
  select item.amount - coalesce(sum(amount),0) into balance
    from public.transactions where projection_id = p_projection_id
    and user_id = owner_id and type = movement_type;
  if balance is distinct from p_expected_balance or p_amount > balance then
    raise exception 'Saldo alterado' using errcode = 'P0409';
  end if;
  insert into public.transactions(id, user_id, projection_id, type, category, description, amount, date)
    values (p_id, owner_id, p_projection_id, movement_type, 'Projetado',
      item.person || case when item.direction = 'receber' then ' · recebido' else ' · pago' end,
      p_amount, p_date);
  return p_id;
end;
$$;

create or replace function public.delete_projection(p_user_id uuid, p_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or owner_id is distinct from p_user_id then raise exception 'Sessão inválida'; end if;
  perform 1 from public.projections where id = p_id and user_id = owner_id for update;
  if not found then raise exception 'Projeção indisponível'; end if;
  delete from public.transactions where projection_id = p_id and user_id = owner_id;
  delete from public.projections where id = p_id and user_id = owner_id;
  if not found then raise exception 'Eliminação não confirmada'; end if;
  return p_id;
end;
$$;

revoke all on function public.projection_ledger(uuid),
  public.save_projection(uuid,uuid,boolean,text,text,text,text,numeric,date,date,boolean),
  public.settle_projection(uuid,uuid,uuid,numeric,date,numeric),
  public.delete_projection(uuid,uuid) from public;
grant execute on function public.projection_ledger(uuid),
  public.save_projection(uuid,uuid,boolean,text,text,text,text,numeric,date,date,boolean),
  public.settle_projection(uuid,uuid,uuid,numeric,date,numeric),
  public.delete_projection(uuid,uuid) to authenticated;
