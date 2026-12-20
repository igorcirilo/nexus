'use client'

import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { withDeadline } from '@/lib/supabase-fetch'

async function confirmEmail() {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('code')
  window.history.replaceState(window.history.state, '', url.pathname)
  if (!code || url.searchParams.has('error') || url.hash.includes('error=')) return false
  const result = await withDeadline(supabase.auth.exchangeCodeForSession(code), 15_000)
  return Boolean(result?.data.session && !result.error)
}

export default function ConfirmEmail() {
  const [failed, setFailed] = useState(false)
  const exchange = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    let active = true
    exchange.current ??= confirmEmail()
    exchange.current.then(valid => {
      if (!active) return
      // Destino fixo. O servidor valida a sessão e consulta o perfil.
      if (valid) window.location.replace('/hoje')
      else setFailed(true)
    })
    return () => { active = false }
  }, [])

  return (
    <div role="main" className="orbit-auth orbit-reset">
      <section className="orbit-form">
        <p className="reset-brand">NEXUS</p>
        <h1>Confirmar o e-mail</h1>
        {failed ? (
          <p role="alert">
            Não foi possível validar este link. Se já confirmaste o e-mail, tenta entrar.
            Caso contrário, abre o link mais recente no navegador onde criaste a conta.
          </p>
        ) : <p role="status">A verificar o link…</p>}
        <a href="/auth">Voltar ao login</a>
      </section>
    </div>
  )
}
