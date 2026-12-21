import { registerClient } from '@/lib/conector/oauth-client'
import { allowed, json, body } from '@/lib/conector/server'
export async function POST(r: Request) {
  if (!allowed(r)) return json({ error: 'temporarily_unavailable' }, 503)
  try {
    const a = await body(r)
    return json(
      {
        ...registerClient(a.redirect_uris, a.token_endpoint_auth_method),
        response_types: ['code'],
        grant_types: ['authorization_code', 'refresh_token'],
      },
      201,
    )
  } catch {
    return json({ error: 'invalid_client_metadata' }, 400)
  }
}
