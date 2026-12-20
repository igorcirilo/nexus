'use client'

import { useState } from 'react'
import { signOut } from '@/lib/supabase'
import { withDeadline } from '@/lib/supabase-fetch'

export default function LogoutButton() {
  const [leaving, setLeaving] = useState(false)
  const [failed, setFailed] = useState(false)

  async function logout() {
    if (leaving) return
    setLeaving(true)
    setFailed(false)
    const result = await withDeadline(signOut(), 15_000)
    if (!result || result.error) {
      setFailed(true)
      setLeaving(false)
      return
    }
    // Descartar a cache de navegação da conta anterior.
    window.location.replace('/auth')
  }

  return (
    <>
      <button type="button" onClick={logout} disabled={leaving} style={{
        width: '100%', padding: 14, borderRadius: 14, background: 'transparent',
        border: '1px solid rgba(226,75,74,.3)', fontFamily: 'Inter, sans-serif',
        color: 'var(--red-ink)', fontWeight: 700, fontSize: 14, cursor: 'pointer',
      }}>
        {leaving ? 'A terminar sessão…' : 'Terminar sessão'}
      </button>
      {failed && (
        <p role="alert" style={{ marginTop: 10, fontSize: 14, color: 'var(--text1)' }}>
          Não foi possível confirmar a saída. A sessão pode continuar ativa. Tenta novamente.
        </p>
      )}
    </>
  )
}
