import { supabase } from './supabase'
import { incompleteBookingsFilter } from './bookings'
import { addDays, toISODate } from './dates'
import { pickUnpaid, sumOutstanding, calendarProblems, UNPAID_LOOKBACK_DAYS } from './attentionLogic'
import { fetchDeclarationFacts } from './registry'
import { fetchSafetyFacts } from './safety'
import { guestsOnly, hasBlocks } from './blocks'
import { MOVED_MARK } from './syncMarks'

/** Колко неща чакат собственика — четири леки заявки (само броене), нищо не се пише. */
export async function fetchAttentionFacts(today) {
  const lookbackFrom = toISODate(addDays(new Date(`${today}T12:00:00`), -UNPAID_LOOKBACK_DAYS))
  const tomorrow = toISODate(addDays(new Date(`${today}T12:00:00`), 1))
  const [requests, incomplete, balances, cleaning, declarations, safety, arrivals, calendars, moved] = await Promise.all([
    supabase.from('booking_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    incompleteBookingsFilter(supabase.from('bookings').select('id', { count: 'exact', head: true })),
    supabase
      .from('booking_balances')
      .select('booking_id, status, source, check_in, outstanding')
      .gt('outstanding', 0)
      .lte('check_in', today)
      .gte('check_in', lookbackFrom),
    supabase.from('cleaning_tasks').select('id', { count: 'exact', head: true }).neq('status', 'done').lt('due_date', today),
    // Гърция: без включени имоти в Гърция (или преди миграция 017) връща нули, нищо не се показва
    fetchDeclarationFacts(today).catch(() => ({})),
    // документи за безопасност (миграция 018) — празно, ако няма имот в Гърция или няма миграция
    fetchSafetyFacts(today).catch(() => ({})),
    // гости, които пристигат утре — за съобщението „Преди пристигане“
    supabase.from('bookings').select('*').eq('check_in', tomorrow).neq('status', 'cancelled').limit(40),
    // календари за внос (миграция 022) — без таблицата няма какво да се покаже
    supabase.from('property_calendars').select('property_id, last_ok, last_result'),
    // резервации, чиито дати синхронизацията е сменила и собственикът още не ги е прегледал
    supabase.from('bookings').select('id').ilike('notes', `%${MOVED_MARK}%`).gte('check_out', today).neq('status', 'cancelled').limit(20),
  ])

  const unpaid = pickUnpaid(balances.data, today, lookbackFrom)
  return {
    pendingRequests: requests.count ?? 0,
    incompleteBookings: incomplete.count ?? 0,
    unpaidCount: unpaid.length,
    unpaidTotal: sumOutstanding(unpaid),
    overdueCleaning: cleaning.count ?? 0,
    ...declarations,
    ...safety,
    ...calendarProblems(calendars.data),
    arrivalsTomorrow: guestsOnly(arrivals.data).length,
    arrivalsTomorrowId: guestsOnly(arrivals.data)[0]?.id ?? null,
    movedBookings: moved.data?.length ?? 0,
    movedBookingId: moved.data?.[0]?.id ?? null,
  }
}

/** Данните за „Първи стъпки“. Грешка в някоя заявка (напр. липсваща таблица) просто брои като „не е направено“. */
export async function fetchChecklistFacts() {
  const countBookings = supabase.from('bookings').select('id', { count: 'exact', head: true })
  const onlyStays = (await hasBlocks()) ? countBookings.eq('is_block', false) : countBookings
  const [props, photos, seasons, bookings, notify, calendars] = await Promise.all([
    supabase.from('properties').select('id, name, base_price, is_listed, ical_url').order('created_at'),
    supabase.from('property_photos').select('property_id'),
    supabase.from('price_seasons').select('property_id'),
    onlyStays,
    supabase.from('notification_targets').select('id', { count: 'exact', head: true }),
    supabase.from('property_calendars').select('property_id, url'),
  ])
  // миграция 022: календарите са в отделна таблица; без нея остава адресът в самия имот
  const properties = props.data ?? []
  const synced = new Map((calendars.data ?? []).map((c) => [c.property_id, c.url]))
  return {
    properties: calendars.error ? properties : properties.map((x) => ({ ...x, ical_url: synced.get(x.id) ?? null })),
    photoPropertyIds: (photos.data ?? []).map((r) => r.property_id),
    seasonPropertyIds: (seasons.data ?? []).map((r) => r.property_id),
    bookingCount: bookings.count ?? 0,
    notificationCount: notify.count ?? 0,
  }
}
