// Teste de renderização da página /financas com dados simulados: cobre o
// hero (balanço + projeção + comparação), o insight do dia, o aviso de gasto
// fora do orçamento, a secção Visão geral, a exportação e a sugestão de
// categoria no formulário — a cablagem que os testes puros de finance.ts
// não veem.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { createElement } from 'react'
import FinancasPage from '@/app/financas/page'

// O jsdom não tem ResizeObserver e o ResponsiveContainer do recharts exige-o.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver

const profile = {
  id: 'u1',
  fin_budgets: { Lazer: 100 },
  fin_monthly_save: null,
  fin_reserve_goal: null,
  fin_current_savings: null, // legada — a reserva deriva de fin_savings_base + movimentos
  fin_savings_base: 0,
}

// "Hoje" fixo a 15-07-2026 (só o Date é falsificado; timers/promises reais).
const TODAY = new Date('2026-07-15T10:00:00')

const txsRecentes = [
  { id: 't1', user_id: 'u1', date: '2026-07-12', type: 'saida',   category: 'Lazer',       description: null, amount: 90,   created_at: '' },
  { id: 't2', user_id: 'u1', date: '2026-07-10', type: 'saida',   category: 'Alimentação', description: null, amount: 300,  created_at: '' },
  { id: 't5', user_id: 'u1', date: '2026-07-08', type: 'entrada', category: 'Poupança',    description: null, amount: 150,  created_at: '' },
  { id: 't3', user_id: 'u1', date: '2026-07-01', type: 'entrada', category: 'Salário',     description: null, amount: 1000, created_at: '' },
  { id: 't4', user_id: 'u1', date: '2026-06-10', type: 'saida',   category: 'Alimentação', description: null, amount: 200,  created_at: '' },
]

const history = [
  { date: '2026-04-05', type: 'saida',   amount: 200,  category: 'Alimentação' },
  { date: '2026-05-05', type: 'saida',   amount: 200,  category: 'Alimentação' },
  { date: '2026-06-10', type: 'saida',   amount: 200,  category: 'Alimentação' },
  { date: '2026-06-01', type: 'entrada', amount: 1000, category: 'Salário' },
  { date: '2026-07-01', type: 'entrada', amount: 1000, category: 'Salário' },
  { date: '2026-07-08', type: 'entrada', amount: 150,  category: 'Poupança' },
  { date: '2026-07-10', type: 'saida',   amount: 300,  category: 'Alimentação' },
  { date: '2026-07-12', type: 'saida',   amount: 90,   category: 'Lazer' },
]

// r1 (Renda, dia 1) já venceu a 15/07 e não tem transação com recurring_id →
// fica pendente; r2 (Salário, dia 25) ainda não venceu.
const RULES = [
  { id: 'r1', user_id: 'u1', type: 'saida',   category: 'Habitação', description: 'Renda', amount: 650,  day_of_month: 1,  active: true, created_at: '' },
  { id: 'r2', user_id: 'u1', type: 'entrada', category: 'Salário',   description: null,    amount: 1200, day_of_month: 25, active: true, created_at: '' },
]

// Junho (mês anterior) — devolvido por getTransactionsForMonth ao navegar ‹.
const JUNE_TXS = [
  { id: 'j1', user_id: 'u1', date: '2026-06-20', type: 'saida',   category: 'Roupa',   description: 'Casaco', amount: 120, created_at: '' },
  { id: 'j2', user_id: 'u1', date: '2026-06-05', type: 'entrada', category: 'Salário', description: null,     amount: 1000, created_at: '' },
]
// Maio — fora dos 2 meses que getTransactions traz, logo só chega por
// getTransactionsForMonth.
const MAY_TXS = [
  { id: 'm1', user_id: 'u1', date: '2026-05-20', type: 'saida', category: 'Roupa', description: 'Casaco', amount: 120, created_at: '' },
]
// Resultado da pesquisa global (qualquer mês).
const SEARCH_TXS = [
  { id: 's1', user_id: 'u1', date: '2026-03-14', type: 'saida', category: 'Alimentação', description: 'Continente Braga', amount: 42, created_at: '' },
]

// Projetado: emprestei 530 à Mãe a 01/07 (previsto 10/07) e já recebi 200 →
// faltam 330, atrasado 5 dias. Movimentos só em projection_ledger
// para não mexer nos números do balanço dos outros testes.
const PROJECTIONS = [
  { id: 'p1', user_id: 'u1', direction: 'receber', person: 'Mãe', reason: 'emprestimo', description: null, amount: 530, date: '2026-07-01', due_date: '2026-07-10', created_at: '' },
]
const PROJ_TXS = [
  { id: 'pt1', date: '2026-07-01', type: 'saida',   amount: 530, description: 'Mãe', projection_id: 'p1' },
  { id: 'pt2', date: '2026-07-12', type: 'entrada', amount: 200, description: 'Mãe · recebido', projection_id: 'p1' },
]

