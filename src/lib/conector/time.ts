// O Nexus persiste hora civil sem offset. Nas transições de horário de verão,
// só gravar quando existir um único instante correspondente à hora escolhida.
export function uniqueLocalTime(date: string, hour: string, zone: string) {
  const utc = Date.parse(date + 'T' + hour + ':00Z')
  if (!Number.isFinite(utc)) return false
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const civil = (ms: number) => Date.parse(fmt.format(ms).replace(' ', 'T') + ':00Z')
  const offsets = new Set([-86400000, 0, 86400000].map((dt) => civil(utc + dt) - (utc + dt)))
  return [...offsets].filter((offset) => civil(utc - offset) === utc).length === 1
}
