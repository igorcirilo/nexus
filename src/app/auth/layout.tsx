import type { Viewport } from 'next'
import './auth.css'

// Permitir ampliar o formulário sem alterar o viewport das outras rotas.
export const viewport: Viewport = { maximumScale: 5, userScalable: true }

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children
}
