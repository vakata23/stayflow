// Поправките от прегледа 2026-11-27 в браузър: цена при смяна на дати, избор на дати от календара, триене с потвърждение,
// плащане, което не се губи, остатък в „Прати на госта“, календар на деня, фактури, картата на госта на други езици.
//   node scripts/visual/review-fixes.mjs http://localhost:4174
import { chromium } from 'playwright'
import { USER } from './seed.mjs'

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
await fetch(`${base}/__mock/access?state=active`)
await fetch(`${base}/__mock/hotel?on=0`)
await fetch(`${base}/__mock/greece?on=0`)

const iso = (days) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toLocaleDateString('en-CA')
}

const browser = await chromium.launch({ channel: 'chrome' })
for (const width of [1440, 390]) {
  const L = (s) => `${width}px: ${s}`
  const ctx = await browser.newContext({ viewport: { width, height: width > 700 ? 900 : 844 }, locale: 'bg-BG', timezoneId: 'Europe/Sofia' })
  const errors = []

  /* ---------- гост ---------- */
  const guest = await ctx.newPage()
  guest.on('pageerror', (e) => errors.push(e.message))
  await guest.goto(`${base}/stay/tihi-bryag`, { waitUntil: 'load' })
  await guest.waitForTimeout(1500)
  await guest.getByRole('button', { name: 'Откажи' }).click().catch(() => {})
  const dates = guest.locator('#quote-section input[type=date]')
  await dates.nth(0).fill(iso(200))
  await dates.nth(1).fill(iso(203))
  await guest.locator('#quote-section form').first().locator('button[type=submit]').click()
  await guest.locator('.stay-quote').waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('цена се показва за избраните дати'), (await guest.locator('.stay-quote').count()) === 1)
  await dates.nth(1).fill(iso(220))
  await guest.waitForTimeout(300)
  ok(L('смяна на датата скрива старата цена и формата за заявка'), (await guest.locator('.stay-quote').count()) === 0 && (await guest.getByRole('button', { name: 'Изпрати заявка' }).count()) === 0)
  await guest.locator('#quote-section form').first().locator('button[type=submit]').click()
  await guest.locator('.stay-quote').waitFor({ timeout: 8000 }).catch(() => {})
  await guest.locator('#quote-section input[type=number]').fill('3')
  await guest.waitForTimeout(300)
  ok(L('смяна на гостите също скрива цената'), (await guest.locator('.stay-quote').count()) === 0)
  await dates.nth(0).fill(iso(-10))
  await dates.nth(1).fill(iso(-8))
  await guest.locator('#quote-section form').first().locator('button[type=submit]').click()
  await guest.waitForTimeout(300)
  ok(L('минали дати: ясно съобщение'), /Датата на настаняване е минала/.test(await guest.locator('#quote-section').innerText()))
  await dates.nth(0).fill('')
  await dates.nth(1).fill('')

  const next = guest.getByRole('button', { name: 'Следващи месеци' })
  const prev = guest.getByRole('button', { name: 'Предишни месеци' })
  for (let i = 0; i < 18 && !(await prev.isDisabled()); i++) await prev.click()
  ok(L('календарът има стрелки; назад от текущия месец е изключено'), (await next.count()) === 1 && (await guest.getByRole('button', { name: 'Предишни месеци' }).isDisabled()))
  for (let i = 0; i < 6; i++) await next.click()
  await guest.waitForTimeout(500)
  const free = guest.locator('button.stay-day:not([disabled])')
  await free.nth(2).click()
  await free.nth(5).click()
  await guest.waitForTimeout(300)
  const [a, b] = [await dates.nth(0).inputValue(), await dates.nth(1).inputValue()]
  ok(L('две докосвания в календара попълват настаняване и напускане'), Boolean(a) && Boolean(b) && b > a, `${a} → ${b}`)
  ok(L('гост: няма хоризонтално препълване'), (await guest.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0)

  /* ---------- картата на госта на английски ---------- */
  await guest.goto(`${base}/guest/21111111-0000-4000-8000-000000000001?lang=en`, { waitUntil: 'load' })
  await guest.waitForTimeout(900)
  const card = await guest.locator('body').innerText()
  ok(L('картата на госта на английски'), /Access code/i.test(card) && /Welcome!/.test(card) && !/Код за достъп|Добре дошли/.test(card), card.slice(0, 160))
  await guest.locator('select').first().selectOption('el')
  await guest.waitForTimeout(300)
  ok(L('изборът на език сменя картата на гръцки'), /Καλώς ήρθατε/.test(await guest.locator('body').innerText()))
  const personal = async (n) => {
    await guest.goto(base + '/guest/b/aaaaaaaa-0000-4000-8000-00000000000' + n + '?lang=bg', { waitUntil: 'load' })
    await guest.waitForTimeout(800)
    return guest.locator('body').innerText()
  }
  let t = await personal(1)
  ok(L('лична връзка около престоя: Wi-Fi и код се виждат'), /4821/.test(t) && /TihiBryag/.test(t))
  t = await personal(2)
  ok(L('лична връзка рано: без код, с обяснение и дата'), !/4821|TihiBryag/.test(t) && /7 дни преди настаняването ви \(10 юли\)/.test(t), t.slice(0, 260))
  t = await personal(3)
  ok(L('лична връзка след престоя: без код'), !/4821|TihiBryag/.test(t) && /Престоят приключи/.test(t))
  t = await personal(9)
  ok(L('непозната връзка → не е намерена'), /Страницата не е намерена/.test(t))
  await guest.close()

  /* ---------- собственик ---------- */
  const owner = await ctx.newPage()
  owner.on('pageerror', (e) => errors.push(e.message))
  await owner.addInitScript((s) => { try { localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)); localStorage.setItem('stayflow.autoSetupSeen', '1'); localStorage.setItem('stayflow.consent', JSON.stringify({ v: 1, choice: 'necessary', at: new Date().toISOString() })); localStorage.setItem('stayflow.appLang', 'bg'); localStorage.removeItem('stayflow.stayLang') } catch {} }, session)
  await fetch(`${base}/__mock/writes?clear=1`)
  await owner.waitForTimeout(500)
  await owner.goto(`${base}/bookings`, { waitUntil: 'load' })
  await owner.waitForTimeout(1500)
  await owner.getByPlaceholder('Име, телефон или имейл').fill('Мария Петрова')
  await owner.waitForTimeout(300)
  await owner.locator('main').getByText('Мария Петрова', { exact: false }).locator('visible=true').first().click()
  const title = owner.locator('h2', { hasText: 'Редакция на резервация' })
  await title.waitFor({ timeout: 8000 })
  await owner.waitForTimeout(700)

  await owner.getByRole('button', { name: 'Изтрий', exact: true }).click()
  const dialog = owner.getByRole('alertdialog')
  ok(L('„Изтрий“ пита и не трие веднага'), (await dialog.count()) === 1 && !(await (await fetch(`${base}/__mock/writes`)).json()).some((w) => /DELETE/i.test(JSON.stringify(w))))
  ok(L('въпросът назовава госта и казва, че не се връща'), /Мария Петрова/.test(await dialog.innerText()) && /не може да се върне/.test(await dialog.innerText()))
  await owner.getByRole('button', { name: 'Не изтривай' }).click()
  ok(L('„Не изтривай“ затваря въпроса'), (await dialog.count()) === 0)

  await owner.getByPlaceholder('0.00').last().fill('150')
  await owner.getByRole('button', { name: 'Запази', exact: true }).click()
  await owner.waitForTimeout(600)
  ok(L('написана, но недобавена сума спира „Запази“ с обяснение'), (await title.count()) === 1 && /не е добавена/.test(await owner.getByRole('alert').first().innerText()))
  ok(L('грешката е на екрана'), await owner.getByRole('alert').first().evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight }))
  await owner.mouse.click(5, 5)
  await owner.waitForTimeout(300)
  ok(L('клик встрани не затваря форма с написано в нея'), (await title.count()) === 1)
  await owner.keyboard.press('Escape')
  await owner.waitForTimeout(300)
  ok(L('Esc също не я затваря'), (await title.count()) === 1)
  await owner.getByRole('button', { name: 'Отказ', exact: true }).click()
  await owner.waitForTimeout(400)
  ok(L('„Отказ“ затваря'), (await title.count()) === 0)

  await owner.waitForTimeout(500)

  await owner.goto(`${base}/calendar`, { waitUntil: 'load' })
  await owner.waitForTimeout(1500)
  const todayCell = owner.locator('.grid-cols-7 span.bg-accent').first()
  await todayCell.click()
  await owner.waitForTimeout(500)
  const modal = owner.getByRole('dialog')
  ok(L('зает ден в календара отваря списък с резервациите'), (await modal.count()) === 1 && /Резервации за деня/.test(await modal.innerText()) && (await modal.locator('li').count()) >= 1)
  ok(L('от списъка може и нова резервация'), (await modal.getByRole('button', { name: 'Нова резервация' }).count()) === 1)
  await owner.keyboard.press('Escape')
  await owner.waitForTimeout(500)
  await owner.getByRole('button', { name: 'Следващ месец' }).click()
  const shown = await owner.locator('span.text-base.font-bold').first().innerText()
  await owner.waitForTimeout(500)
  await owner.goto(`${base}/bookings`, { waitUntil: 'load' })
  await owner.waitForTimeout(500)
  await owner.goto(`${base}/calendar`, { waitUntil: 'load' })
  await owner.waitForTimeout(1200)
  ok(L('календарът помни месеца след връщане'), (await owner.locator('span.text-base.font-bold').first().innerText()) === shown, shown)
  /* график по имоти */
  await owner.getByRole('button', { name: 'Днес', exact: true }).click().catch(() => {})
  await owner.getByRole('button', { name: 'По имоти' }).click()
  await owner.waitForTimeout(1200)
  const table = owner.getByRole('table', { name: 'Календар по имоти' })
  ok(L('„По имоти“: таблица с ред за всеки имот и 14 дни'), (await table.count()) === 1 && (await table.locator('thead th').count()) === 15 && (await table.locator('tbody tr').count()) >= 4)
  ok(L('в таблицата има ленти на резервации и ред „Свободни“'), (await table.locator('tbody button').count()) >= 1 && /Свободни/.test(await table.innerText()))
  await table.locator('td[aria-label]').first().click()
  await title.or(owner.locator('h2', { hasText: 'Нова резервация' })).first().waitFor({ timeout: 8000 }).catch(() => {})
  ok(L('празна клетка отваря нова резервация с попълнен имот и дата'), (await owner.locator('h2', { hasText: 'Нова резервация' }).count()) === 1 && (await owner.locator('input[type=date]').first().inputValue()) !== '')
  await owner.getByRole('button', { name: 'Отказ', exact: true }).click()
  await owner.waitForTimeout(500)
  await owner.goto(`${base}/calendar`, { waitUntil: 'load' })
  await owner.waitForTimeout(1200)
  ok(L('изгледът „По имоти“ се помни'), (await owner.getByRole('table', { name: 'Календар по имоти' }).count()) === 1)
  ok(L('„По имоти“: страницата не се препълва (таблицата се плъзга вътре)'), (await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0)
  await owner.getByRole('button', { name: 'Месец', exact: true }).click()

  /* гости */
  await owner.waitForTimeout(500)
  await owner.goto(`${base}/guests`, { waitUntil: 'load' })
  await owner.waitForTimeout(1500)
  const items = owner.locator('main ul.space-y-3 > li')
  ok(L('„Гости“: списък с гости'), (await items.count()) >= 5, String(await items.count()))
  await owner.getByPlaceholder('Име, телефон или имейл').fill('петрова')
  await owner.waitForTimeout(300)
  ok(L('„Гости“: търсене по име'), (await items.count()) === 1 && /Мария Петрова/.test(await items.first().innerText()), JSON.stringify([await items.count(), await items.first().innerText()]))
  const hrefs = await items.first().locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  ok(L('„Гости“: обаждане, WhatsApp, Viber и връзка към резервацията'), hrefs.some((h) => h.startsWith('tel:+359881001037')) && hrefs.includes('https://wa.me/359881001037') && hrefs.some((h) => h.startsWith('viber://chat?number=%2B359881001037')) && hrefs.some((h) => h.startsWith('/bookings?focus=')), hrefs.join(' '))
  const [dl] = await Promise.all([owner.waitForEvent('download'), owner.getByRole('button', { name: 'Експорт CSV' }).click()])
  ok(L('„Гости“: CSV'), dl.suggestedFilename() === 'gosti.csv')
  ok(L('„Гости“: няма хоризонтално препълване'), (await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0)

  ok(L('собственик: няма хоризонтално препълване'), (await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0)
  ok(L('няма JS грешки'), errors.length === 0, errors.join(' | '))
  await ctx.close()
}
await browser.close()
console.log(`review-fixes: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
