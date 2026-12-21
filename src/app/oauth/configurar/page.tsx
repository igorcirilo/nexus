import Link from 'next/link'
import { root } from '@/lib/conector/server'
import Setup from './Setup'
import styles from '@/app/perfil/assistentes/assistentes.module.css'

export default function Page() {
  return (
    <main className={styles.wrap}>
      <Link href="/perfil/assistentes">‹ Assistentes de IA</Link>
      <h1>Ligar a Muse ao Nexus</h1>
      <p>Este endereço serve para configurar o conector. A autorização começa na Muse.</p>
      <section>
        <Setup root={root} />
      </section>
      <Link href="/perfil/assistentes">Gerir ligações no Nexus →</Link>
    </main>
  )
}
