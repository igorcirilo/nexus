'use client'
import { useEffect, useState, useRef } from 'react'
import Link from 'next/link'
import Setup from '@/app/oauth/configurar/Setup'
import Autonomia, { overview } from './Autonomia'
import { Area, Args, Grants, routes, tools } from '@/lib/conector/catalogo'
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
  defaults: Grants | null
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
  possivel_duplicado: 'não executado · possível duplicado',
  conflito: 'não executado · conflito de horário',
}
const label = (s: string) => names[s] ?? s.replaceAll('_', ' ')
const action = (s: string) =>
  s === 'criar_evento' ? 'Criar evento na agenda' : (tools[s]?.description.split('.')[0] ?? label(s))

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
  const [tab, go] = useState('')
  const version = useRef(0)
  async function load() {
    const request = ++version.current
    try {
      const res = await fetch('/api/assistentes', { cache: 'no-store' })
      const value = await res.json()
      if (request !== version.current) return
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
      requireLogin(false)
      setPanel(value)
      go(
        (prev) =>
          prev ||
          (location.hash === '#pedidos' || value.requests.some((q: Item) => q.state === 'pendente')
            ? 'Pedidos'
            : 'Permissões'),
      )
    } catch {
      show('Não foi possível carregar. Verifica a ligação e tenta novamente.')
    }
  }
  useEffect(() => {
    zone(Intl.DateTimeFormat().resolvedOptions().timeZone)
    setUrl(location.origin)
    load()
    if (oauth) return
    function refresh() {
      if (document.visibilityState === 'visible') void load()
    }
    const timer = setInterval(refresh, 20000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [oauth])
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
            : data.cmd === 'defaults'
              ? 'Preferências guardadas para a próxima ligação.'
              : data.cmd === 'revoke'
                ? 'Acesso revogado.'
                : 'Permissões atualizadas.',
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
          <Autonomia
            button="Autorizar ligação"
            initial={panel.defaults ?? {}}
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
          <p>Escolhe o que a Muse e outros assistentes podem fazer na tua conta.</p>
          <nav aria-label="Assistentes">
            {['Permissões', 'Pedidos', 'Histórico'].map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => go(t)}>
                {t}
                {t === 'Pedidos' && <span aria-live="polite"> · {pending.length}</span>}
              </button>
            ))}
          </nav>
          {pending.length > 0 && tab !== 'Pedidos' && (
            <button className={styles.banner} onClick={() => go('Pedidos')}>
              {pending.length === 1
                ? '1 pedido aguarda aprovação'
                : pending.length + ' pedidos aguardam aprovação'}{' '}
              →
            </button>
          )}
          {tab === 'Pedidos' && (
            <>
              <h2 id="pedidos">Pedidos de aprovação</h2>
              <p>Revê cada alteração antes de aprovar. Os pedidos expiram após 15 minutos.</p>
              {!pending.length && <p>Não há pedidos a aguardar aprovação.</p>}
              {pending.map((item) => (
                <section key={item.id}>
                  <small>{client(item.link)}</small>
                  <h2>{action(item.action)}</h2>
                  {item.before_state && <Details data={item.before_state} />}
                  {item.args && <Details data={item.args} />}
                  <p>Decide até {format(item.expires)}</p>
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
          <div hidden={tab !== 'Permissões'}>
            <h2>Assistentes com acesso</h2>
            {!panel.links.length ? (
              <p>Ainda não há assistentes ligados.</p>
            ) : (
              panel.links.map((c) => (
                <section key={c.id}>
                  <h2>{new URL(c.callback).host}</h2>
                  <p>
                    {c.tz} · Expira em {format(c.expires)}
                  </p>
                  <p>{c.last_seen ? 'Último acesso em ' + format(c.last_seen) : 'Sem acessos'}</p>
                  <strong>{overview(c.grants)}</strong>
                  <details>
                    <summary>Gerir permissões</summary>
                    <Autonomia
                      key={JSON.stringify(c.grants)}
                      button="Guardar e cancelar pedidos pendentes"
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
            )}
            <section>
              <h2>Próxima ligação</h2>
              <p>
                Estas preferências aparecem quando autorizares um novo assistente. Guardá-las não dá acesso
                nem altera ligações atuais.
              </p>
              <Autonomia
                key={JSON.stringify(panel.defaults)}
                initial={panel.defaults ?? {}}
                button="Guardar preferências"
                busy={busy}
                onSave={(grants) => send({ cmd: 'defaults', grants })}
              />
            </section>
            <details>
              <summary>Ligar a Muse ou outro assistente</summary>
              {url && <Setup root={url} />}
            </details>
          </div>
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
