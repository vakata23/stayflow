import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Copy, Check, Link2, Download, Trash2, Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { parseIcs, buildIcs } from '../lib/ical'
import { runIcalSync, syncSummary } from '../lib/icalSync'
import { loadCalendars, addCalendar, removeCalendar, markSynced } from '../lib/calendars'
import { todayISO, formatDateBG } from '../lib/dates'
import { translateBookingError } from '../lib/bookings'
import { appOrigin, apiBase } from '../lib/appUrl'
import { Card, Field, Input, Button, Alert } from './ui'

const MAX_CALENDARS = 8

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

/** „30.11.2026, 14:05“ */
const when = (iso) => {
  const d = new Date(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Тегли един календар и прилага промените. Хвърля при грешка. */
async function importFeed(property, url, otherUrls) {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const res = await fetch(`${apiBase()}/api/ical?url=${encodeURIComponent(url)}`, {
    headers: { Authorization: `Bearer ${session?.access_token ?? ''}` },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(text)

  const db = {
    list: () =>
      supabase
        .from('bookings')
        .select('id, external_uid, check_in, check_out, status, notes')
        .eq('property_id', property.id)
        .not('external_uid', 'is', null),
    update: (id, patch) => supabase.from('bookings').update(patch).eq('id', id),
    insert: (row) => supabase.from('bookings').insert(row),
    elsewhere: (uids) => supabase.from('bookings').select('external_uid, notes').neq('property_id', property.id).in('external_uid', uids),
    moveCleaning: (id, from, to) => supabase.from('cleaning_tasks').update({ due_date: to }).eq('booking_id', id).eq('due_date', from).neq('status', 'done'),
    ownSameDates: async (from, to) => {
      const { data } = await supabase
        .from('bookings')
        .select('id')
        .eq('property_id', property.id)
        .is('external_uid', null)
        .neq('status', 'cancelled')
        .eq('check_in', from)
        .eq('check_out', to)
        .limit(1)
      return Boolean(data?.length)
    },
  }
  return runIcalSync(db, { propertyId: property.id, url, events: parseIcs(text), today: todayISO(), otherUrls })
}

export default function IcalSync({ property, onBookingsChanged }) {
  const [calendars, setCalendars] = useState(undefined) // undefined → зарежда; null → един адрес (без миграция 022)
  const [icalUrl, setIcalUrl] = useState(property.ical_url ?? '')
  const [newUrl, setNewUrl] = useState('')
  const [newLabel, setNewLabel] = useState('')
  const [confirmId, setConfirmId] = useState(null)
  const [savingUrl, setSavingUrl] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)
  const [clashes, setClashes] = useState([]) // дати от външен календар, които вече са заети тук

  const exportUrl = `${appOrigin()}/api/ical?token=${property.ical_token}`
  const multi = Array.isArray(calendars)

  const reload = useCallback(async () => {
    try {
      setCalendars(await loadCalendars(property.id))
    } catch (err) {
      setCalendars(null)
      setError('Неуспешно зареждане на календарите: ' + err.message)
    }
  }, [property.id])

  useEffect(() => {
    reload()
  }, [reload])

  const reset = () => {
    setError(null)
    setMessage(null)
    setClashes([])
  }

  const saveUrl = async () => {
    setSavingUrl(true)
    reset()

    const { error } = await supabase
      .from('properties')
      .update({ ical_url: icalUrl.trim() || null })
      .eq('id', property.id)

    setSavingUrl(false)
    if (error) return setError('Неуспешно записване: ' + error.message)
    setMessage('Адресът е записан.')
  }

  const add = async () => {
    const url = newUrl.trim()
    reset()
    if (!/^https?:\/\/\S+$/i.test(url)) return setError('Въведете пълен адрес, започващ с https://.')
    if (calendars.some((c) => c.url === url)) return setError('Този календар вече е добавен.')
    if (calendars.length >= MAX_CALENDARS) return setError('Достигнат е максималният брой календари за имота.')
    setSavingUrl(true)
    try {
      await addCalendar(property.id, url, newLabel.trim())
      setNewUrl('')
      setNewLabel('')
      await reload()
      setMessage('Календарът е добавен. Натиснете „Синхронизирай сега“, за да внесете резервациите веднага.')
    } catch (err) {
      setError('Неуспешно записване: ' + err.message)
    } finally {
      setSavingUrl(false)
    }
  }

  const remove = async (id) => {
    setConfirmId(null)
    reset()
    try {
      await removeCalendar(id)
      await reload()
      setMessage('Календарът е премахнат. Внесените от него резервации остават.')
    } catch (err) {
      setError('Неуспешно изтриване: ' + err.message)
    }
  }

  const sync = async () => {
    const feeds = multi ? calendars : [{ id: null, url: icalUrl.trim() }]
    reset()
    if (!feeds.length || !feeds[0].url) return setError('Първо въведете iCal адрес.')

    setSyncing(true)
    const total = { added: 0, updated: 0, cancelled: 0, unchanged: 0, conflicts: [], emptyFeed: false }
    const failed = []
    try {
      // автоматичната синхронизация чете записания адрес — помним този, от който внасяме
      if (!multi && feeds[0].url !== (property.ical_url ?? '')) {
        const { error } = await supabase.from('properties').update({ ical_url: feeds[0].url }).eq('id', property.id)
        if (error) throw error
      }
      for (const feed of feeds) {
        try {
          const r = await importFeed(property, feed.url, feeds.filter((f) => f.url !== feed.url).map((f) => f.url))
          for (const k of ['added', 'updated', 'cancelled', 'unchanged']) total[k] += r[k]
          total.conflicts.push(...r.conflicts)
          total.emptyFeed ||= r.emptyFeed
          if (feed.id) await markSynced(feed.id, true, syncSummary(r))
        } catch (err) {
          if (feed.id) await markSynced(feed.id, false, 'error')
          if (!multi) throw err
          failed.push(feed.label || feed.url)
        }
      }

      setClashes(total.conflicts)
      if (total.emptyFeed) setMessage('Календарът е празен. Нищо не е отменено — проверете адреса.')
      else if (total.added + total.updated + total.cancelled + total.unchanged + total.conflicts.length === 0) {
        if (failed.length < feeds.length) setMessage('Календарът беше прочетен успешно, но не съдържа резервации.')
      } else {
        const parts = [`Добавени: ${total.added}`]
        if (total.updated) parts.push(`обновени: ${total.updated}`)
        if (total.cancelled) parts.push(`отменени: ${total.cancelled}`)
        if (total.unchanged) parts.push(`без промяна: ${total.unchanged}`)
        setMessage(parts.join(' · '))
      }
      if (failed.length) setError(`Не се прочетоха: ${failed.join(', ')}`)
      if (multi) await reload()
      if (total.added + total.updated + total.cancelled > 0) onBookingsChanged?.()
    } catch (err) {
      setError(err.code ? translateBookingError(err) : 'Синхронизацията не успя: ' + err.message)
    } finally {
      setSyncing(false)
    }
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
          {multi ? (
            <>
              <p className="mb-2 text-sm font-medium text-ink">Календари за внос</p>
              {calendars.length > 0 && (
                <ul className="mb-4 divide-y divide-line rounded-lg border border-line" data-testid="calendar-list">
                  {calendars.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ink" translate="no">{c.label || c.url}</p>
                        <p className={`text-xs ${c.last_ok === false ? 'font-semibold text-danger-ink' : 'text-ink-muted'}`}>
                          {!c.last_synced_at
                            ? 'Още не е синхронизиран'
                            : c.last_ok === false
                              ? `Грешка при последната синхронизация: ${when(c.last_synced_at)}`
                              : `Последна синхронизация: ${when(c.last_synced_at)}`}
                        </p>
                      </div>
                      {confirmId === c.id ? (
                        <div className="flex gap-2">
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(c.id)}>
                            Премахни календара
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmId(null)}>
                            Не
                          </button>
                        </div>
                      ) : (
                        <button type="button" className="rounded p-2 text-ink-muted hover:bg-danger-soft hover:text-danger" aria-label="Премахни календара" onClick={() => setConfirmId(c.id)}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                <Field
                  label="Нов iCal адрес (Airbnb, Booking, друга система)"
                  hint="Намира се в настройките на обявата, раздел „Наличност“ → „Синхронизиране на календари“."
                >
                  <Input value={newUrl} onChange={(e) => setNewUrl(e.target.value)} placeholder="https://www.airbnb.com/calendar/ical/12345.ics?s=..." />
                </Field>
                <Field label="Име (по желание)">
                  <Input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Airbnb" maxLength={60} />
                </Field>
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                <Button type="button" variant="secondary" onClick={add} loading={savingUrl} className="!py-2">
                  <Plus className="h-4 w-4" />
                  Добави календар
                </Button>
                <Button type="button" onClick={sync} loading={syncing} disabled={calendars.length === 0} className="!py-2">
                  <RefreshCw className="h-4 w-4" />
                  Синхронизирай сега
                </Button>
              </div>
            </>
          ) : calendars === null ? (
            <>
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
                <Button type="button" variant="secondary" onClick={saveUrl} loading={savingUrl} className="!py-2">
                  Запази адреса
                </Button>
                <Button type="button" onClick={sync} loading={syncing} className="!py-2">
                  <RefreshCw className="h-4 w-4" />
                  Синхронизирай сега
                </Button>
              </div>
            </>
          ) : null}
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
