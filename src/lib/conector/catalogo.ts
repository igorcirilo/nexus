export const areas = {
  agenda: 'Agenda',
  habitos: 'Hábitos',
  lembretes: 'Lembretes',
  foco: 'Foco',
  objetivos: 'Objetivos e marcos',
  programa: 'Programa',
  financas: 'Resumo financeiro',
  movimentos: 'Movimentos e recorrências',
  projetado: 'Dívidas e pagamentos',
  treino: 'Treinos',
  dieta: 'Alimentação',
  peso: 'Peso',
  checkin: 'Check-ins',
  largar: 'Largar e recaídas',
  leitura: 'Biblioteca e progresso',
  notas: 'Notas e destaques',
}
export type Area = keyof typeof areas
export const levels = { consulta: 'Consulta', assistente: 'Assistente', autonoma: 'Gestão autónoma' } as const
export type Level = keyof typeof levels
export type Grants = Record<string, 'read' | 'ask' | 'auto' | 'busy' | Level>
export type Args = Record<string, unknown>
export const routes: Record<Area, string> = {
  agenda: '/calendario',
  habitos: '/habitos',
  lembretes: '/lembretes',
  foco: '/hoje',
  objetivos: '/objetivos',
  programa: '/programa',
  financas: '/financas',
  movimentos: '/financas',
  projetado: '/financas',
  treino: '/corpo',
  dieta: '/corpo',
  peso: '/corpo',
  checkin: '/checkin',
  largar: '/largar',
  leitura: '/leitura',
  notas: '/leitura',
}
// Lista explícita. Novas ferramentas nascem sem permissão automática.
export const sensitive = [
  'registar_treino',
  'registar_peso',
  'registar_refeicao',
  'registar_checkin',
  'registar_recaida',
  'registar_movimento',
  'corrigir_movimento',
  'definir_orcamento',
  'criar_despesa_fixa',
  'criar_projecao',
  'abater_projecao',
  'guardar_nota',
  'guardar_destaque',
]
export const automatic = [
  ...sensitive,
  'registar_habito',
  'concluir_lembrete',
  'criar_lembrete',
  'criar_evento',
  'criar_recorrencia',
  'editar_lembrete',
  'pausar_lembrete',
  'reagendar_evento',
  'criar_habito',
  'ajustar_frequencia',
  'registar_foco',
  'criar_objetivo',
  'criar_marco',
  'concluir_marco',
  'concluir_tarefa',
  'atualizar_leitura',
  'registar_leitura',
]
export const isObject = (v: unknown): v is Args => !!v && typeof v === 'object' && !Array.isArray(v)
export function permissions(input: unknown): Grants {
  if (!isObject(input)) throw Error('permissions')
  if (Object.hasOwn(input, 'nivel')) return validateSelection(input)
  const result: Grants = {}
  for (const [key, value] of Object.entries(input)) {
    if (
      Object.hasOwn(areas, key) &&
      (value === 'read' || value === 'ask' || (key === 'agenda' && value === 'busy'))
    )
      result[key] = value
    else if (
      ['registar_habito', 'concluir_lembrete'].includes(key) &&
      value === 'auto' &&
      input[tools[key].area] === 'ask'
    )
      result[key] = value
    else throw Error('permissions')
  }
  if (!Object.keys(areas).some((k) => result[k])) throw Error('permissions')
  return result
}
type Field = {
  type: string
  pattern?: string
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  enum?: string[]
  description?: string
}
const str = (maxLength = 120): Field => ({ type: 'string', minLength: 1, maxLength })
const choice = (...values: string[]): Field => ({ type: 'string', enum: values })
const num = (minimum: number, maximum: number, type = 'integer'): Field => ({ type, minimum, maximum })
const id: Field = { ...str(36), pattern: '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$' }
const data: Field = {
  ...str(10),
  pattern: '^[12][0-9]{3}-[01][0-9]-[0-3][0-9]$',
  description: 'Data local AAAA-MM-DD',
}
const hora: Field = { ...str(5), pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' }
const bool = { type: 'boolean' }
const titulo = str(),
  categoria = str(48),
  descricao = str(320),
  pagina = num(1, 100000)
const valor = { ...num(0.01, 99999999.99, 'number'), description: 'EUR, no máximo duas casas decimais' }
const dias = {
  ...str(13),
  pattern: '^[0-6](,[0-6]){0,6}$',
  description: 'Dias da semana separados por vírgula. Domingo = 0.',
}
const area = choice('corpo', 'produtividade', 'idiomas', 'carreira', 'financas', 'emocoes', 'relacionamentos')
const tipo = choice('entrada', 'saida')
const movimento = { tipo, valor, categoria, data, descricao }
const evento = { titulo, data, hora, fim: hora, dia_inteiro: bool }
const janela = { inicio: data, fim: data }
const cursor = num(0, 10000)
const pedido = {
  ...str(96),
  pattern: '^[A-Za-z0-9_.-]{8,96}$',
  description:
    'Chave estável por operação. Em tentativas repetidas mantenha o mesmo pedido e os mesmos argumentos.',
}
export type Tool = {
  name: string
  area: Area | 'rotina' | 'estado'
  write: boolean
  description: string
  properties: Record<string, Field>
  required: string[]
}
export const tools: Record<string, Tool> = {}
function read(
  name: string,
  area: Tool['area'],
  description: string,
  properties: Tool['properties'] = {},
  required: string[] = [],
) {
  tools[name] = { name, area, description, properties, required, write: false }
}
function write(
  name: string,
  area: Area,
  description: string,
  fields: Tool['properties'],
  optional: string[] = [],
) {
  const properties = { ...fields, pedido }
  tools[name] = {
    name,
    area,
    description: description + '. Verifique o estado devolvido. Só anuncie sucesso após execução.',
    properties,
    required: Object.keys(properties).filter((k) => !optional.includes(k)),
    write: true,
  }
}
read(
  'resumir_dia',
  'rotina',
  'Prioridades e pendências das áreas autorizadas. Data omitida significa hoje.',
  { data },
)
read(
  'listar_agenda',
  'agenda',
  'Eventos em até 31 dias. Em modo ocupação, use sync_id apenas para reconhecer o mesmo evento.',
  { ...janela, cursor },
)
read('listar_habitos', 'habitos', 'Hábitos previstos, frequência e conclusão.', { data })
read('listar_lembretes', 'lembretes', 'Avulsos pendentes e ocorrências do dia.', {
  data,
  cursor,
  estado: choice('feito', 'pendente'),
})
write('registar_habito', 'habitos', 'Definir conclusão de um hábito', { id, data, feito: bool })
write('criar_lembrete', 'lembretes', 'Criar lembrete avulso', { titulo, data, hora }, ['hora'])
write('concluir_lembrete', 'lembretes', 'Concluir um avulso pendente', { id })
write('criar_evento', 'agenda', 'Marcar evento com hora e fim ou dia_inteiro=true', evento, [
  'hora',
  'fim',
  'dia_inteiro',
])
read('consultar_pedido', 'estado', 'Consultar recibo de uma ação desta ligação', { pedido }, ['pedido'])
read(
  'rever_semana',
  'habitos',
  'Comparar os sete dias até à data com os sete anteriores, pela frequência atual.',
  { data },
)
read(
  'horarios_livres',
  'agenda',
  'Propor blocos de foco sem gravar. Para planear sete dias, use semana=true e indique o título. Ajuste as sugestões com a pessoa antes de usar criar_evento.',
  { data, hora, fim: hora, minutos: num(5, 720), semana: bool, titulo },
  ['data', 'hora', 'fim', 'minutos'],
)
write('reagendar_evento', 'agenda', 'Substituir título e horário do evento', { id, ...evento }, [
  'hora',
  'fim',
  'dia_inteiro',
])
write('criar_recorrencia', 'lembretes', 'Criar lembrete semanal', { titulo, dias, hora })
write('editar_lembrete', 'lembretes', 'Ajustar título e hora de lembrete', { id, titulo, hora })
write('pausar_lembrete', 'lembretes', 'Pausar série recorrente', { id })
write('criar_habito', 'habitos', 'Criar hábito semanal', { titulo, area, dias })
write('ajustar_frequencia', 'habitos', 'Alterar dias do hábito', { id, dias })
read('listar_foco', 'foco', 'Sessões de foco do dia', { data })
write('registar_foco', 'foco', 'Registar sessão realizada', { titulo, data, minutos: num(1, 720) })
read('listar_objetivos', 'objetivos', 'Objetivos com marcos e prazos')
write('criar_objetivo', 'objetivos', 'Criar objetivo de 90 dias', { titulo, area, data })
write('criar_marco', 'objetivos', 'Adicionar marco a um objetivo', { id, titulo, data })
write('concluir_marco', 'objetivos', 'Definir conclusão de um marco', { id, feito: bool })
read('listar_programa', 'programa', 'Tarefas do programa para a data', { data })
write('concluir_tarefa', 'programa', 'Concluir tarefa pendente', { id })
read('resumir_financas', 'financas', 'Balanço, reserva e orçamento do mês de referência em EUR', { data })
write('definir_orcamento', 'financas', 'Atualizar limite mensal de categoria', { categoria, valor })
read('listar_movimentos', 'movimentos', 'Movimentos num intervalo até 31 dias e recorrências', {
  ...janela,
  cursor,
  busca: str(80),
})
write('registar_movimento', 'movimentos', 'Registar entrada ou saída em EUR', movimento, ['descricao'])
write('corrigir_movimento', 'movimentos', 'Corrigir movimento simples em EUR', { id, ...movimento }, [
  'descricao',
])
write('criar_despesa_fixa', 'movimentos', 'Criar regra mensal de despesa', {
  dia: num(1, 28),
  valor,
  categoria,
  descricao,
})
read('listar_projecoes', 'projetado', 'Dívidas a receber e a pagar com saldo atual')
write(
  'criar_projecao',
  'projetado',
  'Criar dívida sem movimentar a conta',
  { pessoa: str(), valor, data, vencimento: data, direcao: choice('pagar', 'receber') },
  ['vencimento'],
)
write(
  'abater_projecao',
  'projetado',
  'Registar abatimento parcial ou total, sem fazer transferência bancária',
  { id, valor, data },
)
for (const [name, key, description] of [
  ['listar_treinos', 'treino', 'Planos de treino e execução'],
  ['listar_refeicoes', 'dieta', 'Planos e refeições'],
  ['listar_medidas', 'peso', 'Peso dos últimos 30 dias'],
  ['listar_checkins', 'checkin', 'Check-ins do dia'],
  ['listar_largar', 'largar', 'Hábitos a largar e dias sem consumo'],
  ['listar_livros', 'leitura', 'Livros e progresso sem conteúdo integral'],
  ['listar_notas', 'notas', 'Notas e destaques de leitura'],
] as const)
  read(name, key, description, { data, cursor })
write('registar_treino', 'treino', 'Marcar treino do plano', { id, data, feito: bool })
write('registar_refeicao', 'dieta', 'Marcar refeição do plano', {
  id,
  data,
  refeicao: choice('pequeno_almoco', 'almoco', 'lanche', 'jantar'),
  feito: bool,
})
write('registar_peso', 'peso', 'Registar ou corrigir peso em kg', { data, kg: num(1, 600, 'number') })
write('registar_checkin', 'checkin', 'Registar energia e humor', {
  data,
  fase: choice('manha', 'tarde', 'noite'),
  energia: num(1, 10),
  humor: num(1, 5),
})
write('registar_recaida', 'largar', 'Registar recaída hoje e reiniciar contagem', { id, descricao }, [
  'descricao',
])
write('atualizar_leitura', 'leitura', 'Guardar página e total confirmado do livro', {
  id,
  pagina,
  total: pagina,
})
write('registar_leitura', 'leitura', 'Guardar sessão de leitura', {
  id,
  data,
  minutos: num(1, 720),
  paginas: num(0, 10000),
})
write('guardar_nota', 'notas', 'Adicionar nota a livro', { id, pagina, texto: str(1000) })
write('guardar_destaque', 'notas', 'Guardar excerto breve', { id, pagina, texto: str(400) })
export const daySources = ['listar_agenda', 'listar_lembretes', 'listar_habitos']

// Ligações anteriores mantêm as permissões por área até à primeira edição.
export function selection(g: Grants): Grants {
  if (g.nivel) return g
  const selected: Grants = { nivel: 'consulta' }
  for (const [name, t] of Object.entries(tools)) {
    if (t.area === 'estado' || t.area === 'rotina') continue
    const grant = g[t.area]
    if (!grant) continue
    if (!t.write) selected[name] = name === 'listar_agenda' && grant === 'busy' ? 'busy' : 'read'
    else if (grant === 'ask') {
      selected[name] =
        g[name] === 'auto' && ['registar_habito', 'concluir_lembrete'].includes(name) ? 'auto' : 'ask'
      if (selected.nivel !== 'autonoma')
        selected.nivel = selected[name] === 'auto' ? 'autonoma' : 'assistente'
    }
  }
  if (daySources.some((k) => selected[k])) selected.resumir_dia = 'read'
  return selected
}
export function validateSelection(input: unknown): Grants {
  if (!isObject(input) || typeof input.nivel !== 'string' || !Object.hasOwn(levels, input.nivel))
    throw Error('nivel')
  const selected: Grants = { nivel: input.nivel as Level }
  for (const [key, value] of Object.entries(input)) {
    if (key === 'nivel') continue
    if (!Object.hasOwn(tools, key) || key === 'consultar_pedido') throw Error('ferramenta')
    if (!tools[key].write) {
      if (value !== 'read' && !(key === 'listar_agenda' && value === 'busy')) throw Error('consulta')
    } else {
      if (input.nivel === 'consulta' || (value !== 'ask' && value !== 'auto')) throw Error('operacao')
      if (value === 'auto' && (input.nivel !== 'autonoma' || !automatic.includes(key)))
        throw Error('automatica')
    }
    selected[key] = value
  }
  if (selected.resumir_dia && !daySources.some((k) => selected[k])) throw Error('resumo')
  return selected
}
export function visible(t: Tool, g: Grants) {
  const selected = selection(g)
  if (t.area === 'estado') return Object.values(selected).some((v) => v === 'ask' || v === 'auto')
  const name = t.name
  const value = selected[name]
  if (!t.write) return value === 'read' || (name === 'listar_agenda' && value === 'busy')
  return (
    (selected.nivel === 'assistente' || selected.nivel === 'autonoma') &&
    (value === 'ask' || (value === 'auto' && selected.nivel === 'autonoma' && automatic.includes(name)))
  )
}
export function validate(t: Tool, a: unknown): a is Args {
  if (!isObject(a) || t.required.some((k) => !Object.hasOwn(a, k))) return false
  for (const [k, v] of Object.entries(a)) {
    if (!Object.hasOwn(t.properties, k)) return false
    const f = t.properties[k]
    if (f.type === 'string') {
      if (
        typeof v !== 'string' ||
        !v.trim() ||
        v.length > (f.maxLength ?? 120) ||
        (f.enum && !f.enum.includes(v)) ||
        (f.pattern && !new RegExp(f.pattern).test(v))
      )
        return false
      if (f === data && (!Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v))
        return false
    } else if (f.type === 'boolean') {
      if (typeof v !== 'boolean') return false
    } else if (
      typeof v !== 'number' ||
      !Number.isFinite(v) ||
      v < f.minimum! ||
      v > f.maximum! ||
      (f.type === 'integer' ? !Number.isInteger(v) : Number(v.toFixed(2)) !== v)
    )
      return false
  }
  if (
    'dia_inteiro' in t.properties &&
    (a.dia_inteiro ? !!(a.hora || a.fim) : !(a.hora && a.fim && a.hora < a.fim))
  )
    return false
  if (
    a.inicio &&
    a.fim &&
    (a.fim < a.inicio || Date.parse(String(a.fim)) - Date.parse(String(a.inicio)) > 30 * 86400000)
  )
    return false
  if (a.pagina && a.total && a.pagina > a.total) return false
  if (
    a.categoria &&
    ['projetado', '__proto__', 'constructor', 'prototype'].includes(String(a.categoria).trim().toLowerCase())
  )
    return false
  return true
}
