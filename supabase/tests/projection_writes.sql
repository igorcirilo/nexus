-- Apenas numa base de ensaio descartável, depois das migrações.
begin;
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000001','a@example.invalid'),
 ('00000000-0000-4000-8000-000000000002','b@example.invalid');

-- Simular uma recusa na segunda escrita de cada operação.
create function pg_temp.projection_failure() returns trigger language plpgsql as $$
begin
  if current_setting('test.fail_at', true) = tg_op then
    raise exception 'Falha induzida';
  end if;
  return new;
end $$;
create trigger reject_opening before insert or update on public.transactions
  for each row execute function pg_temp.projection_failure();
create trigger reject_delete before delete on public.projections
  for each row when (current_setting('test.fail_at', true) = 'DELETE')
  execute function pg_temp.projection_failure();

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  a uuid := auth.uid();
  b uuid := '00000000-0000-4000-8000-000000000002';
  loan uuid := gen_random_uuid();
  payment uuid := gen_random_uuid();
  shared_bill uuid := gen_random_uuid();
  debt uuid := gen_random_uuid();
  snapshot jsonb;
begin
  perform set_config('test.fail_at','INSERT',true);
  begin
    perform public.save_projection(a,loan,false,'receber','Ana','emprestimo',null,100,current_date,null,true);
    raise exception 'Esperava recusa de abertura';
  exception when others then
    if sqlerrm <> 'Falha induzida' then raise; end if;
  end;
  assert (select count(*)=0 from public.projections where id=loan);
  assert (select count(*)=0 from public.transactions where projection_id=loan);
  perform set_config('test.fail_at','',true);

  for i in 1..2 loop
    assert public.save_projection(a,loan,false,'receber','Ana','emprestimo',null,100,current_date,null,true)=loan;
  end loop;
  assert (select count(*)=1 and sum(amount)=100 from public.transactions
          where projection_id=loan and type='saida' and category='Projetado');
  begin
    perform public.save_projection(a,loan,false,'receber','Ana','emprestimo',null,120,current_date,null,true);
    raise exception 'Esperava conflito de pedido';
  exception when sqlstate 'P0409' then null;
  end;

  perform set_config('test.fail_at','UPDATE',true);
  begin
    perform public.save_projection(a,loan,true,'receber','Ana','emprestimo',null,110,current_date,null,false);
    raise exception 'Esperava recusa da edição';
  exception when others then
    if sqlerrm <> 'Falha induzida' then raise; end if;
  end;
  assert (select amount=100 from public.projections where id=loan);
  perform set_config('test.fail_at','',true);

  for i in 1..2 loop
    assert public.settle_projection(a,loan,payment,30,current_date,100)=payment;
  end loop;
  assert (select count(*)=2 from public.transactions where projection_id=loan);
  assert (select amount from public.projections where id=loan) -
         (select sum(amount) from public.transactions where projection_id=loan and type='entrada') = 70;
  begin
    perform public.settle_projection(a,loan,gen_random_uuid(),30,current_date,100);
    raise exception 'Esperava recusa de saldo desatualizado';
  exception when sqlstate 'P0409' then null;
  end;
  begin
    perform public.settle_projection(a,loan,gen_random_uuid(),71,current_date,70);
    raise exception 'Esperava recusa de excesso';
  exception when sqlstate 'P0409' then null;
  end;
  snapshot := public.projection_ledger(a);
  assert jsonb_array_length(snapshot->'projections')=1;
  assert jsonb_array_length(snapshot->'movements')=2;

  perform public.save_projection(a,loan,true,'receber','Ana','emprestimo','nota',120,current_date-1,null,false);
  assert (select amount=120 and date=current_date-1 and description='Ana · nota'
          from public.transactions where projection_id=loan and type='saida');
  assert (select amount=30 from public.transactions where id=payment);
  perform public.save_projection(a,shared_bill,false,'receber','Ana','divisao',null,40,current_date,null,false);
  perform public.save_projection(a,shared_bill,true,'receber','Ana','divisao',null,45,current_date,null,false);
  assert not exists(select 1 from public.transactions where projection_id=shared_bill);
  perform public.save_projection(a,debt,false,'pagar','Rui','emprestimo',null,50,current_date,null,true);
  perform public.settle_projection(a,debt,gen_random_uuid(),50,current_date,50);
  assert (select count(*)=1 from public.transactions where projection_id=debt and type='entrada');
  assert (select count(*)=1 from public.transactions where projection_id=debt and type='saida');

  perform set_config('request.jwt.claim.sub', b::text, true);
  assert public.projection_ledger(a) is null;
  assert jsonb_array_length(public.projection_ledger(b)->'projections')=0;
  perform set_config('request.jwt.claim.sub', a::text, true);

  perform set_config('test.fail_at','DELETE',true);
  begin
    perform public.delete_projection(a,loan);
    raise exception 'Esperava recusa da eliminação';
  exception when others then
    if sqlerrm <> 'Falha induzida' then raise; end if;
  end;
  assert (select count(*)=2 from public.transactions where projection_id=loan);
  perform set_config('test.fail_at','',true);
  perform public.delete_projection(a,loan);
  assert not exists(select 1 from public.projections where id=loan);
  assert not exists(select 1 from public.transactions where projection_id=loan);
  assert (select count(*)=2 from public.transactions where projection_id=debt);
end $$;
rollback;
