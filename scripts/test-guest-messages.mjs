// Автоматичните имейли до гостите: кое е дължимо, какъв е текстът, едно да не тръгне два пъти. Без мрежа (подменен fetch).
//   node scripts/test-guest-messages.mjs
import { addDays, canReceive, composeEmail, dueKinds, inSendingHours, isEmail, AUTO_KINDS, AUTO_LANGS } from '../src/lib/autoMessages.js'
import { sendGuestMessages, MAX_PER_RUN } from '../src/lib/guestMessagesServer.js'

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

const TODAY = '2027-07-10'
const NOON = Date.parse('2027-07-10T09:00:00Z') // 12:00 в София
const SINCE = '2027-07-01T08:00:00Z'
const bk = (over = {}) => ({ id: 'b1', property_id: 'p1', guest_name: 'Мария Иванова', guest_email: 'maria@example.com', source: 'direct', status: 'confirmed', check_in: '2027-07-20', check_out: '2027-07-24', created_at: '2027-07-05T10:00:00Z', guest_token: 'tok-1', no_auto_messages: false, ...over })
const due = (over, since = SINCE) => dueKinds({ booking: bk(over), since, today: TODAY })

/* ---------- кое е дължимо ---------- */
eq(due(), ['confirm'], 'нова резервация → потвърждение')
eq(due({ created_at: '2027-06-20T10:00:00Z' }), [], 'създадена преди включването → без потвърждение')
eq(due({ check_in: '2027-07-11', check_out: '2027-07-14', created_at: '2027-06-20T10:00:00Z' }), ['before_arrival'], 'пристига утре → напомняне')
eq(due({ check_in: '2027-07-10', check_out: '2027-07-14', created_at: '2027-06-20T10:00:00Z' }), ['before_arrival'], 'пристига днес (вчера не е тръгнало) → напомняне')
eq(due({ check_in: '2027-07-12', check_out: '2027-07-14', created_at: '2027-06-20T10:00:00Z' }), [], 'пристига вдругиден → още нищо')
eq(due({ check_in: '2027-07-11', check_out: '2027-07-14', created_at: '2027-07-10T06:00:00Z' }), ['confirm'], 'резервация в последния момент → само потвърждение')
eq(due({ check_in: '2027-07-05', check_out: '2027-07-09', created_at: '2027-06-20T10:00:00Z' }), ['after_stay'], 'напуснал вчера → благодарност')
eq(due({ check_in: '2027-07-05', check_out: '2027-07-08', created_at: '2027-06-20T10:00:00Z' }), ['after_stay'], 'напуснал завчера → благодарност')
eq(due({ check_in: '2027-07-01', check_out: '2027-07-07', created_at: '2027-06-20T10:00:00Z' }), [], 'преди три дни → вече не')
eq(due({ check_in: '2027-07-05', check_out: '2027-07-09', created_at: '2027-06-20T10:00:00Z' }, '2027-07-10T06:00:00Z'), [], 'напуснал преди включването → не пишем на стари гости')
eq(due({ check_in: '2027-07-10', check_out: '2027-07-14' , created_at: '2027-06-20T10:00:00Z' }, null), [], 'без включване → нищо')
for (const [over, name] of [[{ status: 'pending' }, 'неп. потвърдена'], [{ status: 'cancelled' }, 'отказана'], [{ source: 'airbnb' }, 'Airbnb'], [{ source: 'booking' }, 'Booking.com'], [{ guest_email: '' }, 'без имейл'], [{ guest_email: 'не-е-имейл' }, 'грешен имейл'], [{ no_auto_messages: true }, 'изключена за резервацията']])
  eq(due(over), [], `без имейл: ${name}`)
ok(canReceive(bk()) && !canReceive(null), 'canReceive')
for (const bad of ['a@b', 'a b@c.com', 'a@b.com, c@d.com', '<a@b.com>', `${'x'.repeat(200)}@b.com`]) ok(!isEmail(bad), `невалиден имейл ${bad.slice(0, 30)}`)
ok(inSendingHours(NOON) && !inSendingHours(Date.parse('2027-07-10T03:00:00Z')) && !inSendingHours(Date.parse('2027-07-10T18:00:00Z')), 'само между 8 и 20 ч. софийско време')
ok(addDays('2027-12-31', 1) === '2028-01-01' && addDays('2027-03-01', -1) === '2027-02-28', 'addDays')

