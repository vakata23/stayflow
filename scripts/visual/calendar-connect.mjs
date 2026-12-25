// „Свържи с моя календар“: от Календар и от Известия, включване, верни адреси за iPhone и Google, спиране, достъпност.
//   node scripts/visual/calendar-connect.mjs http://localhost:4174 [папка за снимки]
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { USER } from './seed.mjs'

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const base = process.argv[2] || 'http://localhost:4174'
const shots = process.argv[3]
let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`)
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 86400
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, role: 'authenticated', exp })}.sig`
const session = { access_token: token, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'r', user: USER }
const browser = await chromium.launch({ channel: 'chrome' })

for (const width of [375, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 812 }, locale: 'bg-BG' })
  await ctx.addInitScript((s) => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s))
    localStorage.setItem('stayflow.autoSetupSeen', '1')
  }, session)
  const page = await ctx.newPage()
  const errors = []
  const saves = []
  page.on('pageerror', (e) => errors.push(e.message))
  // „сървърът“ помни ключа, както Supabase
  let user = { ...USER }
  await page.route('**/auth/v1/user*', (route) => {
    if (route.request().method() === 'PUT') {
      const { data } = route.request().postDataJSON()
      saves.push(data.calendar_key)
      user = { ...user, user_metadata: { ...user.user_metadata, ...data } }
    }
    return route.fulfill({ json: user })
  })
  await page.goto(base + '/calendar', { waitUntil: 'load' })
  await page.getByRole('button', { name: 'Google и iPhone' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Включи връзката' }).click()
  const iphone = dialog.getByRole('link', { name: 'Добави в iPhone' })
  await iphone.waitFor()
  const href = await iphone.getAttribute('href')
  ok(`@${width}: ключът се записва в акаунта и е в адреса за iPhone`, saves.length === 1 && href === `webcal://${new URL(base).host}/api/my-calendar?u=${USER.id}&k=${saves[0]}&lang=bg`, href)
  const g = new URL(await dialog.getByRole('link', { name: 'Добави в Google Calendar' }).getAttribute('href'))
  ok(`@${width}: Google получава същия адрес`, g.host === 'www.google.com' && g.searchParams.get('cid') === href, g.href)
  ok(`@${width}: без хоризонтално препълване`, (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0)
  await page.waitForTimeout(500)
  await page.evaluate(axeSource)
  const v = await page.evaluate(async () => (await window.axe.run('[role="dialog"]')).violations.map((x) => x.id))
  ok(`@${width}: axe — 0 нарушения`, v.length === 0, v.join(', '))
  if (shots) await page.screenshot({ path: `${shots}/calendar-connect-${width}.png` })

  // друго устройство: старата сесия още не знае за ключа
  const other = await ctx.newPage()
  await other.route('**/auth/v1/user*', (route) => (route.request().method() === 'PUT' && saves.push('ново'), route.fulfill({ json: user })))
  await other.goto(base + '/notifications', { waitUntil: 'load' })
  const again = other.getByRole('button', { name: 'Включи връзката' })
  await other.getByText('Свържи с моя календар').waitFor()
  if (await again.isVisible()) await again.click()
  await other.getByRole('link', { name: 'Добави в iPhone' }).waitFor()
  ok(`@${width}: „Известия“ ползва същия ключ, без да го сменя`, saves.length === 1 && (await other.getByRole('link', { name: 'Добави в iPhone' }).getAttribute('href')) === href)
  await other.close()

  await dialog.getByRole('button', { name: 'Спри връзката' }).click()
  await dialog.getByRole('button', { name: 'Да, спри връзката' }).click()
  await dialog.getByRole('button', { name: 'Включи връзката' }).waitFor()
  ok(`@${width}: спирането маха ключа`, saves.length === 2 && saves[1] === null)
  ok(`@${width}: няма JS грешки`, errors.length === 0, errors.join(' | '))
  await ctx.close()
}
await browser.close()
console.log(`\n${pass} минали, ${fail} провалени`)
process.exit(fail ? 1 : 0)
