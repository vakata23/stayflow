/**
 * Личният календар на собственика: всички потвърдени резервации от всички имоти, за Google Calendar и iPhone.
 * За разлика от /api/ical (който отива към Airbnb/Booking) тук ИМА имена на гости, затова адресът е таен:
 * id на потребителя + ключ, който той сам създава и сменя (user_metadata.calendar_key). Без ключ няма календар.
 */
import { timingSafeEqual } from 'node:crypto'
import { buildIcs } from './ical.js'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const SOURCES = { airbnb: 'Airbnb', booking: 'Booking.com' }
const LEAVES = { bg: 'напуска', el: 'αναχώρηση', mk: 'заминува', en: 'checks out' }
const BACK_DAYS = 60
const PAGE = 1000

const nextDay = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

/** Всеки престой е лента през дните му, а денят на напускане е отделно събитие — и двете носят свои напомняния. */
export function ownerEvents(properties, bookings, lang = 'bg') {
  const names = new Map(properties.map((p) => [p.id, p.name]))
  return bookings.flatMap((b) => {
    const home = names.get(b.property_id)
    const guest = b.guest_name?.trim() || SOURCES[b.source] || ''
    const note = [SOURCES[b.source], b.num_guests ? `👤 ${b.num_guests}` : ''].filter(Boolean).join(', ')
    return [
      // 18:00 предния ден и 9:00 в деня на пристигане
      { uid: `${b.id}@stayflow`, start: b.check_in, end: b.check_out, summary: `${home}: ${guest}`, description: note, alarms: ['-PT6H', 'PT9H'] },
      { uid: `${b.id}-out@stayflow`, start: b.check_out, end: nextDay(b.check_out), summary: `${home}: ${LEAVES[lang] ?? LEAVES.bg} ${guest}`, description: note, alarms: ['PT8H'] },
    ]
  })
}

const text = (status, body) => ({ status, contentType: 'text/plain; charset=utf-8', body, headers: { 'Cache-Control': 'no-store' } })

export async function handleOwnerCalendar({ user, key, lang, supabaseUrl, serviceKey, now = Date.now() }) {
  if (!UUID.test(user ?? '') || !UUID.test(key ?? '')) return text(404, 'Няма такъв календар.')
  if (!supabaseUrl || !serviceKey) return text(503, 'Календарът е временно недостъпен.')

  const get = async (path) => {
    const res = await fetch(`${supabaseUrl}${path}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
  try {
    const account = await get(`/auth/v1/admin/users/${user}`)
    const saved = account?.user_metadata?.calendar_key
    // еднакъв отговор за грешен ключ и за непознат потребител
    if (!UUID.test(saved ?? '') || !timingSafeEqual(Buffer.from(saved), Buffer.from(key))) return text(404, 'Няма такъв календар.')

    const [profile] = await get(`/rest/v1/profiles?user_id=eq.${user}&select=id`)
    const properties = profile ? await get(`/rest/v1/properties?owner_id=eq.${profile.id}&select=id,name`) : []
    const since = new Date(now - BACK_DAYS * 86400000).toISOString().slice(0, 10)
    const bookings = []
    for (let from = 0; profile; from += PAGE) {
      const rows = await get(
        `/rest/v1/bookings?select=id,property_id,guest_name,num_guests,source,check_in,check_out,properties!inner(owner_id)` +
          `&properties.owner_id=eq.${profile.id}&status=eq.confirmed&is_block=eq.false&check_out=gte.${since}&order=check_in.asc,id.asc&limit=${PAGE}&offset=${from}`,
      )
      bookings.push(...rows)
      if (rows.length < PAGE) break
    }
    return {
      status: 200,
      contentType: 'text/calendar; charset=utf-8',
      body: buildIcs({ calendarName: 'StayFlow', refreshHours: 1, events: ownerEvents(properties, bookings, lang) }),
      headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
    }
  } catch {
    // 5xx, а не празен календар: така телефонът пази последното, което е видял
    return text(502, 'Календарът е временно недостъпен.')
  }
}