/* ---------- текстовете ---------- */
const property = { id: 'p1', name: 'Вила Морски бриз' }
for (const kind of AUTO_KINDS) {
  for (const lang of AUTO_LANGS) {
    const m = composeEmail({ kind, lang, booking: bk(), property, contact: { name: 'Иван', phone: '+359 888 1' }, appUrl: 'https://app.test/' })
    ok(!/\{\w+\}|undefined|null/.test(m.subject + m.text + m.html), `${kind}/${lang}: няма незапълнени етикети`, m.text)
    ok(m.text.includes('Иван') && m.text.includes('+359 888 1') && m.subject.includes('Вила Морски бриз'), `${kind}/${lang}: подпис и име на имота`)
    ok(kind === 'after_stay' ? !m.text.includes('/guest/') : m.text.includes('https://app.test/guest/b/tok-1') && m.html.includes('href="https://app.test/guest/b/tok-1"'), `${kind}/${lang}: личната връзка`)
  }
}
const evil = composeEmail({ kind: 'confirm', lang: 'bg', booking: bk({ guest_name: '<a href="https://zlo">Кликни</a>' }), property: { name: 'X\n<script>alert(1)</script>' }, contact: {}, appUrl: 'https://app.test' })
ok(!/<script|<a href="https:\/\/zlo/.test(evil.html) && !evil.subject.includes('\n'), 'чужд HTML остава обикновен текст', evil.html)
ok(!evil.text.includes('Wi-Fi: ') && !/\d{4}#/.test(evil.text), 'в имейла няма кодове и пароли')
ok(composeEmail({ kind: 'confirm', lang: 'xx', booking: bk(), property, appUrl: '' }).subject.startsWith('Booking confirmed'), 'непознат език → английски')

/* ---------- изпращането ---------- */
const realFetch = globalThis.fetch
const world = (over = {}) => ({
  settings: [{ property_id: 'hotel', auto_messages_since: SINCE, message_lang: 'en' }],
  properties: [{ id: 'p1', name: 'Стая 1', parent_id: 'hotel', owner_id: 'o1' }],
  bookings: [bk()],
  messages: [],
  profiles: [{ id: 'o1', user_id: 'u1', full_name: 'Иван', company_name: null, phone: '0888' }],
  grants: [{ profile_id: 'o1', status: 'active', active_until: null }],
  admins: [],
  mails: [],
  calls: [],
  settingsStatus: 200,
  mailStatus: 200,
  ...over,
})
const res = (status, body) => ({ ok: status < 400, status, json: async () => body })
const run = async (w, extra = {}) => {
  globalThis.fetch = async (u, o = {}) => {
    const url = String(u)
    const method = o.method ?? 'GET'
    w.calls.push(`${method} ${url}`)
    const body = o.body ? JSON.parse(o.body) : null
    if (url.startsWith('https://api.resend.com')) {
      if (w.mailStatus < 400) w.mails.push(body)
      return res(w.mailStatus, w.mailStatus < 400 ? { id: 'm' } : { message: 'domain not verified' })
    }
    if (url.includes('/auth/v1/admin/users/')) return res(200, { email: 'owner@example.com' })
    if (url.includes('/property_settings?')) return res(w.settingsStatus, w.settingsStatus < 400 ? w.settings : { code: '42703' })
    if (url.includes('/properties?')) return res(200, w.properties)
    if (url.includes('/bookings?')) return res(200, w.bookings)
    if (url.includes('/profiles?')) return res(200, w.profiles)
    if (url.includes('/access_grants?')) return res(200, w.grants)
    if (url.includes('/app_admins?')) return res(200, w.admins)
    if (url.includes('/guest_messages')) {
      if (method === 'GET') return res(200, w.messages.map((m) => ({ ...m })))
      if (method === 'POST') {
        if (w.messages.some((m) => m.booking_id === body.booking_id && m.kind === body.kind)) return res(409, {})
        const row = { id: `m${w.messages.length + 1}`, status: 'sending', attempts: 1, ...body }
        w.messages.push(row)
        return res(201, [row])
      }
      const id = url.match(/id=eq\.(\w+)/)[1]
      const row = w.messages.find((m) => m.id === id)
      const status = url.match(/status=eq\.(\w+)/)?.[1]
      if (!row || (status && row.status !== status)) return res(200, [])
      Object.assign(row, body)
      return res(200, [row])
    }
    throw new Error('непозната заявка ' + url)
  }
  return sendGuestMessages({ supabaseUrl: 'https://db.test', serviceKey: 'service', resendApiKey: 're_x', resendFrom: 'StayFlow <no-reply@example.com>', appUrl: 'https://app.test', now: () => NOON, ...extra })
}

let w = world()
let s = await run(w)
ok(s.sent === 1 && s.failed === 0 && w.mails.length === 1, 'изпраща дължимото', JSON.stringify(s))
const mail = w.mails[0]
ok(mail.to === 'maria@example.com' && mail.reply_to === 'owner@example.com' && mail.from.includes('no-reply') && mail.subject === 'Booking confirmed — Стая 1', 'получател, отговор към собственика, език от настройката на хотела', JSON.stringify(mail))
ok(mail.text.includes('https://app.test/guest/b/tok-1') && mail.html.includes('guest/b/tok-1'), 'текст и HTML с личната връзка')
ok(w.messages[0].status === 'sent' && w.messages[0].sent_at, 'записано като изпратено')
const claimed = w.calls.findIndex((c) => c.startsWith('POST https://db.test/rest/v1/guest_messages'))
ok(claimed >= 0 && claimed < w.calls.findIndex((c) => c.includes('resend')), 'първо се заключва редът, после се праща')
s = await run(w)
ok(s.sent === 0 && w.mails.length === 1, 'второ пускане не праща пак')

w = world({ mailStatus: 422 })
s = await run(w)
ok(s.failed === 1 && w.messages[0].status === 'failed' && w.messages[0].error.includes('domain not verified'), 'грешка се записва', JSON.stringify(w.messages))
await run(w)
await run(w)
s = await run(w)
ok(w.messages[0].attempts === 3 && s.failed === 0 && w.calls.filter((c) => c.includes('resend')).length === 3, 'най-много три опита', `${w.messages[0].attempts}`)

w = world({ messages: [{ id: 'm1', booking_id: 'b1', kind: 'confirm', status: 'sending', attempts: 1 }] })
s = await run(w)
ok(s.sent === 0 && w.mails.length === 0, 'заключен от друго пускане ред не се праща')

w = world({ grants: [{ profile_id: 'o1', status: 'active', active_until: '2027-07-01' }] })
s = await run(w)
ok(w.mails.length === 0 && w.messages.length === 0 && s.skipped === 1, 'изтекъл достъп → не се праща', JSON.stringify(s))
w = world({ grants: [], admins: [{ user_id: 'u1' }] })
ok((await run(w)).sent === 1, 'администраторът праща и без запис за достъп')

w = world({ settings: [] })
s = await run(w)
ok(s.sent === 0 && w.calls.length === 1, 'никой не ги е включил → една заявка и край')
w = world({ settingsStatus: 400 })
s = await run(w)
ok(s.idle === 'not_ready' && !s.error && w.calls.length === 1, 'без миграция 022 → нищо, без грешка')
w = world()
s = await run(w, { resendApiKey: undefined })
ok(s.idle === 'no_mail_key' && w.calls.length === 0, 'без ключ за имейли → нищо не се записва')
w = world()
s = await run(w, { now: () => Date.parse('2027-07-10T02:00:00Z') })
ok(s.idle === 'night' && w.calls.length === 0, 'нощем не се праща')

w = world({ bookings: Array.from({ length: MAX_PER_RUN + 5 }, (_, i) => bk({ id: `b${i}`, guest_token: `t${i}` })) })
s = await run(w)
ok(s.sent === MAX_PER_RUN && s.skipped === 5 && w.messages.length === MAX_PER_RUN, 'таван на едно пускане; останалите чакат', JSON.stringify(s))
ok((await run(w)).sent === 5, 'следващото пускане довършва')
w = world()
let tick = NOON
s = await run(w, { now: () => (tick += 30000), budgetMs: 5 })
ok(s.sent === 0 && w.messages.length === 0, 'при изчерпано време нищо не остава заключено')
globalThis.fetch = realFetch

console.log(`guest-messages: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
