// Календарът: половинки и редове в месеца, знак за плащане, свободни дати с отговор, преместени и блокирани.
//   node scripts/test-calendar.mjs
import { halfSpan, weekBars, hiddenOn } from '../src/lib/monthLayout.js'
import { paymentState, PAYMENT_MARKS } from '../src/lib/paymentState.js'
import { nightsOf, freeProperties, stayPrice, groupOffers, replyText, REPLY_LANGS } from '../src/lib/freeDates.js'
import { planIcalSync, runIcalSync, splitSyncNote, joinSyncNote, SYNC_NOTE, MOVED_MARK, markMoved } from '../src/lib/icalSync.js'
import { buildAttentionItems } from '../src/lib/attentionLogic.js'

let pass = 0
let fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) pass++
  else {
    fail++
    console.log(`  ПРОВАЛ: ${name} ${extra}`)
  }
}
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`)

const WEEK = ['2027-07-05', '2027-07-06', '2027-07-07', '2027-07-08', '2027-07-09', '2027-07-10', '2027-07-11']
const bk = (id, check_in, check_out, over = {}) => ({ id, property_id: 'p1', check_in, check_out, status: 'confirmed', ...over })
const span = (a, b) => halfSpan(bk('x', a, b), WEEK)

/* ---------- половинки ---------- */
eq(span('2027-07-06', '2027-07-08'), { from: 3, to: 6, cutLeft: false, cutRight: false }, 'от следобеда на идване до сутринта на напускане')
eq(span('2027-07-01', '2027-07-06'), { from: 0, to: 2, cutLeft: true, cutRight: false }, 'започнал преди седмицата')
eq(span('2027-07-10', '2027-07-15'), { from: 11, to: 13, cutLeft: false, cutRight: true }, 'продължава след седмицата')
eq(span('2027-07-01', '2027-07-05'), { from: 0, to: 0, cutLeft: true, cutRight: false }, 'напуска в понеделник: само сутринта')
eq(span('2027-07-11', '2027-07-12'), { from: 13, to: 13, cutLeft: false, cutRight: true }, 'идва в неделя')
ok(span('2027-07-01', '2027-07-04') === null && span('2027-07-12', '2027-07-14') === null, 'извън седмицата')
ok(halfSpan(bk('x', '2027-07-06', '2027-07-08', { status: 'cancelled' }), WEEK) === null, 'отказана не се чертае')

/* ---------- редове ---------- */
const list = [bk('a', '2027-07-05', '2027-07-07'), bk('b', '2027-07-07', '2027-07-09'), bk('c', '2027-07-06', '2027-07-10', { property_id: 'p2' }), bk('d', '2027-07-08', '2027-07-09', { property_id: 'p3' })]
const w = weekBars(WEEK, list, (b) => b.property_id)
const lane = Object.fromEntries(w.bars.map((x) => [x.booking.id, x.lane]))
ok(lane.a === lane.b, 'напускащ и пристигащ в един ден делят ред', JSON.stringify(lane))
ok(lane.c !== lane.a && w.lanes === 3 && lane.d !== lane.c, 'застъпващите се са на различни редове', JSON.stringify(lane))
for (const x of w.bars) for (const y of w.bars) if (x !== y && x.lane === y.lane) ok(x.to < y.from || y.to < x.from, 'на един ред няма застъпване')
ok(hiddenOn(w.bars, '2027-07-08', 2) === 1 && hiddenOn(w.bars, '2027-07-09', 2) === 0 && hiddenOn(w.bars, '2027-07-08', 5) === 0, 'брой скрити за деня')

/* ---------- плащане ---------- */
const stay = bk('s', '2027-07-06', '2027-07-08', { source: 'direct', total_price: 200 })
eq([paymentState(stay, { due: 200, paid: 200 }), paymentState(stay, { due: 200, paid: 60 }), paymentState(stay, { due: 200, paid: 0 })], ['paid', 'part', 'unpaid'], 'платено, частично, неплатено')
ok(paymentState({ ...stay, source: 'airbnb' }, { due: 200, paid: 0 }) === null && paymentState({ ...stay, source: 'booking' }, { due: 200, paid: 0 }) === null, 'платформите не се отбелязват')
ok(paymentState({ ...stay, total_price: null }, { due: 0, paid: 0 }) === null && paymentState({ ...stay, is_block: true }, { due: 200, paid: 0 }) === null && paymentState(stay, undefined) === null, 'без цена, блокирани, без ред')
ok(Object.values(PAYMENT_MARKS).every((m) => m.sign && m.label), 'всеки знак има надпис')

/* ---------- свободни дати ---------- */
eq(nightsOf('2027-07-06', '2027-07-09'), ['2027-07-06', '2027-07-07', '2027-07-08'], 'нощите')
const props = [{ id: 'p1', name: 'Вила', max_guests: 4 }, { id: 'p2', name: 'Студио', max_guests: 2 }, { id: 'r1', name: 'Стая 1', parent_id: 'h', room_type: 'Двойна', max_guests: 2 }, { id: 'r2', name: 'Стая 2', parent_id: 'h', room_type: 'Двойна', max_guests: 2 }]
const busy = [bk('1', '2027-07-08', '2027-07-12'), bk('2', '2027-07-01', '2027-07-06', { property_id: 'p2' }), bk('3', '2027-07-06', '2027-07-09', { property_id: 'r1', status: 'cancelled' })]
eq(freeProperties(props, busy, '2027-07-06', '2027-07-09', 2).map((p) => p.id), ['p2', 'r1', 'r2'], 'заетият отпада; напускане в деня на идване и отказана не пречат')
eq(freeProperties(props, busy, '2027-07-01', '2027-07-03', 3).map((p) => p.id), ['p1'], 'броят гости')
const price = stayPrice({ nights: nightsOf('2027-07-06', '2027-07-09'), rules: [{ start_date: '2027-07-07', end_date: '2027-07-07', price_per_night: 150, min_nights: 4, created_at: '2027-01-01' }], seasons: [], base: 100, cleaning: 20 })
eq(price, { total: 370, minNights: 4 }, 'правило за дата + основна цена + почистване; най-големият минимум')
ok(stayPrice({ nights: ['2027-07-06'], base: 0 }).total === null, 'без цена → без сума')
const offers = groupOffers([{ property: props[2], hotel: 'Хотел', total: 200, link: 'a', minNights: 1 }, { property: props[3], hotel: 'Хотел', total: 180, link: 'b', minNights: 1 }, { property: props[0], total: null, link: '', minNights: 1 }])
ok(offers.length === 2 && offers[0].count === 2 && offers[0].total === 180 && offers[0].link === 'b' && offers[0].name === 'Хотел · Двойна' && offers[1].name === 'Вила', 'стаите от един вид са един ред с най-ниската цена', JSON.stringify(offers))
for (const lang of REPLY_LANGS) {
  const text = replyText({ lang, from: '2027-07-06', to: '2027-07-09', guests: 2, offers: [{ ...offers[0], link: 'https://x/stay/a' }, offers[1]], owner: 'Иван' })
  ok(!/\{\w+\}|undefined|null/.test(text) && text.includes('06.07.2027') && text.includes('180 €') && text.includes(`https://x/stay/a?lang=${lang}`) && text.endsWith('Иван'), `отговор ${lang}`, text)
  ok(!/\{\w+\}/.test(replyText({ lang, from: '2027-07-06', to: '2027-07-07', guests: 1, offers: [] })), `отговор без свободни ${lang}`)
}
ok(replyText({ lang: 'bg', from: '2027-07-06', to: '2027-07-07', guests: 1, offers: [{ name: 'A', count: 1, total: 50, minNights: 3 }] }).includes('минимум 3 нощувки'), 'по-дългият минимум се казва')

