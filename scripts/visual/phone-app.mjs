// „Усеща се като приложение“ на 375 px: меню с имена, подкана за началния екран, без интернет (в приложението, без сесия,
// при вход, връщане на мрежата), нова резервация, без препълване и грешки, на 4 езика.
//   node scripts/visual/phone-app.mjs http://localhost:4174 [папка за снимки]
import { chromium } from 'playwright'
import { USER } from './seed.mjs'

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
async function open({ logged = true, lang = 'bg', installed = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, locale: 'bg-BG', timezoneId: 'Europe/Sofia' })
  await ctx.addInitScript(
    ([s, logged, lang, installed]) => {
      try {
        localStorage.setItem('stayflow.appLang', lang)
        if (logged) localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s))
        localStorage.setItem('stayflow.autoSetupSeen', '1')
      } catch {}
      if (installed) Object.defineProperty(navigator, 'standalone', { get: () => true })
    },
    [session, logged, lang, installed]
  )
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  return { ctx, page, errors }
}
const go = (page, path) => page.goto(base + path, { waitUntil: 'networkidle' })
const snap = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` })
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
const swReady = (page) => page.evaluate(async () => { await navigator.serviceWorker.ready; await new Promise((r) => setTimeout(r, 1500)) })

/* меню и бутони на 4 езика */
for (const lang of ['bg', 'el', 'mk', 'en']) {
  const { ctx, page, errors } = await open({ lang })
  for (const path of ['/', '/calendar', '/bookings']) {
    await go(page, path)
    ok(`${lang} ${path}: няма странично скролване`, (await overflow(page)) <= 0)
    const cut = await page.evaluate(() => [...document.querySelectorAll('.dock-label, main .btn')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim()))
    ok(`${lang} ${path}: имената в менюто и бутоните не са отрязани`, cut.length === 0, cut.join(' | '))
  }
  ok(`${lang}: без JS грешки`, errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/* подкана за началния екран */
{
  const { ctx, page } = await open()
  await go(page, '/')
  const card = page.getByRole('region', { name: 'Сложи StayFlow на телефона си' })
  ok('подканата се вижда на таблото', await card.isVisible())
  await card.getByText('На iPhone', { exact: true }).click()
  await card.getByText('На Android', { exact: true }).click()
  ok('стъпки за iPhone (Safari) и Android (Chrome)', /Safari/.test(await card.innerText()) && /Chrome/.test(await card.innerText()))
  await snap(page, 'podkana')
  // Chrome на Android предлага инсталиране → бутон „Инсталирай“
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true })
    e.prompt = () => (window.__asked = true)
    window.dispatchEvent(e)
  })
  await card.getByRole('button', { name: 'Инсталирай' }).click()
  ok('„Инсталирай“ отваря прозореца на Android и бутонът изчезва', (await page.evaluate(() => window.__asked)) === true && (await card.getByRole('button', { name: 'Инсталирай' }).count()) === 0)
  await card.getByRole('button', { name: 'Скрий подканата' }).click()
  await go(page, '/')
  ok('скрита веднъж, не се връща', (await card.count()) === 0)
  await ctx.close()

  const app = await open({ installed: true })
  await go(app.page, '/')
  ok('в инсталираното приложение подканата я няма', (await app.page.locator('#install-title').count()) === 0)
  await app.ctx.close()
}

/* без интернет: в приложението */
{
  const { ctx, page, errors } = await open()
  await go(page, '/calendar')
  await swReady(page)
  await ctx.setOffline(true)
  const bar = page.getByText('Няма интернет. Нищо ново няма да се зареди или запише, докато връзката не се върне.')
  await bar.waitFor({ timeout: 3000 }).catch(() => {})
  ok('спре ли мрежата, веднага се вижда лента „Няма интернет“', await bar.isVisible())
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.dock')
  ok('приложението се отваря и без мрежа, с лентата', await bar.isVisible())
  await page.waitForSelector('.alert', { timeout: 20000 }).catch(() => {})
  const text = await page.innerText('main')
  ok('грешката е на човешки език, без „Failed to fetch“', /Няма връзка\. Проверете интернета/.test(text) && !/Failed to fetch/.test(text))
  ok('без мрежа не твърди, че няма имоти', !/Първо добавете имот/.test(text))
  await snap(page, 'bez-internet')
  await page.goto(base + '/')
  await page.waitForTimeout(9000)
  const home = await page.innerText('main')
  ok('и таблото без мрежа не твърди, че няма имоти', /Няма интернет/.test(home) && !/добавете (първия|имот)/i.test(home))
  await snap(page, 'bez-internet-tablo')
  await page.goto(base + '/calendar')
  await bar.waitFor()
  await ctx.setOffline(false)
  const again = page.getByRole('button', { name: 'Обнови' })
  await again.waitFor({ timeout: 3000 }).catch(() => {})
  ok('върне ли се мрежата: „Връзката се върна.“ и „Обнови“', await again.isVisible())
  await again.click()
  await page.waitForLoadState('networkidle')
  ok('след „Обнови“ лентата я няма и календарът е зареден', (await bar.count()) === 0 && (await page.locator('[data-testid="bar"]').count()) > 0)
  ok('без интернет: без JS грешки', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/* без интернет: без сесия */
{
  const { ctx, page } = await open({ logged: false, installed: true })
  await go(page, '/login')
  await swReady(page)
  await ctx.setOffline(true)
  await page.fill('input[autocomplete=username]', 'a@b.bg')
  await page.fill('input[type=password]', 'xxxxxx')
  await page.getByRole('button', { name: 'Вход' }).click()
  await page.waitForSelector('.alert', { timeout: 20000 }).catch(() => {})
  ok('вход без мрежа: „Няма връзка…“ на български', /Няма връзка\. Проверете интернета/.test(await page.innerText('main')))
  await page.goto(base + '/').catch(() => {})
  await page.getByRole('heading', { name: 'Няма интернет' }).waitFor({ timeout: 5000 }).catch(() => {})
  ok('инсталирано, без сесия и без мрежа: екран „Няма интернет“, а не вход или въртене', await page.getByRole('heading', { name: 'Няма интернет' }).isVisible())
  await snap(page, 'bez-internet-bez-sesiya')
  await ctx.setOffline(false)
  await page.waitForURL('**/login', { timeout: 10000 }).catch(() => {})
  await page.waitForLoadState('networkidle')
  ok('върне ли се мрежата, продължава сам към вход', page.url().endsWith('/login'))
  await ctx.close()
}

/* нова резервация от плаващия бутон */
{
  const { ctx, page, errors } = await open()
  await go(page, '/calendar')
  await page.click('.fab')
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  ok('„+“ от календара отваря „Нова резервация“ без странично скролване', /Нова резервация/.test(await dialog.innerText()) && (await overflow(page)) <= 0)
  ok('„+“ остава в календара и попълва двете дати', new URL(page.url()).pathname === '/calendar' && (await dialog.locator('input[type=date]').evaluateAll((els) => els.slice(0, 2).every((e) => e.value))))
  ok('нова резервация: без JS грешки', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/* началната заставка: наша при собственика, празна в страниците за гости */
{
  const html = await (await fetch(base + '/')).text()
  ok('заставката е в самия HTML (вижда се преди JavaScript)', /<div id="root"><div[^>]*><img src="\/brand\/logo-horizontal\.png"/.test(html))
  const { ctx, page } = await open({ logged: false })
  await page.route('**/assets/*.js', (r) => r.abort())
  await page.goto(base + '/stay/tihi-bryag')
  ok('/stay/…: гостът не вижда нашето лого, докато се зарежда', (await page.locator('#root img').count()) === 0)
  await ctx.close()
}

await browser.close()
console.log(`\nphone-app: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
