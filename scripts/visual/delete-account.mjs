// Изтриване на акаунт: публичен адрес, вход и връщане, парола и отметка, екран „изтрит“, собственик на пауза, 4 езика, достъпност.
//   node scripts/visual/delete-account.mjs http://localhost:4174 [папка за снимки]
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

async function open(path, { signedIn = false, width = 375, lang = 'bg' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 812 }, isMobile: width < 900, hasTouch: width < 900, locale: 'bg-BG' })
  await ctx.addInitScript(([s, signed, lang]) => {
    if (sessionStorage.getItem('ready')) return
    sessionStorage.setItem('ready', '1')
    if (signed) localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s))
    localStorage.setItem('stayflow.autoSetupSeen', '1')
    localStorage.setItem('stayflow.appLang', lang)
  }, [session, signedIn, lang])
  const page = await ctx.newPage()
  page.errors = []
  page.calls = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  page.on('request', (r) => /storage\/v1|delete_my_account|grant_type=password/.test(r.url()) && page.calls.push(r.url()))
  await page.goto(base + path, { waitUntil: 'load' })
  await page.waitForTimeout(900)
  return page
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
const axe = async (page) => {
  await page.evaluate(axeSource)
  return page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map((v) => v.id).join())
}
const submit = (page) => page.getByRole('button', { name: 'Изтрий акаунта завинаги' }).click()

/* ---- без вход: какво се трие, вход и връщане ---- */
let page = await open('/delete-account')
ok('публично: обяснява какво се изтрива, без форма', (await page.getByText('Изтриват се веднага и завинаги').isVisible()) && (await page.locator('form').count()) === 0)
await page.getByRole('link', { name: 'Вход', exact: true }).click()
await page.locator('input[type=password]').fill('parola123')
await page.locator('input[autocomplete=username]').fill('a@example.bg')
await page.getByRole('button', { name: 'Вход', exact: true }).click()
await page.waitForURL('**/delete-account', { timeout: 5000 }).catch(() => {})
ok('след вход се връща на изтриването', new URL(page.url()).pathname === '/delete-account', page.url())

/* ---- влязъл: от „Профил“ до края ---- */
page = await open('/profile', { signedIn: true })
await page.getByRole('link', { name: 'Изтриване на акаунта' }).click()
await page.locator('form').waitFor()
if (shots) await page.screenshot({ path: `${shots}/delete-form.png`, fullPage: true })
ok('без препълване на 375 px', !(await overflow(page)))
ok('достъпност (axe)', (await axe(page)) === '', await axe(page))
await submit(page)
await page.locator('input[type=password]').fill('parola123')
await submit(page)
ok('без парола или без отметка нищо не се праща', page.calls.length === 0, page.calls.join())
await page.getByRole('checkbox').check()

await page.route('**/auth/v1/token**', (r) => r.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"invalid_credentials","message":"Invalid login credentials"}' }))
await submit(page)
await page.getByText('Грешна парола').waitFor()
ok('грешна парола: нито файл, нито акаунт е пипнат', !page.calls.some((u) => /storage|delete_my_account/.test(u)))
await page.unroute('**/auth/v1/token**')

await page.route('**/rpc/delete_my_account', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"x"}' }))
await submit(page)
await page.getByText('Изтриването не завърши').waitFor()
ok('сървърна грешка: казва, че акаунтът още съществува, и остава влязъл', await page.evaluate(() => !!localStorage.getItem('sb-localhost-auth-token')))
await page.unroute('**/rpc/delete_my_account')

page.calls.length = 0
await submit(page)
await page.getByText('Акаунтът и данните в него са изтрити.').waitFor()
const order = page.calls.map((u) => (/token/.test(u) ? 'вход' : /storage/.test(u) ? 'файлове' : 'акаунт'))
ok('редът е: вход, файлове (3 места), акаунт', order.join() === 'вход,файлове,файлове,файлове,акаунт', order.join())
ok('сесията е изчистена', await page.evaluate(() => !localStorage.getItem('sb-localhost-auth-token')))
if (shots) await page.screenshot({ path: `${shots}/delete-done.png` })
ok('няма JS грешки', page.errors.length === 0, page.errors.join(' | '))

/* ---- собственик на пауза ---- */
await fetch(`${base}/__mock/access?state=expired`)
page = await open('/', { signedIn: true })
await page.getByRole('link', { name: 'Изтриване на акаунта' }).click()
ok('и собственик на пауза стига до формата', await page.locator('form').waitFor({ timeout: 5000 }).then(() => true, () => false))
await fetch(`${base}/__mock/access?state=active`)

/* ---- езици и компютър ---- */
for (const lang of ['en', 'el', 'mk']) {
  page = await open('/delete-account', { signedIn: true, lang })
  const text = await page.locator('main .card').innerText()
  ok(`${lang}: преведено, без препълване`, !/Изтрий|Разбирам, че|законът/.test(text) && !(await overflow(page)), text.slice(0, 40))
}
page = await open('/delete-account', { signedIn: true, width: 1440 })
ok('1440 px: без препълване', !(await overflow(page)))

await browser.close()
console.log(`delete-account: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
