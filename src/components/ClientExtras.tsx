'use client'

import dynamic from 'next/dynamic'

const GlobalUI = dynamic(() => import('@/components/GlobalUI'), { ssr: false })
const ServiceWorkerRegister = dynamic(() => import('@/components/ServiceWorkerRegister'), { ssr: false })

export default function ClientExtras() {
  return <><ServiceWorkerRegister /><GlobalUI /></>
}
