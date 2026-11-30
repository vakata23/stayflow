// Внос на календари и поправките от прегледа — логика без мрежа.   node scripts/test-ical-sync.mjs
import { planIcalSync, runIcalSync, syncSummary, splitSyncNote, joinSyncNote, SYNC_NOTE, CANCELLED_MARK } from '../src/lib/icalSync.js'
import { parseIcs } from '../src/lib/ical.js'
import { calendarProblems, buildAttentionItems } from '../src/lib/attentionLogic.js'
import { otherRooms } from '../src/lib/hotelLogic.js'
import { fetchCalendar, isPrivateAddress, MAX_BYTES } from '../src/lib/safeCalendarFetch.js'
import { syncAllCalendars } from '../src/lib/icalSyncServer.js'
import { handleIcalRequest } from '../src/lib/icalServer.js'
import { formatNotification, sendTelegram, escapeHtml } from '../src/lib/notificationAdapters.js'
import { isValidPhone, handleBookingRequest } from '../src/lib/bookingRequestServer.js'
import { pickRange } from '../src/pages/stay/calendarPick.js'

let pass = 0
let fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) pass++
  else {
    fail++
    console.log('FAIL ', name, extra)
  }
}
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `получи ${JSON.stringify(a)}, очаквано ${JSON.stringify(b)}`)

/* ---------- план ---------- */
const URL1 = 'https://www.airbnb.com/calendar/ical/1.ics'
const TODAY = '2027-06-01'
const ev = (uid, start, end) => ({ uid, start, end, summary: 'Reserved' })
const bk = (id, uid, a, b, over = {}) => ({ id, external_uid: uid, check_in: a, check_out: b, status: 'confirmed', notes: SYNC_NOTE + URL1, ...over })
const plan = (events, existing) => planIcalSync({ events, existing, url: URL1, today: TODAY })

let r = plan([ev('a', '2027-07-01', '2027-07-05')], [])
ok(r.add.length === 1 && !r.update.length && !r.cancel.length, 'нова резервация → добавяне')
r = plan([ev('a', '2027-07-01', '2027-07-05')], [bk(1, 'a', '2027-07-01', '2027-07-05')])
ok(!r.add.length && !r.update.length && !r.cancel.length && r.unchanged === 1, 'същата → без промяна')
r = plan([ev('a', '2027-07-02', '2027-07-08')], [bk(1, 'a', '2027-07-01', '2027-07-05')])
eq(r.update.map((u) => [u.kind, u.patch.check_in, u.patch.check_out, u.was]), [['dates', '2027-07-02', '2027-07-08', { from: '2027-07-01', to: '2027-07-05' }]], 'преместена/удължена → нови дати')
r = plan([ev('b', '2027-08-01', '2027-08-03')], [bk(1, 'a', '2027-07-01', '2027-07-05'), bk(2, 'b', '2027-08-01', '2027-08-03')])
ok(r.cancel.length === 1 && r.cancel[0].id === 1 && r.cancel[0].patch.status === 'cancelled' && r.cancel[0].patch.notes.includes(CANCELLED_MARK), 'изчезнала бъдеща → отменя се и се отбелязва')
r = plan([], [bk(1, 'a', '2027-07-01', '2027-07-05')])
ok(!r.cancel.length && r.emptyFeed, 'празен календар → нищо не се отменя')
r = plan([ev('z', '2027-09-01', '2027-09-02')], [bk(1, 'a', '2027-05-01', '2027-05-05'), bk(2, 'c', '2027-06-01', '2027-06-04')])
ok(!r.cancel.length, 'минали и вече настанени не се отменят')
r = plan([ev('z', '2027-09-01', '2027-09-02')], [bk(1, 'a', '2027-07-01', '2027-07-05', { notes: SYNC_NOTE + 'https://other/cal.ics' }), bk(2, 'b', '2027-07-10', '2027-07-12', { notes: 'ръчна бележка' })])
ok(!r.cancel.length, 'резервация от друг календар или без отметка за този не се отменя')
r = plan([ev('new', '2027-07-01', '2027-07-05')], [bk(1, 'old', '2027-07-01', '2027-07-05')])
ok(!r.add.length && !r.cancel.length && r.update[0].kind === 'uid' && r.update[0].patch.external_uid === 'new', 'сменен идентификатор при същите дати → не се отменя и не се дублира')
r = plan([ev('a', '2027-07-01', '2027-07-05')], [bk(1, 'a', '2027-07-01', '2027-07-05', { status: 'cancelled' })])
ok(!r.update.length && !r.add.length, 'отменена от собственика остава отменена')
r = plan([ev('a', '2027-07-01', '2027-07-05')], [bk(1, 'a', '2027-07-01', '2027-07-05', { status: 'cancelled', notes: `${SYNC_NOTE}${URL1} ${CANCELLED_MARK}` })])
ok(r.update[0]?.kind === 'restore' && r.update[0].patch.status === 'confirmed' && !r.update[0].patch.notes.includes(CANCELLED_MARK), 'отменена от синхронизацията и появила се пак → възстановява се')
r = plan([ev('a', '2027-05-02', '2027-05-06')], [bk(1, 'a', '2027-05-01', '2027-05-05')])
ok(!r.update.length, 'приключил престой не се пренаписва')

