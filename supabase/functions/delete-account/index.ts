// supabase/functions/delete-account/index.ts
//
// Apaga a conta do utilizador autenticado por completo (direito ao apagamento —
// LGPD art. 18 / GDPR art. 17):
//   1. valida o JWT da sessão (Authorization: Bearer <access_token>);
//   2. limpa livros e avatares do titular no Storage;
//   3. desliga o programa e remove os registos pessoais em ordem;
//   4. remove a conta de Auth e o perfil por cascata.
//
// O cliente invoca via supabase.functions.invoke('delete-account').
//
// Deploy (uma vez):  supabase functions deploy delete-account
// Injetados automaticamente: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY
//
import { USER_DATA_TABLES } from '../_shared/account-tables.ts'

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

// Os objetos pertencem ao titular pelo primeiro segmento do caminho.
// Em caso de interrupção a listagem seguinte só inclui objetos ainda existentes.
async function removeUserFiles(admin: SupabaseClient, userId: string, bucket: string) {
  const storage = admin.storage.from(bucket)
  let previous: string | undefined
  for (;;) {
    const { data, error } = await storage.list(userId, { limit: 100, sortBy: { column: 'name', order: 'asc' } })
    if (error || !data) return false
    if (!data.length) return true
    if (previous === data[0].name || data.some(file => !file.id || /[/\\]/.test(file.name))) return false
    previous = data[0].name
    const result = await storage.remove(data.map(file => userId + '/' + file.name))
    if (result.error) return false
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)

  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Sem sessão' }, 401)

  // Valida o JWT e obtém o utilizador (com a anon key + o token do utilizador).
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: { user }, error: authErr } = await userClient.auth.getUser()
  if (authErr || !user) return json({ error: 'Sessão inválida' }, 401)

  const userId = user.id
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE)

  // Manter a autenticação disponível para recuperar operações parciais.
  const partial = () => json({ error: 'Eliminação incompleta. Verifica a conta.' }, 500)
  for (const bucket of ['book-content', 'avatars']) {
    if (!await removeUserFiles(admin, userId, bucket)) return partial()
  }
  const { error: linkError } = await admin.from('profiles').update({ program_id: null }).eq('id', userId)
  if (linkError) return partial()
  for (const table of USER_DATA_TABLES) {
    const { error } = await admin.from(table).delete().eq('user_id', userId)
    if (error) return partial()
  }

  // A FK profiles_id_fkey elimina o perfil juntamente com auth.users.
  const { error } = await admin.auth.admin.deleteUser(userId)
  if (error) return partial()
  return json({ ok: true })
})
