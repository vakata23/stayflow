import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'
import AuthLayout from './AuthLayout'
import { Button } from './ui'
import { useOnline } from '../lib/device'

const reload = () => window.location.reload()

/** Лента в приложението: казва, че няма мрежа, и после предлага „Обнови“. Не презарежда сама — може да има попълнена форма. */
export function OfflineBar() {
  const online = useOnline()
  const [lost, setLost] = useState(!online)
  useEffect(() => {
    if (!online) setLost(true)
  }, [online])
  if (online && !lost) return null

  return (
    <div role="status" className="sticky top-2 z-20 mb-4 flex items-center justify-between gap-3 rounded-2xl bg-warning-soft px-4 py-3 text-warning-ink shadow-sm">
      <p className="flex items-center gap-2.5 text-sm font-medium">
        <WifiOff className="h-5 w-5 shrink-0" aria-hidden="true" />
        {online ? 'Връзката се върна.' : 'Няма интернет. Нищо ново няма да се зареди или запише, докато връзката не се върне.'}
      </p>
      {online && (
        <Button variant="secondary" onClick={reload}>
          Обнови
        </Button>
      )}
    </div>
  )
}

/** Вместо вход или безкрайно въртене: без мрежа влизането не може да се провери. Щом мрежата се върне, продължава сам. */
export function OfflineScreen() {
  useEffect(() => {
    window.addEventListener('online', reload)
    return () => window.removeEventListener('online', reload)
  }, [])
  return (
    <AuthLayout title="Няма интернет" subtitle="Щом връзката се върне, StayFlow продължава сам.">
      <Button onClick={reload} className="w-full">
        Опитай пак
      </Button>
    </AuthLayout>
  )
}
