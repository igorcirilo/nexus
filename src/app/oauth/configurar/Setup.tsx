'use client'
import { useState } from 'react'
import styles from '@/app/perfil/assistentes/assistentes.module.css'

function Field({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const [status, set] = useState('Copiar')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      set('Copiado')
    } catch {
      set('Seleciona e copia o campo')
    }
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <label>
        {label}
        <input
          style={{ display: 'block', width: '100%', marginTop: 5 }}
          type={secret ? 'password' : 'text'}
          readOnly
          autoComplete="off"
          value={value}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <button type="button" onClick={copy} aria-label={'Copiar ' + label}>
        {status}
      </button>
    </div>
  )
}

export default function Setup({ root }: { root: string }) {
  const [callback, setCallback] = useState('')
  const [method, setMethod] = useState('client_secret_basic')
  const [credentials, setCredentials] = useState<{ client_id: string; client_secret?: string }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function register() {
    setBusy(true)
    setError('')
    setCredentials(undefined)
    try {
      const res = await fetch('/oauth/register', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirect_uris: [callback.trim()], token_endpoint_auth_method: method }),
      })
      if (!res.ok) throw Error()
      const client = await res.json()
      setCredentials(client)
    } catch {
      setError('Não foi possível registar. Confirma o endereço HTTPS de retorno fornecido pela Muse.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <h2>1. Copia o endereço do servidor</h2>
      <Field label="Servidor MCP" value={root + '/api/mcp'} />
      <h2>2. Adiciona o conector na Muse</h2>
      <p>
        Cola o endereço no campo do servidor MCP e escolhe OAuth. Usa o registo automático, se disponível.
      </p>
      <h2>3. Autoriza no Nexus</h2>
      <p>
        Quando a Muse abrir o Nexus, inicia sessão, confirma o domínio de retorno e escolhe as permissões. Usa
        o convite apenas no campo “Convite do piloto”.
      </p>
      <details
        onToggle={(e) => {
          if (!e.currentTarget.open) setCredentials(undefined)
        }}
      >
        <summary>A Muse pede credenciais manuais?</summary>
        <p>
          Usa estes endereços nos campos OAuth. O servidor MCP e o endereço de autorização são diferentes.
        </p>
        <Field label="URL de autorização" value={root + '/oauth/authorize'} />
        <Field label="URL do token" value={root + '/oauth/token'} />
        <p>
          Âmbito (scope) <b>nexus</b> · PKCE <b>S256</b>
        </p>
        <p>
          Para gerar um ID de cliente, copia o URL de retorno (redirect URI) mostrado pela Muse. Confirma que
          pertence ao assistente antes de continuar.
        </p>
        <label>
          URL de retorno da Muse
          <input
            style={{ width: '100%', display: 'block' }}
            type="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="https://…"
            value={callback}
            disabled={busy}
            onChange={(e) => {
              setCallback(e.target.value)
              setCredentials(undefined)
            }}
          />
        </label>
        <label className={styles.row}>
          Método
          <select
            value={method}
            disabled={busy}
            onChange={(e) => {
              setMethod(e.target.value)
              setCredentials(undefined)
            }}
          >
            <option value="client_secret_basic">client_secret_basic</option>
            <option value="client_secret_post">client_secret_post</option>
            <option value="none">none · sem segredo</option>
          </select>
        </label>
        <button className={styles.primary} disabled={busy || !callback.trim()} onClick={register}>
          Gerar credenciais
        </button>
        {error && <p role="alert">{error}</p>}
        {credentials && (
          <div key={credentials.client_id}>
            <p>
              Copia os valores para os campos da Muse. Não os envies por mensagem. Ao fechar esta secção, os
              valores desaparecem.
            </p>
            <Field label="Client ID" value={credentials.client_id} />
            {credentials.client_secret && (
              <Field label="Client secret" secret value={credentials.client_secret} />
            )}
          </div>
        )}
      </details>
    </>
  )
}
