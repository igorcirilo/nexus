'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'

export default function AssistantReminder() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let controller: AbortController | undefined
    async function check() {
      if (document.visibilityState !== 'visible') return
      controller?.abort()
      controller = new AbortController()
      try {
        const res = await fetch('/api/assistentes?pendentes=1', {
          cache: 'no-store',
          signal: controller.signal,
        })
        setCount(res.ok ? (await res.json()).count : 0)
      } catch {
        /* Tenta novamente quando a página voltar a estar visível. */
      }
    }
    void check()
    const timer = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      controller?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  if (!count) return null
  return (
    <Link
      href="/perfil/assistentes#pedidos"
      style={{
        display: 'block',
        margin: '16px 20px 0',
        padding: 14,
        borderRadius: 14,
        background: 'var(--bg1)',
        border: '1px solid var(--border)',
        color: 'var(--gold-ink)',
        fontSize: 14,
        fontWeight: 700,
      }}
    >
      Assistentes de IA · {count === 1 ? '1 pedido para aprovar' : count + ' pedidos para aprovar'} →
    </Link>
  )
}