const { rpc, toast } = vi.hoisted(() => ({
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc },
  deleteAllProjections: vi.fn(async () => ({ error: null })),
  requireUser: vi.fn(async () => ({ id: 'u1' })),
  getProfile: vi.fn(async () => profile),
  getTransactions: vi.fn(async () => txsRecentes),
  getTransactionsByMonth: vi.fn(async () => history),
  // Líquido all-time de "Poupança": coerente com o depósito t5 (150).
  getSavingsNet: vi.fn(async () => 150),
  getAllTransactions: vi.fn(async () => txsRecentes),
  saveTransaction: vi.fn(async () => ({ data: null, error: null })),
  saveTransactionsBulk: vi.fn(async () => ({ data: [], error: null })),
  updateTransaction: vi.fn(async () => ({ data: null, error: null })),
  deleteTransaction: vi.fn(async () => ({ error: null })),
  updateFinancialGoals: vi.fn(async () => ({})),
  updateBudgets: vi.fn(async () => ({})),
  updateCustomCategories: vi.fn(async () => ({})),
  updateFixedCats: vi.fn(async () => ({})),
  renameTransactionCategory: vi.fn(async () => ({ error: null })),
  getRecurringRules: vi.fn(async () => RULES),
  saveRecurringRule: vi.fn(async () => ({ data: null, error: null })),
  updateRecurringRule: vi.fn(async () => ({ data: null, error: null })),
  deleteRecurringRule: vi.fn(async () => ({ error: null })),
  getTransactionsForMonth: vi.fn(async () => MAY_TXS),
  searchTransactions: vi.fn(async () => SEARCH_TXS),
  getReminders: vi.fn(async () => []),
  saveReminder: vi.fn(async () => ({ data: null, error: null })),
  deleteReminder: vi.fn(async () => ({ data: null, error: null })),
  deleteAllTransactions: vi.fn(async () => ({ error: null })),
  deleteAllRecurringRules: vi.fn(async () => ({ error: null })),
  resetFinanceSettings: vi.fn(async () => ({ error: null })),
}))

vi.mock('@/components/Nav', () => ({ default: () => null }))
vi.mock('@/components/Toast', () => ({
  useToast: () => toast,
}))

async function renderPage() {
  // createElement em vez de JSX: o vitest deste projeto segue o tsconfig do
  // Next (jsx: preserve) e não transforma JSX em ficheiros de teste.
  render(createElement(FinancasPage))
  await waitFor(() => expect(screen.getByText(/Balanço do mês/)).toBeDefined())
}