/* ---------- изпълнение ---------- */
const memory = (rows, clashOn = () => false) => {
  const log = []
  return {
    log,
    rows,
    db: {
      list: async () => ({ data: rows.map((x) => ({ ...x })), error: null }),
      update: async (id, patch) => {
        log.push(['update', id])
        const row = rows.find((x) => x.id === id)
        if (clashOn({ ...row, ...patch }) && patch.status !== 'cancelled') return { error: { code: '23P01' } }
        Object.assign(row, patch)
        return { error: null }
      },
      insert: async (row) => {
        log.push(['insert', row.external_uid])
        if (clashOn(row)) return { error: { code: '23P01' } }
        rows.push({ id: 100 + rows.length, ...row })
        return { error: null }
      },
    },
  }
}
let m = memory([bk(1, 'gone', '2027-07-01', '2027-07-05'), bk(2, 'move', '2027-07-10', '2027-07-12')])
let res = await runIcalSync(m.db, { propertyId: 'p', url: URL1, today: TODAY, events: [ev('move', '2027-07-11', '2027-07-14'), ev('fresh', '2027-07-01', '2027-07-05')] })
ok(res.cancelled === 0 && res.added === 0 && res.conflicts.length === 0 && res.updated === 1, 'същите дати с нов идентификатор не дават отмяна + добавяне', JSON.stringify(res))
m = memory([bk(1, 'gone', '2027-07-01', '2027-07-05')])
res = await runIcalSync(m.db, { propertyId: 'p', url: URL1, today: TODAY, events: [ev('fresh', '2027-07-02', '2027-07-06')] })
ok(res.cancelled === 1 && res.added === 1 && m.log[0][0] === 'update' && m.log[1][0] === 'insert', 'първо се отменя (освобождават се датите), после се добавя')
const added = m.rows.at(-1)
ok(added.property_id === 'p' && added.source === 'airbnb' && added.status === 'confirmed' && added.num_guests === 1 && added.notes === SYNC_NOTE + URL1, 'добавеният ред носи източник и отметка за календара')
m = memory([], (row) => row.check_in === '2027-07-01' || row.check_in === '2027-03-01')
res = await runIcalSync(m.db, { propertyId: 'p', url: URL1, today: TODAY, events: [ev('x', '2027-07-01', '2027-07-04'), ev('past', '2027-03-01', '2027-03-04')] })
eq(res.conflicts, [{ start: '2027-07-01', end: '2027-07-04' }], 'сблъсък се докладва само за предстоящи дати')
await runIcalSync({ list: async () => ({ data: null, error: { message: 'boom' } }) }, { propertyId: 'p', url: URL1, today: TODAY, events: [] }).then(
  () => ok(false, 'грешка при четене спира вноса'),
  () => ok(true, 'грешка при четене спира вноса'),
)

