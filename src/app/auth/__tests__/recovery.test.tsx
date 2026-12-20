import '@testing-library/jest-dom/vitest'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Recovery from '../recuperar/page'
import LogoutButton from '@/components/perfil/LogoutButton'

const auth = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(),
}))
const logout = vi.hoisted(() => vi.fn())
vi.mock('@/lib/recovery', () => ({ recoveryAuth: () => auth }))
vi.mock('@/lib/supabase', () => ({ signOut: logout }))

afterEach(() => {
  cleanup()
  history.replaceState(null, '', '/')
  vi.resetAllMocks()
})

async function ready() {
  history.replaceState(null, '', '/auth/recuperar?code=teste')
  auth.exchangeCodeForSession.mockResolvedValue({ data: { session: {} }, error: null })
  auth.signOut.mockResolvedValue({ error: null })
  render(<StrictMode><Recovery /></StrictMode>)
  await screen.findByLabelText('Nova senha')
  expect(auth.exchangeCodeForSession).toHaveBeenCalledOnce()
  expect(location.search).toBe('')
}

function submit(confirm = 'ficticia') {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'ficticia' } })
  fireEvent.change(screen.getByLabelText('Confirmar a nova senha'), { target: { value: confirm } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar nova senha' }))
}

describe('Recuperação e saída', () => {
  it.each(['', '?error=access_denied', '#error=access_denied'])('recusa retorno sem código %s', async suffix => {
    history.replaceState(null, '', '/auth/recuperar' + suffix)
    render(<Recovery />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Link inválido')
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Nova senha')).toBeNull()
  })

  it('não aceita um código já utilizado', async () => {
    history.replaceState(null, '', '/auth/recuperar?code=antigo')
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null }, error: {} })
    render(<Recovery />)
    expect(await screen.findByRole('alert')).toHaveTextContent('expirado')
    expect(auth.updateUser).not.toHaveBeenCalled()
  })

  it('exige confirmação, troca o código uma vez e termina só a sessão de recuperação', async () => {
    await ready()
    submit('diferente')
    expect(screen.getByRole('alert')).toHaveTextContent('não coincidem')
    expect(auth.updateUser).not.toHaveBeenCalled()
    auth.updateUser.mockResolvedValue({ data: { user: { id: 'demo' } }, error: null })
    submit()
    expect(await screen.findByRole('status')).toHaveTextContent('Já podes entrar')
    expect(auth.updateUser).toHaveBeenCalledOnce()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(logout).not.toHaveBeenCalled()
  })

  it('permite corrigir uma recusa e deteta a sessão expirada', async () => {
    await ready()
    auth.updateUser.mockResolvedValueOnce({ error: { status: 422 } }).mockResolvedValueOnce({ error: { status: 401 } })
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('recusou')
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('expirado')
  })

  it('não repete automaticamente uma alteração sem confirmação', async () => {
    await ready()
    auth.updateUser.mockRejectedValue(new Error('offline'))
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível confirmar')
    expect(auth.updateUser).toHaveBeenCalledOnce()
    expect(screen.queryByLabelText('Nova senha')).toBeNull()
  })

  it('permite repetir a saída recusada e a saída sem resposta', async () => {
    logout.mockResolvedValueOnce({ error: {} }).mockRejectedValueOnce(new Error('offline'))
    render(<LogoutButton />)
    const button = screen.getByRole('button')
    for (let i = 0; i < 2; i++) {
      fireEvent.click(button)
      expect(await screen.findByRole('alert')).toHaveTextContent('pode continuar ativa')
      expect(button).toBeEnabled()
    }
    expect(logout).toHaveBeenCalledTimes(2)
  })
})
