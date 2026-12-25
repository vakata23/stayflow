/**
 * Сървърна логика за iCal endpoint-а.
 * Ползва се от два места:
 *   - Vite dev middleware (локална разработка)
 *   - Netlify функция (production)
 * Затова тук няма нито браузър-, нито Netlify-специфичен код.
 */
import { buildIcs } from './ical.js'
import { fetchCalendar } from './safeCalendarFetch.js'

/**
 * Публичен iCal експорт: връща заетите периоди за имот по таен токен.
 * Извиква security definer функцията bookings_for_ical, която НЕ връща
 * лични данни на гостите.
 */
async function handleFeed({ token, supabaseUrl, supabaseKey }) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) {
    return { status: 400, contentType: 'text/plain; charset=utf-8', body: 'Невалиден токен.' }
  }

  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/bookings_for_ical`, {
    method: 'POST',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_token: token }),
  })

  if (!res.ok) {
    return {
      status: 502,
      contentType: 'text/plain; charset=utf-8',
      body: 'Календарът е временно недостъпен.',
    }
  }

  const rows = await res.json()

  // Непознат токен → празен, но валиден календар (не издаваме дали съществува).
  const calendarName = rows[0]?.property_name || 'StayFlow'

  const ics = buildIcs({
    calendarName: `${calendarName} — StayFlow`,
    events: rows.map((r) => ({
      uid: `${r.booking_id}@stayflow`,
      start: r.check_in,
      end: r.check_out,
      summary: 'Заето',
    })),
  })

  return {
    status: 200,
    contentType: 'text/calendar; charset=utf-8',
    body: ics,
    headers: { 'Cache-Control': 'public, max-age=300', 'X-Robots-Tag': 'noindex' },
  }
}

const text = (status, body) => ({ status, contentType: 'text/plain; charset=utf-8', body })

/** Влязъл ли е повикващият (Authorization: Bearer <access_token>). */
async function isSignedIn({ authToken, supabaseUrl, supabaseKey }) {
  if (!authToken || !supabaseUrl || !supabaseKey) return false
  const res = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: supabaseKey, Authorization: `Bearer ${authToken}` } })
  return res.ok && Boolean((await res.json().catch(() => null))?.id)
}

/**
 * Прокси за импорт (браузърът не може да чете чужд .ics директно). Само за влезли собственици; адресът се проверява
 * в safeCalendarFetch.js. Връща суровия текст, а парсването става в клиента.
 */
async function handleImport({ url, authToken, supabaseUrl, supabaseKey, lookup }) {
  if (!(await isSignedIn({ authToken, supabaseUrl, supabaseKey }))) return text(401, 'Влезте отново в профила си.')
  const r = await fetchCalendar(url, lookup ? { lookup } : {})
  if (r.ok) return text(200, r.text)
  if (r.reason === 'invalid') return text(400, 'Невалиден адрес.')
  if (r.reason === 'protocol') return text(400, 'Позволени са само http(s) адреси.')
  if (r.reason === 'blocked') return text(400, 'Този адрес не е позволен.')
  if (r.reason === 'status') return text(502, `Външният календар върна грешка ${r.status}.`)
  if (r.reason === 'too_large') return text(422, 'Календарът е твърде голям.')
  if (r.reason === 'not_calendar') return text(422, 'Адресът не връща валиден iCal календар.')
  return text(502, 'Календарът не може да бъде изтеглен.')
}

/** Единна входна точка: ?token= прави експорт, ?url= прави импорт. */
export async function handleIcalRequest({ token, url, authToken, supabaseUrl, supabaseKey, lookup }) {
  if (token) return handleFeed({ token, supabaseUrl, supabaseKey })
  if (url) return handleImport({ url, authToken, supabaseUrl, supabaseKey, lookup })
  return {
    status: 400,
    contentType: 'text/plain; charset=utf-8',
    body: 'Липсва параметър token или url.',
  }
}