describe('FinancasPage', () => {
  beforeEach(() => {
    // Limpa o histórico de chamadas (mantém implementações): há testes que
    // afirmam que certos escritores NÃO foram chamados (reserva derivada).
    vi.clearAllMocks()
    rpc.mockReset().mockImplementation(async (name, args) => ({
      data: name === 'projection_ledger' ? { projections: PROJECTIONS, movements: PROJ_TXS } : args.p_id,
      error: null,
    }))
    vi.useFakeTimers({ toFake: ['Date'], now: TODAY })
    localStorage.clear()
    // Marca o fecho de junho como já visto, para não abrir sozinho nos testes
    // que não são sobre ele (a data fixa é 15/07 → mês anterior = 2026-06).
    localStorage.setItem('nexus_monthclose_seen_u1', '2026-06')
  })
  afterEach(() => {
    cleanup() // desmonta o render anterior (evita DOM acumulado entre testes)
    vi.useRealTimers()
  })

  it('mostra o balanço com legenda e comparação com o mês anterior (sem projeção/ritmo no hero)', async () => {
    await renderPage()
    // balanço = 1000 − 390 − 150 (depósito, paga-te primeiro) = 460
    expect(screen.queryByText(/Saldo do mês/)).toBeNull()
    expect(screen.getByText(/o que sobrou na conta depois de gastar e poupar/)).toBeDefined()
    // a projeção "ao ritmo atual" foi removida do hero
    expect(screen.queryByText(/Ao ritmo atual/)).toBeNull()
    // gastos até dia 15: julho 390 vs. junho 200 → ▲ 95%
    expect(screen.getByText(/▲ 95% vs\./)).toBeDefined()
  })

  it('arrasta o saldo do mês anterior: começaste com X, disponível Y', async () => {
    await renderPage()
    // carryIn = 1000(jun) − 200(abr) − 200(mai) − 200(jun) = 400
    // balance(julho) = 1000 − 390 − 150(depósito) = 460; disponível = 400 + 460 = 860
    expect(screen.getByText(/Começaste julho com/)).toBeDefined()
    expect(screen.getByText('400,00 €')).toBeDefined()
    expect(screen.getByText('860,00 €')).toBeDefined()
  })

  it('destaca o insight mais relevante (orçamento de Lazer a 90%)', async () => {
    await renderPage()
    expect(screen.getByText('Insight')).toBeDefined()
    expect(screen.getByText(/de ultrapassar o orçamento de Lazer/)).toBeDefined()
  })

  it('mostra o gasto em categorias sem orçamento ao lado do gauge', async () => {
    await renderPage()
    expect(screen.getByText(/gastos em categorias sem orçamento/)).toBeDefined()
  })

  it('mostra a visão geral: top categorias e 6 meses', async () => {
    await renderPage()
    expect(screen.getByText(/Para onde foi o dinheiro/)).toBeDefined()
    expect(screen.getByText('Entradas vs. saídas · 6 meses')).toBeDefined()
  })

  it('tem exportação CSV no menu de mais opções', async () => {
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mais opções'))
    expect(screen.getByText(/Exportar CSV/)).toBeDefined()
  })

  it('sugere categoria a partir da descrição no formulário', async () => {
    await renderPage()
    fireEvent.click(screen.getByLabelText('Registar movimento'))
    fireEvent.change(screen.getByPlaceholderText('Opcional'), { target: { value: 'compras continente' } })
    expect(screen.getByText(/Sugestão: 🍔 Alimentação/)).toBeDefined()
  })

  it('mostra recorrências por pagar (regra vencida e não lançada)', async () => {
    await renderPage()
    expect(screen.getByText('A pagar este mês')).toBeDefined()
    expect(screen.getByLabelText('Registar Habitação')).toBeDefined()
    // Salário só vence a dia 25 → não aparece como pendente a 15/07
    expect(screen.queryByLabelText('Registar Salário')).toBeNull()
  })

  it('lança uma recorrência ao confirmar', async () => {
    const { saveTransaction } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByLabelText('Registar Habitação'))
    await waitFor(() => expect(saveTransaction).toHaveBeenCalled())
    const call = (saveTransaction as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0]
    expect(call.recurring_id).toBe('r1')
    expect(call.category).toBe('Habitação')
    expect(call.amount).toBe(650)
  })

  it('tem o toggle de repetição no formulário', async () => {
    await renderPage()
    fireEvent.click(screen.getByLabelText('Registar movimento'))
    expect(screen.getByText('Repetir todos os meses')).toBeDefined()
  })

  it('o mês anterior vem dos movimentos já carregados, sem ir à BD', async () => {
    const { getTransactionsForMonth } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByLabelText('Ver movimentos'))
    expect(await screen.findByText(/Julho 2026/)).toBeDefined()
    fireEvent.click(screen.getByLabelText('Mês anterior nos movimentos'))
    expect(await screen.findByText(/Junho 2026/)).toBeDefined()
    // getTransactions(2) já traz junho — pedi-lo outra vez era uma ida a mais.
    expect(getTransactionsForMonth).not.toHaveBeenCalled()
  })

  it('carrega sob demanda um mês fora dos dois mais recentes', async () => {
    const { getTransactionsForMonth } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mês anterior'))
    fireEvent.click(screen.getByLabelText('Mês anterior'))
    expect(await screen.findByText(/maio 2026/i)).toBeDefined()
    await waitFor(() => expect(getTransactionsForMonth).toHaveBeenCalled())
    fireEvent.click(screen.getByLabelText('Ver movimentos'))
    expect(await screen.findByText('Roupa')).toBeDefined()
  })

  it('repõe movimentos e recorrentes sem tocar na configuração', async () => {
    const { deleteAllTransactions, deleteAllRecurringRules, deleteAllProjections, resetFinanceSettings } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mais opções'))
    fireEvent.click(screen.getByText('⟲ Repor finanças'))
    fireEvent.click(await screen.findByText('Apagar movimentos, recorrentes e projetado'))
    fireEvent.click(await screen.findByText('Apagar'))
    await waitFor(() => expect(deleteAllTransactions).toHaveBeenCalledWith('u1'))
    expect(deleteAllRecurringRules).toHaveBeenCalledWith('u1')
    expect(deleteAllProjections).toHaveBeenCalledWith('u1')
    // Orçamentos, categorias e metas ficam de pé neste alcance.
    expect(resetFinanceSettings).not.toHaveBeenCalled()
  })

  it('exige escrever APAGAR antes de apagar tudo', async () => {
    const { deleteAllTransactions, resetFinanceSettings } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mais opções'))
    fireEvent.click(screen.getByText('⟲ Repor finanças'))
    fireEvent.click(await screen.findByText('Apagar tudo'))

    const confirmar = await screen.findByText('Apagar') as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)
    fireEvent.click(confirmar)
    expect(deleteAllTransactions).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Escreve APAGAR para confirmar'), { target: { value: 'apagar' } })
    await waitFor(() => expect((screen.getByText('Apagar') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByText('Apagar'))
    await waitFor(() => expect(resetFinanceSettings).toHaveBeenCalledWith('u1'))
    expect(deleteAllTransactions).toHaveBeenCalledWith('u1')
  })

  it('não apaga mais nada quando um passo da reposição falha', async () => {
    const mod = await import('@/lib/supabase')
    ;(mod.deleteAllTransactions as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ error: { message: 'boom' } })
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mais opções'))
    fireEvent.click(screen.getByText('⟲ Repor finanças'))
    fireEvent.click(await screen.findByText('Apagar movimentos, recorrentes e projetado'))
    fireEvent.click(await screen.findByText('Apagar'))
    await waitFor(() => expect(mod.deleteAllTransactions).toHaveBeenCalled())
    expect(mod.deleteAllRecurringRules).not.toHaveBeenCalled()
    expect(mod.deleteAllProjections).not.toHaveBeenCalled()
  })

  it('não deixa avançar para além do mês corrente', async () => {
    await renderPage()
    fireEvent.click(screen.getByLabelText('Ver movimentos'))
    const next = await screen.findByLabelText('Mês seguinte nos movimentos') as HTMLButtonElement
    expect(next.disabled).toBe(true)
  })

  it('o painel inteiro segue o mês escolhido no cabeçalho', async () => {
    await renderPage()
    // Julho: balanço 1000 − 390 − 150 = 460.
    expect(screen.getByText('460,00 €')).toBeDefined()
    fireEvent.click(screen.getByLabelText('Mês anterior'))
    // Junho (t4): só uma saída de 200 → balanço −200, e os rótulos mudam.
    expect(await screen.findByText(/gastar e poupar · junho/)).toBeDefined()
    await waitFor(() => expect(screen.getByText('-200,00 €')).toBeDefined())
    expect(screen.queryByText('460,00 €')).toBeNull()
  })

  it('volta ao mês corrente pelo atalho', async () => {
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mês anterior'))
    expect(await screen.findByText(/gastar e poupar · junho/)).toBeDefined()
    fireEvent.click(screen.getByText('↩ mês atual'))
    expect(await screen.findByText(/gastar e poupar · julho/)).toBeDefined()
  })

  it('pesquisa em todo o histórico com ≥2 caracteres', async () => {
    const { searchTransactions } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByLabelText('Ver movimentos'))
    fireEvent.change(await screen.findByPlaceholderText('Pesquisar movimentos…'), { target: { value: 'continente' } })
    await waitFor(() => expect(searchTransactions).toHaveBeenCalledWith('u1', 'continente'))
    expect(await screen.findByText(/em todo o histórico/)).toBeDefined()
    expect(await screen.findByText('Continente Braga')).toBeDefined()
  })

  it('trata Poupança como transferência: fora das entradas/gastos, mostrada à parte', async () => {
    await renderPage()
    // Depósito de 150 (entrada Poupança) fica fora das entradas (1000) e é
    // mostrado à parte como poupado
    expect(screen.getByText(/🏦 Poupado/)).toBeDefined()
    expect(screen.getByText('150,00 €')).toBeDefined()
    // se contasse o depósito como entrada seriam 1150 — não deve aparecer
    expect(screen.queryByText(/1\s?150,00/)).toBeNull()
    // na lista de movimentos, o depósito é rotulado como transferência interna
    expect(screen.getByText(/depósito na reserva/)).toBeDefined()
  })

  it('gasto pago pela reserva: aparece em "para onde foi", reduz a reserva, não mexe no balanço', async () => {
    const { getProfile, getTransactions, getSavingsNet } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({ ...profile, fin_reserve_goal: 1000, fin_savings_base: 500 })
    ;(getTransactions as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 't6', user_id: 'u1', date: '2026-07-14', type: 'saida', category: 'Saúde', description: 'Dentista', amount: 400, from_reserve: true, created_at: '' },
      ...txsRecentes,
    ])
    // reserva base 500 + líquido (depósito 150 − gasto reserva 400) = 250
    ;(getSavingsNet as ReturnType<typeof vi.fn>).mockResolvedValue(150 - 400)
    await renderPage()
    // balanço inalterado pelo gasto da reserva: continua 460 (1000 − 390 − 150)
    expect(screen.getByText('460,00 €')).toBeDefined()
    // o gasto da reserva conta como consumo → aparece na lista E no breakdown
    expect(screen.getByText(/Para onde foi o dinheiro/)).toBeDefined()
    expect(screen.getAllByText(/Saúde/).length).toBeGreaterThanOrEqual(2)
    // reserva desce: 500 + (150 − 400) = 250
    expect(screen.getByText('250,00 €')).toBeDefined()
    // rótulo de transferência na lista
    expect(screen.getByText(/pago pela reserva/)).toBeDefined()
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
    ;(getTransactions as ReturnType<typeof vi.fn>).mockResolvedValue(txsRecentes)
    ;(getSavingsNet as ReturnType<typeof vi.fn>).mockResolvedValue(150)
  })

  it('aportes: Emergências enche a reserva, Investimentos conta na meta, e o orçamento vê os envelopes', async () => {
    const { getProfile, getTransactions, getTransactionsByMonth, getSavingsNet } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...profile,
      fin_budgets: { Emergências: 140, Investimentos: 210 },
      fin_monthly_save: 350, fin_reserve_goal: 4800, fin_savings_base: 0,
    })
    const aportes = [
      { id: 'a1', user_id: 'u1', date: '2026-07-05', type: 'saida',   category: 'Emergências',   description: null, amount: 140,  created_at: '' },
      { id: 'a2', user_id: 'u1', date: '2026-07-05', type: 'saida',   category: 'Investimentos', description: null, amount: 210,  created_at: '' },
      { id: 'a3', user_id: 'u1', date: '2026-07-10', type: 'saida',   category: 'Alimentação',   description: null, amount: 100,  created_at: '' },
      { id: 'a4', user_id: 'u1', date: '2026-07-01', type: 'entrada', category: 'Salário',       description: null, amount: 1000, created_at: '' },
    ]
    ;(getTransactions as ReturnType<typeof vi.fn>).mockResolvedValue(aportes)
    ;(getTransactionsByMonth as ReturnType<typeof vi.fn>).mockResolvedValue(aportes)
    // líquido da reserva = só o aporte de Emergências (140)
    ;(getSavingsNet as ReturnType<typeof vi.fn>).mockResolvedValue(140)
    await renderPage()
    // meta mensal de poupança: 140 + 210 = 350 → atingida
    expect(screen.getByText(/meta atingida/)).toBeDefined()
    // cartão Reserva mostra o aporte de emergência (base 0 + 140)
    expect(screen.getAllByText('140,00 €').length).toBeGreaterThanOrEqual(1)
    // envelopes do orçamento cheios: 350 de 350 → 100% usado
    expect(screen.getByText(/100% usado/)).toBeDefined()
    // só a Alimentação (100) é gasto fora do orçamento — os aportes não
    expect(screen.getByText(/\+100,00\s?€ gastos em categorias sem orçamento/)).toBeDefined()
    // rótulos de transferência na lista de movimentos
    expect(screen.getByText(/aporte à reserva/)).toBeDefined()
    expect(screen.getByText(/aporte a investimentos/)).toBeDefined()
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
    ;(getTransactions as ReturnType<typeof vi.fn>).mockResolvedValue(txsRecentes)
    ;(getTransactionsByMonth as ReturnType<typeof vi.fn>).mockResolvedValue(history)
    ;(getSavingsNet as ReturnType<typeof vi.fn>).mockResolvedValue(150)
  })

  it('registar gasto pela reserva grava from_reserve=true', async () => {
    const { saveTransaction } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByLabelText('Registar movimento'))
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '80' } })
    fireEvent.click(screen.getByRole('button', { name: '💊 Saúde' }))
    fireEvent.click(screen.getByLabelText('Pagar com a reserva'))
    fireEvent.click(screen.getByText('Guardar movimento'))
    await waitFor(() => expect(saveTransaction).toHaveBeenCalled())
    const call = (saveTransaction as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0]
    expect(call).toMatchObject({ type: 'saida', category: 'Saúde', amount: 80, from_reserve: true })
  })

  it('o insight de poupança compara o poupado (transferências), não o balanço', async () => {
    await renderPage()
    fireEvent.click(await screen.findByText(/Ver todos \d+ ›/))
    // poupado em julho = 150 (depósito t5); junho não tem depósitos (0).
    // Se usasse o balanço seria "poupaste 610" vs. 800 de junho → sem insight.
    expect(await screen.findByText(/Já poupaste 150,00 € este mês/)).toBeDefined()
  })

  it('o histórico de poupança mede o poupado por mês, não o que sobrou', async () => {
    const { getProfile } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({ ...profile, fin_monthly_save: 100 })
    await renderPage()
    fireEvent.click(screen.getByText(/💰 Poupança ·/))
    expect(await screen.findByText('Poupança mensal')).toBeDefined()
    // Só julho tem depósitos (150 ≥ meta 100). Com o "que sobrou" contaria
    // também junho (800) e julho (610) → 2 meses.
    expect(screen.getByText(/1 dos últimos 6 meses acima da meta/)).toBeDefined()
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
  })

  it('não sugere orçamento para Poupança (levantar da reserva não é gasto)', async () => {
    const { getProfile, getTransactionsByMonth } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({ ...profile, fin_budgets: {} })
    ;(getTransactionsByMonth as ReturnType<typeof vi.fn>).mockResolvedValue([
      ...history,
      { date: '2026-05-20', type: 'saida', amount: 100, category: 'Poupança' },
    ])
    await renderPage()
    fireEvent.click(screen.getByText('Definir orçamentos'))
    // Só Alimentação tem média nos 3 meses anteriores; se o levantamento de
    // Poupança contasse como gasto, apareceriam 2 sugestões.
    expect(await screen.findByText('Aplicar todos (1)')).toBeDefined()
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
    ;(getTransactionsByMonth as ReturnType<typeof vi.fn>).mockResolvedValue(history)
  })

  it('cria uma categoria personalizada com emoji (persistida via updateCustomCategories)', async () => {
    const { updateCustomCategories } = await import('@/lib/supabase')
    await renderPage()
    // abre o sheet de orçamento pelo cartão-resumo (…% usado)
    fireEvent.click(screen.getByText(/% usado/).closest('button')!)
    fireEvent.click(await screen.findByText('Nova categoria'))
    fireEvent.change(screen.getByPlaceholderText(/Ginásio, Veterinário/), { target: { value: 'Ginásio' } })
    fireEvent.click(screen.getByLabelText('Emoji 🏋️'))
    fireEvent.click(screen.getByText('Criar categoria'))
    await waitFor(() => expect(updateCustomCategories).toHaveBeenCalledWith('u1', [{ name: 'Ginásio', emoji: '🏋️' }]))
    // fica disponível como chip no formulário de nova transação
    fireEvent.click(screen.getByLabelText('Registar movimento'))
    expect(screen.getByRole('button', { name: /🏋️ Ginásio/ })).toBeDefined()
  })

  it('renomear uma categoria personalizada atualiza os movimentos e o orçamento', async () => {
    const { getProfile, renameTransactionCategory } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...profile, fin_categories: [{ name: 'Ginásio', emoji: '🏋️' }], fin_budgets: { Lazer: 100, Ginásio: 50 },
    })
    await renderPage()
    fireEvent.click(screen.getByText(/% usado/).closest('button')!)
    fireEvent.click((await screen.findByText('Ginásio')).closest('button')!)
    fireEvent.click(await screen.findByText('✏️ Editar categoria'))
    fireEvent.change(await screen.findByDisplayValue('Ginásio'), { target: { value: 'Academia' } })
    fireEvent.click(screen.getByText('Guardar alterações'))
    await waitFor(() => expect(renameTransactionCategory).toHaveBeenCalledWith('u1', 'Ginásio', 'Academia'))
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
  })

  it('apagar uma categoria personalizada reatribui os movimentos a "Outro"', async () => {
    const { getProfile, renameTransactionCategory } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...profile, fin_categories: [{ name: 'Ginásio', emoji: '🏋️' }], fin_budgets: { Lazer: 100, Ginásio: 50 },
    })
    await renderPage()
    fireEvent.click(screen.getByText(/% usado/).closest('button')!)
    fireEvent.click((await screen.findByText('Ginásio')).closest('button')!)
    fireEvent.click(await screen.findByText('🗑 Apagar'))
    fireEvent.click(await screen.findByText('Apagar'))
    await waitFor(() => expect(renameTransactionCategory).toHaveBeenCalledWith('u1', 'Ginásio', 'Outro'))
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
  })

  it('conta fixa não dispara o aviso "quase" ao atingir o orçamento', async () => {
    const { getProfile } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({ ...profile, fin_fixed_cats: ['Lazer'] })
    await renderPage()
    // Lazer está a 90% (90/100) — normalmente amarelo; como fixa, sem chip nem insight
    expect(screen.queryByText(/Lazer 90%/)).toBeNull()
    expect(screen.queryByText(/de ultrapassar o orçamento de Lazer/)).toBeNull()
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
  })

  it('reserva deriva da poupança: depósito entra E levantamento sai (simétrico)', async () => {
    const { getProfile, getSavingsNet, updateFinancialGoals } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({ ...profile, fin_reserve_goal: 1000, fin_savings_base: 350 })
    // load: líquido 150 → reserva 350+150=500; após o levantamento de 200: −50 → 300.
    ;(getSavingsNet as ReturnType<typeof vi.fn>).mockResolvedValueOnce(150).mockResolvedValueOnce(-50)
    await renderPage()
    expect(screen.getByText('500,00 €')).toBeDefined()
    fireEvent.click(screen.getByLabelText('Registar movimento'))
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '200' } })
    fireEvent.click(screen.getByRole('button', { name: '🏦 Poupança' }))
    fireEvent.click(screen.getByText('Guardar movimento'))
    // a reserva reflete o novo líquido sem escrever nada no perfil
    expect(await screen.findByText('300,00 €')).toBeDefined()
    expect(updateFinancialGoals).not.toHaveBeenCalled()
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
  })

  it('editar/apagar movimentos não escreve a reserva — ela é recalculada dos movimentos', async () => {
    const { updateTransaction, updateFinancialGoals, getSavingsNet } = await import('@/lib/supabase')
    await renderPage()
    // abre o depósito recente de Poupança (t5: entrada, 150) e troca para saída
    fireEvent.click(screen.getByText('Poupança'))
    fireEvent.click(screen.getByText('↑ Saída'))
    fireEvent.click(screen.getByText('Guardar alterações'))
    await waitFor(() => expect(updateTransaction).toHaveBeenCalled())
    expect((updateTransaction as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1]).toMatchObject({ type: 'saida', category: 'Poupança', amount: 150 })
    // o líquido é refetchado (reload) e o perfil nunca é tocado
    await waitFor(() => expect((getSavingsNet as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1))
    expect(updateFinancialGoals).not.toHaveBeenCalled()
  })

  it('editar a reserva à mão ajusta a base (valor − movimentos), com rastreabilidade', async () => {
    const { getProfile, updateFinancialGoals } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({ ...profile, fin_reserve_goal: 1000, fin_savings_base: 350 })
    await renderPage()
    fireEvent.click(screen.getByText(/🛡️ Reserva/))
    expect(await screen.findByText('Reserva de emergência')).toBeDefined()
    fireEvent.change(screen.getByPlaceholderText('Ex: 1200'), { target: { value: '300' } })
    fireEvent.click(screen.getByText('Guardar meta'))
    // total desejado 300 − líquido dos movimentos 150 = base 150
    await waitFor(() => expect(updateFinancialGoals).toHaveBeenCalledWith('u1', { fin_reserve_goal: 1000, fin_savings_base: 150 }))
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
  })

  it('sem a migração (fin_savings_base ausente) mostra o valor legado da reserva', async () => {
    const { getProfile } = await import('@/lib/supabase')
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue({ ...profile, fin_savings_base: null, fin_current_savings: 777, fin_reserve_goal: 1000 })
    await renderPage()
    expect(screen.getByText('777,00 €')).toBeDefined()
    ;(getProfile as ReturnType<typeof vi.fn>).mockResolvedValue(profile)
  })

  it('ativa o lembrete diário criando um reminder das finanças', async () => {
    const { getReminders, saveReminder } = await import('@/lib/supabase')
    ;(getReminders as ReturnType<typeof vi.fn>).mockResolvedValue([])
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mais opções'))
    expect(screen.getByText('desligado')).toBeDefined()
    fireEvent.click(screen.getByText('🔔 Lembrete diário'))
    await waitFor(() => expect(saveReminder).toHaveBeenCalled())
    const payload = (saveReminder as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0]
    expect(payload).toMatchObject({ user_id: 'u1', type: 'financas', time: '21:00' })
    expect(payload.days).toEqual([0,1,2,3,4,5,6])
  })

  it('mostra o lembrete como ativo quando já existe', async () => {
    const { getReminders } = await import('@/lib/supabase')
    ;(getReminders as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 'rem1', type: 'financas' }])
    await renderPage()
    fireEvent.click(screen.getByLabelText('Mais opções'))
    expect(screen.getByText('às 21:00')).toBeDefined()
  })

  it('abre o feed completo de insights e inclui a maior despesa fixa', async () => {
    await renderPage()
    // há >1 insight (orçamento de Lazer + maior despesa fixa recorrente…)
    const verTodos = await screen.findByText(/Ver todos \d+ ›/)
    fireEvent.click(verTodos)
    // o sheet lista todos, incluindo o insight das recorrentes (Habitação 650)
    expect(await screen.findByText(/maior despesa fixa é Habitação/)).toBeDefined()
  })

  it('abre o fecho do mês anterior quando ainda não foi visto', async () => {
    localStorage.removeItem('nexus_monthclose_seen_u1')
    await renderPage()
    // junho: entradas 1000, gastos 200 → balanço +800
    expect(await screen.findByText(/Fecho de Junho 2026/)).toBeDefined()
    expect(screen.getByText(/Começar julho ›/)).toBeDefined()
    // dispensar guarda o mês como visto
    fireEvent.click(screen.getByText(/Começar julho ›/))
    await waitFor(() => expect(screen.queryByText(/Fecho de Junho 2026/)).toBeNull())
    expect(localStorage.getItem('nexus_monthclose_seen_u1')).toBe('2026-06')
  })

  async function fillLoan() {
    await renderPage()
    fireEvent.click(screen.getByText('Tenho a receber'))
    fireEvent.click(screen.getByText(/\+ Novo valor a receber/))
    fireEvent.change(screen.getByPlaceholderText('Ex: Mãe, Ana, João…'), { target: { value: 'Ana' } })
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '40' } })
  }

  it('Projetado: mostra o previsto, regista um abatimento e confirma o saldo recarregado', async () => {
    await renderPage()
    expect(screen.getByText('Tenho a receber')).toBeDefined()
    expect(screen.getByText(/Previsto este mês:/)).toBeDefined()
    expect(screen.getByText('atrasado 5 dias', { exact: false })).toBeDefined()
    fireEvent.click(screen.getByText('Mãe'))
    expect(screen.getByText('Falta receber')).toBeDefined()
    rpc.mockImplementationOnce(async (_, args) => ({ data:args.p_id, error:null }))
      .mockResolvedValueOnce({ data: { projections: PROJECTIONS,
        movements: [...PROJ_TXS, { ...PROJ_TXS[1], id:'pt3', amount:330 }] } })
    fireEvent.click(screen.getByText(/Registar recebimento · quitar/))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Mãe: quitado! 🎉'))
    expect(rpc).toHaveBeenCalledWith('settle_projection', expect.objectContaining({
      p_projection_id:'p1', p_amount:330, p_expected_balance:330, p_user_id:'u1',
    }))
  })

  it('Projetado: envia o empréstimo e a abertura juntos num único pedido', async () => {
    const { saveTransaction } = await import('@/lib/supabase')
    await fillLoan()
    expect(screen.getByRole('switch', { name: 'Tirar da conta agora' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(rpc).toHaveBeenCalledWith('save_projection', expect.objectContaining({
      p_direction:'receber', p_person:'Ana', p_amount:40, p_reason:'emprestimo',
      p_open_account:true, p_edit:false, p_id:expect.any(String),
    }))
    expect(saveTransaction).not.toHaveBeenCalled()
  })

  it('Projetado: numa conta dividida não mexe na conta por defeito', async () => {
    await fillLoan()
    fireEvent.click(screen.getByText(/Conta dividida/))
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(rpc).toHaveBeenCalledWith('save_projection', expect.objectContaining({
      p_open_account:false, p_reason:'divisao',
    }))
  })

  it('F4: erro de abertura conserva o formulário, sem mensagem de sucesso', async () => {
    await fillLoan()
    rpc.mockResolvedValueOnce({ error:{ code:'P0001' }, data:null })
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce())
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('Ana')).toBeDefined()
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(rpc.mock.calls[2][1].p_id).toEqual(rpc.mock.calls[1][1].p_id)
  })

  it('F4: perda de resposta e recarga mantêm o mesmo identificador de abertura', async () => {
    await fillLoan()
    rpc.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce())
    const id = rpc.mock.calls[1][1].p_id
    cleanup()
    await fillLoan()
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(rpc.mock.calls[3][1].p_id).toBe(id)
    expect(localStorage.getItem('nexus_projection_request:u1:new')).toBeNull()
  })

  it('não mostra saldos fictícios quando o histórico falha e permite atualizar', async () => {
    rpc.mockResolvedValueOnce({ data:null, error:{code:'503'} })
    await renderPage()
    expect(screen.queryByText(/Previsto este mês:/)).toBeNull()
    expect(screen.queryByText('Tenho a receber')).toBeNull()
    fireEvent.click(screen.getByText('Atualizar saldos'))
    expect(await screen.findByText('Tenho a receber')).toBeDefined()
  })

  it('não repete a criação se falhar a leitura depois do commit', async () => {
    await fillLoan()
    rpc.mockImplementationOnce(async (_, args) => ({ data:args.p_id }))
      .mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByText('Guardar'))
    fireEvent.click(await screen.findByText('Atualizar saldos'))
    await screen.findByText('Tenho a receber')
    expect(rpc.mock.calls.filter(([name]) => name === 'save_projection')).toHaveLength(1)
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Operação guardada'))
  })

  it('impede abatimento acima do saldo e reutiliza o pedido após timeout', async () => {
    await renderPage()
    fireEvent.click(screen.getByText('Mãe'))
    fireEvent.change(screen.getByLabelText('Valor'), { target:{ value:'331' } })
    expect((screen.getByText(/Registar recebimento · quitar/) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Valor'), { target:{ value:'30' } })
    rpc.mockResolvedValueOnce({ data:null, error:{code:'503'} })
    const button = screen.getByRole('button', {name:'Registar recebimento'})
    fireEvent.click(button)
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce())
    fireEvent.click(button)
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(rpc.mock.calls[2][1].p_id).toBe(rpc.mock.calls[1][1].p_id)
  })

  it('uma edição recusada nunca confirma a atualização', async () => {
    await renderPage()
    fireEvent.click(screen.getByText('Mãe'))
    fireEvent.click(screen.getByText(/✏️ Editar/))
    rpc.mockResolvedValueOnce({data:null,error:{code:'P0001'}})
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce())
    expect(rpc).toHaveBeenCalledWith('save_projection',expect.objectContaining({p_edit:true,p_id:'p1'}))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('uma falha de recarga do extrato também impede a confirmação normal', async () => {
    await fillLoan()
    const { getTransactions } = await import('@/lib/supabase')
    vi.mocked(getTransactions).mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByText('Guardar'))
    await screen.findByText('Atualizar saldos')
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Operação guardada'))
  })

  it('um saldo desatualizado força atualização sem anunciar quitação', async () => {
    await renderPage()
    fireEvent.click(screen.getByText('Mãe'))
    rpc.mockResolvedValueOnce({ error:{ code:'P0409' } })
    fireEvent.click(screen.getByText(/Registar recebimento · quitar/))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('dados mudaram')))
    expect(rpc.mock.calls.at(-1)?.[0]).toBe('projection_ledger')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('um único pedido apaga a projeção e os movimentos ligados', async () => {
    const { deleteTransaction } = await import('@/lib/supabase')
    await renderPage()
    fireEvent.click(screen.getByText('Mãe'))
    fireEvent.click(screen.getByText('Apagar'))
    fireEvent.click(screen.getAllByText('Apagar').at(-1)!)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Removido.'))
    expect(rpc).toHaveBeenCalledWith('delete_projection', {p_user_id:'u1',p_id:'p1'})
    expect(deleteTransaction).not.toHaveBeenCalled()
  })
})
