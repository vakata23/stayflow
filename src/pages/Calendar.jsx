import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Building2, Search, Ban, Tag, CalendarPlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  MONTHS_BG,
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
import MonthGrid from '../components/MonthGrid'
import PayLegend from '../components/PayLegend'
import FreeDatesModal from '../components/FreeDatesModal'
import CalendarConnect from '../components/CalendarConnect'
import PriceRangeModal from '../components/PriceRangeModal'
import { loadBalances } from '../lib/balances'
import { paymentState } from '../lib/paymentState'
import { fetchPropertySettings } from '../lib/propertySettings'
import { hasBlocks, isBlock } from '../lib/blocks'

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
  const [searchParams, setSearchParams] = useSearchParams()
  const [saved] = useState(readView)
  const [year, setYear] = useState(saved?.year ?? now.getFullYear())
  const [month, setMonth] = useState(saved?.month ?? now.getMonth())
  const [propertyId, setPropertyId] = useState(saved?.propertyId ?? 'all')
  const [dayOpen, setDayOpen] = useState(null) // ден, за който е отворен списъкът с резервации
  const [view, setView] = useState(saved?.view === 'rows' ? 'rows' : 'month') // „Месец“ или „По имоти“ (шахматна таблица)
  const [start, setStart] = useState(() => (/^\d{4}-\d{2}-\d{2}$/.test(saved?.start ?? '') ? saved.start : toISODate(addDays(fromISODate(todayISO()), -1))))
  const [balances, setBalances] = useState({})
  const [basePrice, setBasePrice] = useState(0)
  const [blocksOn, setBlocksOn] = useState(false)
  const [freeOpen, setFreeOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const [priceMode, setPriceMode] = useState(false) // избиране на дни за нова цена
  const [picked, setPicked] = useState(null) // първият избран ден
  const [range, setRange] = useState(null) // { from, to } → прозорецът за цената

  useEffect(() => {
    hasBlocks().then(setBlocksOn)
  }, [])

  useEffect(() => {
    try {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify({ year, month, propertyId, view, start }))
    } catch {
      /* без памет календарът просто тръгва от текущия месец */
    }
  }, [year, month, propertyId, view, start])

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
      .select('*')
      .neq('status', 'cancelled')
      // Всичко, което се застъпва с показания диапазон (и напусналите в първия показан ден).
      .lte('check_in', rangeEnd)
      .gte('check_out', rangeStart)

    if (propertyId !== 'all') query = query.eq('property_id', propertyId)

    const { data, error } = await query
    if (seq !== loadSeq.current) return
    if (error) setError('Неуспешно зареждане на резервациите: ' + error.message)
    setBookings(data ?? [])
    loadBalances(data).then((rows) => seq === loadSeq.current && setBalances(rows))

    // Цените се показват само при избран конкретен имот (те са per имот).
    if (propertyId !== 'all') {
      const { data: rules } = await supabase
        .from('pricing_rules')
        .select('id, start_date, end_date, price_per_night, min_nights, created_at')
        .eq('property_id', propertyId)
        .lte('start_date', rangeEnd)
        .gte('end_date', rangeStart)
      const [seasonRows, settings] = await Promise.all([loadSeasonRows([propertyId]), fetchPropertySettings(propertyId)])
      if (seq !== loadSeq.current) return
      setPricingRules(rules ?? [])
      setSeasons(seasonRows)
      setBasePrice(Number(settings.base_price) || 0)
    } else {
      setPricingRules([])
      setSeasons([])
      setBasePrice(0)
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

  const openNewBooking = (dayISO, extra = {}) => {
    setEditing(null)
    setModalDefaults({
      ...extra,
      check_in: dayISO,
      property_id: propertyId !== 'all' ? propertyId : properties.length === 1 ? properties[0].id : freeOn(dayISO),
    })
    setModalOpen(true)
  }

  // плаващият „+“ (/calendar?new=1): изчаква резервациите, за да предложи свободен имот
  useEffect(() => {
    if (searchParams.get('new') !== '1' || properties.length === 0 || loading) return
    openNewBooking(todayISO())
    setSearchParams(
      (p) => {
        p.delete('new')
        return p
      },
      { replace: true }
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [properties, searchParams, loading])

  const stopPricing = () => {
    setPriceMode(false)
    setPicked(null)
    setRange(null)
  }

  // клик на ден: при избиране на цени — начало и край на периода; иначе нова резервация или списъкът за деня
  const onDay = (iso, covering) => {
    if (priceMode) {
      if (!picked) return setPicked(iso)
      setRange(iso < picked ? { from: iso, to: picked } : { from: picked, to: iso })
      return setPicked(null)
    }
    if (covering.length === 0) openNewBooking(iso)
    else setDayOpen(iso)
  }

  // цената на нощувката в клетката (само при избран имот): правило за дати → сезон → основна цена
  const priceFor = (iso) => {
    if (propertyId === 'all') return null
    // правило за конкретни дати бие сезона (както при цената за госта)
    const rule = (pricingRules.length ? priceForDay(pricingRules, iso) : null) ?? (seasons.length ? seasonForDay(seasons, iso) : null)
    if (rule) return { price: rule.price_per_night, min: Number(rule.min_nights) || 1 }
    return basePrice > 0 ? { price: basePrice, min: 1, base: true } : null
  }
  const payFor = (b) => paymentState(b, balances[b.id])

  const openEditBooking = (booking) => {
    setEditing(booking)
    setModalDefaults({})
    setModalOpen(true)
  }

  const today = todayISO()
  const dayList = dayOpen ? bookings.filter((b) => bookingCoversDay(b, dayOpen)) : []
  const leaving = dayOpen ? bookings.filter((b) => b.check_out === dayOpen && !isBlock(b)) : []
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
        <span className="min-w-0">
          {isBlock(b) ? <span className="block font-medium text-ink">Блокирани дати</span> : <span className="block font-medium text-ink" translate="no">{b.guest_name}</span>}
          <span className="block text-sm text-ink-muted" translate="no">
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
          <div className="flex w-full flex-wrap gap-2 max-sm:*:grow sm:w-auto">
            <Button variant="secondary" className="max-sm:px-2" onClick={() => setFreeOpen(true)} disabled={properties.length === 0}>
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              Свободни дати
            </Button>
            <Button variant="secondary" className="max-sm:px-2" onClick={() => setConnectOpen(true)}>
              <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Google и iPhone
            </Button>
            {blocksOn && (
              <Button variant="secondary" className="max-sm:px-2" onClick={() => openNewBooking(today, { is_block: true })} disabled={properties.length === 0}>
                <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
                Блокирай дати
              </Button>
            )}
            {/* на телефон същото прави плаващият бутон „+“ */}
            <Button className="max-lg:hidden" onClick={() => openNewBooking(today)} disabled={properties.length === 0}>
              <Plus className="h-4 w-4" />
              Нова резервация
            </Button>
          </div>
        }
      />

      {properties.length === 0 && !loading && !error ? (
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
              {propertyId !== 'all' && !priceMode && (
                <Button variant="secondary" onClick={() => setPriceMode(true)}>
                  <Tag className="h-4 w-4" />
                  Промени цени
                </Button>
              )}
            </div>

            <Select
              value={propertyId}
              onChange={(e) => {
                stopPricing()
                setPropertyId(e.target.value)
              }}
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
              payState={payFor}
              onNew={openNewFor}
              onEdit={openEditBooking}
            />
          )}

          {view === 'month' && priceMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-ink" role="status">
              <span>{picked ? 'Сега изберете последния ден. Същият ден още веднъж — само за него.' : 'Изберете първия ден от периода.'}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={stopPricing}>
                Отказ
              </button>
            </div>
          )}

          <Card className={`overflow-hidden ${view === 'rows' && !loading ? 'hidden' : ''}`}>
            {loading ? (
              <Spinner />
            ) : (
              <MonthGrid
                days={days}
                bookings={bookings}
                today={today}
                shownLanes={propertyId === 'all' ? 5 : 3}
                propertyName={propertyName}
                showProperty={propertyId === 'all'}
                priceFor={priceFor}
                payState={payFor}
                selection={priceMode && picked ? { from: picked, to: picked } : range}
                selecting={priceMode}
                onDay={onDay}
                onList={priceMode ? (iso) => onDay(iso, []) : setDayOpen}
                onOpen={openEditBooking}
              />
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
            {blocksOn && (
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-ink-muted bg-sunken" />
                Блокирани дати
              </span>
            )}
            <PayLegend />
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

      <Modal open={connectOpen} onClose={() => setConnectOpen(false)} title="Свържи с моя календар">
        <CalendarConnect />
      </Modal>

      <FreeDatesModal
        open={freeOpen}
        onClose={() => setFreeOpen(false)}
        properties={properties}
        hotelNames={hotelNames}
        onBook={(id, from, to, guests) => {
          setFreeOpen(false)
          setEditing(null)
          setModalDefaults({ property_id: id, check_in: from, check_out: to, num_guests: guests })
          setModalOpen(true)
        }}
      />

      <PriceRangeModal
        range={range}
        property={labelled.find((x) => x.id === propertyId)}
        rules={pricingRules}
        onClose={stopPricing}
        onSaved={() => {
          stopPricing()
          loadBookings()
        }}
      />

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
