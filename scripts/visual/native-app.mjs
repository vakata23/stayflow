// Апликацията за телефон, без телефон: същият код от https://localhost с имитация на Android моста (Capacitor).
//   npx vite build --mode native --outDir <папка>   с VITE_SUPABASE_URL=https://db.test VITE_SUPABASE_ANON_KEY=test
//   node scripts/visual/server.mjs <папка> 4176   и   node scripts/visual/native-app.mjs http://localhost:4176 [папка за снимки]
import { chromium } from 'playwright'
import { USER, TABLES } from './seed.mjs'
import cors from '../../netlify/edge-functions/app-cors.js'

const mock = process.argv[2] || 'http://localhost:4176'
const shots = process.argv[3]
const SITE = 'https://stayfloww.netlify.app'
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

async function open(logged) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, locale: 'bg-BG', timezoneId: 'Europe/Sofia' })
  await ctx.addInitScript(([s, logged]) => {
    if (logged) localStorage.setItem('sb-db-auth-token', JSON.stringify(s))
    localStorage.setItem('stayflow.autoSetupSeen', '1')
    window.calls = []
    const reply = (plugin, method, options) => {
      window.calls.push({ plugin, method, options })
      return Promise.resolve(method === 'writeFile' ? { uri: 'file:///cache/' + options.path } : {})
    }
    const p = (...names) => names.map((name) => ({ name, rtype: 'promise' }))
    window.androidBridge = { postMessage() {} }
    window.Capacitor = {
      PluginHeaders: [
        { name: 'App', methods: [...p('minimizeApp', 'removeListener'), { name: 'addListener', rtype: 'callback' }] },
        { name: 'Filesystem', methods: p('writeFile') },
        { name: 'Share', methods: p('share') },
      ],
      nativePromise: reply,
      nativeCallback: (plugin, method, options, cb) => { window.nativeBack = cb; return 'id' },
    }
  }, [session, logged])
  const api = []
  // екраните идват от телефона; базата и сайтът са другаде, а сайтът отговаря през истинската app-cors функция
  await ctx.route(/^https:\/\//, async (route) => {
    const r = route.request()
    const u = new URL(r.url())
    if (!['localhost', 'db.test', 'stayfloww.netlify.app'].includes(u.hostname)) return route.abort()
    const pass = async () => {
      const x = await route.fetch({ url: mock + u.pathname + u.search })
      return new Response(new Uint8Array(await x.body()), { status: x.status(), headers: Object.fromEntries(Object.entries(x.headers()).filter(([k]) => !/encoding|length/.test(k))) })
    }
    const out = async (res) => route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) })
    if (u.origin === 'https://localhost' && u.pathname.startsWith('/api/')) api.push('ГРЕШЕН АДРЕС ' + u.pathname)
    if (u.origin === SITE) {
      api.push(`${r.method()} ${u.pathname}`)
      const req = new Request(r.url(), { method: r.method(), headers: { origin: 'https://localhost' } })
      return out((await cors(req, { next: pass })) ?? (await pass()))
    }
    const res = await pass()
    // като истинската база: броят редове се чете и от друг адрес
    if (u.hostname === 'db.test') { res.headers.set('access-control-allow-origin', '*'); res.headers.set('access-control-expose-headers', 'content-range') }
    return out(res)
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  return { ctx, page, api, errors }
}
const go = (page, path) => page.goto('https://localhost' + path, { waitUntil: 'networkidle' })
const snap = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` })
const calls = (page, method) => page.evaluate((m) => window.calls.filter((c) => c.method === m), method)

{
  const { ctx, page, errors } = await open(false)
  await go(page, '/')
  ok('без вход апликацията отваря „Вход“, не рекламната страница', new URL(page.url()).pathname === '/login')
  ok('няма подкана „Сложи на телефона“ вътре в апликацията', (await page.getByText('Сложи StayFlow на телефона си').count()) === 0)
  ok('няма service worker', (await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))) === 0)
  ok('вход: без грешки', errors.length === 0, errors.join(' | '))
  await snap(page, 'login')
  await ctx.close()
}
{
  const { ctx, page, api, errors } = await open(true)
  const property = TABLES.properties[0]
  for (const path of ['/', '/calendar', '/bookings', '/properties', `/properties/${property.id}`, `/properties/${property.id}/setup`, '/earnings', '/guests']) {
    await go(page, path)
    const o = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    ok(`${path}: отваря се без странично скролване`, o <= 0 && (await page.locator('main, h1').count()) > 0, String(o))
    await snap(page, 'app' + path.replace(property.id, 'imot').replaceAll('/', '_'))
  }

  /* файл → „Сподели“ */
  await go(page, `/properties/${property.id}`)
  await page.getByRole('button', { name: 'Изтегли .ics файл' }).click()
  await page.waitForFunction(() => window.calls.some((c) => c.method === 'share'))
  const [file] = await calls(page, 'writeFile')
  ok('календарът се записва и отваря „Сподели“', /\.ics$/.test(file.options.path) && Buffer.from(file.options.data, 'base64').toString().startsWith('BEGIN:VCALENDAR'), file.options.path)
  ok('„Сподели“ получава същия файл', (await calls(page, 'share'))[0].options.files[0].endsWith(file.options.path))

  /* Airbnb / Booking: заявката отива на сайта с разрешение (предварителната OPTIONS е в scripts/test-app-cors.mjs) */
  const res = await page.evaluate(async (site) => (await fetch(`${site}/api/ical?url=x`, { headers: { Authorization: 'Bearer t' } })).status, SITE)
  ok('заявка към сайта минава проверката на браузъра (CORS)', res === 200 && api.includes('GET /api/ical'), String(res))
  ok('никоя заявка не отива към телефона', !api.some((a) => a.startsWith('ГРЕШЕН')), api.join(', '))

  /* връзка „в нов раздел“ → истинският сайт */
  const href = await page.evaluate(() => {
    const a = Object.assign(document.createElement('a'), { href: '/stay/x', target: '_blank' })
    document.body.append(a)
    a.addEventListener('click', (e) => e.preventDefault())
    a.click()
    return a.href
  })
  ok('страницата за гости се отваря от истинския сайт', href === `${SITE}/stay/x`, href)

  /* „Назад“ */
  await go(page, '/calendar')
  await page.click('.fab')
  await page.getByRole('dialog').waitFor()
  await page.waitForTimeout(300)
  await page.evaluate(() => window.nativeBack({ canGoBack: true }))
  await page.waitForTimeout(600)
  ok('„Назад“ затваря формата и остава в календара', (await page.getByRole('dialog').count()) === 0 && new URL(page.url()).pathname === '/calendar')
  await page.evaluate(() => window.nativeBack({ canGoBack: false }))
  ok('„Назад“ от първия екран прибира апликацията', (await calls(page, 'minimizeApp')).length === 1)
  ok('без JS грешки', errors.length === 0, errors.join(' | '))
  await ctx.close()
}
await browser.close()
console.log(`\nnative-app: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
