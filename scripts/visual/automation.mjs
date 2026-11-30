// Миграция 022 в браузър: няколко календара на имот, автоматични имейли (настройка, преглед, отметка за резервация),
// и поведението без миграцията (старият един адрес, нищо ново не се показва).
//   node scripts/visual/automation.mjs http://localhost:4174 [папка за снимки]
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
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
await mock('access?state=active')
await mock('hotel?on=0')
await mock('greece?on=0')
const writes = () => mock('writes')

const [P1, P2] = TABLES.properties.map((p) => p.id)
const browser = await chromium.launch({ channel: 'chrome' })
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const axe = async (page, include) => {
  await page.addScriptTag({ content: axeSource })
  return page.evaluate(async (sel) => (await window.axe.run(sel, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id + ' ' + v.nodes[0]?.target), include)
}

for (const width of [1440, 390]) {
  const L = (s) => `${width}px: ${s}`
  const ctx = await browser.newContext({ viewport: { width, height: width > 700 ? 900 : 844 }, locale: 'bg-BG', timezoneId: 'Europe/Sofia' })
  await ctx.addInitScript((s) => { localStorage.setItem('sb-localhost-auth-token', s); localStorage.setItem('stayflow.autoSetupSeen', '1') }, JSON.stringify(session))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const open = async (path) => {
    await page.goto(`${base}${path}`, { waitUntil: 'load' })
    await page.waitForTimeout(1500)
  }

  /* ---------- календари ---------- */
  const state = await mock('m022?data=1')
  await mock('writes?clear=1')
  await open(`/properties/${P2}`)
  const list = page.getByTestId('calendar-list')
  await list.waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('два календара с име и състояние'), (await list.locator('li').count()) === 2 && /Airbnb/.test(await list.innerText()) && /Последна синхронизация: \d\d\.\d\d\.\d{4}/.test(await list.innerText()) && /Грешка при последната синхронизация/.test(await list.innerText()), await list.innerText().catch(() => 'няма'))
  const add = page.getByRole('button', { name: 'Добави календар' })
  const url = page.getByPlaceholder('https://www.airbnb.com/calendar/ical/12345.ics?s=...')
  await url.fill('календар')
  await add.click()
  ok(L('непълен адрес: ясно съобщение, нищо не се записва'), (await page.getByText('Въведете пълен адрес, започващ с https://.').count()) === 1 && (await writes()).length === 0)
  await url.fill('https://www.airbnb.com/calendar/ical/123.ics')
  await add.click()
  ok(L('същият адрес втори път се отказва'), (await page.getByText('Този календар вече е добавен.').count()) === 1)
  await url.fill('https://example.com/vrbo.ics')
  await page.getByPlaceholder('Airbnb', { exact: true }).fill('Vrbo')
  await add.click()
  await page.waitForTimeout(600)
  let w = await writes()
  ok(L('добавяне записва ред в property_calendars'), w.some((x) => x.method === 'POST' && x.table === 'property_calendars' && x.body.url === 'https://example.com/vrbo.ics' && x.body.label === 'Vrbo' && x.body.property_id === P2), JSON.stringify(w))
  await mock('writes?clear=1')
  await page.getByRole('button', { name: 'Синхронизирай сега' }).click()
  await page.getByText(/Не се прочетоха: Booking\.com/).waitFor({ timeout: 8000 }).catch(() => {})
  w = await writes()
  ok(L('синхронизация: счупеният календар се назовава, другият се внася'), (await page.getByText(/Не се прочетоха: Booking\.com/).count()) === 1 && w.some((x) => x.method === 'POST' && x.table === 'bookings' && x.body.external_uid === 'mock-1'), JSON.stringify(w).slice(0, 300))
  ok(L('всеки календар записва кога и дали се е прочел'), w.filter((x) => x.method === 'PATCH' && x.table === 'property_calendars').map((x) => x.body.last_ok).sort().join() === 'false,true')
  await list.getByRole('button', { name: 'Премахни календара' }).first().click()
  ok(L('триенето иска потвърждение'), (await writes()).filter((x) => x.method === 'DELETE').length === 0 && (await list.getByRole('button', { name: 'Не', exact: true }).count()) === 1)
  await list.getByRole('button', { name: 'Премахни календара' }).first().click()
  await page.waitForTimeout(600)
  ok(L('след потвърждение се трие само календарът'), (await writes()).some((x) => x.method === 'DELETE' && x.table === 'property_calendars') && !(await writes()).some((x) => x.method === 'DELETE' && x.table === 'bookings'))
  ok(L('календари: достъпност'), (await axe(page, '[data-testid="calendar-list"]')).length === 0, (await axe(page, '[data-testid="calendar-list"]')).join())
  ok(L('календари: без хоризонтално препълване'), (await overflow(page)) <= 0)
  if (shots) await list.locator('xpath=ancestor::div[contains(@class,"card")][1]').screenshot({ path: `${shots}/calendars-${width}.png` }).catch(() => {})

  /* ---------- имейли: настройка ---------- */
  await mock('m022?data=0')
  await mock('writes?clear=1')
  await open(`/properties/${P1}`)
  const card = page.getByTestId('auto-messages')
  await card.waitFor({ timeout: 8000 }).catch(() => {})
  const box = card.getByRole('checkbox')
  ok(L('имейлите са изключени по подразбиране'), (await box.count()) === 1 && !(await box.isChecked()))
  ok(L('предупреждение, когато услугата не е свързана'), (await card.getByText('Изпращането на имейли още не е свързано').count()) === 1)
  await box.check()
  await card.locator('select').selectOption('el')
  await card.getByText('Преглед на имейлите').click()
  const preview = await card.getByTestId('auto-preview').innerText()
  ok(L('преглед на трите имейла на избрания език'), /Επιβεβαίωση κράτησης/.test(preview) && /Σας περιμένουμε/.test(preview) && /Ευχαριστούμε/.test(preview) && !/\{\w+\}/.test(preview), preview.slice(0, 200))
  ok(L('имейли: без хоризонтално препълване'), (await overflow(page)) <= 0)
  await card.getByRole('button', { name: 'Запази настройката' }).click()
  await card.getByText('Настройката е записана.').waitFor({ timeout: 8000 }).catch(() => {})
  const saved = (await writes()).find((x) => x.table === 'property_settings')
  ok(L('записва включено, език и от кога'), saved?.body.auto_messages === true && saved.body.message_lang === 'el' && Boolean(saved.body.auto_messages_since) && saved.body.property_id === P1 && !('base_price' in saved.body), JSON.stringify(saved))
  ok(L('имейли: достъпност'), (await axe(page, '[data-testid="auto-messages"]')).length === 0, (await axe(page, '[data-testid="auto-messages"]')).join())
  if (shots) await card.screenshot({ path: `${shots}/emails-${width}.png` })
  await mock('m022?data=1&mail=1')
  await open(`/properties/${P1}`)
  await card.waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('свързана услуга: без предупреждение, отметката е сложена'), (await card.getByText('Изпращането на имейли още не е свързано').count()) === 0 && (await card.getByRole('checkbox').isChecked()))

  /* ---------- имейли: резервация ---------- */
  const guestName = TABLES.bookings.find((b) => b.id === state.booking)?.guest_name
  await open('/bookings')
  await page.getByText(guestName).locator('visible=true').first().click()
  const mail = page.getByTestId('auto-mail')
  await mail.waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('в резервацията: какво е изпратено'), (await mail.count()) === 1 && /Потвърждение: изпратен на 20\.11\.2026/.test((await mail.innerText().catch(() => '')).replace(/ г\./g, '')), await mail.innerText().catch(() => `няма (${guestName})`))
  await mock('writes?clear=1')
  if (await mail.count()) {
    await mail.getByRole('checkbox').check()
    await page.waitForTimeout(500)
    ok(L('„не пращай“ се записва за тази резервация'), (await writes()).some((x) => x.method === 'PATCH' && x.table === 'bookings' && x.body.no_auto_messages === true && x.query.includes(state.booking)))
    ok(L('резервация: достъпност'), (await axe(page, '[data-testid="auto-mail"]')).length === 0)
  }

  /* ---------- без миграция 022 ---------- */
  await mock('m022?missing=1')
  await mock('writes?clear=1')
  await open(`/properties/${P2}`)
  ok(L('без миграция: старото поле с един адрес, без списък'), (await page.getByRole('button', { name: 'Запази адреса' }).count()) === 1 && (await page.getByTestId('calendar-list').count()) === 0 && (await url.inputValue()) === 'https://www.airbnb.com/calendar/ical/123.ics')
  ok(L('без миграция: картата за имейли я няма'), (await page.getByTestId('auto-messages').count()) === 0)
  await page.getByRole('button', { name: 'Синхронизирай сега' }).click()
  await page.getByText(/Добавени: 1/).waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('без миграция: синхронизацията работи както преди'), (await page.getByText(/Добавени: 1/).count()) === 1)
  await open('/bookings')
  await page.getByText(guestName).locator('visible=true').first().click()
  await page.waitForTimeout(900)
  ok(L('без миграция: в резервацията няма раздел за имейли'), (await page.getByTestId('auto-mail').count()) === 0 && (await page.getByRole('heading', { name: 'Прати на госта' }).count()) === 1)

  ok(L('няма грешки в страницата'), errors.length === 0, errors.join(' | '))
  await ctx.close()
}
await mock('m022?data=0')
await browser.close()
console.log(`automation: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
