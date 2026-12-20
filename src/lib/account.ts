import { clearProjectionRequests } from '@/lib/projections'
import { clearBodyStorage } from '@/lib/body-storage'
import { supabase } from '@/lib/supabase'
import { BOOK_CONTENT_BUCKET, bookContentPath, downloadBookPages } from '@/lib/book-content'
import { clearDraft, clearAssessment } from '@/lib/onboarding-engine'
import { USER_DATA_TABLES } from '../../supabase/functions/_shared/account-tables'

export { USER_DATA_TABLES }

type Row = Record<string, unknown>

async function readProfile(userId: string) {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
  if (error || !data || data.id !== userId) throw new Error('Não foi possível confirmar o perfil.')
  return data
}

// A API pode devolver menos linhas do que o limite pedido. Usar a contagem
// exata, avançar pelo tamanho recebido e rejeitar páginas incompletas.
async function readRows(table: string, key: string, id: string): Promise<Row[]> {
  const rows: Row[] = []
  const seen = new Set<unknown>()
  let total: number | undefined
  do {
    const { data, error, count } = await supabase.from(table)
      .select('*', { count: 'exact' }).eq(key, id).order('id')
      .range(rows.length, rows.length + 499)
    if (error || !data || count == null || (total !== undefined && count !== total)
      || (!data.length && count > rows.length) || rows.length + data.length > count) {
      throw new Error('Não foi possível confirmar todos os registos.')
    }
    total = count
    for (const row of data) {
      if (row[key] !== id || !row.id || seen.has(row.id)) throw new Error('Registo inválido ou duplicado.')
      seen.add(row.id)
      rows.push(row)
    }
  } while (rows.length < total)
  return rows
}

export async function exportUserData(userId: string): Promise<Record<string, unknown>> {
  const profile = await readProfile(userId)
  const tables: Record<string, Row[]> = {}
  for (const table of USER_DATA_TABLES) tables[table] = await readRows(table, 'user_id', userId)
  // Estas duas tabelas pertencem ao titular através do programa.
  tables.program_days = []
  tables.program_weeks = []
  for (const program of tables.programs) {
    for (const table of ['program_days', 'program_weeks']) {
      const rows = await readRows(table, 'program_id', String(program.id))
      for (const row of rows) tables[table].push(row)
    }
  }
  for (const book of tables.books) {
    if (!book.content_path) continue
    const path = bookContentPath(userId, String(book.id))
    if (book.content_path !== path) throw new Error('Referência de livro inválida.')
    const pages = await downloadBookPages(path)
    if (!pages) throw new Error('Não foi possível obter as páginas de um livro.')
    book.raw_content = { ...(book.raw_content as Row | null), pages }
  }
  return {
    _meta: {
      app: 'Nexus', exported_at: new Date().toISOString(), user_id: userId, format: 'json-v1',
      scope: 'Perfil, dados da aplicação e páginas dos livros. Avatar por URL. Exclui dados locais e credenciais de acesso.',
    },
    profile, ...tables,
  }
}

export function clearLocalProgress(userId: string) {
  clearProjectionRequests(userId)
  clearBodyStorage(userId)
  clearDraft(userId)
  clearAssessment(userId)
  for (const prefix of ['nexus_budgets_', 'nexus_recurring_skips_', 'nexus_monthclose_seen_']) {
    localStorage.removeItem(prefix + userId)
  }
}

async function listBookFiles(userId: string): Promise<string[]> {
  const paths: string[] = []
  for (;;) {
    const { data, error } = await supabase.storage.from(BOOK_CONTENT_BUCKET)
      .list(userId, { limit: 100, offset: paths.length, sortBy: { column: 'name', order: 'asc' } })
    if (error || !data) throw new Error('Falha ao consultar os ficheiros.')
    for (const file of data) {
      if (!/^[\w-]+\.json$/.test(file.name)) throw new Error('Ficheiro de leitura não reconhecido.')
      paths.push(userId + '/' + file.name)
    }
    if (data.length < 100) return paths
  }
}

type ResetRequest = { id: string; previous: string | null; files: string[] }

// O PostgreSQL confirma o pedido no mesmo commit da reposição. O Storage
// fica fora da transação. Só remover os ficheiros inventariados antes dela.
export async function resetUserData(userId: string) {
  const key = 'nexus_reset_' + userId
  let committed = false
  try {
    const profile = await readProfile(userId)
    if (!('reset_id' in profile)) throw new Error('Migração pendente.')
    const pending = localStorage.getItem(key)
    const request: ResetRequest = pending ? JSON.parse(pending) : {
      id: crypto.randomUUID(), previous: profile.reset_id, files: await listBookFiles(userId),
    }
    if (!request.id || !Array.isArray(request.files)) throw new Error('Pedido inválido.')
    if (profile.reset_id !== request.id) {
      if (profile.reset_id !== request.previous) {
        localStorage.removeItem(key)
        return { ok: false, error: 'O perfil mudou. Atualiza a página e verifica os dados.' }
      }
      // Antes do commit a conta ainda pode ter recebido novos livros.
      if (pending) request.files = await listBookFiles(userId)
      localStorage.setItem(key, JSON.stringify(request))
      const { data, error } = await supabase.rpc('reset_my_progress', {
        p_user_id: userId, p_request_id: request.id, p_previous_id: request.previous,
      })
      if (error || data !== request.id) throw new Error('Reposição por confirmar.')
    }
    committed = true
    clearLocalProgress(userId)
    const originals = new Set(request.files)
    const remaining = (await listBookFiles(userId)).filter(path => originals.has(path))
    for (let i = 0; i < remaining.length; i += 100) {
      const { error } = await supabase.storage.from(BOOK_CONTENT_BUCKET).remove(remaining.slice(i, i + 100))
      if (error) throw new Error('Remoção pendente.')
    }
    if (remaining.length && (await listBookFiles(userId)).some(path => originals.has(path))) {
      throw new Error('Ficheiros pendentes.')
    }
    localStorage.removeItem(key)
    return { ok: true }
  } catch {
    return { ok: false, error: committed
      ? 'Progresso reposto. Falta limpar ficheiros ou dados locais. Retoma neste dispositivo.'
      : 'Não foi possível confirmar a reposição. Verifica a ligação e retoma neste dispositivo.' }
  }
}

/** Dispara o download do export como ficheiro JSON no browser. */
export function downloadUserDataFile(data: Record<string, unknown>) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `nexus-dados-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export async function deleteAccount() {
  const { data, error } = await supabase.functions.invoke('delete-account', { body: {} })
  if (error || data?.ok !== true || data.error || data.warnings?.length) {
    return { ok: false, error: 'Não foi possível confirmar a eliminação completa. Verifica o estado da conta antes de repetir.' }
  }
  return { ok: true }
}
