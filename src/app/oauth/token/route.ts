import { authenticateClient } from '@/lib/conector/oauth-client'
import { createHash } from 'node:crypto'
import { allowed, json, body, call, random, resource, sha } from '@/lib/conector/server'
export async function POST(r: Request) {
  if (!allowed(r)) return json({ error: 'temporarily_unavailable' }, 503)
  try {
    const a = await body(r, true)
    const exchange = a.grant_type === 'authorization_code'
    if (!exchange && a.grant_type !== 'refresh_token') return json({ error: 'unsupported_grant_type' }, 400)
    if (a.resource !== undefined && a.resource !== resource) throw Error()
    let client: string
    try {
      client = authenticateClient(r.headers.get('authorization'), a)
    } catch {
      return json({ error: 'invalid_client' }, 401, { 'WWW-Authenticate': 'Basic realm="Nexus"' })
    }
    const access_token = random(),
      refresh_token = random()
    const p: Record<string, unknown> = {
      new_access: sha(access_token),
      new_refresh: sha(refresh_token),
      client,
    }
    if (exchange) {
      if (
        typeof a.code_verifier !== 'string' ||
        !/^[a-zA-Z0-9._~-]{43,128}$/.test(a.code_verifier) ||
        typeof a.code !== 'string'
      )
        throw Error()
      p.challenge = createHash('sha256').update(a.code_verifier).digest('base64url')
      p.code = sha(a.code)
      p.callback = a.redirect_uri
    } else {
      if (typeof a.refresh_token !== 'string') throw Error()
      p.refresh = sha(a.refresh_token)
    }
    const result = await call(exchange ? 'exchange' : 'refresh', p)
    if (!result.ok) throw Error()
    return json({ access_token, refresh_token, expires_in: 1800, token_type: 'Bearer', scope: 'nexus' })
  } catch {
    return json({ error: 'invalid_grant' }, 400)
  }
}
