// Базата с гости и подредбата на резервациите — чиста логика.   node scripts/test-guest-book.mjs
import { buildGuests, searchGuests, phoneKey, guestCsvRows, GUEST_CSV_HEADERS } from '../src/lib/guestBook.js'

let pass = 0
let fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) pass++
  else {
    fail++
    console.log('FAIL ', name, extra)
  }
}
const TODAY = '2027-06-15'
let n = 0
const b = (name, a, z, over = {}) => ({ id: `b${++n}`, property_id: 'p1', guest_name: name, guest_phone: null, guest_email: null, check_in: a, check_out: z, total_price: '100.00', status: 'confirmed', external_uid: null, ...over })

ok(phoneKey('0888 123 456') === phoneKey('+359 888-123456') && phoneKey('+30 694 123 4567') !== phoneKey('0888123456') && phoneKey('123') === null && phoneKey(null) === null, 'телефонен ключ: един и същ номер, различно написан')

let g = buildGuests([b('Мария Петрова', '2027-03-01', '2027-03-04', { guest_phone: '0888 123 456' }), b('Maria Petrova', '2027-07-01', '2027-07-03', { guest_phone: '+359888123456', total_price: 50.5, property_id: 'p2' })], TODAY)
ok(g.length === 1 && g[0].stays === 2 && g[0].nights === 5 && g[0].total === 150.5 && g[0].propertyIds.length === 2, 'един телефон → един гост с 2 престоя', JSON.stringify(g))
ok(g[0].name === 'Maria Petrova' && g[0].upcoming === '2027-07-01' && g[0].lastStay === '2027-03-01' && g[0].lastBookingId === 'b2', 'актуалното име, следващ и последен престой')

g = buildGuests([b('Анна', '2027-01-01', '2027-01-02', { guest_email: 'Anna@Example.com' }), b('Анна К.', '2027-02-01', '2027-02-02', { guest_email: ' anna@example.com ', guest_phone: '0877000111' }), b('A. K.', '2027-03-01', '2027-03-02', { guest_phone: '+359 877 000 111' })], TODAY)
ok(g.length === 1 && g[0].stays === 3 && g[0].email && g[0].phone, 'имейлът и телефонът свързват трите резервации', JSON.stringify(g))

g = buildGuests([b('Иван', '2027-01-01', '2027-01-02'), b('иван ', '2027-02-01', '2027-02-02'), b('Иван', '2027-03-01', '2027-03-02', { guest_phone: '0888999000' })], TODAY)
ok(g.length === 2 && g.some((x) => x.stays === 2) && g.some((x) => x.phone), 'без контакт се събират по име, но не се сливат с човек с телефон')

g = buildGuests([b('Reserved', '2027-07-01', '2027-07-05', { external_uid: 'u1' }), b('John', '2027-07-06', '2027-07-08', { external_uid: 'u2', guest_phone: '+44 20 7946 0958' }), b('Отказал', '2027-07-09', '2027-07-10', { status: 'cancelled', guest_phone: '0888000000' })], TODAY)
ok(g.length === 1 && g[0].name === 'John', '„Reserved“ от календара и отказаните не са гости')

g = buildGuests([b('Стар', '2026-01-01', '2026-01-02'), b('Скорошен', '2027-05-01', '2027-05-02'), b('Далечен', '2027-09-01', '2027-09-02'), b('Скоро', '2027-06-20', '2027-06-22'), b('Тук', '2027-06-14', '2027-06-16')], TODAY)
ok(g.map((x) => x.name).join() === 'Тук,Скоро,Далечен,Скорошен,Стар', 'подредба: настанен и предстоящи, после по последен престой', g.map((x) => x.name).join())
ok(g[0].upcoming === '2027-06-14' && g[0].lastStay === '2027-06-14', 'настаненият днес се брои и за текущ')
ok(buildGuests([], TODAY).length === 0 && buildGuests(null, TODAY).length === 0, 'празно')

const list = buildGuests([b('Мария Петрова', '2027-01-01', '2027-01-02', { guest_phone: '+359 888 123 456', guest_email: 'm@x.bg' }), b('Георги', '2027-02-01', '2027-02-02')], TODAY)
ok(searchGuests(list, 'петр').length === 1 && searchGuests(list, '888123').length === 1 && searchGuests(list, 'M@X').length === 1 && searchGuests(list, '').length === 2 && searchGuests(list, 'няма').length === 0, 'търсене по име, телефон и имейл')
ok(guestCsvRows(list).every((r) => r.length === GUEST_CSV_HEADERS.length) && guestCsvRows(list)[0][5] === '100.00', 'CSV редове')

const { currentFirst } = await import('../src/lib/bookingSearch.js')
{
  const rows = [b('1', '2027-01-01', '2027-01-02'), b('2', '2027-05-01', '2027-05-02'), b('3', '2027-06-14', '2027-06-16'), b('4', '2027-08-01', '2027-08-02')]
  ok(currentFirst(rows, TODAY).map((x) => x.guest_name).join() === '3,4,2,1', 'резервации: настанени и предстоящи най-отгоре, после миналите от най-новите')
}

console.log(`guest-book: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
