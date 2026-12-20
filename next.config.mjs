/** @type {import('next').NextConfig} */
// O navegador usa o serviço dedicado de notificações em /push-worker.js.
const nextConfig = {
  reactStrictMode: true,
  experimental: { serverActions: { allowedOrigins: ['localhost:3001'] } },
}
export default nextConfig
