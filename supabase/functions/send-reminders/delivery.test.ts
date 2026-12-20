// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { deliver, deliveryStats, type Claim, type Occurrence } from './delivery'

const occurrence: Occurrence = {
  owner: 'a', source: 'r1', kind: 'reminder', day: '2026-03-29', time: '10:00',
}
const device = { id: 'one' }

function fixture() {
  const claimed = new Set<string>()
  const stats = deliveryStats()
  const transport = {
    claim: vi.fn(async (item: Occurrence, id: string): Promise<Claim | null> => {
      const key = JSON.stringify([item, id])
      if (claimed.has(key)) return null
      claimed.add(key)
      return { id, endpoint: 'https://example.invalid/' + id, p256dh: 'fake', auth: 'fake' }
    }),
    send: vi.fn(async () => ({ statusCode: 201 })),
    finish: vi.fn(async () => true),
  }
  const run = (item = occurrence, devices = [device]) => deliver(item, devices, '{}', transport, stats)
  return { run, stats, ...transport }
}

describe('Web Push por ocorrência e subscrição', () => {
  it('F5: uma recusa 503 nunca confirma envio', async () => {
    const { run, stats, send, finish } = fixture()
    send.mockRejectedValueOnce({ statusCode: 503 })
    await run()
    expect(stats).toMatchObject({ due: 1, sent: 0, rejected: 1 })
    expect(finish).toHaveBeenCalledWith('a', expect.anything(), 'rejected')
  })

  it('F6: duas execuções sobrepostas só fazem um pedido', async () => {
    const { run, send, stats } = fixture()
    await Promise.all([run(), run()])
    expect(send).toHaveBeenCalledOnce()
    expect(stats).toMatchObject({ sent: 1, skipped: 1 })
  })

  it('separa conta, dispositivo, origem, data e minuto', async () => {
    const { run, send } = fixture()
    await run(occurrence, [device, { id: 'two' }])
    await run({ ...occurrence, owner: 'b' })
    await run({ ...occurrence, kind: 'event' })
    await run({ ...occurrence, kind: 'habit' })
    await run({ ...occurrence, day: '2026-03-30' })
    await run({ ...occurrence, time: '10:01' })
    expect(send).toHaveBeenCalledTimes(7)
  })

  it('uma falha parcial não impede a aceitação no segundo dispositivo', async () => {
    const { run, send, stats, finish } = fixture()
    send.mockRejectedValueOnce({ statusCode: 429 })
    await run(occurrence, [device, { id: 'two' }])
    expect(stats).toMatchObject({ due: 1, sent: 1, rejected: 1 })
    expect(finish).toHaveBeenLastCalledWith('a', expect.objectContaining({ id: 'two' }), 'accepted')
  })

  it.each([404, 410])('trata HTTP %i como subscrição expirada', async statusCode => {
    const { run, stats, send, finish } = fixture()
    send.mockRejectedValueOnce({ statusCode })
    await run()
    expect(stats).toMatchObject({ sent: 0, expired: 1 })
    expect(finish).toHaveBeenCalledWith('a', expect.anything(), 'expired')
  })

  it('não repete automaticamente um pedido com resultado incerto', async () => {
    const { run, send, stats, finish } = fixture()
    send.mockRejectedValueOnce(new Error('timeout'))
    await run()
    await run()
    expect(send).toHaveBeenCalledOnce()
    expect(stats).toMatchObject({ sent: 0, unknown: 1, skipped: 1 })
    expect(finish).toHaveBeenCalledWith('a', expect.anything(), 'unknown')
  })

  it('regista a falha de confirmação sem repetir o transporte', async () => {
    const { run, send, stats, finish } = fixture()
    finish.mockRejectedValueOnce(new Error('offline'))
    await run()
    await run()
    expect(send).toHaveBeenCalledOnce()
    expect(stats).toMatchObject({ sent: 1, errors: 1, skipped: 1 })
  })

  it('sem reserva confirmada não chama o fornecedor', async () => {
    const { run, claim, send, stats } = fixture()
    claim.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null)
    await run(occurrence, [device, { id: 'revoked' }])
    expect(send).not.toHaveBeenCalled()
    expect(stats).toMatchObject({ errors: 1, skipped: 1 })
  })
})
