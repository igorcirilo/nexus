import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Autonomia from './Autonomia'
import { validateSelection, visible, tools } from '@/lib/conector/catalogo'

it('exige uma escolha explícita por ação e remove automações ao baixar o nível', () => {
  const save = vi.fn()
  render(<Autonomia initial={{}} busy={false} onSave={save} button="Guardar" />)
  const level = screen.getByRole('combobox')
  const change = (value: string) => fireEvent.change(level, { target: { value } })
  const click = (label: string) => fireEvent.click(screen.getByLabelText(label))
  const submit = () => {
    fireEvent.click(screen.getByText('Guardar'))
    return validateSelection(save.mock.lastCall?.[0])
  }
  expect(submit()).toEqual({ nivel: 'consulta' })
  change('autonoma')
  click('Criar evento na agenda')
  click('Registar ou corrigir peso em kg')
  expect(screen.getAllByLabelText(/Permitir sem aprovação/)).toHaveLength(2)
  click('Permitir sem aprovação no Nexus · Criar evento na agenda')
  const g = submit()
  expect(g).toEqual({ nivel: 'autonoma', criar_evento: 'auto', registar_peso: 'ask' })
  click('Permitir sem aprovação no Nexus · Registar ou corrigir peso em kg')
  expect(submit().registar_peso).toBe('auto')
  expect(visible(tools.listar_agenda, g)).toBe(false)
  expect(visible(tools.consultar_pedido, g)).toBe(true)
  change('assistente')
  expect(submit()).toEqual({ nivel: 'assistente', criar_evento: 'ask', registar_peso: 'ask' })
  change('consulta')
  expect(submit()).toEqual({ nivel: 'consulta' })
  expect(visible(tools.consultar_pedido, submit())).toBe(false)
})

it('mantém a agenda privada e retira o resumo quando perde a última fonte', () => {
  const save = vi.fn()
  render(<Autonomia initial={{ agenda: 'busy' }} busy={false} onSave={save} button="Guardar" />)
  fireEvent.click(screen.getByText('Guardar'))
  expect(save).toHaveBeenCalledWith({
    nivel: 'consulta',
    listar_agenda: 'busy',
    horarios_livres: 'read',
    resumir_dia: 'read',
  })
  fireEvent.click(screen.getByLabelText('Consultar eventos da agenda'))
  fireEvent.click(screen.getByText('Guardar'))
  expect(save).toHaveBeenLastCalledWith({ nivel: 'consulta', horarios_livres: 'read' })
})

it('permite em conjunto só as escritas já selecionadas e mantém a privacidade da agenda', () => {
  const save = vi.fn()
  const initial = {
    nivel: 'autonoma',
    listar_agenda: 'busy',
    registar_movimento: 'ask',
    registar_checkin: 'ask',
  } as const
  render(<Autonomia initial={initial} busy={false} onSave={save} button="Guardar" />)
  fireEvent.click(screen.getByText('Permitir todas as escritas selecionadas sem aprovação'))
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Guardar'))
  expect(save).toHaveBeenLastCalledWith({ ...initial, registar_movimento: 'auto', registar_checkin: 'auto' })
  fireEvent.click(screen.getByText('Exigir aprovação em todas as escritas'))
  fireEvent.click(screen.getByText('Guardar'))
  expect(save).toHaveBeenLastCalledWith(initial)
})
