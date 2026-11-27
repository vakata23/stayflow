import { useState } from 'react'
import { RefreshCw, Copy, Check, Link2, Download } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { parseIcs, buildIcs } from '../lib/ical'
import { runIcalSync } from '../lib/icalSync'
import { todayISO, formatDateBG } from '../lib/dates'
import { translateBookingError } from '../lib/bookings'
import { appOrigin, apiBase } from '../lib/appUrl'
import { Card, Field, Input, Button, Alert } from './ui'

function CopyField({ value }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* клипбордът може да е блокиран — стойността се вижда и се маркира ръчно */
    }
  }

  return (
    <div className="flex gap-2">
      <input
        readOnly
        value={value}
        onFocus={(e) => e.target.select()}
        className="w-full rounded-lg border border-line-strong bg-sunken px-3 py-2 font-mono text-xs text-ink-soft outline-none"
      />
      <Button type="button" variant="secondary" onClick={copy} className="shrink-0 !py-2">
        {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
        {copied ? 'Копирано' : 'Копирай'}
      </Button>
    </div>
  )
}

export default function IcalSync({ property, onBookingsChanged }) {
  const [icalUrl, setIcalUrl] = useState(property.ical_url ?? '')
  const [savingUrl, setSavingUrl] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)
  const [clashes, setClashes] = useState([]) // дати от външния календар, които вече са заети тук

  const exportUrl = `${appOrigin()}/api/ical?token=${property.ical_token}`

  const saveUrl = async () => {
    setSavingUrl(true)
    setError(null)
    setMessage(null)

    const { error } = await supabase
      .from('properties')
      .update({ ical_url: icalUrl.trim() || null })
      .eq('id', property.id)

    setSavingUrl(false)
    if (error) return setError('Неуспешно записване: ' + error.message)
    setMessage('Адресът е записан.')
  }

  const downloadIcs = async () => {
    const { data, error } = await supabase
      .from('bookings')
      .select('id, check_in, check_out')
      .eq('property_id', property.id)
      .neq('status', 'cancelled')
      .order('check_in')

    if (error) return setError('Неуспешно изтегляне: ' + error.message)

    const ics = buildIcs({
      calendarName: `${property.name} — StayFlow`,
      events: (data ?? []).map((b) => ({
        uid: `${b.id}@stayflow`,
        start: b.check_in,
        end: b.check_out,
        summary: 'Заето',
      })),
    })

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${property.name.replace(/[^\wа-яА-Я -]/g, '')}.ics`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  const sync = async () => {
    const url = icalUrl.trim()
    if (!url) return setError('Първо въведете iCal адрес.')

    setSyncing(true)
    setError(null)
    setMessage(null)
    setClashes([])

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const res = await fetch(`${apiBase()}/api/ical?url=${encodeURIComponent(url)}`, {
        headers: { Authorization: `Bearer ${session?.access_token ?? ''}` },
      })
      const text = await res.text()
      if (!res.ok) throw new Error(text)

      // автоматичната синхронизация чете записания адрес — помним този, от който току-що внесохме
      if (url !== (property.ical_url ?? '')) {
        const { error } = await supabase.from('properties').update({ ical_url: url }).eq('id', property.id)
        if (error) throw error
      }

      const db = {
        list: () =>
          supabase
            .from('bookings')
            .select('id, external_uid, check_in, check_out, status, notes')
            .eq('property_id', property.id)
            .not('external_uid', 'is', null),
        update: (id, patch) => supabase.from('bookings').update(patch).eq('id', id),
        insert: (row) => supabase.from('bookings').insert(row),
      }
      const r = await runIcalSync(db, { propertyId: property.id, url, events: parseIcs(text), today: todayISO() })

      setClashes(r.conflicts)
      if (r.emptyFeed) setMessage('Календарът е празен. Нищо не е отменено — проверете адреса.')
      else if (r.added + r.updated + r.cancelled + r.unchanged + r.conflicts.length === 0)
        setMessage('Календарът беше прочетен успешно, но не съдържа резервации.')
      else {
        const parts = [`Добавени: ${r.added}`]
        if (r.updated) parts.push(`обновени: ${r.updated}`)
        if (r.cancelled) parts.push(`отменени: ${r.cancelled}`)
        if (r.unchanged) parts.push(`без промяна: ${r.unchanged}`)
        setMessage(parts.join(' · '))
      }

      if (r.added + r.updated + r.cancelled > 0) onBookingsChanged?.()
    } catch (err) {
      setError(err.code ? translateBookingError(err) : 'Синхронизацията не успя: ' + err.message)
    } finally {
      setSyncing(false)
    }
  }

  return (
    <Card className="p-6">
      <h2 className="type-heading">
        Синхронизация с Airbnb / Booking.com
      </h2>

      <div className="mt-5 space-y-6">
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-ink">
            <Link2 className="h-4 w-4 text-ink-muted" />
            Експорт — дайте този адрес на Airbnb/Booking
          </p>
          <CopyField value={exportUrl} />
          <p className="mt-2 text-xs text-ink-muted">
            Външните платформи ще блокират тези дати автоматично. Линкът показва само заетите
            периоди — имена и контакти на гостите не се публикуват.
          </p>
          <Button type="button" variant="secondary" onClick={downloadIcs} className="mt-3 !py-2">
            <Download className="h-4 w-4" />
            Изтегли .ics файл
          </Button>
        </div>

        <div className="border-t border-line pt-6">
          <Field
            label="Импорт — iCal адрес от Airbnb/Booking"
            hint="Намира се в настройките на обявата, раздел „Наличност“ → „Синхронизиране на календари“."
          >
            <Input
              value={icalUrl}
              onChange={(e) => setIcalUrl(e.target.value)}
              placeholder="https://www.airbnb.com/calendar/ical/12345.ics?s=..."
            />
          </Field>

          <div className="mt-3 flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={saveUrl}
              loading={savingUrl}
              className="!py-2"
            >
              Запази адреса
            </Button>
            <Button type="button" onClick={sync} loading={syncing} className="!py-2">
              <RefreshCw className="h-4 w-4" />
              Синхронизирай сега
            </Button>
          </div>
        </div>

        {error && <Alert>{error}</Alert>}
        {message && <Alert kind="success">{message}</Alert>}
        {clashes.length > 0 && (
          <Alert kind="warning" title="Възможна двойна резервация">
            Тези дати идват от външния календар, но вече са заети тук. Проверете ги:{' '}
            <span translate="no">{clashes.map((c) => `${formatDateBG(c.start)} – ${formatDateBG(c.end)}`).join(', ')}</span>
          </Alert>
        )}
        <p className="text-xs text-ink-muted">
          След записване на адреса календарът се внася и сам на всеки 30 минути: добавят се новите резервации, местят се
          преместените и се отменят изчезналите бъдещи.
        </p>
      </div>
    </Card>
  )
}
