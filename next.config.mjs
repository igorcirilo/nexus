// O Nexus tem um único emissor OAuth. Alguns clientes começam pelo caminho
// completo do recurso e outros usam os endpoints convencionais na raiz.
const metadata = '/.well-known/oauth-authorization-server'
const protectedResource = '/.well-known/oauth-protected-resource'
// Alguns clientes consultam o documento OAuth pelo caminho de descoberta
// OpenID. Devolver apenas as capacidades OAuth reais do Nexus.
const openid = '/.well-known/openid-configuration'
const resourcePath = '/api/mcp'
const bases = ['/api', resourcePath, '/mcp', '/oauth']
const endpointPrefixes = [
  '',
  '/api',
  '/api/oauth',
  resourcePath,
  resourcePath + '/oauth',
  '/mcp',
  '/mcp/oauth',
]
const aliases = [
  { source: openid, destination: metadata },
  ...bases.flatMap((base) =>
    [metadata, openid].flatMap((doc) => [
      { source: doc + base, destination: metadata },
      { source: base + doc, destination: metadata },
    ]),
  ),
  ...[resourcePath, '/mcp', '/api'].map((base) => ({
    source: base + protectedResource,
    destination: protectedResource + resourcePath,
  })),
  { source: protectedResource + '/mcp', destination: protectedResource + resourcePath },
  ...['register', 'token'].flatMap((action) =>
    endpointPrefixes.map((prefix) => ({
      source: prefix + '/' + action,
      destination: '/oauth/' + action,
    })),
  ),
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return aliases
  },
  async redirects() {
    // Garantir que o regresso após login usa o mesmo caminho que o consentimento.
    const panel = ['/configuracoes/integracoes', '/configuracoes/assistentes'].map((source) => ({
      source,
      destination: '/perfil/assistentes',
      permanent: false,
    }))
    return endpointPrefixes
      .map((prefix) => ({
        source: prefix + '/authorize',
        destination: '/oauth/authorize',
        permanent: false,
      }))
      .concat(panel, [{ source: '/mcp', destination: resourcePath, permanent: false }])
  },
  async headers() {
    const privatePages = ['/oauth/:path*', '/perfil/assistentes'].map((source) => ({
      source,
      headers: [
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'private, no-store' },
      ],
    }))
    // Metadados, registo e troca de código não usam cookies. Nunca aplicar
    // estes cabeçalhos ao painel, consentimento ou operações privadas.
    const discovery = [
      metadata,
      protectedResource,
      protectedResource + '/api/mcp',
      '/oauth/register',
      '/oauth/token',
      ...aliases.map((a) => a.source),
    ].map((source) => ({
      source,
      headers: [
        { key: 'Access-Control-Allow-Origin', value: '*' },
        { key: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
        { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization, MCP-Protocol-Version' },
      ],
    }))
    return [...privatePages, ...discovery]
  },
  reactStrictMode: true,
  experimental: { serverActions: { allowedOrigins: ['localhost:3001'] } },
}
export default nextConfig
