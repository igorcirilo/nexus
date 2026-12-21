'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { areas, Area, Args, Grants, routes, tools, automatic } from '@/lib/conector/catalogo'
import styles from './assistentes.module.css'

type Connection = {
  id: string
  callback: string
  tz: string
  grants: Grants
  last_seen: string | null
  expires: string
}
type Item = {
  id: string
  link: string
  action: string
  area: Area
  state: string
  expires: string
  created_at: string
  args: Args | null
  before_state: Args | null
}
type Panel = {
  invite: boolean
  links: Connection[]
  requests: Item[]
  log: { action: string; at: string; outcome: string; link: string }[]
}
const format = (s: string) => new Date(s).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })
const names: Record<string, string> = {
  titulo: 'Título',
  descricao: 'Descrição',
  dia_inteiro: 'Dia inteiro',
  previa: 'Prévia',
  anterior: 'Antes',
  kg: 'Peso (kg)',
  conflitos: 'Conflitos na agenda',
  duplicados: 'Possíveis duplicados',
  feito: 'Concluído',
  saldo: 'Saldo anterior (€)',
  novo_saldo: 'Novo saldo (€)',
  valor: 'Valor (€)',
  desatualizado: 'desatualizado',
  sem_alteracao: 'sem alteração',
}
const label = (s: string) => names[s] ?? s.replaceAll('_', ' ')
const action = (s: string) =>
  s === 'criar_evento' ? 'Criar evento na agenda' : (tools[s]?.description.split('.')[0] ?? label(s))

function Access({ initial, onSave, busy }: { initial: Grants; onSave: (g: Grants) => void; busy: boolean }) {
  const [g, set] = useState(initial)
  return (
    <fieldset disabled={busy}>
      <legend>Permissões por área</legend>
      <p>
        Consultar permite ler os dados da área. Com aprovação permite também preparar alterações para
        decidires aqui.
      </p>
      {Object.entries(areas).map(([k, name]) => (
        <div key={k}>
          <label className={styles.row}>
            {name}
            <select
              value={g[k] ?? ''}
              onChange={(e) => {
                const next = { ...g }
                if (e.target.value) next[k] = e.target.value as Grants[string]
                else delete next[k]
                for (const op of automatic) if (tools[op].area === k) delete next[op]
                set(next)
              }}
            >
              <option value="">Desativado</option>
              {k === 'agenda' && <option value="busy">Só ocupação</option>}
              <option value="read">Consultar</option>
              <option value="ask">Com aprovação</option>
            </select>
          </label>
          {g[k] === 'ask' &&
            automatic
              .filter((op) => tools[op].area === k)
              .map((op) => (
                <label key={op} className={styles.choice}>
                  <input
                    type="checkbox"
                    checked={g[op] === 'auto'}
                    onChange={(e) => {
                      const next = { ...g }
                      if (e.target.checked) next[op] = 'auto'
                      else delete next[op]
                      set(next)
                    }}
                  />{' '}
                  Permitir sem aprovação · {action(op)}
                </label>
              ))}
        </div>
      ))}
      <p>
        Os títulos podem revelar dados pessoais. A revogação bloqueia novos acessos e cancela pedidos
        pendentes. Não apaga os dados já enviados ao assistente.
      </p>
      <button className={styles.primary} disabled={!Object.keys(g).length} onClick={() => onSave(g)}>
        {Object.keys(initial).length ? 'Guardar e cancelar pendentes' : 'Autorizar ligação'}
      </button>
    </fieldset>
  )
}

function Details({ data }: { data: Args }) {
  return (
    <dl>
      {Object.entries(data).map(([key, v]) =>
        v === null || key === 'id' || (v === 0 && ['duplicados', 'conflitos'].includes(key)) ? null : (
          <div key={key}>
            <dt>{label(key)}</dt>
            <dd>
              {typeof v === 'object' && !Array.isArray(v) ? (
                <Details data={v as Args} />
              ) : typeof v === 'boolean' ? (
                v ? (
                  'Sim'
                ) : (
                  'Não'
                )
              ) : (
                String(v)
              )}
            </dd>
          </div>
        ),
      )}
    </dl>
  )
}

