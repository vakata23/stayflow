import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { appOrigin } from '../lib/appUrl'
import { getAppLang } from '../i18n/appLang'
import { CopyField } from './IcalSync'
import { Button, Alert } from './ui'

/**
 * Свързва всички резервации с календара на собственика (Google или iPhone). Ключът в адреса е негов, пази се в акаунта му
 * и може да се смени — старият адрес спира веднага.
 */
export default function CalendarConnect() {
  const { session } = useAuth()
  const user = session?.user
  const [key, setKey] = useState(user?.user_metadata?.calendar_key ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirming, setConfirming] = useState(false)

  const save = async (next) => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.updateUser({ data: { calendar_key: next } })
    setBusy(false)
    setConfirming(false)
    if (error) return setError('Неуспешно записване: ' + error.message)
    setKey(next)
  }

  // може вече да е включена от друго устройство — тогава ключът се ползва, а не се сменя (иначе спира свързаният телефон)
  const connect = async () => {
    setBusy(true)
    const { data } = await supabase.auth.getUser()
    const existing = data?.user?.user_metadata?.calendar_key
    if (!existing) return save(crypto.randomUUID())
    setBusy(false)
    setKey(existing)
  }

  if (!key) {
    return (
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-ink-soft">
          Резервациите от всичките ви имоти се появяват в Google Calendar или в календара на iPhone, с напомняне за всяко пристигане и напускане.
        </p>
        {error && <Alert>{error}</Alert>}
        <Button loading={busy} onClick={connect}>
          Включи връзката
        </Button>
      </div>
    )
  }

  const url = `${appOrigin()}/api/my-calendar?u=${user.id}&k=${key}&lang=${getAppLang()}`
  const webcal = url.replace(/^https?:/, 'webcal:')
  const google = `https://www.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`

  return (
    <div className="space-y-6 text-sm leading-relaxed text-ink-soft">
      {error && <Alert>{error}</Alert>}
      <section>
        <h3 className="font-semibold text-ink">iPhone</h3>
        <p className="mt-1">Отворете тази страница на телефона, натиснете бутона и потвърдете абонамента. Напомня в 18:00 предния ден и в 9:00 в деня на пристигане.</p>
        <a href={webcal} className="btn mt-3">
          Добави в iPhone
        </a>
        <p className="mt-2">Ако не напомня: в настройките на абонамента изключете „Премахване на напомнянията“.</p>
      </section>
      <section>
        <h3 className="font-semibold text-ink">Google Calendar</h3>
        <p className="mt-1">Добавя се веднъж, от компютър. После го виждате и в телефона, със същия Google акаунт.</p>
        <a href={google} target="_blank" rel="noreferrer" className="btn btn-secondary mt-3">
          Добави в Google Calendar
        </a>
        <p className="mt-2">
          За известия: в настройките на този календар в Google добавете известие за целодневни събития. Google обновява такива календари със закъснение, понякога до ден.
        </p>
      </section>
      <section>
        <h3 className="font-semibold text-ink">Друг календар</h3>
        <p className="mb-2 mt-1">Копирайте адреса. В него има имена на гости, затова не го споделяйте.</p>
        <CopyField value={url} />
        <div className="mt-3 flex flex-wrap gap-2">
          {confirming ? (
            <>
              <Button variant="danger" loading={busy} onClick={() => save(null)}>
                Да, спри връзката
              </Button>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                Отказ
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setConfirming(true)}>
              Спри връзката
            </Button>
          )}
        </div>
      </section>
    </div>
  )
}
