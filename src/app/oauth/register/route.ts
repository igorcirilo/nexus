import { allowed, json, body, clientId } from '@/lib/conector/server'
export async function POST(r: Request) {
  if (!allowed(r)) return json({ error: 'temporarily_unavailable' }, 503)
  try {
    const a = await body(r)
    if (
      !Array.isArray(a.redirect_uris) ||
      a.redirect_uris.length !== 1 ||
      typeof a.redirect_uris[0] !== 'string' ||
      (a.token_endpoint_auth_method && a.token_endpoint_auth_method !== 'none')
    )
      throw Error()
    return json(
      {
        client_id: clientId(a.redirect_uris[0]),
        redirect_uris: a.redirect_uris,
        token_endpoint_auth_method: 'none',
        response_types: ['code'],
        grant_types: ['authorization_code', 'refresh_token'],
      },
      201,
    )
  } catch {
    return json({ error: 'invalid_client_metadata' }, 400)
  }
}
