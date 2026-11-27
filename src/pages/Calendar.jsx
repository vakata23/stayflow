import { useEffect, useMemo, useState, useCallback } from 'react'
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
} from '../lib/dates'
import { SOURCE_STYLES, BOOKING_SOURCES } from '../lib/bookings'
import { priceForDay } from '../lib/pricing'
import { loadSeasonRows } from '../lib/seasons'
import { loadHotelParentIds } from '../lib/hotel'
import { seasonForDay } from '../lib/seasonLogic'
import { PageHeader, Card, Select, Button, Alert, Spinner, EmptyState, Modal } from '../components/ui'
import BookingFormModal from './bookings/BookingFormModal'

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

  useEffect(() => {
    try {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify({ year, month, propertyId }))
    } catch {
      /* без памет календарът просто тръгва от текущия месец */
    }
  }, [year, month, propertyId])

  const [properties, setProperties] = useState([])
  const [bookings, setBookings] = useState([])
  const [pricingRules, setPricingRules] = useState([])
  const [seasons, setSeasons] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [modalDefaults, setModalDefaults] = useState({})
  const [editing, setEditing] = useState(null)

  const days = useMemo(() => monthGrid(year, month), [year, month])
  const rangeStart = days[0].iso
  const rangeEnd = days[days.length - 1].iso

  useEffect(() => {
    // хотел със стаи няма собствени резервации — те са по стаите
    Promise.all([supabase.from('properties').select('id, name, max_guests').order('name'), loadHotelParentIds()]).then(([{ data }, parents]) =>
      setProperties((data ?? []).filter((p) => !parents.has(p.id)))
    )
  }, [])

  const loadBookings = useCallback(async () => {
    setLoading(true)
    setError(null)

    let query = supabase
      .from('bookings')
      .select('id, property_id, guest_name, check_in, check_out, source, status, num_guests, total_price, commission, tourist_tax, guest_phone, guest_email, notes')
      .neq('status', 'cancelled')
      // Всичко, което се застъпва с показания диапазон.
      .lte('check_in', rangeEnd)
      .gt('check_out', rangeStart)

    if (propertyId !== 'all') query = query.eq('property_id', propertyId)

    const { data, error } = await query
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
      setPricingRules(rules ?? [])
      setSeasons(await loadSeasonRows([propertyId]))
    } else {
      setPricingRules([])
      setSeasons([])
    }

    setLoading(false)
  }, [rangeStart, rangeEnd, propertyId])

  useEffect(() => {
    loadBookings()
  }, [loadBookings])

  const propertyName = (id) => properties.find((p) => p.id === id)?.name ?? ''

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

  const openNewBooking = (dayISO) => {
    setEditing(null)
    setModalDefaults({
      check_in: dayISO,
      ...(propertyId !== 'all' ? { property_id: propertyId } : {}),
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
            <div className="flex items-center gap-2">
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
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          <Card className="overflow-hidden">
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
                          {dayBookings.slice(0, 3).map((b) => {
                            const style = SOURCE_STYLES[b.source] ?? SOURCE_STYLES.manual
                            const isStart = b.check_in === iso
                            return (
                              <button
                                key={b.id}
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
        <ul className="divide-y divide-line rounded-lg border border-line">
          {dayList.map((b) => (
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
          ))}
        </ul>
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
        properties={properties}
        initial={editing}
        defaults={modalDefaults}
      />
    </div>
  )
}
