import { authorization, gateway } from '@/lib/conector/server'
import Assistentes from '@/app/perfil/assistentes/Assistentes'
export default async function Consent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>
}) {
  const params = await searchParams
  try {
    if (!gateway()) throw Error()
    const { callback } = authorization(params)
    return <Assistentes oauth={params} domain={new URL(callback).origin} />
  } catch {
    return (
      <main>
        <h1>Ligação indisponível</h1>
        <p>Verifica a configuração do assistente e inicia um novo pedido de ligação.</p>
      </main>
    )
  }
}
