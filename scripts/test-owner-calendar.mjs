// Личният календар на собственика (Google / iPhone): таен адрес, само негови данни, напомняния; обменът с Airbnb/Booking не се променя.
//   node scripts/test-owner-calendar.mjs
import { handleOwnerCalendar, ownerEvents } from '../src/lib/ownerCalendar.js'
import { buildIcs, parseIcs } from '../src/lib/ical.js'

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => (cond ? pass++ : (fail++, console.log('  ПРОВАЛ:', name, extra)))

const USER = '11111111-1111-4111-8111-111111111111'
const KEY = '22222222-2222-4222-8222-222222222222'
const props = [{ id: 'p1', name: 'Къща, море' }]
const booking = (over = {}) => ({ id: 'b1', property_id: 'p1', guest_name: 'Мария', num_guests: 3, source: 'airbnb', check_in: '2026-12-30', check_out: '2027-01-02', ...over })

const calls = []
let bookings = [booking()]
let status = 200
let saved = KEY
globalThis.fetch = async (u) => {
  const url = String(u)
  calls.push(url)
  const res = (s, body) => ({ ok: s < 400, status: s, json: async () => body })
  if (url.includes('/admin/users/')) return url.endsWith(USER) ? res(200, { user_metadata: { calendar_key: saved } }) : res(404, {})
  if (url.includes('/profiles?')) return res(200, [{ id: 'prof' }])
  if (url.includes('/properties?')) return res(200, props)
  if (url.includes('/bookings?')) {
    const from = Number(url.match(/offset=(\d+)/)[1])
    return res(status, bookings.slice(from, from + 1000))
  }
}
const run = (over = {}) => handleOwnerCalendar({ user: USER, key: KEY, lang: 'bg', supabaseUrl: 'http://db', serviceKey: 's', now: Date.parse('2026-12-25T10:00:00Z'), ...over })

const good = await run()
const body = good.body.replace(/\r\n /g, '')
ok('верен адрес → календар', good.status === 200 && good.contentType.startsWith('text/calendar'))
ok('не се кешира и не се индексира', /no-store/.test(good.headers['Cache-Control']) && good.headers['X-Robots-Tag'] === 'noindex')
const events = parseIcs(good.body)
ok('престой и отделно напускане', events.length === 2 && events[0].start === '2026-12-30' && events[0].end === '2027-01-02' && events[1].start === '2027-01-02' && events[1].end === '2027-01-03', JSON.stringify(events))
ok('имот и гост в заглавието', events[0].summary === 'Къща, море: Мария' && events[1].summary === 'Къща, море: напуска Мария', events[0].summary)
ok('напомняния: 18:00 предния ден, 9:00 и 8:00', ['-PT6H', 'PT9H', 'PT8H'].every((t) => body.includes(`TRIGGER:${t}`)) && (body.match(/BEGIN:VALARM/g) ?? []).length === 3)
ok('само потвърдени, без блокирани дати, само на този собственик', calls.some((c) => c.includes('status=eq.confirmed') && c.includes('is_block=eq.false') && c.includes('properties.owner_id=eq.prof')))

calls.length = 0
const wrong = await run({ key: USER })
const unknown = await run({ user: KEY })
ok('грешен ключ и непознат потребител → еднакъв отказ, без четене на резервации', wrong.status === 404 && unknown.status === 404 && wrong.body === unknown.body && !calls.some((c) => c.includes('/rest/')))
ok('невалидни стойности не стигат до базата', (await run({ user: 'x&select=*' })).status === 404 && (await run({ key: null })).status === 404 && calls.length === 2)
saved = null
ok('спряна връзка → 404', (await run()).status === 404)
saved = KEY
status = 500
ok('грешка в базата → 502, а не празен календар', (await run()).status === 502)
status = 200
bookings = Array.from({ length: 1001 }, (_, i) => booking({ id: `b${i}` }))
ok('над 1000 резервации не се отрязват', parseIcs((await run()).body).length === 2002)

ok('външна резервация без име → платформата', ownerEvents(props, [booking({ guest_name: ' ' })])[0].summary === 'Къща, море: Airbnb')
ok('език на напускането', ownerEvents(props, [booking()], 'en')[1].summary.includes('checks out'))
const plain = buildIcs({ calendarName: 'x', events: [{ uid: '1', start: '2026-12-30', end: '2026-12-31', summary: 'Заето' }] })
ok('календарът за Airbnb/Booking остава без напомняния и описания', !/VALARM|DESCRIPTION|REFRESH/.test(plain))

console.log(`${pass} минали, ${fail} провалени`)
process.exit(fail ? 1 : 0)
