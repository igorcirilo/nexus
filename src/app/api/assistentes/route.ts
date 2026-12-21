import { allowed, json, body, call, authorization, random, sha } from '@/lib/conector/server'
import { validateSelection, isObject } from '@/lib/conector/catalogo'
export async function GET(r: Request) {
  if (!allowed(r)) return json({ error: 'offline' }, 503)
  try {
    return json(
      await call(new URL(r.url).searchParams.has('pendentes') ? 'pending_count' : 'panel', {}, true),
    )
  } catch (e) {
    return json({ error: e instanceof Error && e.message === 'login' ? 'login' : 'indisponivel' }, 401)
  }
}
export async function POST(r: Request) {
  if (!allowed(r) || r.headers.get('origin') !== new URL(r.url).origin) return json({ error: 'origin' }, 403)
  try {
    const a = await body(r)
    if (a.cmd === 'allow' && isObject(a.oauth)) {
      const c = authorization(a.oauth)
      if (typeof a.tz !== 'string' || !/^([\w+-]+\/)*[\w+-]+$/.test(a.tz)) throw Error()
      new Intl.DateTimeFormat('pt', { timeZone: a.tz })
      const code = random()
      const accepted = await call(
        'allow',
        {
          ...c,
          tz: a.tz,
          grants: validateSelection(a.grants),
          code: sha(code),
          invite: typeof a.invite === 'string' ? sha(a.invite.trim()) : null,
        },
        true,
      )
      if (!accepted.ok) return json({ error: accepted.error }, 403)
      const target = new URL(c.callback)
      target.searchParams.set('code', code)
      if (typeof a.oauth.state === 'string') target.searchParams.set('state', a.oauth.state)
      return json({ redirect: target.href })
    }
    if (a.cmd === 'defaults')
      return json(await call('defaults', { grants: validateSelection(a.grants) }, true))
    if (a.cmd === 'permissions')
      return json(await call('permissions', { link: a.link, grants: validateSelection(a.grants) }, true))
    if (a.cmd === 'revoke') return json(await call('revoke', { link: a.link }, true))
    if (a.cmd === 'decision' && typeof a.approve === 'boolean')
      return json(
        await call(
          'decision',
          {
            link: a.link,
            id: a.id,
            approve: a.approve,
            disabled: (process.env.NEXUS_MCP_DISABLED || '').split(','),
          },
          true,
        ),
      )
    throw Error()
  } catch {
    return json({ error: 'pedido_invalido' }, 400)
  }
}
