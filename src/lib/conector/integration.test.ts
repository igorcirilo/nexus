// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { beforeAll, afterAll, expect, it } from 'vitest'
import { areas, tools, validate, permissions, visible, Args } from './catalogo'
const db = new PGlite()
const u = '10101010-1010-4010-8010-101010101010'
const other = '20202020-2020-4020-8020-202020202020'
const grants = Object.fromEntries(Object.keys(areas).map((k) => [k, 'ask']))
async function rpc(cmd: string, p: Args = {}, key = 'test') {
  const res = await db.query<{ r: Args }>('select public.nexus_connector($1,$2,$3) r', [
    key,
    cmd,
    JSON.stringify(p),
  ])
  return res.rows[0].r
}
async function actor(uid: string) {
  await db.query("select set_config('app.uid',$1,false)", [uid])
}
let link: string
beforeAll(async () => {
  await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
 create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;`)
  const dir = 'supabase/migrations/'
  for (const file of readdirSync(dir)
    .sort()
    .filter((f) => /baseline_schema|projetado_v1|projection_writes|conector_muse/.test(f))) {
    await db.exec(
      readFileSync(dir + file, 'utf8')
        .replace(/^create extension.*$/gim, '')
        .split('drop event trigger')[0],
    )
  }
  await db.exec(`insert into auth.users(id,email) values('${u}','a@test.local'),('${other}','b@test.local');
 insert into nexus_mcp.config(key_hash,enabled) values(encode(sha256('test'),'hex'),true);
 insert into nexus_mcp.invites(hash) values('one');`)
  await actor(u)
  expect((await rpc('allow', { invite: 'unknown' })).error).toBe('convite')
  await rpc('allow', {
    invite: 'one',
    client: 'muse',
    callback: 'https://example.org/cb',
    tz: 'UTC',
    grants,
    code: 'once',
    challenge: 'pkce',
  })
  const token = {
    client: 'muse',
    callback: 'https://example.org/cb',
    code: 'once',
    challenge: 'pkce',
    new_access: 'access',
    new_refresh: 'refresh',
  }
  expect((await rpc('exchange', { ...token, challenge: 'bad' })).ok).toBe(false)
  expect((await rpc('exchange', token)).ok).toBe(true)
  expect((await rpc('exchange', token)).ok).toBe(false)
  link = ((await rpc('panel')).links as Args[])[0].id as string
}, 90000)
afterAll(() => db.close())
it('isolates sessions and reads only permitted areas', async () => {
  expect((await rpc('session', { access: 'wrong' })).error).toBe('invalid_token')
  await expect(rpc('panel', {}, 'wrong')).rejects.toThrow()
  await actor(other)
  expect((await rpc('panel')).links).toEqual([])
  expect((await rpc('revoke', { link })).error).toBeTruthy()
  await actor(u)
  expect(
    (await rpc('read', { access: 'access', grants: {}, op: 'listar_agenda', args: {}, area: 'agenda' }))
      .error,
  ).toBeTruthy()
})
it('runs every read against the migrated database', async () => {
  for (const [op, t] of Object.entries(tools)) {
    if (t.write || ['consultar_pedido', 'horarios_livres', 'resumir_dia'].includes(op)) continue
    const result = await rpc('read', { access: 'access', op, area: t.area, args: {}, grants })
    expect(result.error, op).toBeUndefined()
  }
})
it('rejects unknown keys, invalid dates and implicit grants', () => {
  expect(validate(tools.registar_habito, { user_id: u })).toBe(false)
  expect(validate(tools.listar_agenda, { inicio: '2026-02-29' })).toBe(false)
  expect(() => permissions({ peso: 'auto' })).toThrow()
  expect(visible(tools.registar_habito, { habitos: 'read' })).toBe(false)
})

const today = new Date().toISOString().slice(0, 10)
async function insert(table: string, cols: string, values: string, owner = u) {
  return (
    await db.query<{ id: string }>(
      `insert into public.${table}(user_id,${cols}) values($1,${values}) returning id`,
      [owner],
    )
  ).rows[0].id
}
async function prepare(op: string, args: Args) {
  const input = { pedido: op + '-test', ...args }
  expect(validate(tools[op], input), op).toBe(true)
  return rpc('prepare', { access: 'access', grants, op, area: tools[op].area, args: input })
}
it('approves every write and protects the receipt from replay', async () => {
  const habit = await insert('habits', 'name,area', "'Walk','corpo'")
  const book = await insert('books', 'title', "'Book'")
  const goal = await insert('goals_90', 'title,area,end_date', "'Meta','corpo',current_date+90")
  const due = await insert('projections', 'direction,amount,person', "'receber',50,'Ana'")
  const titulo = 'Exemplo',
    data = today,
    area = 'corpo',
    dias = '1,2',
    hora = '10:00',
    fim = '11:00',
    feito = true,
    valor = 20,
    categoria = 'Saúde',
    tipo = 'saida',
    descricao = 'Teste'
  const samples: Record<string, Args> = {
    registar_habito: { id: habit, data, feito },
    criar_lembrete: { titulo, data, hora },
    concluir_lembrete: { id: await insert('reminders', 'title,date', "'Ontem',current_date-1") },
    criar_evento: { titulo, data, hora, fim },
    reagendar_evento: {
      id: await insert('agenda_events', 'title,date', "'X',current_date"),
      titulo,
      data,
      hora,
      fim,
    },
    criar_recorrencia: { titulo, hora, dias },
    editar_lembrete: { titulo, hora, id: await insert('reminders', 'title', "'Editar'") },
    pausar_lembrete: { id: await insert('reminders', 'title', "'Pausar'") },
    criar_habito: { titulo, area, dias },
    ajustar_frequencia: { id: habit, dias },
    registar_foco: { titulo, data, minutos: 25 },
    criar_objetivo: { titulo, area, data },
    criar_marco: { id: goal, titulo, data },
    concluir_marco: { id: await insert('goal_milestones', 'title,goal_id', `'A','${goal}'`), feito },
    concluir_tarefa: { id: await insert('program_tasks', 'title,area', "'Tarefa','corpo'") },
    definir_orcamento: { categoria, valor },
    registar_movimento: { tipo, valor, categoria, data },
    corrigir_movimento: {
      tipo,
      valor,
      categoria,
      data,
      id: await insert('transactions', 'type,amount,category', "'saida',10,'Lazer'"),
    },
    criar_despesa_fixa: { dia: 1, valor, categoria, descricao },
    criar_projecao: { pessoa: 'Carlos', valor, data, direcao: 'receber' },
    abater_projecao: { id: due, valor, data },
    registar_treino: { id: await insert('training_plans', 'title,source_type', "'t','pdf'"), data, feito },
    registar_refeicao: {
      id: await insert('diet_plans', 'title,source_type', "'d','pdf'"),
      data,
      feito,
      refeicao: 'jantar',
    },
    registar_peso: { data, kg: 70 },
    registar_checkin: { data, fase: 'manha', energia: 6, humor: 4 },
    registar_recaida: { id: await insert('quit_habits', 'name', "'H'") },
    atualizar_leitura: { id: book, pagina: 10, total: 50 },
    registar_leitura: { id: book, data, minutos: 20, paginas: 4 },
    guardar_nota: { id: book, pagina: 1, texto: 'Nota' },
    guardar_destaque: { id: book, pagina: 1, texto: 'Excerto' },
  }
  for (const [op, t] of Object.entries(tools)) {
    if (!t.write) continue
    const p = await prepare(op, samples[op])
    expect(p.estado, op + JSON.stringify(p)).toBe('pendente')
    await actor(other)
    expect((await rpc('decision', { link, id: p.id, approve: true })).error).toBeTruthy()
    await actor(u)
    for (let i = 0; i < 2; i++)
      expect((await rpc('decision', { link, id: p.id, approve: true })).estado, op).toBe('executado')
    expect((await prepare(op, samples[op])).estado).toBe('executado')
  }
  expect((await db.query('select id from transactions where projection_id=$1', [due])).rows).toHaveLength(1)
  expect((await db.query('select id from day_item_checks where completed')).rows).toHaveLength(1)
  expect((await db.query('select id from reminders where completed_at is not null')).rows).toHaveLength(1)
  const foreign = await insert('habits', 'name,area', "'Alheio','corpo'", other)
  expect((await prepare('registar_habito', { id: foreign, data, feito, pedido: 'foreign-key' })).error).toBe(
    'indisponivel',
  )
}, 90000)
it('devolve identificadores persistentes, datas e estados, incluindo registos internos', async () => {
  for (const [op, t] of Object.entries(tools)) {
    if (!op.startsWith('listar_')) continue
    const read = () => rpc('read', { access: 'access', grants, op, area: t.area, args: {} })
    const first = await read()
    const second = await read()
    const rows = first.itens as Args[]
    if (op !== 'listar_programa') expect(rows.length, op).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.id, op).toBeTruthy()
      expect(row.data, op).toBeTruthy()
      expect(row.estado, op).toBeTruthy()
      expect(
        (second.itens as Args[]).find((x) => x.id === row.id),
        op,
      ).toEqual(row)
      for (const key of ['registos', 'sessoes', 'marcos']) {
        for (const nested of (row[key] as Args[]) ?? []) {
          expect(nested, op).toMatchObject({
            id: expect.any(String),
            data: expect.any(String),
            estado: expect.any(String),
          })
        }
      }
    }
  }
})
it('detects changed targets, expires, rotates and revokes tokens', async () => {
  const id = await insert('reminders', 'title,date', "'avulso',current_date")
  const p = await prepare('concluir_lembrete', { id, pedido: 'changed-id' })
  await db.query("update reminders set title='novo' where id=$1", [id])
  expect((await rpc('decision', { link, id: p.id, approve: true })).estado).toBe('desatualizado')
  const b = await prepare('concluir_lembrete', { id, pedido: 'expire-id' })
  await db.query('update nexus_mcp.requests set expires=now() where id=$1', [b.id])
  expect((await rpc('decision', { link, id: b.id, approve: true })).estado).toBe('expirado')
  const c = await prepare('concluir_lembrete', { id, pedido: 'revoked-id' })
  const req = { client: 'muse', refresh: 'refresh', new_access: 'new', new_refresh: 'r2' }
  expect((await rpc('refresh', req)).ok).toBe(true)
  expect((await rpc('refresh', req)).ok).toBe(false)
  expect((await rpc('session', { access: 'access' })).error).toBeTruthy()
  await rpc('revoke', { link })
  expect((await rpc('session', { access: 'new' })).error).toBeTruthy()
  expect((await rpc('decision', { link, id: c.id, approve: true })).error).toBeTruthy()
})

it('hides event titles, cancels after permission changes and separates two connections', async () => {
  await actor(u)
  await rpc('allow', {
    client: 'b',
    callback: 'https://example.net/',
    tz: 'UTC',
    grants: { agenda: 'busy' },
    code: 'second',
    challenge: 's',
  })
  await rpc('exchange', {
    client: 'b',
    callback: 'https://example.net/',
    code: 'second',
    challenge: 's',
    new_access: 'second',
    new_refresh: 'r3',
  })
  const input = {
    access: 'second',
    op: 'listar_agenda',
    args: {},
    area: 'agenda',
    grants: { agenda: 'busy' },
  }
  const data = await rpc('read', input)
  const rows = data.itens as Args[]
  expect(rows.length).toBeGreaterThan(0)
  expect(rows[0].sync_id).toMatch(/^[a-f0-9]{64}$/)
  expect(rows[0].estado).toBe('ocupado')
  expect(((await rpc('read', input)).itens as Args[])[0].sync_id).toBe(rows[0].sync_id)
  expect(rows.every((x) => x.title === 'Ocupado' && x.id === null)).toBe(true)
  expect((await rpc('prepare', { ...input, op: 'criar_evento' })).error).toBe('permissao')
  expect(
    (await rpc('status', { access: 'second', args: { pedido: 'criar_evento-test' } })).error,
  ).toBeTruthy()
  const current = ((await rpc('panel')).links as Args[])[0].id
  const next = { lembretes: 'ask', concluir_lembrete: 'auto' }
  await rpc('permissions', { link: current, grants: next })
  expect((await rpc('read', input)).error).toBe('permissao')
  const id = await insert('reminders', 'title,date', "'Ligação 2',current_date")
  const payload = {
    access: 'second',
    op: 'concluir_lembrete',
    area: 'lembretes',
    args: { id, pedido: 'automatic' },
    grants: next,
  }
  expect((await rpc('prepare', payload)).estado).toBe('executado')
  expect((await rpc('prepare', payload)).estado).toBe('executado')
  const q = await rpc('prepare', {
    ...payload,
    op: 'criar_lembrete',
    args: { titulo: 'Test', data: today, pedido: 'cancelar' },
  })
  await rpc('permissions', { link: current, grants: { lembretes: 'read' } })
  expect((await rpc('decision', { link: current, id: q.id, approve: true })).estado).toBe('cancelado')
})

it('isolates preferences and enforces each tool even within the same area', async () => {
  await actor(u)
  const current = ((await rpc('panel')).links as Args[])[0].id
  const g = permissions({
    nivel: 'autonoma',
    horarios_livres: 'read',
    criar_lembrete: 'auto',
    registar_peso: 'ask',
  })
  expect((await rpc('defaults', { grants: g })).ok).toBe(true)
  expect((await rpc('panel')).defaults).toEqual(g)
  expect((await rpc('session', { access: 'second' })).grants).not.toEqual(g)
  await actor(other)
  expect((await rpc('panel')).defaults).toBeNull()
  await actor('')
  await expect(rpc('pending_count')).rejects.toThrow()
  await actor(u)
  await rpc('permissions', { link: current, grants: g })
  const input = { access: 'second', grants: g, area: 'agenda', args: {} }
  expect((await rpc('read', { ...input, op: 'listar_agenda' })).error).toBe('permissao')
  const data = await rpc('read', { ...input, op: 'horarios_livres' })
  expect((data.itens as Args[]).every((x) => x.title === 'Ocupado' && x.id === null)).toBe(true)
  const create = {
    ...input,
    area: 'lembretes',
    op: 'criar_lembrete',
    args: { titulo: 'Novo único', data: today, pedido: 'new-reminder' },
  }
  expect((await rpc('prepare', { ...create, op: 'editar_lembrete' })).error).toBe('permissao')
  expect((await rpc('prepare', { ...create, area: 'agenda' })).error).toBe('permissao')
  expect((await rpc('prepare', create)).estado).toBe('executado')
  const dup = await rpc('prepare', { ...create, args: { ...create.args, pedido: 'duplicate' } })
  expect(dup.estado).toBe('possivel_duplicado')
  const weight = {
    ...input,
    area: 'peso',
    op: 'registar_peso',
    args: { kg: 65, data: today, pedido: 'sensitive' },
  }
  const q = await rpc('prepare', weight)
  expect(q.estado).toBe('pendente')
  expect((await rpc('pending_count')).count).toBe(1)
  await actor(other)
  expect((await rpc('pending_count')).count).toBe(0)
  await actor(u)
  expect((await rpc('decision', { link: current, id: q.id, approve: true })).estado).toBe('executado')
  expect((await rpc('decision', { link: current, id: dup.id, approve: false })).estado).toBe(
    'possivel_duplicado',
  )
  expect((await rpc('pending_count')).count).toBe(0)
  for (const bad of [
    { nivel: 'assistente', registar_peso: 'auto' },
    { nivel: 'consulta', registar_peso: 'ask' },
  ]) {
    expect(() => permissions(bad)).toThrow()
    await rpc('permissions', { link: current, grants: bad })
    expect((await rpc('prepare', { ...weight, grants: bad })).error).toBe('permissao')
  }
})

it('sem piloto, a primeira ligação exige sessão e consentimento, sem convite', async () => {
  await db.exec('update nexus_mcp.config set pilot=false where enabled')
  const request = {
    client: 'muse',
    callback: 'https://example.org/cb',
    tz: 'UTC',
    grants: { nivel: 'consulta', listar_habitos: 'read' },
    code: 'first-without-invite',
    challenge: 'pkce',
  }
  await actor('')
  await expect(rpc('allow', request)).rejects.toThrow()
  await actor(other)
  expect(await rpc('panel')).toMatchObject({ invite: false, links: [] })
  expect(await rpc('allow', request)).toEqual({ ok: true })
  const links = (await rpc('panel')).links as Args[]
  expect(links).toHaveLength(1)
  expect(links[0].grants).toEqual(request.grants)
  await actor(u)
  expect((await rpc('revoke', { link: links[0].id })).error).toBe('indisponivel')
})

it('valida as 30 permissões de escrita em ambas as camadas e mantém os recibos automáticos', async () => {
  await actor(u)
  const writes = Object.values(tools).filter((t) => t.write)
  expect(writes).toHaveLength(30)
  const g = permissions({ nivel: 'autonoma', ...Object.fromEntries(writes.map((t) => [t.name, 'auto'])) })
  for (const t of writes) {
    expect(visible(t, g), t.name).toBe(true)
    const { rows } = await db.query<{ mode: string }>('select nexus_mcp.permission($1,$2,$3,true) as mode', [
      JSON.stringify(g),
      t.name,
      t.area,
    ])
    expect(rows[0].mode, t.name).toBe('auto')
  }
  const current = ((await rpc('panel')).links as Args[])[0].id
  await rpc('permissions', { link: current, grants: g })
  for (const [op, args] of Object.entries({
    registar_movimento: { tipo: 'entrada', valor: 14, categoria: 'Teste', data: today },
    registar_peso: { kg: 68, data: today },
    guardar_nota: { id: await insert('books', 'title', "'Novo'"), pagina: 1, texto: 'Leitura' },
    criar_evento: { titulo: 'Teste', data: today, hora: '10:00', fim: '11:00' },
  })) {
    const payload = {
      access: 'second',
      grants: g,
      op,
      area: tools[op].area,
      args: { ...args, pedido: 'auto-' + op },
    }
    const r = await rpc('prepare', payload)
    expect(r.estado, op).toBe(op === 'criar_evento' ? 'conflito' : 'executado')
    expect(await rpc('prepare', payload)).toEqual(r)
  }
  const foreign = await insert('projections', 'direction,amount,person', "'pagar',40,'B'", other)
  await actor('')
  const projetado = { access: 'second', grants: g, area: 'projetado' }
  const projection = await rpc('prepare', {
    ...projetado,
    op: 'criar_projecao',
    args: { pedido: 'criar-auto', direcao: 'receber', valor: 30, pessoa: 'Ana', data: today },
  })
  expect(projection.estado).toBe('executado')
  const settle = (id: unknown, valor: number, pedido: string) =>
    rpc('prepare', { ...projetado, op: 'abater_projecao', args: { id, data: today, valor, pedido } })
  expect((await settle(foreign, 5, 'outro-titular')).error).toBe('indisponivel')
  const first = await settle(projection.id, 20, 'primeiro')
  expect(first.estado).toBe('executado')
  expect(await settle(projection.id, 20, 'primeiro')).toEqual(first)
  expect((await settle(projection.id, 20, 'ultrapassa')).error).toBe('saldo_insuficiente')
  expect(
    (await db.query('select id from transactions where projection_id=$1', [projection.id])).rows,
  ).toHaveLength(1)
  await actor(u)
  expect((await rpc('pending_count')).count).toBe(0)
})
