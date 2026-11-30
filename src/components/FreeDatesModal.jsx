import { useEffect, useState } from 'react'
import { Copy, Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { appOrigin } from '../lib/appUrl'
import { guestFacingContact } from '../lib/profileLogic'
import { todayISO, addDays, fromISODate, toISODate } from '../lib/dates'
import { loadSeasonRows } from '../lib/seasons'
import { freeProperties, stayPrice, groupOffers, replyText, nightsOf, REPLY_LANGS } from '../lib/freeDates'
import { LANG_NAMES } from '../lib/autoMessages'
import { Modal, Field, Input, Select, Textarea, Button, Alert, Spinner } from './ui'

const plus = (iso, n) => toISODate(addDays(fromISODate(iso), n))

/** Търсене на свободни имоти за дати, с цена и готов отговор за запитване. onBook(имот, от, до) → нова резервация. */
export default function FreeDatesModal({ open, onClose, properties, hotelNames, onBook }) {
  const { profile } = useAuth()
  const [from, setFrom] = useState(() => plus(todayISO(), 1))
  const [to, setTo] = useState(() => plus(todayISO(), 3))
  const [guests, setGuests] = useState(2)
  const [lang, setLang] = useState('bg')
  const [result, setResult] = useState(null) // { from, to, guests, offers }
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)

  const valid = from && to && to > from && nightsOf(from, to).length <= 365 && Number(guests) >= 1

  useEffect(() => {
    if (!open || !valid || !properties.length) return setResult(null)
    let off = false
    const run = async () => {
      setLoading(true)
      setError(null)
      const ids = properties.map((p) => p.id)
      const [bookings, rules, settings, seasons] = await Promise.all([
        supabase.from('bookings').select('property_id, check_in, check_out, status').in('property_id', ids).neq('status', 'cancelled').lt('check_in', to).gt('check_out', from),
        supabase.from('pricing_rules').select('property_id, start_date, end_date, price_per_night, min_nights, created_at').in('property_id', ids).lte('start_date', to).gte('end_date', from),
        supabase.from('property_settings').select('property_id, base_price, cleaning_fee').in('property_id', ids),
        loadSeasonRows(ids).catch(() => []),
      ])
      if (off) return
      if (bookings.error) {
        setLoading(false)
        return setError('Неуспешно зареждане на резервациите: ' + bookings.error.message)
      }
      const nights = nightsOf(from, to)
      const items = await Promise.all(
        freeProperties(properties, bookings.data ?? [], from, to, Number(guests)).map(async (property) => {
          const own = (rows) => (rows ?? []).filter((r) => r.property_id === property.id)
          const s = own(settings.data)[0]
          let { total, minNights } = stayPrice({ nights, rules: own(rules.data), seasons: own(seasons), base: s?.base_price, cleaning: s?.cleaning_fee })
          const listed = property.is_listed && property.slug
          // публикуван имот: цената е точно тази, която вижда гостът (с офертите)
          if (listed && total != null) {
            const { data } = await supabase.rpc('quote_stay', { p_slug: property.slug, p_check_in: from, p_check_out: to, p_guests: Number(guests) })
            if (data?.[0] && Number(data[0].total) > 0) {
              total = Number(data[0].total)
              minNights = data[0].min_nights ?? minNights
            }
          }
          return { property, hotel: hotelNames[property.parent_id], total, minNights, link: listed ? `${appOrigin()}/stay/${property.slug}` : '' }
        }),
      )
      if (off) return
      setResult({ from, to, guests: Number(guests), offers: groupOffers(items) })
      setLoading(false)
    }
    const timer = setTimeout(run, 300)
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [open, from, to, guests, properties.length])

  const contact = guestFacingContact(profile)
  const text = result ? replyText({ ...result, lang, owner: [contact.name, contact.phone].filter(Boolean).join(', ') }) : ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Не успях да копирам. Маркирайте текста ръчно.')
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Свободни дати" size="lg">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Настаняване">
          <Input type="date" value={from} min={todayISO()} onChange={(e) => {
            setFrom(e.target.value)
            if (e.target.value && to <= e.target.value) setTo(plus(e.target.value, 1))
          }} />
        </Field>
        <Field label="Напускане">
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Брой гости">
          <Input type="number" min={1} value={guests} onChange={(e) => setGuests(e.target.value)} />
        </Field>
      </div>

      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {!valid && <p className="mt-4 text-sm text-ink-soft">Изберете настаняване, напускане след него и брой гости.</p>}
      {valid && loading && <Spinner />}
      {valid && !loading && result && (
        <>
          {result.offers.length === 0 ? (
            <p className="mt-4 text-sm font-medium text-ink">Няма свободен имот за тези дати и толкова гости.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line rounded-lg border border-line" data-testid="free-list">
              {result.offers.map((o) => (
                <li key={o.key} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-ink" translate="no">{o.name}</p>
                    <p className="text-xs text-ink-muted">
                      {o.count > 1 && <span>{`свободни стаи: ${o.count}`} · </span>}
                      <span>{o.total != null ? `${o.total.toFixed(2)} €` : 'без зададена цена'}</span>
                      {o.minNights > nightsOf(result.from, result.to).length && <span> · {`минимум нощувки: ${o.minNights}`}</span>}
                    </p>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onBook(o.property.id, result.from, result.to, result.guests)}>
                    <Plus className="h-4 w-4" aria-hidden="true" /> Резервирай
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
            <div className="w-44">
              <Field label="Език на отговора">
                <Select value={lang} onChange={(e) => setLang(e.target.value)}>
                  {REPLY_LANGS.map((code) => (
                    <option key={code} value={code} translate="no">
                      {LANG_NAMES[code]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button type="button" variant="secondary" onClick={copy}>
              <Copy className="h-4 w-4" aria-hidden="true" /> {copied ? 'Копирано' : 'Копирай отговора'}
            </Button>
          </div>
          <label className="mt-3 block">
            <span className="sr-only">Отговор за госта</span>
            <Textarea readOnly rows={8} value={text} data-testid="free-reply" />
          </label>
        </>
      )}
    </Modal>
  )
}
