import { beforeEach, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { deleteAccount, exportUserData, resetUserData, USER_DATA_TABLES } from '@/lib/account'

type Row = Record<string, unknown>
let rows: Record<string, Row[]>
let failure: string | null
const files = new Set<string>()

const rpc = vi.fn()
const invoke = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: (...args: unknown[]) => rpc(...args),
  functions: { invoke: (...args: unknown[]) => invoke(...args) },
  from: (table: string) => ({
    select: () => {
      let selected = rows[table] ?? []
      const query = {
        eq(key: string, value: string) {
          selected = selected.filter(r => r[key] === value)
          return query
        },
        single: () => ({ data: selected[0], error: failure === table ? {} : null }),
        order: () => query,
        range: (start: number, end: number) => ({
          data: selected.slice(start, Math.min(end + 1, start + 2)),
          count: selected.length, error: failure === table ? {} : null,
        }),
        get data() { return failure === table ? null : selected },
        get error() { return failure === table ? {} : null },
      }
      return query
    },
  }),
  storage: { from: () => ({
    list: (id: string, { offset }: {offset:number}) => ({
      data: [...files].filter(p => p.startsWith(id + '/')).slice(offset).map(p => ({ name:p.split('/')[1] })),
      error: null,
    }),
    download: (path: string) => ({ data: files.has(path) ? { text: async () => '{"pages":[{"text":"texto"}]}' } : null }),
    remove: (paths: string[]) => {
      if (failure === 'storage') return { error: {} }
      paths.forEach(p => files.delete(p))
      return { error: null }
    },
  }) },
} }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  files.clear()
  failure = null
  rpc.mockImplementation((_name, args) => {
    rows.profiles[0].reset_id = args.p_request_id
    for (const table of USER_DATA_TABLES) {
      rows[table] = (rows[table] ?? []).filter(r => r.user_id !== args.p_user_id)
    }
    return { data: args.p_request_id, error: null }
  })
  rows = { profiles: [{ id:'a', reset_id:null }] }
  for (const table of ['projections', 'recurring_rules']) {
    rows[table] = [{ id:1, user_id:'a' }, { id:2, user_id:'b' }]
  }
})

it('F1 exporta as duas tabelas financeiras só do titular', async () => {
  const data = await exportUserData('a')
  expect(data.projections).toEqual([rows.projections[0]])
  expect(data.recurring_rules).toEqual([rows.recurring_rules[0]])
})

it('F2 inclui as duas tabelas na reposição', async () => {
  expect((await resetUserData('a')).ok).toBe(true)
  expect(rpc).toHaveBeenCalledWith('reset_my_progress', expect.objectContaining({ p_user_id:'a' }))
  for (const table of ['projections', 'recurring_rules']) {
    expect(rows[table]).toEqual([{ id:2, user_id:'b' }])
  }
})

it('F3 recusa uma cópia incompleta e permite nova tentativa', async () => {
  failure = 'habits'
  await expect(exportUserData('a')).rejects.toThrow()
  failure = null
  expect((await exportUserData('a')).habits).toEqual([])
})

it('mantém o inventário e a reposição SQL em conformidade com o esquema', () => {
  const dir = 'supabase/migrations'
  const schema = readdirSync(dir).filter(f => f.endsWith('.sql')).sort()
    .map(f => readFileSync(dir + '/' + f, 'utf8')).join('\n')
  const tables = [...schema.matchAll(/create table (?:if not exists )?public\.(\w+) \(([^]*?)\n\);/gi)]
    .filter(match => /\buser_id\s+uuid/i.test(match[2])).map(match => match[1])
  expect([...USER_DATA_TABLES].sort()).toEqual(tables.sort())
  const reset = schema.split('function public.reset_my_progress(')[1].split('$$;')[0]
  const deletes = [...reset.matchAll(/delete from public\.(\w+) where user_id = owner_id;/g)]
  expect(deletes.map(match => match[1])).toEqual(USER_DATA_TABLES)
})

it('lê páginas limitadas pelo servidor, programas e livros nos dois formatos', async () => {
  rows.habits = Array.from({ length: 5 }, (_, i) => ({ id:i+1, user_id:'a' }))
  rows.programs = [{ id:'program', user_id:'a' }]
  rows.program_days = [{ id:'day', program_id:'program' }, { id:'other', program_id:'other' }]
  rows.books = [{ id:'old', user_id:'a', raw_content:{pages:[]} },
    { id:'new', user_id:'a', content_path:'a/new.json', raw_content:{pageCount:1} }]
  await expect(exportUserData('a')).rejects.toThrow()
  files.add('a/new.json')
  const data = await exportUserData('a')
  expect(data.habits).toEqual(rows.habits)
  expect(data.program_days).toEqual([rows.program_days[0]])
  expect(data.books).toMatchObject([{raw_content:{pages:[]}},
    {raw_content:{pageCount:1,pages:[{text:'texto'}]}}])
})

it('recusa exportação sem perfil, com referência externa ou com páginas repetidas', async () => {
  await expect(exportUserData('b')).rejects.toThrow()
  rows.books = [{id:'book', user_id:'a', content_path:'b/book.json'}]
  files.add('b/book.json')
  await expect(exportUserData('a')).rejects.toThrow()
  rows.books = []
  rows.habits = Array(3).fill({id:'repeated',user_id:'a'})
  await expect(exportUserData('a')).rejects.toThrow()
})

it('retoma após falha do Storage sem apagar dados novos ou de outra conta', async () => {
  files.add('a/old.json')
  files.add('b/old.json')
  for (const id of ['a','b']) localStorage.setItem('nexus_budgets_' + id, 'saldo')
  failure = 'storage'
  expect((await resetUserData('a')).ok).toBe(false)
  expect(localStorage.getItem('nexus_budgets_a')).toBeNull()
  expect(localStorage.getItem('nexus_budgets_b')).toBe('saldo')
  files.add('a/new.json')
  failure = null
  expect((await resetUserData('a')).ok).toBe(true)
  expect(rpc).toHaveBeenCalledTimes(1)
  expect([...files]).toEqual(['b/old.json', 'a/new.json'])
})

it('reconcilia perda da resposta após commit pelo marcador do perfil', async () => {
  rpc.mockImplementationOnce((_name, args) => {
    rows.profiles[0].reset_id = args.p_request_id
    throw new Error('offline')
  })
  expect((await resetUserData('a')).ok).toBe(false)
  expect((await resetUserData('a')).ok).toBe(true)
  expect(rpc).toHaveBeenCalledTimes(1)
})

it('preserva ficheiros se a transação não for confirmada', async () => {
  files.add('a/old.json')
  rpc.mockResolvedValueOnce({ error:{message:'simulado'} })
  expect((await resetUserData('a')).ok).toBe(false)
  expect(files.has('a/old.json')).toBe(true)
  expect((await resetUserData('a')).ok).toBe(true)
  expect(rpc.mock.calls[0][1]).toEqual(rpc.mock.calls[1][1])
})

it('não confirma a eliminação da conta perante avisos ou resposta vazia', async () => {
  for (const data of [{ ok:true, warnings:['parcial'] }, null, { ok:false }]) {
    invoke.mockResolvedValueOnce({ data })
    expect((await deleteAccount()).ok).toBe(false)
  }
  invoke.mockResolvedValueOnce({ data:{ok:true} })
  expect((await deleteAccount()).ok).toBe(true)
})
