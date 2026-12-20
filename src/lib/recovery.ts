import { createClient } from '@supabase/supabase-js'
import { createResilientFetch } from './supabase-fetch'

// O link pode abrir noutro separador do mesmo navegador. Só o verificador
// PKCE sobrevive à navegação. A sessão de recuperação nunca substitui os
// cookies de login nem fica disponível depois de fechar a página.
function createRecoveryClient() {
  const storageKey = 'nexus-password-recovery'
  const verifier = storageKey + '-code-verifier'
  const memory = new Map<string, string>()
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://placeholder.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder-anon-key',
    {
      global: { fetch: createResilientFetch(15_000).fetch },
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: false,
        autoRefreshToken: false,
        storageKey,
        storage: {
          getItem(key) {
            return key === verifier ? localStorage.getItem(key) : memory.get(key) ?? null
          },
          setItem(key, value) {
            if (key === verifier) localStorage.setItem(key, value)
            else memory.set(key, value)
          },
          removeItem(key) {
            if (key === verifier) localStorage.removeItem(key)
            else memory.delete(key)
          },
        },
      },
    },
  ).auth
}

let recovery: ReturnType<typeof createRecoveryClient> | undefined

export function recoveryAuth() {
  return recovery ??= createRecoveryClient()
}
