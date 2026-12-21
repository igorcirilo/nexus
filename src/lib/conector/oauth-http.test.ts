// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { GET, POST, OPTIONS } from '@/app/api/mcp/route'
import { POST as register } from '@/app/oauth/register/route'
import { POST as token } from '@/app/oauth/token/route'
import { authorization, resource, root, discovery } from './server'
import { createHash } from 'node:crypto'

beforeEach(() => {
  vi.stubEnv('NEXUS_MCP_KEY', 'test-credential')
})
afterEach(() => vi.unstubAllEnvs())
const browser = { accept: 'text/html,application/xhtml+xml,*/*' }
describe('Navegação e protocolo MCP', () => {
  it('abrir no navegador mostra como ligar sem devolver invalid_token', async () => {
    const page = await GET(new Request(resource + '?code=omit', { headers: browser }))
    expect(page.status).toBe(307)
    expect(page.headers.get('location')).toBe(root + '/oauth/configurar')
    expect(page.headers.get('cache-control')).toBe('no-store')
  })
  it('mantém o desafio de descoberta quando não há sessão MCP', async () => {
    for (const method of ['GET', 'POST']) {
      const req = new Request(resource, {
        method,
        headers: { accept: 'application/json, text/event-stream' },
      })
      const result = method === 'POST' ? await POST(req) : await GET(req)
      expect(result.status).toBe(401)
      expect(result.headers.get('WWW-Authenticate')).toContain(discovery)
    }
  })
  it.each(['none', 'client_secret_basic', 'client_secret_post'])(
    'encaminha pedidos OAuth %s mantendo o PKCE e o estado',
    async (method) => {
      const uri = 'https://example.org/mobile/cb'
      const reg = await register(
        new Request(root + '/oauth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ redirect_uris: [uri], token_endpoint_auth_method: method }),
        }),
      )
      expect(reg.status).toBe(201)
      const { client_id } = await reg.json()
      const params = new URLSearchParams({
        client_id,
        redirect_uri: uri,
        state: 'estado+1',
        response_type: 'code',
        resource,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update('a'.repeat(43)).digest('base64url'),
        client_secret: 'omit',
      })
      const req = await GET(new Request(resource + '?' + params, { headers: browser }))
      const url = new URL(req.headers.get('location')!)
      expect(url.pathname).toBe('/oauth/authorize')
      expect(url.searchParams.get('state')).toBe('estado+1')
      expect(url.searchParams.has('client_secret')).toBe(false)
      expect(authorization(Object.fromEntries(url.searchParams)).callback).toBe(uri)
      expect(() =>
        authorization({ ...Object.fromEntries(url.searchParams), redirect_uri: 'https://example.com/' }),
      ).toThrow()
      if (method !== 'none') {
        const rejected = await token(
          new Request(root + '/oauth/token', {
            method: 'POST',
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id,
              client_secret: 'invalid',
            }),
          }),
        )
        expect(rejected.status).toBe(401)
      }
    },
  )
})

it('expõe apenas a descoberta pública da ligação em pedidos de outra origem', async () => {
  const origin = 'https://example.org'
  expect(OPTIONS().status).toBe(204)
  const res = await POST(new Request(resource, { method: 'POST', headers: { origin } }))
  expect(res.status).toBe(401)
  expect(res.headers.get('Access-Control-Expose-Headers')).toBe('WWW-Authenticate')
  expect(res.headers.get('WWW-Authenticate')).toContain(discovery)
  const privateRes = await POST(
    new Request(resource, { method: 'POST', headers: { origin, authorization: 'Bearer ' + 'a'.repeat(43) } }),
  )
  expect(privateRes.status).toBe(403)
  expect(privateRes.headers.has('Access-Control-Allow-Origin')).toBe(false)
})

it('mantém a descoberta e o consentimento no mesmo emissor para caminhos relativos', async () => {
  const { default: config } = await import('../../../next.config.mjs')
  const rewrites = await config.rewrites?.()
  const redirects = await config.redirects?.()
  if (!Array.isArray(rewrites) || !redirects) throw Error('Rotas OAuth ausentes')
  const destinations = [...rewrites, ...redirects]
  const routes = new Map(destinations.map(({ source, destination }) => [source, destination]))
  expect(routes.size).toBe(destinations.length)
  const metadata = '/.well-known/oauth-authorization-server'
  const fallback = '/.well-known/openid-configuration'
  for (const path of [fallback, fallback + '/api/mcp', '/api/mcp' + fallback, '/api' + metadata])
    expect(routes.get(path)).toBe(metadata)
  for (const endpoint of ['authorize', 'token', 'register'])
    expect(routes.get('/api/oauth/' + endpoint)).toBe('/oauth/' + endpoint)
  expect(routes.get('/mcp')).toBe('/api/mcp')
  expect(routes.has('/oauth/authorize')).toBe(false)
})
