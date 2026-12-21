import { buildMonthSummary, buildBudgetSummary, categoryTotals, FinTx, reserveFlow } from '@/lib/finance'
import { buildDayPlan, PlannerInput } from '@/lib/day-planner'
import { Args } from './catalogo'
import { uniqueLocalTime } from './time'

const minutes = (value: unknown) => Number(String(value).slice(0, 2)) * 60 + Number(String(value).slice(3, 5))
const clock = (value: number) =>
  String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')
export function freeSlots(data: Args, a: Args) {
  const events = data.itens as Args[]
  if (
    data.cursor ||
    events.some((e) => !e.all_day && (!e.time || !e.end_time || minutes(e.end_time) <= minutes(e.time)))
  )
    return { error: 'agenda_incompleta' }
  const slots = []
  if (!events.some((e) => e.all_day)) {
    let start = minutes(a.hora)
    const length = Number(a.minutos)
    for (const event of [...events, { time: a.fim, end_time: a.fim }]) {
      const end = Math.min(minutes(event.time), minutes(a.fim))
      if (start + length <= end) slots.push({ inicio: clock(start), fim: clock(start + length) })
      start = Math.max(start, minutes(event.end_time))
      if (slots.length === 3) break
    }
  }
  return { opcoes: slots }
}
export function summary(op: string, v: Args, a: Args, date: string, tz: string): Args {
  if (v.error) return v
  if (op === 'horarios_livres') {
    if (v.cursor) return { error: 'agenda_incompleta' }
    const events = v.itens as Args[]
    const propostas: Args[] = []
    const incompletos: string[] = []
    for (let i = 0; i < (a.semana ? 7 : 1); i++) {
      const day = new Date(Date.parse(date) + i * 86400000).toISOString().slice(0, 10)
      const slots = freeSlots({ itens: events.filter((e) => e.date === day) }, a)
      if (!slots.opcoes) {
        incompletos.push(day)
        continue
      }
      for (const slot of slots.opcoes) {
        if (!uniqueLocalTime(day, slot.inicio, tz) || !uniqueLocalTime(day, slot.fim, tz)) continue
        propostas.push({ titulo: a.titulo ?? 'Foco', data: day, hora: slot.inicio, fim: slot.fim })
        if (a.semana) break
      }
    }
    return { propostas, dias_sem_confirmacao: incompletos, estado: 'sugestao_sem_reserva' }
  }
  if (op === 'resumir_financas') {
    const txs = ((v.totais ?? []) as (FinTx & { periodo: string })[]).map((t) => ({
      ...t,
      date: t.periodo === 'mes' ? date : '0000-01-01',
    }))
    const budgets = (v.orcamentos ?? {}) as Record<string, number>
    const reserva = Number(v.base ?? 0) + txs.reduce((sum, t) => sum + reserveFlow(t), 0)
    return {
      mes: date.slice(0, 7),
      moeda: 'EUR',
      ...buildMonthSummary(txs, date, date),
      reserva: Number(reserva.toFixed(2)),
      orcamentos: buildBudgetSummary(budgets, categoryTotals(txs, date, date), Object.keys(budgets)).rows,
    }
  }
  if (op === 'rever_semana') {
    const cutoff = new Date(Date.parse(date) - 6 * 86400000).toISOString().slice(0, 10)
    const period = (current: boolean) => {
      let previstos = 0,
        feitos = 0
      for (const row of v.itens as Args[])
        if (String(row.date) >= cutoff === current) {
          previstos += Number(row.previstos)
          feitos += Number(row.feitos)
        }
      return { previstos, feitos, percentagem: previstos ? Math.round((feitos / previstos) * 100) : null }
    }
    return {
      ultimos_sete: period(true),
      anteriores: period(false),
      base: 'Hábitos ativos e frequência atual. Sem ocorrências previstas não há comparação.',
    }
  }
  if (op === 'resumir_dia') {
    const hour = Number(
      new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', hourCycle: 'h23', timeZone: tz }).format(
        new Date(),
      ),
    )
    const rows = (key: string) => ((v[key] as Args)?.itens ?? []) as Args[]
    const plan = buildDayPlan({
      hour,
      phase: hour < 12 ? 'manha' : hour < 18 ? 'tarde' : 'noite',
      energy: null,
      areaScores: {},
      programTasks: [],
      goals: [],
      events: rows('agenda') as unknown as PlannerInput['events'],
      habits: rows('habitos').map((h) => ({
        ...h,
        habit_logs: [{ completed: h.done, date }],
      })) as unknown as PlannerInput['habits'],
    })
    return {
      ...v,
      prioridades: [
        ...rows('lembretes')
          .filter((m) => !m.done && m.date && String(m.date) < date)
          .map((m) => m.title),
        ...plan.items.filter((i) => !i.done).map((i) => i.label),
        ...rows('lembretes')
          .filter((m) => !m.done && (!m.date || String(m.date) >= date))
          .map((m) => m.title),
      ].slice(0, 3),
    }
  }
  return v
}
