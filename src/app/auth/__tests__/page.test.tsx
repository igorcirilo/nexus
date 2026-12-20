import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import AuthPage from '../page'
import Sidebar from '@/components/Sidebar'

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }))
vi.mock('@/lib/recovery', () => ({ recoveryAuth: () => auth }))
vi.mock('next/navigation', () => ({ usePathname: () => '/auth' }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

function fillLogin() {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'teste@example.invalid' } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'ficticia' } })
}

describe('Acesso ao Nexus', () => {
  it('hidrata o HTML mantendo o campo original do servidor', async () => {
    const host = document.createElement('div')
    host.innerHTML = renderToString(<AuthPage />)
    const email = host.querySelector('input[type=email]')
    expect(email).not.toBeNull()
    const recover = vi.fn()
    const root = await act(async () => hydrateRoot(host, <AuthPage />, { onRecoverableError: recover }))
    try {
      expect(recover).not.toHaveBeenCalled()
      expect(host.querySelector('input[type=email]')).toBe(email)
    } finally {
      act(() => root.unmount())
    }
  })

  it('retira do teclado a barra de navegação tapada pelo login', () => {
    render(<Sidebar />)
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('associa os rótulos e alterna a senha sem enviar o formulário', () => {
    render(<AuthPage />)
    fillLogin()
    const password = screen.getByLabelText('Senha')
    expect(password).toHaveAttribute('autocomplete', 'current-password')
    const toggle = screen.getByRole('button', { name: 'Mostrar senha' })
    expect(toggle).toHaveAttribute('aria-controls', password.id)
    fireEvent.click(toggle)
    expect(password).toHaveAttribute('type', 'text')
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }))
    expect(password).toHaveAttribute('type', 'password')
    expect(auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('oculta a senha ao mudar de modo e exige o consentimento no registo', () => {
    render(<AuthPage />)
    fillLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    expect(screen.getByLabelText('Nome')).toHaveAttribute('autocomplete', 'name')
    expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Senha')).toHaveAttribute('autocomplete', 'new-password')
    const create = screen.getByRole('button', { name: /Criar conta →/ })
    expect(create).toBeDisabled()
    fireEvent.submit(create.closest('form')!)
    expect(auth.signUp).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(create).toBeEnabled()
  })

  it('anuncia a recusa e permite nova tentativa', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    render(<AuthPage />)
    fillLogin()
    const login = screen.getByRole('button', { name: /Entrar →/ })
    fireEvent.click(login)
    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrectos/)
    expect(login).toBeEnabled()
    expect(auth.signInWithPassword).toHaveBeenCalledOnce()
  })

  it('anuncia a recuperação e não tenta iniciar sessão', async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ error: null })
    render(<AuthPage />)
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'teste@example.invalid' } })
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci a senha' }))
    expect(await screen.findByRole('status')).toHaveTextContent('neste navegador')
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('teste@example.invalid', {
      redirectTo: window.location.origin + '/auth/recuperar',
    })
    expect(auth.signInWithPassword).not.toHaveBeenCalled()
  })
})

describe('Registo com confirmação', () => {
  function register() {
    render(<AuthPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    fillLogin()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta →' }))
  }

  it('aguarda o e-mail sem tentar entrar, limpa a senha e regista o consentimento', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null })
    auth.signInWithPassword.mockResolvedValue({ error: { message: 'Email not confirmed' } })
    register()
    expect(await screen.findByRole('status')).toHaveTextContent('confirmação')
    expect(auth.signInWithPassword).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Senha')).toHaveValue('')
    expect(auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      options: expect.objectContaining({
        emailRedirectTo: location.origin + '/auth/confirmar',
        data: expect.objectContaining({ health_data_consent: true, terms_accepted_at: expect.any(String) }),
      }),
    }))
  })

  it('uma falha de ligação não confirma o registo nem inicia sessão', async () => {
    auth.signUp.mockRejectedValue(new Error('offline'))
    register()
    expect(await screen.findByRole('alert')).toHaveTextContent('ligação')
    expect(auth.signUp).toHaveBeenCalledOnce()
    expect(auth.signInWithPassword).not.toHaveBeenCalled()
  })
})
