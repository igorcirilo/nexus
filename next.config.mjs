/** @type {import('next').NextConfig} */
// O navegador usa o serviço dedicado de notificações em /push-worker.js.
const nextConfig = {
  async headers() {
    return ['/oauth/:path*', '/perfil/assistentes'].map(source => ({
      source, headers: [
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'private, no-store' },
      ],
    }))
  },
  reactStrictMode: true,
  experimental: { serverActions: { allowedOrigins: ['localhost:3001'] } },
}
export default nextConfig
