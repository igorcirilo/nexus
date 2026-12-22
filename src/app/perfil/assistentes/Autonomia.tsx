'use client'
import { useState } from 'react'
import {
  automatic,
  sensitive,
  daySources,
  Grants,
  Level,
  levels,
  selection,
  tools,
} from '@/lib/conector/catalogo'
import styles from './assistentes.module.css'

const descriptions: Record<Level, string> = {
  consulta: 'Só permite as consultas selecionadas.',
  assistente: 'Cada alteração precisa da tua aprovação no Nexus.',
  autonoma:
    'Seleciona a operação e marca “Permitir sem aprovação” para a executar diretamente. Se o Nexus detetar um conflito ou possível duplicado, a operação fica bloqueada no Histórico.',
}
const labels: Record<string, string> = {
  resumir_dia: 'Resumir o dia com as consultas autorizadas',
  listar_agenda: 'Consultar eventos da agenda',
  listar_habitos: 'Consultar hábitos e progresso',
  listar_lembretes: 'Consultar lembretes do dia e pendentes',
  rever_semana: 'Comparar as duas últimas semanas de hábitos',
  horarios_livres: 'Propor horários livres sem revelar títulos',
  criar_evento: 'Criar evento na agenda',
  concluir_lembrete: 'Concluir lembrete avulso',
}
const choices = Object.values(tools).filter((t) => t.area !== 'estado')
const groups = [
  { title: 'Consultas e preparação', options: choices.filter((t) => !t.write) },
  { title: 'Operações', options: choices.filter((t) => t.write && !sensitive.includes(t.name)) },
  {
    title: 'Corpo, finanças e notas',
    options: choices.filter((t) => t.write && sensitive.includes(t.name)),
  },
]
export function overview(input: Grants) {
  const g = selection(input)
  const count = Object.keys(g).length - 1
  const auto = Object.values(g).filter((v) => v === 'auto').length
  return (
    levels[g.nivel as Level] +
    ' · ' +
    (count === 0 ? 'Sem acesso' : count === 1 ? '1 ação' : count + ' ações') +
    (auto ? ' · ' + auto + ' sem aprovação' : '')
  )
}

export default function Autonomia({
  initial,
  onSave,
  busy,
  button,
}: {
  initial: Grants
  onSave: (g: Grants) => void
  busy: boolean
  button: string
}) {
  const [g, set] = useState(() => selection(initial))
  const level = g.nivel as Level
  const sources = daySources.some((k) => g[k])
  const enabledWrites = automatic.filter((k) => g[k] === 'ask' || g[k] === 'auto')
  const waiting = enabledWrites.filter((k) => g[k] === 'ask').length
  function setAutomatic(allow: boolean) {
    const next = { ...g }
    for (const k of enabledWrites) next[k] = allow ? 'auto' : 'ask'
    set(next)
  }
  function changeLevel(nivel: Level) {
    const next: Grants = { ...g, nivel }
    for (const t of choices) {
      if (t.write && nivel === 'consulta') delete next[t.name]
      else if (next[t.name] === 'auto' && nivel !== 'autonoma') next[t.name] = 'ask'
    }
    set(next)
  }
  function toggle(name: string, checked: boolean) {
    const next = { ...g }
    if (checked) next[name] = tools[name].write ? 'ask' : 'read'
    else delete next[name]
    if (!daySources.some((k) => next[k])) delete next.resumir_dia
    set(next)
  }
  return (
    <fieldset disabled={busy}>
      <label className={styles.level}>
        Nível de autonomia
        <select value={level} onChange={(e) => changeLevel(e.target.value as Level)}>
          {Object.entries(levels).map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <p>{descriptions[level]}</p>
      {level === 'autonoma' && enabledWrites.length > 0 && (
        <div>
          <strong>
            {enabledWrites.length - waiting} de {enabledWrites.length} escritas sem aprovação
          </strong>
          {enabledWrites.some((k) => sensitive.includes(k)) && (
            <p>
              A seleção inclui dados pessoais, financeiros ou de leitura. As alterações permitidas serão
              gravadas diretamente no Nexus.
            </p>
          )}
          <button type="button" onClick={() => setAutomatic(waiting > 0)}>
            {waiting > 0
              ? 'Permitir todas as escritas selecionadas sem aprovação'
              : 'Exigir aprovação em todas as escritas'}
          </button>
          <p>A alteração só entra em vigor ao confirmar no fim deste formulário.</p>
        </div>
      )}
      {groups.slice(0, level === 'consulta' ? 1 : 3).map(({ title, options }) => (
        <details key={title} className={styles.group} open={options.some((t) => !!g[t.name])}>
          <summary>
            {title}{' '}
            <span>
              {options.filter((t) => !!g[t.name]).length}/{options.length}
            </span>
          </summary>
          {level === 'autonoma' && options.some((t) => sensitive.includes(t.name)) && (
            <p>
              Permitir sem aprovação autoriza alterações diretas em dados pessoais e financeiros. Os registos
              financeiros não movimentam dinheiro no banco.
            </p>
          )}
          {options.map(({ name, description }) => {
            const text = labels[name] ?? description.split('.')[0]
            const unavailable = name === 'resumir_dia' && !sources
            return (
              <div key={name} className={styles.option}>
                <label className={styles.choice}>
                  <input
                    type="checkbox"
                    checked={!!g[name]}
                    disabled={unavailable}
                    onChange={(e) => toggle(name, e.target.checked)}
                  />
                  {text}
                </label>
                {unavailable && <small>Escolhe primeiro agenda, hábitos ou lembretes.</small>}
                {name === 'listar_agenda' && g[name] && (
                  <label className={styles.subchoice}>
                    <input
                      type="checkbox"
                      checked={g[name] === 'busy'}
                      onChange={(e) => set({ ...g, [name]: e.target.checked ? 'busy' : 'read' })}
                    />
                    Mostrar só ocupação, com uma referência anónima para sincronização
                  </label>
                )}
                {level === 'autonoma' && automatic.includes(name) && g[name] && (
                  <label className={styles.subchoice}>
                    <input
                      type="checkbox"
                      aria-label={'Permitir sem aprovação no Nexus · ' + text}
                      checked={g[name] === 'auto'}
                      onChange={(e) => set({ ...g, [name]: e.target.checked ? 'auto' : 'ask' })}
                    />
                    Permitir sem aprovação no Nexus
                  </label>
                )}
              </div>
            )
          })}
        </details>
      ))}
      <strong role="status">{overview(g)}</strong>
      <p>
        Sem ações selecionadas, o assistente fica sem acesso. Cada ação pode consultar os dados necessários
        para a executar. Revogar o acesso não apaga cópias já recebidas.
      </p>
      <button className={styles.primary} onClick={() => onSave(g)}>
        {button}
      </button>
    </fieldset>
  )
}
