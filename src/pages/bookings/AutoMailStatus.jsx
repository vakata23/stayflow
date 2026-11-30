import { useEffect, useState } from 'react'
import { Mail } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { isEmail } from '../../lib/autoMessages'
import { Alert } from '../../components/ui'

const NAMES = { confirm: 'Потвърждение', before_arrival: 'Преди пристигането', after_stay: 'След престоя' }
const dmy = (iso) => new Date(iso).toLocaleDateString('bg-BG', { day: '2-digit', month: '2-digit', year: 'numeric' })

/**
 * Автоматичните имейли за една резервация: какво вече е изпратено и отметка „не пращай“. Показва се само когато са
 * включени за имота (или за хотела на стаята). booking е редът от базата — без колоната no_auto_messages (преди миграция 022) нищо не се показва.
 */
export default function AutoMailStatus({ booking }) {
  const [enabled, setEnabled] = useState(false)
  const [log, setLog] = useState([])
  const [muted, setMuted] = useState(Boolean(booking.no_auto_messages))
  const [error, setError] = useState(null)

  useEffect(() => {
    let off = false
    const load = async () => {
      const { data: property } = await supabase.from('properties').select('id, parent_id').eq('id', booking.property_id).maybeSingle()
      const ids = [booking.property_id, property?.parent_id].filter(Boolean)
      const { data: settings, error: settingsError } = await supabase.from('property_settings').select('property_id, auto_messages').in('property_id', ids)
      if (off || settingsError || !(settings ?? []).some((s) => s.auto_messages)) return
      const { data } = await supabase.from('guest_messages').select('kind, status, sent_at').eq('booking_id', booking.id)
      if (off) return
      setLog(data ?? [])
      setEnabled(true)
    }
    load()
    return () => {
      off = true
    }
  }, [booking.id, booking.property_id])

  if (!enabled || booking.no_auto_messages === undefined) return null

  const platform = booking.source === 'airbnb' || booking.source === 'booking'
  const toggle = async (e) => {
    const value = e.target.checked
    setMuted(value)
    setError(null)
    const { error } = await supabase.from('bookings').update({ no_auto_messages: value }).eq('id', booking.id)
    if (error) {
      setMuted(!value)
      setError('Неуспешно записване: ' + error.message)
    }
  }

  return (
    <div className="mt-4 border-t border-line pt-4" data-testid="auto-mail">
      <h4 className="flex items-center gap-1.5 text-sm font-medium text-ink">
        <Mail className="h-4 w-4 text-ink-muted" aria-hidden="true" /> Автоматични имейли
      </h4>
      {platform ? (
        <p className="mt-1 text-sm text-ink-soft">За резервации от Airbnb и Booking.com не се изпращат.</p>
      ) : (
        <>
          {!isEmail(booking.guest_email) && <p className="mt-1 text-sm text-ink-soft">Няма имейл на госта — няма къде да се изпратят.</p>}
          {log.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-sm text-ink-soft">
              {log.map((m) => (
                <li key={m.kind}>
                  <span className="font-medium text-ink">{NAMES[m.kind] ?? m.kind}</span>
                  {': '}
                  {m.status === 'sent' ? <span>{`изпратен на ${dmy(m.sent_at)}`}</span> : m.status === 'failed' ? <span>неуспешно изпращане</span> : <span>изпраща се</span>}
                </li>
              ))}
            </ul>
          )}
          <label className="mt-2 flex items-start gap-2.5 text-sm text-ink">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-accent" checked={muted} onChange={toggle} />
            <span>Не изпращай автоматични имейли за тази резервация</span>
          </label>
        </>
      )}
      {error && (
        <div className="mt-2">
          <Alert>{error}</Alert>
        </div>
      )}
    </div>
  )
}
