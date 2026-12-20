export type SourceKind = 'reminder' | 'event' | 'habit'
type Outcome = 'accepted' | 'rejected' | 'expired' | 'unknown'

export type Claim = {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

export type Occurrence = {
  owner: string
  kind: SourceKind
  source: string
  day: string
  time: string
}

type Transport = {
  claim: (item: Occurrence, subscription: string) => Promise<Claim | null>
  send: (claim: Claim, payload: string) => Promise<{ statusCode: number }>
  finish: (owner: string, claim: Claim, outcome: Outcome) => Promise<boolean>
}

export function deliveryStats() {
  return { due: 0, sent: 0, skipped: 0, rejected: 0, expired: 0, unknown: 0, errors: 0 }
}

function classify(status?: number): Outcome {
  if (status === 404 || status === 410) return 'expired'
  if (status == null || !Number.isInteger(status)) return 'unknown'
  if (status >= 200 && status < 300) return 'accepted'
  return 'rejected'
}

// Uma tentativa por destino. Um timeout pode ocorrer depois de o fornecedor
// aceitar o pedido. Não repetir nem classificar esse caso como recusa.
export async function deliver(
  item: Occurrence,
  devices: { id: string }[],
  payload: string,
  transport: Transport,
  stats: ReturnType<typeof deliveryStats>,
) {
  stats.due++
  for (const device of devices) {
    let claim: Claim | null
    try {
      claim = await transport.claim(item, device.id)
    } catch {
      stats.errors++
      continue
    }
    if (!claim) {
      stats.skipped++
      continue
    }

    let outcome: Outcome
    try {
      outcome = classify((await transport.send(claim, payload)).statusCode)
    } catch (error) {
      const status = (error as { statusCode?: number } | null)?.statusCode
      outcome = status && status >= 400 ? classify(status) : 'unknown'
    }
    if (outcome === 'accepted') stats.sent++
    else stats[outcome]++

    try {
      if (!await transport.finish(item.owner, claim, outcome)) stats.errors++
    } catch {
      // A reserva continua a impedir duplicações se a gravação falhar.
      stats.errors++
    }
  }
}
