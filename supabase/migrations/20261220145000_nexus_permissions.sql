-- A leitura da vista deve respeitar as políticas das tabelas de origem.
-- A vista existe no projeto original, mas não no baseline para bases novas.
alter view if exists public.weekly_summary set (security_invoker = true);

-- Aplicar a mesma política de titular que uma atualização normal de profiles.
alter function public.update_streak(uuid) security invoker;
alter function public.update_streak(uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.recompute_level(uuid) security invoker;
alter function public.recompute_level(uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.repair_mojibake(text) set search_path = pg_catalog;
revoke execute on function public.update_streak(uuid), public.recompute_level(uuid)
  from public, anon;
grant execute on function public.update_streak(uuid), public.recompute_level(uuid)
  to authenticated, service_role;

-- Os triggers existentes continuam a executar as respetivas funções.
revoke execute on function public.handle_new_user(), public.rls_auto_enable()
  from public, anon, authenticated;

-- O Supabase pode conceder privilégios diretamente por omissão.
revoke execute on function public.reset_my_progress(uuid,uuid,uuid),
  public.projection_ledger(uuid),
  public.save_projection(uuid,uuid,boolean,text,text,text,text,numeric,date,date,boolean),
  public.settle_projection(uuid,uuid,uuid,numeric,date,numeric),
  public.delete_projection(uuid,uuid) from anon;
revoke all on public.projections from public, anon;
grant select,insert,update,delete on public.projections to authenticated, service_role;