export default function Assistentes({ oauth, domain }: { oauth?: Args; domain?: string }) {
  const [panel, setPanel] = useState<Panel>()
  const [invite, setInvite] = useState('')
  const [notice, show] = useState('')
  const [busy, lock] = useState(false)
  const [tz, zone] = useState('')
  const [url, setUrl] = useState('')
  const [login, requireLogin] = useState(false)
  const [tab, go] = useState('Pedidos')
  async function load() {
    try {
      const res = await fetch('/api/assistentes', { cache: 'no-store' })
      const value = await res.json()
      if (value.error === 'login') {
        requireLogin(true)
        return
      }
      if (!res.ok) {
        show(
          value.error === 'offline'
            ? 'O conector ainda não está ativo neste ambiente.'
            : 'Não foi possível carregar as ligações.',
        )
        return
      }
      setPanel(value)
    } catch {
      show('Não foi possível carregar. Verifica a ligação e tenta novamente.')
    }
  }
  useEffect(() => {
    zone(Intl.DateTimeFormat().resolvedOptions().timeZone)
    setUrl(location.origin + '/api/mcp')
    load()
  }, [])
  async function send(data: Args) {
    lock(true)
    show('')
    try {
      const res = await fetch('/api/assistentes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      const result = await res.json()
      if (result.error === 'convite') {
        show('Introduz um convite válido para participar no piloto.')
        return
      }
      if (!res.ok || result.error) throw Error()
      if (result.redirect) {
        window.location.assign(result.redirect)
        return
      }
      show(
        result.estado === 'desatualizado'
          ? 'Os dados mudaram. Pede uma nova prévia ao assistente.'
          : result.estado
            ? 'Pedido ' + label(result.estado) + '.'
            : 'Ligação atualizada.',
      )
      await load()
    } catch {
      show('Não foi possível confirmar o resultado. Atualiza antes de repetir.')
    } finally {
      lock(false)
    }
  }
  const pending = panel?.requests.filter((i) => i.state === 'pendente') ?? []
  function client(id: string) {
    const c = panel?.links.find((x) => x.id === id)
    return c ? new URL(c.callback).host + ' · ' + c.tz : 'Ligação terminada'
  }
  return (
    <main className={styles.wrap}>
      <Link href="/perfil">‹ Perfil</Link>
      <h1>{oauth ? 'Autorizar assistente' : 'Assistentes de IA'}</h1>
      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}
      {login ? (
        <section>
          <p>Inicia sessão no Nexus para continuar.</p>
          <Link
            href="/auth?assistente=1"
            onClick={() => sessionStorage.setItem('nexus-consent', location.pathname + location.search)}
          >
            Iniciar sessão
          </Link>
        </section>
      ) : !panel ? (
        !notice ? (
          <p>A carregar…</p>
        ) : (
          <button onClick={() => location.reload()}>Voltar a tentar</button>
        )
      ) : oauth ? (
        <section>
          <h2>{domain}</h2>
          <p>
            Este domínio quer aceder à tua conta durante 30 dias. Confirma que o reconheces e que iniciaste
            este pedido. O registo de clientes é aberto.
          </p>
          <label className={styles.row}>
            Fuso horário
            <input value={tz} onChange={(e) => zone(e.target.value)} />
          </label>
          {panel.invite && (
            <label className={styles.row}>
              Convite do piloto
              <input
                type="password"
                autoComplete="off"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
              />
            </label>
          )}
          <Access
            initial={{}}
            busy={busy}
            onSave={(grants) => send({ cmd: 'allow', oauth, tz, grants, invite })}
          />
          <button
            disabled={busy}
            onClick={() => {
              const back = new URL(String(oauth.redirect_uri))
              back.searchParams.set('error', 'access_denied')
              if (oauth.state) back.searchParams.set('state', String(oauth.state))
              location.assign(back.href)
            }}
          >
            Recusar e voltar
          </button>
        </section>
      ) : (
        <>
          <p>Escolhe o que cada assistente pode consultar e decide que alterações guardar.</p>
          <details open={!panel.links.length}>
            <summary>Ligar a Muse ou outro assistente</summary>
            <p>
              Adiciona um servidor MCP remoto no assistente. Usa este endereço e escolhe OAuth. Confirma o
              domínio de retorno e as permissões no Nexus.
            </p>
            <code>{url}</code>
            <button
              onClick={() =>
                navigator.clipboard.writeText(url).then(
                  () => show('Endereço copiado.'),
                  () => show('Seleciona e copia o endereço acima.'),
                )
              }
            >
              Copiar endereço
            </button>
          </details>
          <nav>
            {['Pedidos', 'Ligações', 'Histórico'].map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => go(t)}>
                {t} {t === 'Pedidos' ? pending.length : t === 'Ligações' ? panel.links.length : ''}
              </button>
            ))}
          </nav>
          {tab === 'Pedidos' && (
            <>
              {!pending.length && <p>Não há pedidos a aguardar aprovação.</p>}
              {pending.map((item) => (
                <section key={item.id}>
                  <small>{client(item.link)}</small>
                  <h2>{action(item.action)}</h2>
                  {item.before_state && <Details data={item.before_state} />}
                  {item.args && <Details data={item.args} />}
                  <p>Prazo de decisão no teu dispositivo · {format(item.expires)}</p>
                  <button
                    className={styles.primary}
                    disabled={busy || Date.parse(item.expires) <= Date.now()}
                    onClick={() => send({ cmd: 'decision', link: item.link, id: item.id, approve: true })}
                  >
                    Aprovar
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => send({ cmd: 'decision', link: item.link, id: item.id, approve: false })}
                  >
                    Recusar
                  </button>
                </section>
              ))}
            </>
          )}
          {tab === 'Ligações' &&
            (!panel.links.length ? (
              <p>Ainda não há ligações.</p>
            ) : (
              panel.links.map((c) => (
                <section key={c.id}>
                  <h2>{new URL(c.callback).host}</h2>
                  <p>
                    {c.tz} · Expira em {format(c.expires)}
                  </p>
                  <p>{c.last_seen ? 'Último acesso em ' + format(c.last_seen) : 'Sem acessos'}</p>
                  <details>
                    <summary>Gerir permissões</summary>
                    <Access
                      initial={c.grants}
                      busy={busy}
                      onSave={(grants) => send({ cmd: 'permissions', link: c.id, grants })}
                    />
                  </details>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Desligar este assistente e cancelar os pedidos pendentes?'))
                        send({ cmd: 'revoke', link: c.id })
                    }}
                  >
                    Revogar acesso
                  </button>
                </section>
              ))
            ))}
          {tab === 'Histórico' && (
            <>
              <h2>Recibos</h2>
              {panel.requests
                .filter((q) => q.state !== 'pendente')
                .map((q) => (
                  <section key={q.id}>
                    <Link href={routes[q.area]}>{action(q.action)}</Link>
                    <p>
                      {label(q.state)} · {format(q.created_at)}
                    </p>
                    <small>
                      {client(q.link)} · {q.id}
                    </small>
                  </section>
                ))}
              <h2>Últimos acessos</h2>
              {panel.log.map((e, i) => (
                <div key={i} className={styles.row}>
                  <div>
                    {action(e.action)}
                    <p>{client(e.link)}</p>
                  </div>
                  <small>
                    {label(e.outcome)} · {format(e.at)}
                  </small>
                </div>
              ))}
            </>
          )}
          <button
            disabled={busy}
            onClick={() => {
              show('')
              load()
            }}
          >
            Atualizar
          </button>
        </>
      )}
    </main>
  )
}
