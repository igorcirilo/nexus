// @vitest-environment node
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { authenticateClient, acceptsRedirect, registerClient } from './oauth-client'

const callback = 'https://example.org/cb'
const other = 'https://example.net/return'
const basic = (client: string, secret: string) =>
  'Basic ' + Buffer.from(client + ':' + secret).toString('base64')
beforeEach(() => {
  vi.stubEnv('NEXUS_MCP_KEY', 'test-only')
})
afterEach(() => vi.unstubAllEnvs())
describe('OAuth do conector', () => {
  it('mantém os clientes públicos anteriores', () => {
    const old = createHmac('sha256', 'test-only')
      .update('client:' + callback)
      .digest('base64url')
    expect(acceptsRedirect(old, callback)).toBe(true)
    expect(acceptsRedirect(old, other)).toBe(false)
    expect(authenticateClient(null, { client_id: old })).toBe(old)
  })
  it('restringe o retorno aos endereços exatos registados', () => {
    const { client_id, client_secret } = registerClient([callback, other])
    expect(client_secret).toBeUndefined()
    expect(acceptsRedirect(client_id, callback)).toBe(true)
    expect(acceptsRedirect(client_id, other)).toBe(true)
    expect(acceptsRedirect(client_id, callback + '?next=1')).toBe(false)
    expect(authenticateClient(null, { client_id })).toBe(client_id)
    expect(() => registerClient(['http://example.org'])).toThrow()
    expect(() => registerClient([callback + '#fragment'])).toThrow()
  })
  it('não permite reutilizar o segredo de um novo registo nem omitir o segredo', () => {
    const c = registerClient([callback], 'client_secret_basic')
    const again = registerClient([callback], 'client_secret_basic')
    expect(c.client_id).not.toBe(again.client_id)
    expect(authenticateClient(basic(c.client_id, c.client_secret!), {})).toBe(c.client_id)
    expect(() => authenticateClient(basic(c.client_id, again.client_secret!), {})).toThrow()
    expect(() => authenticateClient(null, { client_id: c.client_id })).toThrow()
    expect(() =>
      authenticateClient(null, { client_id: c.client_id, client_secret: c.client_secret }),
    ).toThrow()
    expect(() =>
      authenticateClient(basic(c.client_id, c.client_secret!), { client_id: again.client_id }),
    ).toThrow()
    expect(() => acceptsRedirect('n' + c.client_id.slice(1), callback)).toThrow()
  })
  it('valida o segredo no corpo só para client_secret_post', () => {
    const c = registerClient([callback], 'client_secret_post')
    expect(authenticateClient(null, { client_id: c.client_id, client_secret: c.client_secret })).toBe(
      c.client_id,
    )
    expect(() => authenticateClient(null, { client_id: c.client_id, client_secret: 'invalid' })).toThrow()
    expect(() => authenticateClient(basic(c.client_id, c.client_secret!), {})).toThrow()
  })
})
