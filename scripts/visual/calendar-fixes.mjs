// Грешките от прегледа на календара (30.11.2026) в браузър: нова резервация от календара, „Напускат“, суми при
// удължаване, бележки на внесена резервация, имена без превод, страницата за гости, хотел, заета стая, „Чака вас“.
//   node scripts/visual/calendar-fixes.mjs http://localhost:4174
import { chromium } from 'playwright'
import { USER, TABLES, hotelData } from './seed.mjs'

const base = process.argv[2] || 'http://localhost:4174'
let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++
  if (!cond) console.log(`FAIL  ${name}${extra ? '  — ' + extra : ''}`)
}
const jwt = () => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub: USER.id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 })}.sig`
}
const session = { access_token: jwt(), token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'r', user: USER }
const mock = async (q) => (await fetch(`${base}/__mock/${q}`)).json()
const writes = () => mock('writes')
await mock('access?state=active')
await mock('greece?on=0')
await mock('hotel?on=0')
await mock('m022?data=1')

const day = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('en-CA')
}
const [first, second, , fourth] = TABLES.bookings

const browser = await chromium.launch({ channel: 'chrome' })
for (const width of [1440, 390]) {
  const L = (s) => `${width}px: ${s}`
  const viewport = { width, height: width > 700 ? 900 : 844 }
  const ctx = await browser.newContext({ viewport, locale: 'bg-BG', timezoneId: 'Europe/Sofia' })
  await ctx.addInitScript((s) => { localStorage.setItem('sb-localhost-auth-token', s); localStorage.setItem('stayflow.autoSetupSeen', '1') }, JSON.stringify(session))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const open = async (path) => {
    await page.waitForTimeout(500) // току-що затворен прозорец да си върне записа в историята
    await page.goto(`${base}${path}`, { waitUntil: 'load' })
    await page.waitForTimeout(1400)
  }
  const dialog = page.getByRole('dialog')
  const dates = () => dialog.locator('input[type=date]')
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  /* ---------- календар ---------- */
  await open('/calendar')
  await page.getByRole('button', { name: 'Нова резервация' }).first().click()
  await dates().first().waitFor({ timeout: 8000 })
  ok(L('нова резервация: напускането е следващият ден'), (await dates().nth(0).inputValue()) === day(0) && (await dates().nth(1).inputValue()) === day(1), `${await dates().nth(0).inputValue()} → ${await dates().nth(1).inputValue()}`)
  const chosen = await dialog.locator('select').first().inputValue()
  const busyToday = new Set(TABLES.bookings.filter((b) => b.status !== 'cancelled' && b.check_in <= day(0) && day(0) < b.check_out).map((b) => b.property_id))
  ok(L('при „Всички имоти“ се предлага свободен имот'), chosen !== '' && !busyToday.has(chosen), chosen)
  await dialog.getByRole('button', { name: 'Отказ' }).click()

  const chips = page.getByRole('button', { name: /^Напускат: \d+$/ })
  ok(L('денят на напускане личи в клетката'), (await chips.count()) > 0)
  await chips.first().click()
  ok(L('списъкът за деня има раздел „Напускат“'), (await page.getByTestId('day-leaving').count()) === 1 && (await page.getByTestId('day-leaving').locator('li').count()) > 0)
  await page.keyboard.press('Escape')
  ok(L('календар: без хоризонтално препълване'), (await overflow()) <= 0)

  /* ---------- удължаване на престой ---------- */
  await open(`/bookings?focus=${first.id}`)
  await dates().first().waitFor({ timeout: 8000 })
  ok(L('непроменена резервация: без предупреждения за суми'), (await dialog.getByTestId('rate-tourist_tax').count()) === 0 && !(await dialog.innerText()).includes('Датите са сменени'))
  const out = new Date(first.check_out + 'T12:00:00')
  out.setDate(out.getDate() + 1)
  await dates().nth(1).fill(out.toLocaleDateString('en-CA'))
  await page.waitForTimeout(400)
  const note = dialog.getByTestId('rate-tourist_tax')
  ok(L('удължаване: казва колко е данъкът по ставката и че цената е стара'), (await note.count()) === 1 && /40\.00 €/.test(await note.innerText().catch(() => '')) && (await dialog.innerText()).includes('Датите са сменени'), await note.innerText().catch(() => 'няма'))
  if (await note.count()) {
    await note.getByRole('button', { name: 'Приложи' }).click()
    await page.waitForTimeout(300)
    ok(L('„Приложи“ слага новата сума'), (await dialog.getByLabel('Туристически данък (€)').inputValue()) === '40' && (await note.count()) === 0)
  }

  /* ---------- внесена резервация ---------- */
  await open(`/bookings?focus=${second.id}`)
  await dates().first().waitFor({ timeout: 8000 })
  const notes = dialog.locator('textarea').first()
  ok(L('бележки: само моите, без реда на синхронизацията'), (await notes.inputValue()) === 'Моя бележка' && (await dialog.innerText()).includes('внесена от външен календар'), await notes.inputValue())
  await notes.fill('Нова бележка')
  await mock('writes?clear=1')
  await dialog.getByRole('button', { name: 'Запази', exact: true }).click()
  await page.waitForTimeout(900)
  const patch = (await writes()).find((x) => x.method === 'PATCH' && x.table === 'bookings')
  ok(L('при запис връзката към календара се пази'), patch?.body.notes === 'Импортирана от https://ical.booking.com/v1/export?t=abc\nНова бележка', JSON.stringify(patch?.body.notes))

  /* ---------- „Чака вас“ ---------- */
  await open('/')
  await page.getByText('Календар не се внася').waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('таблото казва, че календар не се внася'), (await page.getByText('Календар не се внася').count()) === 1)

  /* ---------- заета стая ---------- */
  await mock('hotel?on=1')
  const rooms = hotelData().properties.filter((r) => r.parent_id)
  let inserts = []
  await page.route('**/rest/v1/booking_requests*', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ contentType: 'application/json', body: JSON.stringify([{ id: 'req-1', property_id: rooms[0].id, check_in: day(40), check_out: day(42), num_guests: 2, guest_name: 'Гост За Стая', guest_phone: '0888123456', guest_email: null, message: null, quoted_total: 160, quoted_deposit: 48, status: 'pending', created_at: new Date().toISOString() }]) })
      : route.continue(),
  )
  await page.route('**/rest/v1/bookings*', (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    inserts.push(route.request().postDataJSON().property_id)
    return inserts.length === 1 ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: '23P01', message: 'conflicting key value' }) }) : route.fulfill({ status: 201, body: '' })
  })
  await open('/booking-requests')
  await page.getByRole('button', { name: 'Приеми' }).click()
  await page.getByText(/Стаята беше заета/).waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('заета стая → гостът влиза в следващата от същия вид'), inserts.length === 2 && inserts[0] === rooms[0].id && inserts[1] === rooms[1].id && (await page.getByText('Стаята беше заета — гостът е записан в Стая 102.').count()) === 1, JSON.stringify(inserts))
  await page.unroute('**/rest/v1/booking_requests*')
  await page.unroute('**/rest/v1/bookings*')

  /* ---------- хотел за гости ---------- */
  const guest = await ctx.newPage()
  guest.on('pageerror', (e) => errors.push(e.message))
  const visit = async (path) => {
    await guest.goto(`${base}${path}`, { waitUntil: 'load' })
    await guest.waitForTimeout(1400)
    await guest.getByRole('button', { name: 'Откажи' }).click({ timeout: 800 }).catch(() => {})
  }
  await visit('/stay/hotel-slance?lang=bg')
  ok(L('хотел със стаи: без общ календар, сезони и оферти'), (await guest.locator('.stay-months').count()) === 0 && (await guest.locator('.stay-seasons, .stay-offers').count()) === 0 && (await guest.locator('.stay-dates').count()) === 1)
  await guest.locator('#quote-section input[type=date]').nth(0).fill(day(100))
  await guest.locator('#quote-section input[type=date]').nth(1).fill(day(102))
  await guest.locator('#quote-section input[type=number]').fill('9')
  await guest.locator('#quote-section form button[type=submit]').first().click()
  await guest.getByText(/Няма стая за толкова гости/).waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('твърде много гости: казва точно това'), (await guest.getByText(/Няма стая за толкова гости/).count()) === 1)
  await mock('hotel?on=0')

  /* ---------- страницата на имот ---------- */
  await visit('/stay/tihi-bryag?lang=bg')
  const q = guest.locator('#quote-section input[type=date]')
  const send = async (a, b) => {
    await q.nth(0).fill(a)
    await q.nth(1).fill(b)
    await guest.locator('#quote-section form button[type=submit]').first().click()
    await guest.waitForTimeout(700)
  }
  await send(day(200), day(201))
  const refused = await guest.locator('.stay-quote').innerText().catch(() => '')
  ok(L('отказ (минимум нощувки): без цена и капаро'), refused.length > 0 && !/€/.test(refused), refused)
  await send(day(900), day(903))
  ok(L('над две години напред: ясно съобщение'), /две години напред/.test(await guest.locator('#quote-section').innerText()))
  await q.nth(0).fill(day(60))
  await q.nth(1).fill(day(105))
  await guest.waitForTimeout(400)
  ok(L('дълъг престой: напомня да се проверят датите'), /Избрахте 45 нощувки/.test(await guest.locator('.stay').innerText()))
  const jump = guest.getByRole('button', { name: 'Виж цената' })
  ok(L(width < 1000 ? 'на телефон има бутон към цената' : 'на компютър цената е отстрани, без бутон'), (await jump.isVisible()) === width < 1000)
  for (let i = 0; i < 3; i++) await guest.getByRole('button', { name: 'Следващи месеци' }).click()
  await guest.waitForTimeout(500)
  await guest.locator('button.stay-day:not([disabled])').nth(3).click()
  const end = guest.locator('button.stay-day--end').first()
  await end.hover()
  await guest.waitForTimeout(300)
  const colors = await end.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])
  ok(L('избраният ден остава четим при посочване'), colors[0] === 'rgb(255, 255, 255)' && colors[1] !== 'rgba(0, 0, 0, 0)' && Math.max(...colors[1].match(/\d+/g).slice(0, 3).map(Number)) < 130, colors.join(' на '))
  ok(L('страницата за гости: без хоризонтално препълване'), (await guest.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0)
  await guest.route('**/rest/v1/rpc/busy_nights', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"x"}' }))
  await visit('/stay/tihi-bryag?lang=bg')
  ok(L('незаредена заетост не изглежда като „всичко свободно“'), /Заетостта не можа да се зареди/.test(await guest.locator('.stay').innerText()) && (await guest.locator('.stay-months').count()) === 0)
  await guest.close()

  /* ---------- имената не се превеждат ---------- */
  await page.evaluate(() => localStorage.setItem('stayflow.appLang', 'el'))
  await open('/bookings')
  const list = await page.locator('main').innerText()
  ok(L('на гръцки имената на гости и имоти остават'), list.includes(fourth.guest_name) && list.includes(TABLES.properties[2].name), list.slice(0, 300))
  await mock('hotel?on=1')
  const hotel = hotelData().properties[0]
  await open(`/hotels/${hotel.id}/calendar`)
  const cal = await page.locator('main').innerText()
  ok(L('гръцки хотелски календар: месецът в именителен падеж'), /(Ιανουάριος|Φεβρουάριος|Μάρτιος|Απρίλιος|Μάιος|Ιούνιος|Ιούλιος|Αύγουστος|Σεπτέμβριος|Οκτώβριος|Νοέμβριος|Δεκέμβριος) \d{4}/i.test(cal) && cal.includes('Стая 101'), cal.slice(0, 250))
  await page.evaluate(() => localStorage.setItem('stayflow.appLang', 'bg'))
  await mock('hotel?on=0')

  ok(L('няма грешки в страницата'), errors.length === 0, errors.join(' | '))
  await ctx.close()
}
await mock('m022?data=0')
await browser.close()
console.log(`calendar-fixes: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
