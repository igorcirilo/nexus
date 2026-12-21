// O Nexus tem um único emissor OAuth. Alguns clientes começam pelo caminho
// completo do recurso e outros usam os endpoints convencionais na raiz.
const metadata = '/.well-known/oauth-authorization-server'
const protectedResource = '/.well-known/oauth-protected-resource'
const aliases = [
  { source: metadata + '/api/mcp', destination: metadata },
  { source: '/api/mcp' + metadata, destination: metadata },
  { source: '/api/mcp' + protectedResource, destination: protectedResource + '/api/mcp' },
  ...['register', 'token'].flatMap((action) =>
    ['', '/api/mcp', '/api/mcp/oauth'].map((prefix) => ({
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
      source, destination: '/perfil/assistentes', permanent: false,
    }))
    return ['/authorize', '/api/mcp/authorize', '/api/mcp/oauth/authorize'].map((source) => ({
      source,
      destination: '/oauth/authorize',
      permanent: false,
    })).concat(panel)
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