/* ---------- преместена от синхронизацията ---------- */
const URL1 = 'https://cal.example.com/a.ics'
const old = { id: 'm', external_uid: 'u', check_in: '2027-07-06', check_out: '2027-07-09', status: 'confirmed', notes: `${SYNC_NOTE}${URL1}\nмоя бележка` }
const ev = { uid: 'u', start: '2027-07-07', end: '2027-07-11', summary: 'Reserved' }
const plan = planIcalSync({ events: [ev], existing: [old], url: URL1, today: '2027-07-01' })
const patched = plan.update[0].patch
ok(patched.notes.includes(`${MOVED_MARK}2027-07-06 – 2027-07-09]`) && patched.notes.includes('моя бележка'), 'помни старите дати', patched.notes)
eq(markMoved(patched.notes, '2027-07-07', '2027-07-11'), patched.notes, 'второ преместване пази първите дати, докато не е прегледана')
const parts = splitSyncNote(patched.notes)
eq(parts.moved, { from: '2027-07-06', to: '2027-07-09' }, 'формата чете старите дати')
ok(parts.own === 'моя бележка' && !joinSyncNote(parts.system, parts.own).includes(MOVED_MARK) && joinSyncNote(parts.system, parts.own).includes(SYNC_NOTE + URL1), 'след запис отметката изчезва, връзката остава', JSON.stringify(parts))
ok(planIcalSync({ events: [ev], existing: [{ ...old, ...patched }], url: URL1, today: '2027-07-01' }).update.length === 0, 'отметката не пречи на следващия внос')
const calls = []
const db = (fail) => ({ list: async () => ({ data: [old], error: null }), update: async () => ({ error: fail ? { code: '23P01' } : null }), insert: async () => ({ error: null }), moveCleaning: async (...a) => calls.push(a) })
await runIcalSync(db(false), { propertyId: 'p1', url: URL1, today: '2027-07-01', events: [ev] })
eq(calls, [['m', '2027-07-09', '2027-07-11']], 'почистването се мести с деня на напускане')
await runIcalSync(db(true), { propertyId: 'p1', url: URL1, today: '2027-07-01', events: [ev] })
ok(calls.length === 1, 'при застъпване нищо не се мести')
await runIcalSync(db(false), { propertyId: 'p1', url: URL1, today: '2027-07-01', events: [{ ...ev, end: '2027-07-09' }] })
ok(calls.length === 1, 'само настаняването сменено → почистването си остава')
const item = buildAttentionItems({ movedBookings: 1, movedBookingId: 'm' })[0]
ok(item.key === 'moved' && item.to === '/bookings?focus=m', '„Чака вас“ води към резервацията')

console.log(`calendar: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
