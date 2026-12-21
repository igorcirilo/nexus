import { methods } from '@/lib/conector/oauth-client'
import { root, json } from '@/lib/conector/server'
export function GET() {
  return json({
    issuer: root,
    authorization_endpoint: root + '/oauth/authorize',
    token_endpoint: root + '/oauth/token',
    registration_endpoint: root + '/oauth/register',
    response_types_supported: ['code'],
    code_challenge_methods_supported: ['S256'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: methods,
    scopes_supported: ['nexus'],
  })
}
