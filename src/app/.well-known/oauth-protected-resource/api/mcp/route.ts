import { root, json, resource } from '@/lib/conector/server'
export function GET() {
  return json({
    resource,
    resource_name: 'Nexus',
    authorization_servers: [root],
    bearer_methods_supported: ['header'],
    scopes_supported: ['nexus'],
  })
}
