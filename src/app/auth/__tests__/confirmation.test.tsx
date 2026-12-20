import '@testing-library/jest-dom/vitest'
import { StrictMode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import ConfirmEmail from '../confirmar/page'

const exchange = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { exchangeCodeForSession: exchange } } }))

afterEach(() => {
  cleanup()
  history.replaceState(null, '', '/')
  vi.resetAllMocks()
})

it.each(['', '?error=access_denied', '#error=access_denied'])('recusa confirmação sem código %s', async suffix => {
  history.replaceState(null, '', '/auth/confirmar' + suffix)
  render(<ConfirmEmail />)
  expect(await screen.findByRole('alert')).toHaveTextContent('validar')
  expect(exchange).not.toHaveBeenCalled()
  expect(location.hash + location.search).toBe('')
})

it('troca o código uma única vez e mantém o login acessível perante erro', async () => {
  exchange.mockResolvedValue({ data: { session: null }, error: { message: 'expired' } })
  history.replaceState(null, '', '/auth/confirmar?code=teste&next=/perfil')
  render(<StrictMode><ConfirmEmail /></StrictMode>)
  expect(await screen.findByRole('alert')).toHaveTextContent('validar')
  expect(exchange).toHaveBeenCalledOnce()
  expect(exchange).toHaveBeenCalledWith('teste')
  expect(location.pathname + location.search).toBe('/auth/confirmar')
  expect(screen.getByRole('link')).toHaveAttribute('href', '/auth')
})
