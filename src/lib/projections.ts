import { supabase } from '@/lib/supabase'
import type { Projection, Transaction } from '@/types'

export type ProjectionTx = Pick<Transaction, 'id' | 'type' | 'date' | 'amount' | 'description'> & {
  projection_id: string
}
export type ProjectionLedger = { projections: Projection[]; movements: ProjectionTx[] }

// Uma única leitura vê o mesmo instante para dívidas e movimentos. O resultado
// agregado evita truncar o histórico pelo limite de linhas da API.
export async function getProjectionLedger(userId: string): Promise<ProjectionLedger | null> {
  try {
    const { data, error } = await supabase.rpc('projection_ledger', { p_user_id: userId })
    if (error || !Array.isArray(data?.projections) || !Array.isArray(data?.movements)) return null
    return data
  } catch {
    return null
  }
}

type Fields = Omit<Projection, 'user_id' | 'id' | 'created_at'>
export type ProjectionAction =
  | { kind: 'create'; fields: Fields; openAccount: boolean }
  | { kind: 'edit'; id: string; fields: Fields }
  | { kind: 'settle'; projectionId: string; amount: number; date: string; balance: number }
  | { kind: 'delete'; id: string }

const prefix = (userId: string) => 'nexus_projection_request:' + userId + ':'

export function clearProjectionRequests(userId: string) {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (key?.startsWith(prefix(userId))) localStorage.removeItem(key)
  }
}

// Guardar apenas IDs. A chave primária é reutilizada se a confirmação se
// perder, mesmo após recarregar a página. O servidor rejeita dados divergentes.
export async function writeProjection(userId: string, action: ProjectionAction) {
  let key: string | undefined
  let id: string
  try {
    if ('id' in action) id = action.id
    else {
      key = prefix(userId) + (action.kind === 'create' ? 'new' : action.projectionId)
      id = localStorage.getItem(key) ?? crypto.randomUUID()
      localStorage.setItem(key, id)
    }
  } catch {
    return 'storage'
  }
  const base = { p_user_id: userId, p_id: id }
  try {
    const { data, error } = action.kind === 'delete'
      ? await supabase.rpc('delete_projection', base)
      : action.kind === 'settle'
        ? await supabase.rpc('settle_projection', {
          ...base, p_projection_id: action.projectionId, p_amount: action.amount,
          p_date: action.date, p_expected_balance: action.balance,
        })
        : await supabase.rpc('save_projection', {
          ...base, p_edit: action.kind === 'edit', p_direction: action.fields.direction,
          p_person: action.fields.person, p_reason: action.fields.reason,
          p_description: action.fields.description, p_amount: action.fields.amount,
          p_date: action.fields.date, p_due_date: action.fields.due_date,
          p_open_account: action.kind === 'create' && action.openAccount,
        })
    const conflict = error?.code === 'P0409' || error?.code === '23505'
    if (!conflict && (error || data !== id)) return 'unconfirmed'
    if (key && localStorage.getItem(key) === id) localStorage.removeItem(key)
    return conflict ? 'conflict' : 'confirmed'
  } catch {
    return 'unconfirmed'
  }
}
