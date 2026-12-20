-- Reposição do progresso. Mantém autenticação, nome, avatar e data de criação.
-- Um marcador permite confirmar a operação mesmo após perda da resposta.
alter table public.profiles add column if not exists reset_id uuid;

create policy weekly_league_delete_own on public.weekly_league_snapshots
  for delete to authenticated using (auth.uid() = user_id);

create or replace function public.reset_my_progress(
  p_user_id uuid, p_request_id uuid, p_previous_id uuid
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  previous_id uuid;
begin
  if owner_id is null or owner_id is distinct from p_user_id or p_request_id is null then
    raise exception 'Sessão inválida';
  end if;

  select reset_id into strict previous_id from public.profiles where id = owner_id for update;
  if previous_id = p_request_id then return previous_id; end if;
  if previous_id is distinct from p_previous_id then
    raise exception 'O perfil já foi reposto. Atualiza a página.';
  end if;

  -- Desligar o programa antes de apagar programs e user_assessments.
  update public.profiles set
    reset_id = p_request_id, xp_total = 0, level = 1, title = 'Recruta',
    streak_current = 0, streak_best = 0, streak_last_date = null,
    streak_freeze_used_week = null, last_login_bonus = null, mission_today = null,
    energy_today = 5, onboarded = false, habit_level = null, program_id = null,
    onboarding_version = null, initial_score = null, current_score = null,
    age = null, sex = null, weight_kg = null, height_cm = null, goal_weight = null,
    water_goal_ml = null, workouts_per_week = null, sleep_goal_h = null,
    read_pages_day = null, goal_90_personal = null, goal_90_career = null,
    goal_90_health = null, xp_weekly_goal = null, completion_pct_goal = null,
    fin_current_savings = 0, fin_monthly_save = null, fin_reserve_goal = null,
    fin_debt_goal = null, fin_budgets = '{}', fin_savings_base = 0,
    fin_categories = '[]', fin_fixed_cats = '[]'
  where id = owner_id;
  if not found then raise exception 'Perfil indisponível'; end if;

  delete from public.habit_logs where user_id = owner_id;
  delete from public.habits where user_id = owner_id;
  delete from public.checkins where user_id = owner_id;
  delete from public.focus_sessions where user_id = owner_id;
  delete from public.user_badges where user_id = owner_id;
  delete from public.goal_milestones where user_id = owner_id;
  delete from public.goals_90 where user_id = owner_id;
  delete from public.reminders where user_id = owner_id;
  delete from public.agenda_events where user_id = owner_id;
  delete from public.day_item_checks where user_id = owner_id;
  delete from public.transactions where user_id = owner_id;
  delete from public.projections where user_id = owner_id;
  delete from public.recurring_rules where user_id = owner_id;
  delete from public.life_area_scores where user_id = owner_id;
  delete from public.body_measurements where user_id = owner_id;
  delete from public.training_entries where user_id = owner_id;
  delete from public.training_plans where user_id = owner_id;
  delete from public.diet_meals where user_id = owner_id;
  delete from public.diet_plans where user_id = owner_id;
  delete from public.book_bookmarks where user_id = owner_id;
  delete from public.book_highlights where user_id = owner_id;
  delete from public.book_notes where user_id = owner_id;
  delete from public.book_progress where user_id = owner_id;
  delete from public.reading_sessions where user_id = owner_id;
  delete from public.reading_preferences where user_id = owner_id;
  delete from public.books where user_id = owner_id;
  delete from public.quit_relapses where user_id = owner_id;
  delete from public.quit_habits where user_id = owner_id;
  delete from public.program_tasks where user_id = owner_id;
  delete from public.programs where user_id = owner_id;
  delete from public.user_assessments where user_id = owner_id;
  delete from public.weekly_challenges where user_id = owner_id;
  delete from public.weekly_league_snapshots where user_id = owner_id;
  delete from public.push_subscriptions where user_id = owner_id;

  return p_request_id;
end;
$$;

revoke all on function public.reset_my_progress(uuid, uuid, uuid) from public;
grant execute on function public.reset_my_progress(uuid, uuid, uuid) to authenticated;
