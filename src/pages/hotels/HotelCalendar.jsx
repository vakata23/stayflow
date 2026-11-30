import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, BedDouble, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { hotelsAvailable, loadRooms } from '../../lib/hotel'
import { groupRooms, timelineDays, dayStats, freePerDay } from '../../lib/hotelLogic'
import Timeline, { dayLabel } from '../../components/Timeline'
import { appLocale } from '../../i18n/appLang'
import { monthName } from '../../lib/localeDates'
import { loadBalances } from '../../lib/balances'
import { paymentState } from '../../lib/paymentState'
import PayLegend from '../../components/PayLegend'
import { todayISO, addDays, fromISODate, toISODate } from '../../lib/dates'
import { SOURCE_STYLES, BOOKING_SOURCES } from '../../lib/bookings'
import { PageHeader, Button, Alert, Spinner, EmptyState } from '../../components/ui'
import BookingFormModal from '../bookings/BookingFormModal'

const SHOWN_DAYS = 14
const STEP = 7

/**
 * Календар на стаите („шахматна таблица“): стаите по редове, 14 дни по колони. Резервацията е лента през дните,
 * денят на напускане е свободен за нов гост. Клик на празна клетка — нова резервация за тази стая и ден.
 */
export default function HotelCalendar() {
  const { id } = useParams()
  const [hotel, setHotel] = useState(null)
  const [rooms, setRooms] = useState([])
  const [bookings, setBookings] = useState([])
  const [balances, setBalances] = useState({})
  const [start, setStart] = useState(() => toISODate(addDays(fromISODate(todayISO()), -1)))
  const [state, setState] = useState('loading') // loading | ready | missing
  const [error, setError] = useState(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [modalDefaults, setModalDefaults] = useState({})
  const [editing, setEditing] = useState(null)

  const days = useMemo(() => timelineDays(start, SHOWN_DAYS), [start])
  const rangeStart = days[0]
  const rangeEnd = days[days.length - 1]

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        if (!(await hotelsAvailable())) return setState('missing')
        const { data: h } = await supabase.from('properties').select('id, name, property_type').eq('id', id).maybeSingle()
        if (cancelled) return
        if (!h) return setState('missing')
        const list = await loadRooms(id)
        if (cancelled) return
        setHotel(h)
        setRooms(list)
        setState('ready')
      } catch {
        if (!cancelled) setState('missing')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id])

  const loadSeq = useRef(0)
  const loadBookings = useCallback(async () => {
    const seq = ++loadSeq.current
    if (!rooms.length) return setBookings([])
    setError(null)
    const { data, error: err } = await supabase
      .from('bookings')
      .select('*')
      .in('property_id', rooms.map((r) => r.id))
      .neq('status', 'cancelled')
      .lte('check_in', rangeEnd)
      .gte('check_out', rangeStart)
    if (seq !== loadSeq.current) return
    if (err) setError('Неуспешно зареждане на резервациите: ' + err.message)
    setBookings(data ?? [])
    const rows = await loadBalances(data)
    if (seq === loadSeq.current) setBalances(rows)
  }, [rooms, rangeStart, rangeEnd])

  useEffect(() => {
    loadBookings()
  }, [loadBookings])

  const groups = useMemo(() => groupRooms(rooms), [rooms])
  const free = useMemo(() => freePerDay(rooms, bookings, days), [rooms, bookings, days])
  const today = todayISO()

  if (state === 'loading') return <Spinner />
  if (state === 'missing') {
    return (
      <EmptyState
        icon={BedDouble}
        title="Няма календар на стаи"
        description="Този имот не е хотел или хотелските стаи още не са включени в акаунта."
        action={<Link to="/properties"><Button>Към имотите</Button></Link>}
      />
    )
  }

  const shift = (n) => setStart((s) => toISODate(addDays(fromISODate(s), n)))
  const openNew = (roomId, iso) => {
    setEditing(null)
    setModalDefaults({ property_id: roomId, check_in: iso })
    setModalOpen(true)
  }
  const openEdit = (b) => {
    setEditing(b)
    setModalDefaults({})
    setModalOpen(true)
  }

  const todayStats = dayStats(rooms, bookings, today)
  const first = dayLabel(rangeStart)
  const last = dayLabel(rangeEnd)
  // именителен падеж на всеки език („Μάρτιος“, не „Μαρτίου“)
  const monthTitle = (m) => monthName(appLocale(), m)
  const range = first.month === last.month ? `${monthTitle(first.month)} ${fromISODate(rangeStart).getFullYear()}` : `${monthTitle(first.month)} – ${monthTitle(last.month)} ${fromISODate(rangeEnd).getFullYear()}`

  return (
    <div>
      <Link to={`/properties/${hotel.id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="h-4 w-4" />
        <span translate="no">{hotel.name}</span>
      </Link>
      <PageHeader
        icon={BedDouble}
        title="Календар на стаите"
        description="Всяка стая на свой ред. Кликнете на празна клетка, за да добавите резервация."
        action={
          <Button onClick={() => openNew(rooms[0]?.id, today)} disabled={rooms.length === 0}>
            <Plus className="h-4 w-4" />
            Нова резервация
          </Button>
        }
      />

      <div className="mt-8 space-y-4">
        {error && <Alert>{error}</Alert>}

        {rooms.length === 0 ? (
          <EmptyState icon={BedDouble} title="Още няма стаи" description="Добавете стаи в страницата на хотела и тук ще видите заетостта им." action={<Link to={`/properties/${hotel.id}`}><Button>Към хотела</Button></Link>} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button onClick={() => shift(-STEP)} className="icon-btn border border-line-strong bg-card text-ink-soft" aria-label="Назад с една седмица">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-40 text-center text-base font-bold capitalize">{range}</span>
                <button onClick={() => shift(STEP)} className="icon-btn border border-line-strong bg-card text-ink-soft" aria-label="Напред с една седмица">
                  <ChevronRight className="h-4 w-4" />
                </button>
                <Button variant="secondary" onClick={() => setStart(toISODate(addDays(fromISODate(today), -1)))} className="ml-1">
                  Днес
                </Button>
              </div>
              <p className="text-sm text-ink-soft" data-testid="hotel-cal-today">
                {`Днес: ${todayStats.occupied} от ${todayStats.total} заети`}
              </p>
            </div>

            <Timeline
              label="Календар на стаите"
              rowTitle="Стая"
              freeTitle="Свободни стаи"
              groups={groups.map((g) => ({ ...g, count: `· ${g.rooms.length} ${g.rooms.length === 1 ? 'стая' : 'стаи'}` }))}
              days={days}
              today={today}
              bookings={bookings}
              free={free}
              payState={(b) => paymentState(b, balances[b.id])}
              onNew={openNew}
              onEdit={openEdit}
            />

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
              <PayLegend />
            </div>
          </>
        )}
      </div>

      <BookingFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={loadBookings}
        properties={rooms}
        initial={editing}
        defaults={modalDefaults}
      />
    </div>
  )
}