/* ---------- отменени, без край, време в UTC ---------- */
const raw = (body) => parseIcs(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n${body}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`)
eq(raw('UID:c\r\nSTATUS:CANCELLED\r\nDTSTART;VALUE=DATE:20270701\r\nDTEND;VALUE=DATE:20270703')[0]?.cancelled, true, 'отмененото събитие се познава')
eq(raw('UID:n\r\nDTSTART;VALUE=DATE:20270701')[0]?.end, '2027-07-02', 'цял ден без край → една нощувка')
eq(raw('UID:d\r\nDTSTART;VALUE=DATE:20270701\r\nDURATION:P1W2D')[0]?.end, '2027-07-10', 'край от DURATION')
eq(raw('UID:t\r\nDTSTART:20270701T140000'), [], 'час без край и без продължителност не става резервация')
eq(raw('UID:z\r\nDTSTART:20270630T220000Z\r\nDTEND:20270704T080000Z').map((e) => [e.start, e.end]), [['2027-07-01', '2027-07-04']], 'UTC времето е следващият ден у нас')
const cancelledPlan = planIcalSync({ events: [{ ...ev('x', '2027-07-01', '2027-07-04'), cancelled: true }], existing: [bk(1, 'x', '2027-07-01', '2027-07-04', { notes: SYNC_NOTE + URL1 })], url: URL1, today: TODAY })
ok(cancelledPlan.cancel.length === 1 && cancelledPlan.add.length === 0 && !cancelledPlan.emptyFeed, 'отменено в календара → отменя се тук, дори да е единственото')

/* ---------- преместена в друг имот; ехо от собствения износ ---------- */
let mm = memory([])
let rr = await runIcalSync({ ...mm.db, elsewhere: async () => ({ data: [{ external_uid: 'mv', notes: SYNC_NOTE + URL1 + '\nмоя бележка' }] }) }, { propertyId: 'p', url: URL1, today: TODAY, events: [ev('mv', '2027-07-01', '2027-07-04'), ev('new', '2027-08-01', '2027-08-04')] })
ok(rr.added === 1 && rr.unchanged === 1 && mm.rows.length === 1 && mm.rows[0].external_uid === 'new', 'преместената не се създава втори път', JSON.stringify(rr))
rr = await runIcalSync({ ...memory([]).db, elsewhere: async () => ({ data: [{ external_uid: 'mv', notes: SYNC_NOTE + URL1 + '?друг' }] }) }, { propertyId: 'p', url: URL1, today: TODAY, events: [ev('mv', '2027-07-01', '2027-07-04')] })
ok(rr.added === 1, 'същият идентификатор от друг календар не пречи')
const clash = () => memory([], () => true)
const block = { ...ev('e', '2027-07-01', '2027-07-04'), summary: 'Airbnb (Not available)' }
rr = await runIcalSync({ ...clash().db, ownSameDates: async () => true }, { propertyId: 'p', url: URL1, today: TODAY, events: [block] })
ok(rr.conflicts.length === 0, 'ехо от собствения износ не е застъпване')
rr = await runIcalSync({ ...clash().db, ownSameDates: async () => false }, { propertyId: 'p', url: URL1, today: TODAY, events: [block] })
ok(rr.conflicts.length === 1, 'различни дати → застъпване')
rr = await runIcalSync({ ...clash().db, ownSameDates: async () => true }, { propertyId: 'p', url: URL1, today: TODAY, events: [{ ...block, summary: 'Reserved' }] })
ok(rr.conflicts.length === 1, 'истинска резервация със същите дати остава предупреждение')
ok(syncSummary({ added: 0, updated: 0, cancelled: 0, conflicts: [1], emptyFeed: true }) === '+0 ~0 -0 !1 empty', 'дневникът помни застъпване и празен календар')

/* ---------- „Чака вас“ ---------- */
const problems = calendarProblems([{ property_id: 'a', last_ok: false, last_result: 'error' }, { property_id: 'b', last_ok: true, last_result: '+0 ~0 -0 !2' }, { property_id: 'c', last_ok: true, last_result: '+1 ~0 -0' }, { property_id: 'd', last_ok: null, last_result: null }])
eq(problems, { calendarsFailed: 1, calendarsFailedProperty: 'a', calendarClashes: 1, calendarClashProperty: 'b' }, 'нечетим и застъпващ се календар')
const items = buildAttentionItems({ ...problems, pendingRequests: 1, unpaidCount: 1 })
eq(items.map((i) => i.key).slice(0, 3), ['requests', 'calendar-clash', 'calendar-failed'], 'веднага след заявките')
ok(items[1].to === '/properties/b' && buildAttentionItems({}).length === 0 && calendarProblems(null).calendarsFailed === 0, 'води към имота; без таблицата няма нищо')

/* ---------- безопасно теглене ---------- */
for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1']) ok(isPrivateAddress(ip), `частен адрес ${ip}`)
for (const ip of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '2606:4700::1111']) ok(!isPrivateAddress(ip), `публичен адрес ${ip}`)

const realFetch = globalThis.fetch
const ICS = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u1\r\nDTSTART;VALUE=DATE:20270701\r\nDTEND;VALUE=DATE:20270705\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
const publicDns = async () => [{ address: '93.184.216.34' }]
let calls = []
const fakeRes = (status, body = '', headers = {}) => ({ status, ok: status < 400, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, text: async () => body, json: async () => JSON.parse(body) })
const serve = (handler) => {
  calls = []
  globalThis.fetch = async (u, o = {}) => {
    calls.push({ url: String(u), ...o })
    return handler(String(u), o)
  }
}
serve(() => fakeRes(200, ICS))
let f = await fetchCalendar('https://cal.example.com/a.ics', { lookup: publicDns })
ok(f.ok && f.text === ICS && calls[0].redirect === 'manual', 'публичен календар се тегли, пренасочванията са ръчни')
for (const bad of ['http://localhost/x', 'http://127.0.0.1/x', 'http://[::1]/x', 'http://169.254.169.254/latest', 'http://printer.local/x', 'https://cal.example.com:8443/x']) {
  serve(() => fakeRes(200, ICS))
  f = await fetchCalendar(bad, { lookup: publicDns })
  ok(!f.ok && f.reason === 'blocked' && calls.length === 0, `забранен адрес без заявка: ${bad}`, JSON.stringify(f))
}
serve(() => fakeRes(200, ICS))
f = await fetchCalendar('https://evil.example.com/a.ics', { lookup: async () => [{ address: '10.0.0.5' }] })
ok(f.reason === 'blocked' && calls.length === 0, 'име, което сочи към вътрешен адрес, се отхвърля')
serve((u) => (u.includes('start') ? fakeRes(302, '', { location: 'http://127.0.0.1/admin' }) : fakeRes(200, ICS)))
f = await fetchCalendar('https://cal.example.com/start', { lookup: publicDns })
ok(f.reason === 'blocked' && calls.length === 1, 'пренасочване към вътрешен адрес се спира')
serve((u) => (u.includes('start') ? fakeRes(301, '', { location: '/final.ics' }) : fakeRes(200, ICS)))
f = await fetchCalendar('https://cal.example.com/start', { lookup: publicDns })
ok(f.ok && calls[1].url === 'https://cal.example.com/final.ics', 'обикновено пренасочване се следва')
serve(() => fakeRes(302, '', { location: '/loop' }))
f = await fetchCalendar('https://cal.example.com/loop', { lookup: publicDns })
ok(!f.ok && calls.length === 5, 'безкраен кръг от пренасочвания спира')
serve(() => fakeRes(200, 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n'))
ok((await fetchCalendar('https://cal.example.com/cut.ics', { lookup: publicDns })).reason === 'not_calendar', 'отрязан календар се отхвърля (иначе би отменил резервации)')
serve(() => fakeRes(200, 'x'.repeat(MAX_BYTES + 1)))
ok((await fetchCalendar('https://cal.example.com/big.ics', { lookup: publicDns })).reason === 'too_large', 'твърде голям отговор се отхвърля')
serve(() => fakeRes(200, ICS))
ok((await fetchCalendar('ftp://cal.example.com/a', { lookup: publicDns })).reason === 'protocol' && (await fetchCalendar('не адрес', { lookup: publicDns })).reason === 'invalid', 'друг протокол и невалиден адрес')

/* /api/ical?url= само за влезли */
const base = { url: 'https://cal.example.com/a.ics', supabaseUrl: 'https://db.test', supabaseKey: 'anon', lookup: publicDns }
serve(() => fakeRes(200, ICS))
let h = await handleIcalRequest({ ...base })
ok(h.status === 401 && calls.length === 0, 'без вход → 401 и никаква заявка навън')
serve((u) => (u.includes('/auth/v1/user') ? fakeRes(401, '{}') : fakeRes(200, ICS)))
h = await handleIcalRequest({ ...base, authToken: 'bad' })
ok(h.status === 401 && !calls.some((c) => c.url.includes('cal.example.com')), 'невалиден вход → 401')
serve((u) => (u.includes('/auth/v1/user') ? fakeRes(200, '{"id":"u"}') : fakeRes(200, ICS)))
h = await handleIcalRequest({ ...base, authToken: 'good' })
ok(h.status === 200 && h.body === ICS, 'влязъл собственик получава календара')
h = await handleIcalRequest({ ...base, url: 'http://127.0.0.1/x', authToken: 'good' })
ok(h.status === 400 && h.body === 'Този адрес не е позволен.', 'вътрешен адрес → 400')

/* ---------- сървърна синхронизация ---------- */
const state = { props: [{ id: 'p1', ical_url: 'https://cal.example.com/1.ics' }, { id: 'p2', ical_url: 'https://cal.example.com/broken.ics' }, { id: 'p3', ical_url: '  ' }], bookings: [bk(1, 'old', '2027-07-20', '2027-07-22', { property_id: 'p1', notes: SYNC_NOTE + 'https://cal.example.com/1.ics' })] }
serve((u, o) => {
  if (u.includes('/rest/v1/property_calendars')) return fakeRes(404, '{"code":"PGRST205"}') // без миграция 022
  if (u.includes('/rest/v1/properties')) return fakeRes(200, JSON.stringify(state.props))
  if (u.includes('/rest/v1/bookings')) {
    if (o.method === 'POST') {
      state.bookings.push({ id: 2, ...JSON.parse(o.body) })
      return fakeRes(201, '')
    }
    if (o.method === 'PATCH') {
      Object.assign(state.bookings[0], JSON.parse(o.body))
      return fakeRes(204, '')
    }
    if (u.includes('property_id=neq.') || u.includes('check_in=eq.')) return fakeRes(200, '[]')
    const pid = u.match(/property_id=eq\.(\w+)/)[1]
    return fakeRes(200, JSON.stringify(state.bookings.filter((b) => b.property_id === pid)))
  }
  if (u.includes('broken')) return fakeRes(500, '')
  return fakeRes(200, ICS)
})
let s = await syncAllCalendars({ supabaseUrl: 'https://db.test', serviceKey: 'service', today: TODAY, lookup: publicDns })
ok(s.properties === 2 && s.added === 1 && s.cancelled === 1 && s.failed === 1, 'два имота с адрес: единият се внася, счупеният се отчита, празният се пропуска', JSON.stringify(s))
ok(state.bookings.length === 2 && state.bookings[0].status === 'cancelled', 'в базата: новата е добавена, изчезналата е отменена')
ok(!calls.some((c) => c.url.includes('p3')), 'имот с празен адрес не се пипа')
let tick = 0
s = await syncAllCalendars({ supabaseUrl: 'https://db.test', serviceKey: 'service', today: TODAY, lookup: publicDns, budgetMs: 5, now: () => (tick += 10) })
ok(s.skipped === 2 && s.properties === 0, 'при изчерпано време останалите се отлагат')
s = await syncAllCalendars({ today: TODAY })
ok(Boolean(s.error), 'без настройки → грешка, без заявки')

/* ---------- няколко календара на имот (миграция 022) ---------- */
const A = 'https://cal.example.com/a.ics'
const B = 'https://cal.example.com/a.ics?feed=2' // започва като A
const ics = (uid, from, to) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${from}\r\nDTEND;VALUE=DATE:${to}\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`
const multi = {
  calendars: [{ id: 'c1', property_id: 'p1', url: A }, { id: 'c2', property_id: 'p1', url: B }, { id: 'c3', property_id: 'p2', url: 'https://cal.example.com/broken.ics' }],
  bookings: [
    bk(1, 'a1', '2027-07-01', '2027-07-04', { property_id: 'p1', notes: SYNC_NOTE + A }),
    bk(2, 'b1', '2027-08-01', '2027-08-04', { property_id: 'p1', notes: SYNC_NOTE + B }),
  ],
  noted: {},
}
serve((u, o) => {
  if (u.includes('/rest/v1/property_calendars')) {
    if (o.method === 'PATCH') {
      multi.noted[u.match(/id=eq\.(\w+)/)[1]] = JSON.parse(o.body)
      return fakeRes(204, '')
    }
    return fakeRes(200, JSON.stringify(multi.calendars))
  }
  if (u.includes('/rest/v1/bookings')) {
    if (o.method === 'POST') {
      multi.bookings.push({ id: 9, ...JSON.parse(o.body) })
      return fakeRes(201, '')
    }
    if (o.method === 'PATCH') {
      Object.assign(multi.bookings.find((b) => String(b.id) === u.match(/id=eq\.(\w+)/)[1]), JSON.parse(o.body))
      return fakeRes(204, '')
    }
    if (u.includes('property_id=neq.') || u.includes('check_in=eq.')) return fakeRes(200, '[]')
    return fakeRes(200, JSON.stringify(multi.bookings.filter((b) => b.property_id === u.match(/property_id=eq\.(\w+)/)[1])))
  }
  if (u.includes('broken')) return fakeRes(500, '')
  return fakeRes(200, u === A ? ics('a1', '20270701', '20270704') : ics('b1', '20270801', '20270804'))
})
s = await syncAllCalendars({ supabaseUrl: 'https://db.test', serviceKey: 'service', today: TODAY, lookup: publicDns, now: () => 1_800_000_000_000 })
ok(s.properties === 2 && s.cancelled === 0 && s.added === 0 && s.failed === 1, 'два календара на един имот: никой не отменя резервациите на другия', JSON.stringify(s))
ok(multi.bookings.every((b) => b.status !== 'cancelled'), 'и двете резервации остават активни')
ok(multi.noted.c1?.last_ok === true && multi.noted.c2?.last_ok === true && multi.noted.c3?.last_ok === false, 'всеки календар помни кога и дали се е прочел', JSON.stringify(multi.noted))
ok(multi.noted.c1.last_result === '+0 ~0 -0' && Boolean(multi.noted.c1.last_synced_at), 'и какво се е променило', multi.noted.c1.last_result)

const shared = [bk(1, 'x', '2027-07-01', '2027-07-04', { notes: SYNC_NOTE + B })]
const planned = planIcalSync({ events: [ev('x', '2027-07-02', '2027-07-05')], existing: shared, url: A, otherUrls: [B], today: TODAY })
ok(planned.update.length === 0 && planned.unchanged === 1, 'резервация от другия календар не се мести')

/* ---------- известия без чужд HTML ---------- */
const note = formatNotification('new_booking_request', { property_name: 'Вила\nX', guest_name: '<a href="https://zlo">Натисни</a>\r\nОще ред', check_in: '2027-07-01', check_out: '2027-07-03', num_guests: 2, quoted_total: 100 }, 'https://app')
ok(!/\nОще ред/.test(note.text) && !note.subject.includes('\n'), 'нови редове от гост не добавят редове')
ok(formatNotification('new_booking_request', { guest_name: 'x'.repeat(500), check_in: '2027-07-01', check_out: '2027-07-02' }, '').text.length < 400, 'дълго име се подрязва')
eq(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;', 'escapeHtml')
serve(() => fakeRes(200, '{"ok":true}'))
await sendTelegram({ token: 't', chatId: '1', text: note.text })
const sent = JSON.parse(calls[0].body).text
ok(!/<a /.test(sent) && sent.includes('&lt;a href="https://zlo"&gt;'), 'в Telegram чуждият HTML е текст', sent)
globalThis.fetch = realFetch

/* ---------- телефони, престой, избор на дати ---------- */
for (const good of ['0888123456', '0888 123 456', '0888-123-456', '(+30) 697 123 4567', '+30.697.123.4567', '0888/123456']) ok(isValidPhone(good), `телефон ${good}`)
for (const bad of ['1234567', 'abc', '088812345a', '++359888123456', '', '12345678901234567']) ok(!isValidPhone(bad), `невалиден телефон „${bad}“`)
const req = (over) => handleBookingRequest({ payload: { slug: 'vila', check_in: '2027-07-01', check_out: '2027-07-03', num_guests: 2, guest_name: 'А', guest_phone: '0888123456', ...over }, supabaseUrl: 'x', serviceKey: 'y' })
ok((await req({ check_out: '2029-07-01' })).body.error === 'Престоят е твърде дълъг.', 'сървър: над 365 нощувки се отказва')
ok((await req({ num_guests: 2.5 })).status === 400, 'сървър: дробен брой гости се отказва')

const busy = new Set(['2027-07-10', '2027-07-11'])
eq(pickRange({ checkIn: '', checkOut: '' }, '2027-07-05', busy), { checkIn: '2027-07-05', checkOut: '' }, 'първо докосване = настаняване')
eq(pickRange({ checkIn: '2027-07-05', checkOut: '' }, '2027-07-08', busy), { checkIn: '2027-07-05', checkOut: '2027-07-08' }, 'второ = напускане')
eq(pickRange({ checkIn: '2027-07-05', checkOut: '' }, '2027-07-10', busy), { checkIn: '2027-07-05', checkOut: '2027-07-10' }, 'напускане в ден, в който пристига друг, е позволено')
eq(pickRange({ checkIn: '2027-07-05', checkOut: '' }, '2027-07-13', busy), { checkIn: '2027-07-13', checkOut: '' }, 'през заета нощ → новият ден става настаняване')
eq(pickRange({ checkIn: '2027-07-05', checkOut: '' }, '2027-07-02', busy), { checkIn: '2027-07-02', checkOut: '' }, 'по-ранен ден → ново настаняване')
eq(pickRange({ checkIn: '2027-07-05', checkOut: '2027-07-08' }, '2027-07-20', busy), { checkIn: '2027-07-20', checkOut: '' }, 'след пълен избор → започва отначало')

/* ---------- бележки на внесена резервация ---------- */
const noteText = `${SYNC_NOTE}${URL1}\nЩе дойдат късно ${CANCELLED_MARK}`
const parts = splitSyncNote(noteText)
ok(parts.own === 'Ще дойдат късно' && parts.system === `${SYNC_NOTE}${URL1} ${CANCELLED_MARK}`, 'формата вижда само своите бележки', JSON.stringify(parts))
const saved = joinSyncNote(parts.system, 'Ново')
ok(saved.split(/\s+/).includes(URL1) && saved.includes(SYNC_NOTE + URL1) && saved.includes(CANCELLED_MARK) && saved.endsWith('Ново'), 'след запис синхронизацията пак я познава', saved)
ok(joinSyncNote(splitSyncNote(`${SYNC_NOTE}${URL1}`).system, '') === `${SYNC_NOTE}${URL1}`, 'без свои бележки остава само връзката')
eq(splitSyncNote('Обикновена бележка'), { system: '', own: 'Обикновена бележка' }, 'ръчна резервация')
eq(splitSyncNote(null), { system: '', own: '' }, 'без бележки')
ok(!joinSyncNote(parts.system, 'x', true).includes(CANCELLED_MARK) && joinSyncNote(parts.system, 'x', true).includes(SYNC_NOTE + URL1), 'ръчно сменен статус маха отметката: отказаната от собственика не се връща')

/* ---------- заявка за заета стая ---------- */
const rooms = [
  { id: '1', parent_id: 'h', room_type: 'Двойна', name: 'Стая 10', max_guests: 2 },
  { id: '2', parent_id: 'h', room_type: 'Двойна', name: 'Стая 9', max_guests: 2 },
  { id: '3', parent_id: 'h', room_type: 'Двойна', name: 'Стая 11', max_guests: 1 },
  { id: '4', parent_id: 'h', room_type: 'Тройна', name: 'Стая 12', max_guests: 3 },
  { id: '5', parent_id: 'x', room_type: 'Двойна', name: 'Чужда', max_guests: 2 },
  { id: '6', parent_id: 'h', room_type: 'Двойна', name: 'Стая 8', max_guests: 2 },
]
eq(otherRooms(rooms[0], rooms, 2).map((r) => r.id), ['6', '2'], 'другите стаи от същия вид, които побират гостите, по ред на номерата')
eq(otherRooms({ id: 'p', name: 'Вила' }, rooms, 2), [], 'самостоятелен имот няма заместник')

console.log(`ical-sync: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
