import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Args } from './catalogo'

export const methods = ['none', 'client_secret_basic', 'client_secret_post'] as const
const prefixes = ['n', 'b', 'p']

function sign(value: string) {
  return createHmac('sha256', process.env.NEXUS_MCP_KEY!).update(value).digest('base64url')
}
function matches(actual: unknown, expected: string) {
  if (typeof actual !== 'string' || actual.length !== expected.length) return false
  const bytes = Buffer.from(actual)
  return bytes.length === expected.length && timingSafeEqual(bytes, Buffer.from(expected))
}
function fingerprint(uri: string) {
  const url = new URL(uri)
  if (
    uri.length > 1024 ||
    uri !== uri.trim() ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    uri.includes('#') ||
    url.searchParams.has('code') ||
    url.searchParams.has('state')
  )
    throw Error('callback')
  return createHash('sha256').update(uri).digest('base64url')
}

// O identificador vincula o método e os retornos exatos. O nonce isola dois
// registos do mesmo cliente para que um não obtenha o segredo do outro.
export function registerClient(uris: unknown, method: unknown = 'none') {
  const index = methods.findIndex((m) => method === m)
  if (index < 0 || !Array.isArray(uris) || !uris.length || uris.length > 8) throw Error('client')
  const hashes = uris.map((uri) => {
    if (typeof uri !== 'string') throw Error('callback')
    return fingerprint(uri)
  })
  const raw = [prefixes[index], randomBytes(16).toString('base64url'), ...hashes].join('.')
  const client_id = raw + '.' + sign('registration:' + raw)
  return {
    client_id,
    redirect_uris: uris,
    token_endpoint_auth_method: methods[index],
    ...(index === 0 ? {} : { client_secret: sign('secret:' + client_id), client_secret_expires_at: 0 }),
  }
}

function registration(id: string) {
  // Clientes públicos da versão inicial usam um HMAC de 43 caracteres.
  if (/^[A-Za-z0-9_-]{43}$/.test(id)) return { method: 'none', hashes: null }
  const parts = id.split('.')
  const signature = parts.pop()
  const index = prefixes.indexOf(parts[0])
  if (
    id.length > 512 ||
    index < 0 ||
    parts.length < 3 ||
    !matches(signature, sign('registration:' + parts.join('.')))
  )
    throw Error('invalid_client')
  return { method: methods[index], hashes: parts.slice(2) }
}

export function acceptsRedirect(id: string, uri: string) {
  const hash = fingerprint(uri)
  const { hashes } = registration(id)
  return hashes ? hashes.includes(hash) : matches(id, sign('client:' + uri))
}

export function authenticateClient(header: string | null, form: Args): string {
  let id = form.client_id,
    secret = form.client_secret
  if (header !== null) {
    const encoded = /^Basic ([a-z0-9+/]+=*)$/i.exec(header)?.[1]
    if (!encoded || secret !== undefined) throw Error('invalid_client')
    const pair = Buffer.from(encoded, 'base64').toString('utf8').split(':')
    if (pair.length !== 2) throw Error('invalid_client')
    const user = decodeURIComponent(pair[0])
    if (id !== undefined && id !== user) throw Error('invalid_client')
    id = user
    secret = decodeURIComponent(pair[1])
  }
  if (typeof id !== 'string') throw Error('invalid_client')
  const { method } = registration(id)
  if (method === 'none') {
    if (header !== null || secret !== undefined) throw Error('invalid_client')
  } else if (
    (method === 'client_secret_basic') !== (header !== null) ||
    !matches(secret, sign('secret:' + id))
  ) {
    throw Error('invalid_client')
  }
  return id
}
