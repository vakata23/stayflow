// CORS за апликацията: само нейните два адреса, всичко друго минава непроменено.
import assert from 'node:assert/strict'
import handler from '../netlify/edge-functions/app-cors.js'

const context = { next: async () => new Response('ok', { status: 401, headers: { 'content-type': 'text/plain' } }) }
const call = (origin, method = 'GET') => handler(new Request('https://x.test/api/ical', { method, headers: origin ? { origin } : {} }), context)

assert.equal(await call(null), undefined)
assert.equal(await call('https://evil.example'), undefined)
assert.equal(await call('https://localhost.evil.example', 'OPTIONS'), undefined)
for (const origin of ['https://localhost', 'capacitor://localhost']) {
  const pre = await call(origin, 'OPTIONS')
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get('access-control-allow-origin'), origin)
  assert.match(pre.headers.get('access-control-allow-headers'), /authorization/)
  const res = await call(origin, 'POST')
  assert.equal(res.status, 401)
  assert.equal(res.headers.get('access-control-allow-origin'), origin)
  assert.equal(await res.text(), 'ok')
}
console.log('app-cors: всички проверки минаха')
