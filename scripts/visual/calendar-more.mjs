// Останалите точки от прегледа на календара (01.12.2026): „Назад“ затваря прозореца, помнен период, ленти на редове с
// половинки и знак за плащане, основна цена, цени по дни, свободни дати, блокирани дати, преместена резервация,
// календарът за гости.
//   node scripts/visual/calendar-more.mjs http://localhost:4174 [папка за снимки]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import { USER, TABLES } from './seed.mjs'

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const base = process.argv[2] || 'http://localhost:4174'
const shots = process.argv[3]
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
await mock('m022?data=0')
const day = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('en-CA')
}
const P1 = TABLES.properties[0].id

const browser = await chromium.launch({ channel: 'chrome' })
for (const width of [1440, 390]) {
  const L = (s) => `${width}px: ${s}`
  const wide = width > 700
  await mock('m023?block=1')
  const ctx = await browser.newContext({ viewport: { width, height: wide ? 900 : 844 }, locale: 'bg-BG', timezoneId: 'Europe/Sofia' })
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
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const axe = async () => {
    await page.addScriptTag({ content: axeSource })
    return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id}×${v.nodes.length} ${v.nodes[0]?.target}`))
  }
  const path = () => new URL(page.url()).pathname

  /* ---------- „Назад“ ---------- */
  await open('/bookings')
  await open('/calendar')
  await page.getByRole('button', { name: 'Нова резервация' }).first().click()
  await dialog.waitFor({ timeout: 8000 })
  await page.waitForTimeout(300)
  await page.goBack()
  await page.waitForTimeout(600)
  ok(L('„Назад“ затваря формата и оставя календара'), (await dialog.count()) === 0 && path() === '/calendar', path())
  await page.getByRole('button', { name: 'Нова резервация' }).first().click()
  await dialog.locator('input').first().waitFor({ timeout: 8000 })
  await dialog.getByPlaceholder('Иван Петров').fill('Незаписан')
  await page.goBack()
  await page.waitForTimeout(600)
  ok(L('„Назад“ не изхвърля незаписана форма'), (await dialog.count()) === 1 && path() === '/calendar')
  await page.goBack()
  await page.waitForTimeout(600)
  ok(L('и втори път също'), (await dialog.count()) === 1 && path() === '/calendar', path())
  await dialog.getByRole('button', { name: 'Отказ' }).click()
  await page.waitForTimeout(600)
  await page.goBack()
  await page.waitForTimeout(900)
  ok(L('след затваряне „Назад“ води към предишната страница'), path() === '/bookings', path())

  /* ---------- месецът ---------- */
  await open('/calendar')
  const bars = page.locator('[data-testid=bar]:visible')
  ok(L('лентите се виждат'), (await bars.count()) > 3, String(await bars.count()))
  const clash = await page.evaluate(() => {
    let bad = 0
    for (const week of document.querySelectorAll('[data-testid=week]')) {
      const r = [...week.querySelectorAll('[data-testid=bar]')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect())
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (r[i].left < r[j].right - 0.5 && r[j].left < r[i].right - 0.5 && r[i].top < r[j].bottom - 0.5 && r[j].top < r[i].bottom - 0.5) bad++
      const box = week.getBoundingClientRect()
      for (const x of r) if (x.bottom > box.bottom + 0.5 || x.right > box.right + 0.5) bad++
    }
    return bad
  })
  ok(L('никоя лента не лежи върху друга и не излиза от седмицата'), clash === 0, String(clash))
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid=week]')].map((w) => [...w.querySelectorAll('[data-testid=bar]')].filter((b) => b.offsetParent).map((b) => b.dataset.booking)))
  ok(L('една лента на резервация в седмица'), ids.every((w) => new Set(w).size === w.length))
  ok(L('блокираните дати личат'), wide ? (await bars.filter({ hasText: 'Блокирано' }).count()) >= 1 : (await page.locator('[data-testid=bar][data-booking="41000099-0000-4000-8000-000000000099"]:visible').count()) >= 1)
  if (wide) {
    ok(L('знак за плащане върху лентата и легенда'), (await page.locator('[data-testid=bar] [data-pay]').count()) >= 1 && /частично платено/.test(await page.locator('main').innerText()))
    await bars.first().click()
    ok(L('клик на лента отваря резервацията'), (await dialog.count()) === 1)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)
  } else {
    const first = await bars.first().boundingBox()
    ok(L('на телефон лентите са тънки черти'), first.height <= 8, String(first.height))
    await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2)
    await page.waitForTimeout(600)
    ok(L('докосване на чертата отваря деня или нова резервация'), (await dialog.count()) === 1)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)
  }
  ok(L('календар: без препълване'), (await overflow()) <= 0)
  let v = await axe()
  ok(L('календар: достъпност'), v.length === 0, v.join(' | '))
  if (shots) await page.screenshot({ path: `${shots}/month-all-${width}.png`, fullPage: true })

  /* ---------- един имот: цена и цени по дни ---------- */
  await page.getByLabel('Имот', { exact: true }).selectOption(P1)
  await page.waitForTimeout(900)
  ok(L('основната цена се вижда в дните без сезон и правило'), (await page.locator('[data-price=base]').count()) + (await page.locator('[data-testid=week] span.bg-accent-soft').count()) > 20)
  await mock('writes?clear=1')
  await page.getByRole('button', { name: 'Промени цени' }).click()
  const month = await page.evaluate(() => [...document.querySelectorAll('[data-day]')].map((c) => c.dataset.day))
  const a = month[20]
  const b = month[24]
  // докосване върху лента по време на избора избира деня, не отваря резервацията
  const anyBar = page.locator('[data-testid=bar]:visible').first()
  if (await anyBar.count()) {
    const box = await anyBar.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(300)
    ok(L('при избор на дни лентата не отваря резервация'), (await dialog.count()) === 0 && (await page.locator('[data-day][data-selected]').count()) === 1)
    await page.getByRole('status').getByRole('button', { name: 'Отказ' }).click()
    await page.getByRole('button', { name: 'Промени цени' }).click()
  }
  await page.locator(`[data-day="${b}"]`).click({ position: { x: 8, y: 8 } })
  ok(L('първият ден се маркира и чака втори'), (await page.locator('[data-day][data-selected]').count()) === 1 && (await dialog.count()) === 0)
  await page.locator(`[data-day="${a}"]`).click({ position: { x: 8, y: 8 } })
  await dialog.waitFor({ timeout: 8000 })
  await dialog.getByRole('button', { name: 'Запази цената' }).click()
  ok(L('без цена: съобщение, нищо не се записва'), /по-голяма от нула/.test(await dialog.innerText()) && (await writes()).length === 0)
  await dialog.getByLabel('Цена на нощувка (€)').fill('135')
  await dialog.getByLabel('Минимален престой (нощувки)').fill('3')
  await dialog.getByRole('button', { name: 'Запази цената' }).click()
  await page.waitForTimeout(900)
  const rule = (await writes()).find((x) => x.table === 'pricing_rules')
  ok(L('записва правило за периода (по ред, дори избран отзад напред)'), rule?.method === 'POST' && rule.body.start_date === a && rule.body.end_date === b && rule.body.price_per_night === 135 && rule.body.min_nights === 3 && rule.body.property_id === P1, JSON.stringify(rule))

  /* ---------- помненият период ---------- */
  await page.getByRole('button', { name: 'По имоти' }).click()
  await page.getByRole('button', { name: 'Напред с една седмица' }).click()
  await page.waitForTimeout(600)
  const range = await page.locator('span.text-base.font-bold').first().innerText()
  await open('/bookings')
  await open('/calendar')
  ok(L('„По имоти“ помни периода'), (await page.locator('span.text-base.font-bold').first().innerText()) === range, range)
  await page.getByLabel('Имот', { exact: true }).selectOption('all')
  await page.getByRole('button', { name: 'Днес', exact: true }).first().click()
  await page.waitForTimeout(900)
  const table = page.getByRole('table', { name: 'Календар по имоти' })
  const geometry = await table.evaluate((t) => {
    const cols = [...t.querySelectorAll('tbody tr')].filter((r) => r.querySelector('th[scope=row]')).map((r) => [...r.querySelectorAll('td')].reduce((s, c) => s + c.colSpan, 0))
    return cols
  })
  ok(L('„По имоти“: всеки ред покрива точно 28 половинки'), geometry.length >= 4 && geometry.every((n) => n === 28), geometry.join())
  ok(L('„По имоти“: без препълване на страницата'), (await overflow()) <= 0)
  if (shots) await page.screenshot({ path: `${shots}/rows-${width}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Месец', exact: true }).click()

  /* ---------- свободни дати ---------- */
  await page.getByRole('button', { name: 'Свободни дати' }).click()
  await dialog.locator('input[type=date]').first().fill(day(60))
  await dialog.locator('input[type=date]').nth(1).fill(day(63))
  await page.getByTestId('free-list').waitFor({ timeout: 8000 })
  await page.waitForTimeout(700)
  const reply = await page.getByTestId('free-reply').inputValue()
  ok(L('списък със свободните и готов отговор'), (await page.getByTestId('free-list').locator('li').count()) >= 2 && /За \d\d\.\d\d\.\d{4}/.test(reply) && /цена \d/.test(reply), reply)
  await dialog.locator('select').selectOption('en')
  ok(L('отговорът на английски'), /Hello!/.test(await page.getByTestId('free-reply').inputValue()))
  v = await axe()
  ok(L('свободни дати: достъпност'), v.length === 0, v.join(' | '))
  if (shots) await page.screenshot({ path: `${shots}/free-${width}.png` })
  await dialog.getByRole('button', { name: 'Резервирай' }).first().click()
  await page.getByRole('heading', { name: 'Нова резервация' }).waitFor({ timeout: 8000 })
  await page.waitForTimeout(500)
  ok(L('„Резервирай“ попълва имота, датите и гостите'), (await dialog.locator('input[type=date]').first().inputValue()) === day(60) && (await dialog.locator('input[type=date]').nth(1).inputValue()) === day(63) && (await dialog.getByLabel('Брой гости').inputValue()) === '2' && (await dialog.locator('select').first().inputValue()) !== '')
  await dialog.getByRole('button', { name: 'Отказ' }).click()
  await page.waitForTimeout(500)

  /* ---------- блокирани дати ---------- */
  await page.getByRole('button', { name: 'Блокирай дати' }).click()
  await page.getByRole('heading', { name: 'Блокиране на дати' }).waitFor({ timeout: 8000 })
  ok(L('при блокиране няма полета за гост и цена'), (await dialog.getByPlaceholder('Иван Петров').count()) === 0 && (await dialog.getByLabel('Обща цена (€)').count()) === 0)
  await dialog.locator('select').first().selectOption(P1)
  await dialog.locator('input[type=date]').first().fill(day(90))
  await dialog.locator('input[type=date]').nth(1).fill(day(93))
  await mock('writes?clear=1')
  await dialog.getByRole('button', { name: 'Блокирай дните' }).click()
  await page.waitForTimeout(900)
  const block = (await writes()).find((x) => x.table === 'bookings')
  ok(L('записва блокирани дати без гост и цена'), block?.body.is_block === true && block.body.total_price === null && block.body.guest_name === 'Блокирани дати' && block.body.property_id === P1, JSON.stringify(block))
  await open('/bookings')
  ok(L('в списъка с резервации блокираните ги няма'), !(await page.locator('main').innerText()).includes('Блокирани дати'))
  await open('/bookings?focus=41000099-0000-4000-8000-000000000099')
  await page.getByRole('heading', { name: 'Редакция на блокирани дати' }).waitFor({ timeout: 8000 })
  await dialog.getByRole('button', { name: 'Изтрий', exact: true }).click()
  ok(L('отблокирането пита ясно'), /Отблокиране на дните/.test(await dialog.innerText()))
  await open('/guests')
  ok(L('в „Гости“ ги няма'), !(await page.locator('main').innerText()).includes('Блокирани'))

  /* ---------- преместена от календар ---------- */
  await mock('m023?moved=1')
  await open('/')
  await page.getByText('Преместена от календар резервация').waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('таблото напомня за преместената'), (await page.getByText('Преместена от календар резервация').count()) === 1)
  await page.getByText('Преместена от календар резервация').click()
  await dialog.waitFor({ timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(600)
  ok(L('в резервацията: старите дати и какво да се провери'), /Датите са сменени от външния календар/.test(await dialog.innerText().catch(() => '')) && !(await dialog.locator('textarea').first().inputValue()).includes('преместена'))
  await mock('writes?clear=1')
  await dialog.getByRole('button', { name: 'Запази', exact: true }).click()
  await page.waitForTimeout(900)
  const saved = (await writes()).find((x) => x.table === 'bookings')
  ok(L('запис = прегледана: отметката изчезва, връзката остава'), saved?.body.notes === 'Импортирана от https://www.airbnb.com/calendar/ical/9.ics', JSON.stringify(saved?.body.notes))

  /* ---------- без миграция 023 ---------- */
  await mock('m023?missing=1')
  await page.evaluate(() => sessionStorage.clear())
  await open('/calendar')
  ok(L('без миграция 023: няма „Блокирай дати“, календарът работи'), (await page.getByRole('button', { name: 'Блокирай дати' }).count()) === 0 && (await bars.count()) > 3)
  await page.getByRole('button', { name: 'Нова резервация' }).first().click()
  await dialog.waitFor({ timeout: 8000 })
  await page.waitForTimeout(600)
  ok(L('без миграция 023: формата е само за резервация'), (await dialog.getByRole('button', { name: 'Блокирани дати' }).count()) === 0)
  await mock('m023')

  /* ---------- гост ---------- */
  const guest = await ctx.newPage()
  guest.on('pageerror', (e) => errors.push(e.message))
  await guest.goto(`${base}/stay/tihi-bryag?lang=bg`, { waitUntil: 'load' })
  await guest.waitForTimeout(1400)
  await guest.getByRole('button', { name: 'Откажи' }).click({ timeout: 800 }).catch(() => {})
  const q = guest.locator('#quote-section input[type=date]')
  const far = day(200)
  await q.nth(0).fill(far)
  await guest.waitForTimeout(900)
  ok(L('въведената дата води календара до нейния месец'), (await guest.locator('button.stay-day--end').count()) === 1)
  await guest.goto(`${base}/stay/tihi-bryag?lang=bg`, { waitUntil: 'load' })
  await guest.waitForTimeout(1400)
  // свободен ден, после ден след заета нощ → настаняването се мести и се обяснява
  const free = await guest.locator('button.stay-day:not([disabled]):not(.stay-day--busy)').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
  const days = guest.locator('button.stay-day')
  const states = await days.evaluateAll((els) => els.map((e) => ({ busy: e.className.includes('--busy'), past: e.className.includes('--past') })))
  let from = -1
  let to = -1
  for (let i = 0; i < states.length && to < 0; i++) {
    if (states[i].busy || states[i].past) continue
    const wall = states.findIndex((s, j) => j > i && s.busy)
    if (wall < 0) continue
    const after = states.findIndex((s, j) => j > wall && !s.busy && !s.past)
    if (after > 0) [from, to] = [i, after]
  }
  if (from >= 0) {
    await days.nth(from).click()
    await days.nth(to).click()
    await guest.waitForTimeout(500)
    ok(L('преместеното настаняване се обяснява'), /настаняването е преместено на/.test(await guest.locator('.stay').innerText()))
  } else ok(L('има заета нощ между два свободни дни в тестовите данни'), false, String(free.length))
  await guest.close()

  ok(L('няма грешки в страницата'), errors.length === 0, errors.join(' | '))
  await ctx.close()
}
await mock('m023')
await browser.close()
console.log(`calendar-more: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
