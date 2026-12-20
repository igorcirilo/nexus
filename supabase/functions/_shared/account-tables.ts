// Ordem filhos → pais para respeitar foreign keys mesmo sem ON DELETE CASCADE.
export const USER_DATA_TABLES = [
  // Hábitos & rotina
  'habit_logs',
  'habits',
  'checkins',
  'focus_sessions',
  'user_badges',
  // Objetivos
  'goal_milestones',
  'goals_90',
  // Agenda & lembretes
  'reminders',
  'agenda_events',
  'day_item_checks',
  // Finanças
  'transactions',
  'projections',
  'recurring_rules',
  // Avaliações / áreas da vida
  'life_area_scores',
  // Corpo (saúde — dados sensíveis)
  'body_measurements',
  'training_entries',
  'training_plans',
  'diet_meals',
  'diet_plans',
  // Leitura
  'book_bookmarks',
  'book_highlights',
  'book_notes',
  'book_progress',
  'reading_sessions',
  'reading_preferences',
  'books',
  // Largar vícios
  'quit_relapses',
  'quit_habits',
  // Programa
  'program_tasks',
  'programs',
  'user_assessments',
  // Gamificação / ligas
  'weekly_challenges',
  'weekly_league_snapshots',
  // Notificações
  'push_subscriptions',
] as const
