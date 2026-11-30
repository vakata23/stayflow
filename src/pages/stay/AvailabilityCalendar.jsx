import { useEffect, useState } from 'react'
import { monthGrid, toISODate, todayISO } from '../../lib/dates'
import { addMonths, startOfMonth, endOfMonth } from '../../lib/earnings'
import { useStayLang, weekdayLabels, monthTitle } from './i18n'
import { pickRange } from './calendarPick'
import { formatDate } from '../../lib/localeDates'

const MAX_OFFSET = 16 // до година и половина напред

function MonthCard({ year, month, busySet, today, locale, checkIn, checkOut, onDay, t }) {
  const days = monthGrid(year, month)
  return (
    <div className="stay-month">
      <h3>
        {monthTitle(locale, year, month)}
      </h3>
      <div className="stay-week" aria-hidden="true">
        {weekdayLabels(locale).map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="stay-days">
        {days.map((d) => {
          if (!d.inMonth) return <div key={d.iso} className="stay-day stay-day--blank" />
          const isBusy = busySet.has(d.iso)
          const isPast = d.iso < today
          const cls = [
            'stay-day',
            isPast ? 'stay-day--past' : isBusy ? 'stay-day--busy' : d.iso === today ? 'stay-day--today' : '',
            checkIn && checkOut && d.iso > checkIn && d.iso < checkOut ? 'stay-day--in' : '',
            d.iso === checkIn || d.iso === checkOut ? 'stay-day--end' : '',
          ]
            .filter(Boolean)
            .join(' ')
          // екранният четец чува датата и дали денят е зает (зачертаването е само визуално)
          const label = `${d.date.getDate()} ${monthTitle(locale, year, month)}${isPast ? '' : `, ${isBusy ? t('calBusy') : t('calFree')}`}`
          if (!onDay) {
            return (
              <div key={d.iso} className={cls}>
                <span aria-hidden="true">{d.date.getDate()}</span>
                <span className="stay-sr">{label}</span>
              </div>
            )
          }
          // зает ден остава натискаем, докато се избира напускане
          const canLeave = checkIn && !checkOut && d.iso > checkIn
          return (
            <button
              key={d.iso}
              type="button"
              className={cls}
              disabled={isPast || (isBusy && !canLeave)}
              aria-label={label}
              aria-pressed={d.iso === checkIn || d.iso === checkOut}
              onClick={() => onDay(d.iso)}
            >
              {d.date.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * loadBusy(fromISO, toISO) → Promise<string[]> заети нощувки ('YYYY-MM-DD').
 * onPick(from, to) — ако е подаден, гостът избира датите с докосване; без него календарът е само за четене.
 * Докато се зареди, държи мястото си със скелет — така страницата не „скача“.
 */
export default function AvailabilityCalendar({ loadBusy, checkIn = '', checkOut = '', onPick = null, compact = false }) {
  const { t, locale } = useStayLang()
  // във вградения вид се вижда един месец: в последните му дни започваме от следващия
  const [offset, setOffset] = useState(() => (compact && endOfMonth(new Date()).getDate() - new Date().getDate() < 7 ? 1 : 0))
  const [failed, setFailed] = useState(false)
  const [movedTo, setMovedTo] = useState('') // новото настаняване, когато докосването го е преместило заради заета нощ
  const [busySet, setBusySet] = useState(new Set())
  const [loading, setLoading] = useState(true)
  const first = addMonths(startOfMonth(new Date()), offset)
  const second = addMonths(first, 1)
  const from = toISODate(first)
  const to = toISODate(endOfMonth(second))

  // въведена от полето дата: календарът отива на нейния месец
  useEffect(() => {
    if (!checkIn) return setMovedTo('')
    const now = startOfMonth(new Date())
    const target = (Number(checkIn.slice(0, 4)) - now.getFullYear()) * 12 + Number(checkIn.slice(5, 7)) - 1 - now.getMonth()
    if (Number.isFinite(target) && target >= 0 && target <= MAX_OFFSET + 1) {
      setOffset((o) => (target >= o && target <= o + (compact ? 0 : 1) ? o : Math.min(MAX_OFFSET, target)))
    }
  }, [checkIn, compact])

  useEffect(() => {
    let cancelled = false
    Promise.resolve(loadBusy ? loadBusy(from, to) : [])
      .then(
        (nights) => ({ nights, ok: true }),
        () => ({ nights: [], ok: false }),
      )
      .then(({ nights, ok }) => {
        if (cancelled) return
        setFailed(!ok)
        // натрупваме: изборът на напускане може да прескочи в друг месец
        setBusySet((prev) => new Set([...prev, ...nights]))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [loadBusy, from, to])

  if (loading) return <div className="stay-skel" style={{ height: 340 }} aria-hidden="true" />

  // без заетостта не показваме „всичко свободно“
  if (failed) return <p className="stay-cal-note" role="status">{t('calError')}</p>

  const today = todayISO()
  const stayNights = checkIn && checkOut ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000) : 0
  const onDay = onPick
    ? (iso) => {
        const next = pickRange({ checkIn, checkOut }, iso, busySet)
        setMovedTo(checkIn && !checkOut && iso > checkIn && !next.checkOut && next.checkIn !== checkIn ? next.checkIn : '')
        onPick(next.checkIn, next.checkOut)
      }
    : null

  return (
    <div>
      <div className="stay-cal-nav">
        <button type="button" aria-label={t('calPrev')} disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 1))}>
          ‹
        </button>
        <button type="button" aria-label={t('calNext')} disabled={offset >= MAX_OFFSET} onClick={() => setOffset((o) => Math.min(MAX_OFFSET, o + 1))}>
          ›
        </button>
      </div>
      <div className="stay-months">
        {[first, second].map((m) => (
          <MonthCard
            key={toISODate(m)}
            year={m.getFullYear()}
            month={m.getMonth()}
            busySet={busySet}
            today={today}
            locale={locale}
            checkIn={checkIn}
            checkOut={checkOut}
            onDay={onDay}
            t={t}
          />
        ))}
      </div>
      {onPick && (
        <p className="stay-cal-note" aria-live="polite">
          {checkIn && !checkOut ? t('calPickOut') : t('calPick')}
        </p>
      )}
      {onPick && movedTo && movedTo === checkIn && !checkOut && (
        <p className="stay-cal-note" role="status">
          <strong>{t('calMoved', { date: formatDate(locale, new Date(`${movedTo}T12:00:00Z`), { day: 'numeric', month: 'long', timeZone: 'UTC' }) })}</strong>
        </p>
      )}
      {onPick && stayNights > 30 && (
        <p className="stay-cal-note">
          <strong>{t('calLong', { nights: t('nights', { n: stayNights }) })}</strong>
        </p>
      )}
      {onPick && stayNights > 0 && (
        // на тесен екран цената е под календара — водим госта до нея
        <button type="button" className="stay-btn stay-btn--block stay-cal-toprice" onClick={() => document.getElementById('quote-section')?.scrollIntoView({ block: 'start' })}>
          {t('calToPrice')}
        </button>
      )}
      <p className="stay-cal-note">{t('availabilityNote')}</p>
    </div>
  )
}
