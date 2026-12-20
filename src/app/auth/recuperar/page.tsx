'use client'

import { useEffect, useRef, useState } from 'react'
import { recoveryAuth } from '@/lib/recovery'
import { withDeadline } from '@/lib/supabase-fetch'

type Step = 'checking' | 'invalid' | 'ready' | 'saving' | 'done' | 'uncertain'
const TIMEOUT = 15_000

async function checkLink() {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('code')
  // O código de utilização única não deve ficar no histórico.
  window.history.replaceState(window.history.state, '', url.pathname)
  if (!code || url.searchParams.has('error') || url.hash.includes('error=')) return false
  const result = await withDeadline(recoveryAuth().exchangeCodeForSession(code), TIMEOUT)
  return Boolean(result?.data.session && !result.error)
}

export default function RecoverPassword() {
  const [step, setStep] = useState<Step>('checking')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const validation = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    let active = true
    // O Strict Mode repete o efeito, mas o código só pode ser trocado uma vez.
    validation.current ??= checkLink()
    validation.current.then(valid => {
      if (active) setStep(valid ? 'ready' : 'invalid')
    })
    return () => { active = false }
  }, [])

  async function save() {
    if (step !== 'ready') return
    if (password.length < 6) return setError('Usa pelo menos 6 caracteres.')
    if (password !== confirmation) return setError('As senhas não coincidem.')
    setStep('saving')
    setError('')
    const auth = recoveryAuth()
    const result = await withDeadline(auth.updateUser({ password }), TIMEOUT)
    if (result?.error && result.error.status && result.error.status < 500) {
      if ([401, 403].includes(result.error.status) || result.error.name === 'AuthSessionMissingError') {
        setStep('invalid')
      } else {
        setStep('ready')
        setError('O serviço recusou a alteração. Verifica a nova senha e tenta novamente.')
        return
      }
    } else {
      setStep(result?.data.user && !result.error ? 'done' : 'uncertain')
    }
    setPassword('')
    setConfirmation('')
    // Esta sessão isolada termina aqui. Nunca terminar a sessão normal de outra conta.
    void withDeadline(auth.signOut({ scope: 'local' }), TIMEOUT)
  }

  return (
    <div role="main" className="orbit-auth orbit-reset">
      <section className="orbit-form">
        <p className="reset-brand">NEXUS</p>
        <h1>{step === 'done' ? 'Senha alterada' : 'Recuperar a senha'}</h1>
        {step === 'checking' && <p role="status">A verificar o link…</p>}
        {step === 'invalid' && (
          <p role="alert">Link inválido ou expirado. Pede outro em “Esqueci a senha” e abre-o no mesmo navegador.</p>
        )}
        {step === 'uncertain' && (
          <p role="alert">Não foi possível confirmar a alteração. Tenta entrar com a nova senha antes de pedir outro link.</p>
        )}
        {step === 'done' && <p role="status">Já podes entrar com a nova senha.</p>}
        {(step === 'ready' || step === 'saving') && (
          <form method="post" onSubmit={event => { event.preventDefault(); void save() }}>
            <label htmlFor="new-password">Nova senha</label>
            <input id="new-password" type="password" autoComplete="new-password"
              required minLength={6} value={password} aria-describedby="password-hint"
              disabled={step === 'saving'} onChange={event => setPassword(event.target.value)} />
            <small id="password-hint">Usa pelo menos 6 caracteres.</small>
            <label htmlFor="confirm-password">Confirmar a nova senha</label>
            <input id="confirm-password" type="password" autoComplete="new-password"
              required minLength={6} value={confirmation} disabled={step === 'saving'}
              onChange={event => setConfirmation(event.target.value)} />
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={step === 'saving'}>
              {step === 'saving' ? 'A guardar…' : 'Guardar nova senha'}
            </button>
          </form>
        )}
        {step !== 'saving' && <a href="/auth">Voltar ao login</a>}
      </section>
    </div>
  )
}
