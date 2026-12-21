import { uniqueLocalTime } from './time'
import { describe, it, expect } from 'vitest'
import { summary, freeSlots } from './summaries'
import { permissions, visible, tools, validate } from './catalogo'

describe('Conector Nexus', () => {
  it('ignora sobreposições e recusa disponibilidade incompleta', () => {
    const a = { hora: '08:00', fim: '12:00', minutos: 40 }
    const data = {
      itens: [
        { time: '08:30', end_time: '10:00' },
        { time: '09:30', end_time: '11:00' },
      ],
    }
    expect(freeSlots(data, a)).toEqual({ opcoes: [{ inicio: '11:00', fim: '11:40' }] })
    expect(freeSlots({ ...data, cursor: 25 }, a).error).toBeTruthy()
    expect(freeSlots({ itens: [{ time: '09:00' }] }, a).error).toBeTruthy()
  })
  it('distingue saldo, rendimento e reserva na leitura agregada', () => {
    const r = summary(
      'resumir_financas',
      {
        base: 5,
        totais: [
          { type: 'entrada', amount: 20, category: 'Projetado', periodo: 'mes' },
          { type: 'saida', amount: 10, category: 'Emergências', periodo: 'mes' },
          { type: 'saida', amount: 7, category: 'Lazer', periodo: 'mes' },
          { type: 'saida', amount: 30, category: 'Emergências', periodo: 'anterior' },
        ],
      },
      {},
      '2027-04-12',
      'UTC',
    )
    expect(r).toMatchObject({ income: 0, spending: 7, balance: 3, reserva: 45 })
    expect(r).not.toHaveProperty('totais')
  })
  it('não sugere uma tendência sem dados', () => {
    expect(
      summary(
        'rever_semana',
        { itens: [{ date: '2027-04-10', previstos: 5, feitos: 4 }] },
        {},
        '2027-04-12',
        'UTC',
      ),
    ).toMatchObject({
      ultimos_sete: { percentagem: 80 },
      anteriores: { percentagem: null },
    })
  })
  it('nega a escrita por área e rejeita alteração de identidade ou montante', () => {
    const grants = permissions({ agenda: 'busy', financas: 'read' })
    expect(visible(tools.listar_movimentos, grants)).toBe(false)
    expect(visible(tools.criar_evento, grants)).toBe(false)
    const base = { titulo: 'A', data: '2027-04-13', pedido: 'unico-884', hora: '09:00' }
    expect(validate(tools.criar_evento, { ...base, fim: '08:00' })).toBe(false)
    expect(validate(tools.criar_lembrete, { ...base, user_id: 'X' })).toBe(false)
    expect(
      validate(tools.registar_movimento, {
        data: base.data,
        pedido: base.pedido,
        tipo: 'entrada',
        categoria: 'A',
        valor: 1.101,
      }),
    ).toBe(false)
  })
})
it('rejeita hora local repetida ou inexistente em Lisboa', () => {
  expect(uniqueLocalTime('2027-03-28', '01:30', 'Europe/Lisbon')).toBe(false)
  expect(uniqueLocalTime('2027-10-31', '01:30', 'Europe/Lisbon')).toBe(false)
  expect(uniqueLocalTime('2027-10-31', '09:00', 'Europe/Lisbon')).toBe(true)
})

it('propõe uma semana sem reservar dias ocupados ou desconhecidos', () => {
  const r = summary(
    'horarios_livres',
    {
      itens: [
        { date: '2027-04-12', time: '09:00', end_time: '10:00' },
        { date: '2027-04-13', all_day: true },
        { date: '2027-04-14', time: '11:00' },
      ],
    },
    { semana: true, hora: '09:00', fim: '12:00', minutos: 60, titulo: 'Ler' },
    '2027-04-12',
    'Europe/Lisbon',
  )
  expect(r.propostas).toHaveLength(5)
  expect((r.propostas as object[])[0]).toMatchObject({
    titulo: 'Ler',
    data: '2027-04-12',
    hora: '10:00',
    fim: '11:00',
  })
  expect(r.dias_sem_confirmacao).toEqual(['2027-04-14'])
})
