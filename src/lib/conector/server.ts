import { createHash, createHmac, randomBytes } from 'node:crypto'
import { createServerSupabase } from '@/lib/supabase-server'
import { createClient } from '@supabase/supabase-js'
import { Args, isObject } from './catalogo'

export const root = process.env.NEXUS_MCP_ORIGIN || 'https://nexus301.vercel.app'
export const resource = root + '/api/mcp'
export const discovery = root + '/.well-known/oauth-protected-resource/api/mcp'
export const gateway = () => process.env.NEXUS_MCP_KEY
export const sha = (v: string) => createHash('sha256').update(v).digest('hex')
export const random = () => randomBytes(32).toString('base64url')
export const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}
export const json = (value: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(value, { status, headers: { ...headers, ...extra } })
export const allowed = (r: Request) => !!gateway() && new URL(r.url).origin === root
export async function body(r: Request, form = false) {
  if (
    !r.headers
      .get('content-type')
      ?.toLowerCase()
      .startsWith(form ? 'application/x-www-form-urlencoded' : 'application/json')
  )
    throw Error('content')
  const reader = r.body?.getReader()
  if (!reader) throw Error('body')
  const decoder = new TextDecoder()
  let text = '',
    size = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    size += part.value.byteLength
    if (size > 65536) {
      await reader.cancel()
      throw Error('size')
    }
    text += decoder.decode(part.value, { stream: true })
  }
  text += decoder.decode()
  const v: unknown = form ? Object.fromEntries(new URLSearchParams(text)) : JSON.parse(text)
  if (!isObject(v)) throw Error('body')
  return v
}
export async function call(cmd: string, p: Args, panel = false) {
  const key = gateway()
  if (!key) throw Error('offline')
  const db = panel
    ? await createServerSupabase()
    : createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      })
  if (panel && !(await db.auth.getUser()).data.user) throw Error('login')
  const { data, error } = await db
    .rpc('nexus_connector', { gateway: key, cmd, p })
    .abortSignal(AbortSignal.timeout(10000))
  if (error || !isObject(data)) throw Error('database')
  return data
}
export function clientId(uri: string) {
  const url = new URL(uri)
  if (
    uri.length > 1024 ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    url.searchParams.has('code') ||
    url.searchParams.has('state')
  )
    throw Error('callback')
  return createHmac('sha256', gateway()!)
    .update('client:' + uri)
    .digest('base64url')
}
export function authorization(a: Args) {
  if (
    typeof a.redirect_uri !== 'string' ||
    a.client_id !== clientId(a.redirect_uri) ||
    a.response_type !== 'code' ||
    a.code_challenge_method !== 'S256' ||
    typeof a.code_challenge !== 'string' ||
    !/^[\w-]{43}$/.test(a.code_challenge) ||
    (a.resource !== undefined && a.resource !== resource) ||
    (a.scope !== undefined && a.scope !== 'nexus') ||
    (a.state !== undefined && (typeof a.state !== 'string' || a.state.length > 2048))
  )
    throw Error('oauth')
  return { callback: a.redirect_uri, client: a.client_id, challenge: a.code_challenge }
}
