import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Building2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  MONTHS_BG,
  WEEKDAYS_BG,
  monthGrid,
  toISODate,
  todayISO,
  bookingCoversDay,
  formatDateBG,
  addDays,
  fromISODate,
  periodsOverlap,
} from '../lib/dates'
import { timelineDays, freePerDay } from '../lib/hotelLogic'
import Timeline from '../components/Timeline'
import { SOURCE_STYLES, BOOKING_SOURCES } from '../lib/bookings'
import { priceForDay } from '../lib/pricing'
import { loadSeasonRows } from '../lib/seasons'
import { loadHotelParentIds } from '../lib/hotel'
import { seasonForDay } from '../lib/seasonLogic'
import { PageHeader, Card, Select, Button, Alert, Spinner, EmptyState, Modal, Segmented } from '../components/ui'
import BookingFormModal from './bookings/BookingFormModal'

const SHOWN_DAYS = 14

// месецът и имотът се помнят, докато разделът е отворен — връщането в календара не ги нулира
const VIEW_KEY = 'stayflow.calendarView'
const readView = () => {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY))
    return Number.isInteger(v?.year) && Number.isInteger(v?.month) ? v : null
  } catch {
    return null
  }
}

export default function Calendar() {
  const now = new Date()
  const [saved] = useState(readView)
  const [year, setYear] = useState(saved?.year ?? now.getFullYear())
  const [month, setMonth] = useState(saved?.month ?? now.getMonth())
  const [propertyId, setPropertyId] = useState(saved?.propertyId ?? 'all')
  const [dayOpen, setDayOpen] = useState(null) // ден, за който е отворен списъкът с резервации
  const [view, setView] = useState(saved?.view === 'rows' ? 'rows' : 'month') // „Месец“ или „По имоти“ (шахматна таблица)
  const [start, setStart] = useState(() => toISODate(addDays(fromISODate(todayISO()), -1)))

  useEffect(() => {
    try {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify({ year, month, propertyId, view }))
    } catch {
      /* без памет календарът просто тръгва от текущия месец */
    }
  }, [year, month, propertyId, view])

  const [properties, setProperties] = useState([])
  const [hotelNames, setHotelNames] = useState({})
  const [bookings, setBookings] = useState([])
  const [pricingRules, setPricingRules] = useState([])
  const [seasons, setSeasons] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [modalDefaults, setModalDefaults] = useState({})
  const [editing, setEditing] = useState(null)

  const days = useMemo(() => monthGrid(year, month), [year, month])
  const columns = useMemo(() => timelineDays(start, SHOWN_DAYS), [start])
  const rangeStart = view === 'rows' ? columns[0] : days[0].iso
  const rangeEnd = view === 'rows' ? columns[columns.length - 1] : days[days.length - 1].iso

  useEffect(() => {
    // хотел със стаи няма собствени резервации — те са по стаите
    // „*“: колоната parent_id (стаите на хотел) я има само след миграция 019
    Promise.all([supabase.from('properties').select('*').order('name'), loadHotelParentIds()]).then(([{ data }, parents]) => {
      setProperties((data ?? []).filter((p) => !parents.has(p.id)))
      setHotelNames(Object.fromEntries((data ?? []).filter((p) => parents.has(p.id)).map((p) => [p.id, p.name])))
    })
  }, [])

  const loadSeq = useRef(0) // при бързо прелистване важи само последната заявка
  const loadBookings = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError(null)

    let query = supabase
      .from('bookings')
      .select('id, property_id, guest_name, check_in, check_out, source, status, num_guests, total_price, commission, tourist_tax, guest_phone, guest_email, notes')
      .neq('status', 'cancelled')
      // Всичко, което се застъпва с показания диапазон (и напусналите в първия показан ден).
      .lte('check_in', rangeEnd)
      .gte('check_out', rangeStart)

    if (propertyId !== 'all') query = query.eq('property_id', propertyId)

    const { data, error } = await query
    if (seq !== loadSeq.current) return
    if (error) setError('Неуспешно зареждане на резервациите: ' + error.message)
    setBookings(data ?? [])

    // Цените се показват само при избран конкретен имот (те са per имот).
    if (propertyId !== 'all') {
      const { data: rules } = await supabase
        .from('pricing_rules')
        .select('start_date, end_date, price_per_night, created_at')
        .eq('property_id', propertyId)
        .lte('start_date', rangeEnd)
        .gte('end_date', rangeStart)
      const seasonRows = await loadSeasonRows([propertyId])
      if (seq !== loadSeq.current) return
      setPricingRules(rules ?? [])
      setSeasons(seasonRows)
    } else {
      setPricingRules([])
      setSeasons([])
    }

    setLoading(false)
  }, [rangeStart, rangeEnd, propertyId])

  useEffect(() => {
    loadBookings()
  }, [loadBookings])

  // стаята на хотел се изписва с името на хотела отпред — „Стая 101“ има във всеки хотел
  const labelled = properties.map((p) => (hotelNames[p.parent_id] ? { ...p, name: `${hotelNames[p.parent_id]} · ${p.name}` } : p))
  const propertyName = (id) => labelled.find((p) => p.id === id)?.name ?? ''

  const goPrev = () => {
    if (month === 0) {
      setYear((y) => y - 1)
      setMonth(11)
    } else setMonth((m) => m - 1)
  }

  const goNext = () => {
    if (month === 11) {
      setYear((y) => y + 1)
      setMonth(0)
    } else setMonth((m) => m + 1)
  }

  const goToday = () => {
    const d = new Date()
    setYear(d.getFullYear())
    setMonth(d.getMonth())
  }

  // при „Всички имоти“ предлагаме свободен за този ден; ако денят не е на екрана или няма свободен — избира собственикът
  const freeOn = (iso) => {
    if (iso < rangeStart || iso > rangeEnd) return ''
    const next = toISODate(addDays(fromISODate(iso), 1))
    return properties.find((p) => !bookings.some((b) => b.property_id === p.id && periodsOverlap(iso, next, b.check_in, b.check_out)))?.id ?? ''
  }

  const openNewBooking = (dayISO) => {
    setEditing(null)
    setModalDefaults({
      check_in: dayISO,
      property_id: propertyId !== 'all' ? propertyId : properties.length === 1 ? properties[0].id : freeOn(dayISO),
    })
    setModalOpen(true)
  }

  const openEditBooking = (booking) => {
    setEditing(booking)
    setModalDefaults({})
    setModalOpen(true)
  }

  const today = todayISO()
  const dayList = dayOpen ? bookings.filter((b) => bookingCoversDay(b, dayOpen)) : []
  const leaving = dayOpen ? bookings.filter((b) => b.check_out === dayOpen) : []
  const dayRow = (b) => (
    <li key={b.id}>
      <button
        type="button"
        className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-accent-soft/50"
        onClick={() => {
          setDayOpen(null)
          openEditBooking(b)
        }}
      >
        <span className={`h-8 w-1.5 shrink-0 rounded-full ${(SOURCE_STYLES[b.source] ?? SOURCE_STYLES.manual).bar}`} aria-hidden="true" />
        <span className="min-w-0" translate="no">
          <span className="block font-medium text-ink">{b.guest_name}</span>
          <span className="block text-sm text-ink-muted">
            {propertyName(b.property_id)} · {formatDateBG(b.check_in)} – {formatDateBG(b.check_out)}
          </span>
        </span>
      </button>
    </li>
  )

  // редовете на таблицата: самостоятелните имоти и по една група за всеки хотел
  const shownProperties = propertyId === 'all' ? properties : properties.filter((p) => p.id === propertyId)
  const alone = shownProperties.filter((p) => !hotelNames[p.parent_id])
  const rowGroups = [
    ...(alone.length ? [{ key: 'alone', type: 'Самостоятелни имоти', translate: true, rooms: alone }] : []),
    ...Object.entries(hotelNames)
      .map(([hid, name]) => ({ key: hid, type: name, rooms: shownProperties.filter((p) => p.parent_id === hid) }))
      .filter((g) => g.rooms.length),
  ]
  const freeRow = view === 'rows' ? freePerDay(shownProperties, bookings, columns) : []
  const shift = (n) => setStart((s) => toISODate(addDays(fromISODate(s), n)))
  const rowsRange = `${formatDateBG(columns[0])} – ${formatDateBG(columns[columns.length - 1])}`
  const openNewFor = (id, iso) => {
    setEditing(null)
    setModalDefaults({ check_in: iso, property_id: id })
    setModalOpen(true)
  }

  return (
    <div>
      <PageHeader
        icon={CalendarDays}
        title="Календар"
        description="Заетост по дни. Свободен ден отваря нова резервация, а зает — списъка за деня."
        action={
          <Button onClick={() => openNewBooking(today)} disabled={properties.length === 0}>
            <Plus className="h-4 w-4" />
            Нова резервация
          </Button>
        }
      />

      {properties.length === 0 && !loading ? (
        <div className="mt-8">
          <EmptyState
            icon={Building2}
            title="Първо добавете имот"
            description="Календарът показва заетостта на вашите имоти. Добавете поне един, за да започнете."
            action={
              <Link to="/properties/new">
                <Button>
                  <Plus className="h-4 w-4" />
                  Добави имот
                </Button>
              </Link>
            }
          />
        </div>
      ) : (
        <div className="mt-8 space-y-4">
          {error && <Alert>{error}</Alert>}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label="Изглед на календара"
              value={view}
              onChange={setView}
              options={[
                { value: 'month', label: 'Месец' },
                { value: 'rows', label: 'По имоти' },
              ]}
            />

            {view === 'rows' && (
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => shift(-7)} className="icon-btn border border-line-strong bg-card text-ink-soft" aria-label="Назад с една седмица">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-center text-base font-bold">{rowsRange}</span>
                <button onClick={() => shift(7)} className="icon-btn border border-line-strong bg-card text-ink-soft" aria-label="Напред с една седмица">
                  <ChevronRight className="h-4 w-4" />
                </button>
                <Button variant="secondary" onClick={() => setStart(toISODate(addDays(fromISODate(today), -1)))} className="ml-1">
                  Днес
                </Button>
              </div>
            )}

            <div className={`flex items-center gap-2 ${view === 'rows' ? 'hidden' : ''}`}>
              <button
                onClick={goPrev}
                className="icon-btn border border-line-strong bg-card text-ink-soft"
                aria-label="Предишен месец"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-32 text-center sm:min-w-44 text-base font-bold">
                {MONTHS_BG[month]} {year}
              </span>
              <button
                onClick={goNext}
                className="icon-btn border border-line-strong bg-card text-ink-soft"
                aria-label="Следващ месец"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <Button variant="secondary" onClick={goToday} className="ml-1">
                Днес
              </Button>
            </div>

            <Select
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
              aria-label="Имот"
              className="w-auto min-w-52"
            >
              <option value="all">Всички имоти</option>
              {labelled.map((p) => (
                <option key={p.id} value={p.id} translate="no">
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          {view === 'rows' && !loading && (
            <Timeline
              label="Календар по имоти"
              rowTitle="Имот"
              freeTitle="Свободни"
              groups={rowGroups}
              days={columns}
              today={today}
              bookings={bookings.filter((b) => b.check_out > rangeStart)}
              free={freeRow}
              onNew={openNewFor}
              onEdit={openEditBooking}
            />
          )}

          <Card className={`overflow-hidden ${view === 'rows' && !loading ? 'hidden' : ''}`}>
            {loading ? (
              <Spinner />
            ) : (
              <>
                <div className="grid grid-cols-7 border-b border-line bg-sunken/60">
                  {WEEKDAYS_BG.map((d) => (
                    <div
                      key={d}
                      className="px-2 py-2.5 text-center text-xs font-semibold uppercase tracking-wide text-ink-soft"
                    >
                      {d}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7">
                  {days.map(({ iso, date, inMonth }) => {
                    const dayBookings = bookings.filter((b) => bookingCoversDay(b, iso))
                    const outCount = bookings.filter((b) => b.check_out === iso).length
                    const isToday = iso === today
                    // правило за конкретни дати бие сезона (както при цената за госта)
                    const rule = (pricingRules.length ? priceForDay(pricingRules, iso) : null) ?? (seasons.length ? seasonForDay(seasons, iso) : null)

                    return (
                      <div
                        key={iso}
                        className={`min-h-24 cursor-pointer border-b border-r border-line p-1.5 transition-colors last:border-r-0 hover:bg-accent-soft/50 ${
                          inMonth ? 'bg-card' : 'bg-sunken/50'
                        }`}
                        onClick={() => (dayBookings.length === 0 ? openNewBooking(iso) : setDayOpen(iso))}
                      >
                        <div className="flex items-center justify-between">
                          {rule && inMonth ? (
                            <span className="rounded bg-accent-soft px-1 text-[10px] font-semibold text-accent-ink">
                              {Number(rule.price_per_night).toFixed(0)} €
                            </span>
                          ) : (
                            <span />
                          )}
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium ${
                              isToday
                                ? 'bg-accent font-bold text-white'
                                : inMonth
                                  ? 'text-ink-soft'
                                  : 'text-ink-muted'
                            }`}
                          >
                            {date.getDate()}
                          </span>
                        </div>

                        <div className="mt-1 space-y-1">
                          {outCount > 0 && inMonth && (
                            <button
                              type="button"
                              aria-label={`Напускат: ${outCount}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                setDayOpen(iso)
                              }}
                              className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-semibold text-ink-soft hover:bg-sunken"
                            >
                              <span className="hidden sm:inline">{`Напускат: ${outCount}`}</span>
                              <span className="sm:hidden" aria-hidden="true">↗ {outCount}</span>
                            </button>
                          )}
                          {dayBookings.slice(0, 3).map((b) => {
                            const style = SOURCE_STYLES[b.source] ?? SOURCE_STYLES.manual
                            const isStart = b.check_in === iso
                            return (
                              <button
                                key={b.id}
                                translate="no"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openEditBooking(b)
                                }}
                                className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium ${
                                  b.status === 'pending' ? `bg-card text-ink ring-2 ring-inset ${style.ring}` : `text-white ${style.bar}`
                                }`}
                                title={`${b.guest_name} — ${propertyName(b.property_id)}`}
                              >
                                {isStart || date.getDay() === 1
                                  ? propertyId === 'all'
                                    ? `${b.guest_name} · ${propertyName(b.property_id)}`
                                    : b.guest_name
                                  : ' '}
                              </button>
                            )
                          })}
                          {dayBookings.length > 3 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setDayOpen(iso)
                              }}
                              className="block w-full rounded px-1.5 py-0.5 text-left text-[11px] font-semibold text-accent-ink underline"
                            >
                              +{dayBookings.length - 3} още
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </Card>

          <div className="flex flex-wrap items-center gap-4 px-1 text-xs text-ink-soft">
            <span className="font-medium">Източник:</span>
            {BOOKING_SOURCES.map((s) => (
              <span key={s.value} className="flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-sm ${SOURCE_STYLES[s.value].bar}`} />
                {s.label}
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-card ring-2 ring-inset ring-ink-muted" />
              Чакаща (само контур)
            </span>
          </div>
        </div>
      )}

      <Modal open={Boolean(dayOpen)} onClose={() => setDayOpen(null)} title="Резервации за деня" description={dayOpen ? formatDateBG(dayOpen) : ''}>
        {dayList.length > 0 && <ul className="divide-y divide-line rounded-lg border border-line">{dayList.map(dayRow)}</ul>}
        {leaving.length > 0 && (
          <section aria-label="Напускат" className="mt-4" data-testid="day-leaving">
            <h3 className="mb-2 text-sm font-semibold text-ink">Напускат</h3>
            <ul className="divide-y divide-line rounded-lg border border-line">{leaving.map(dayRow)}</ul>
          </section>
        )}
        <Button
          variant="secondary"
          className="mt-4"
          onClick={() => {
            const iso = dayOpen
            setDayOpen(null)
            openNewBooking(iso)
          }}
        >
          <Plus className="h-4 w-4" />
          Нова резервация
        </Button>
      </Modal>

      <BookingFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={loadBookings}
        properties={labelled}
        initial={editing}
        defaults={modalDefaults}
      />
    </div>
  )
}
