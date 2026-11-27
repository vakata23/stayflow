/**
 * Теглене на чужд .ics адрес от сървъра, без да стане отворено прокси: само http(s) на обичайните портове, никакви
 * вътрешни/частни адреси (проверяват се и след всяко пренасочване), ограничено време и размер. Само сървърен код.
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export const MAX_BYTES = 2_000_000
export const TIMEOUT_MS = 8000
const MAX_HOPS = 4

export function isPrivateAddress(ip) {
  const v = String(ip).toLowerCase()
  if (isIP(v) === 4) {
    const [a, b] = v.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))
  }
  if (isIP(v) === 6) {
    // само глобалните адреси (2000::/3) са позволени
    return !/^[23]/.test(v)
  }
  return true
}

async function checkTarget(url, lookup) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'protocol'
  if (url.port && url.port !== '80' && url.port !== '443') return 'blocked'
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host === 'localhost' || /\.(localhost|local|internal|home|lan)$/.test(host)) return 'blocked'
  if (isIP(host)) return isPrivateAddress(host) ? 'blocked' : null
  let addresses
  try {
    addresses = await lookup(host, { all: true })
  } catch {
    return 'unreachable'
  }
  if (!addresses.length) return 'unreachable'
  return addresses.some((a) => isPrivateAddress(a.address)) ? 'blocked' : null
}

async function readLimited(res) {
  if (!res.body?.getReader) {
    const text = await res.text()
    return text.length > MAX_BYTES ? null : text
  }
  const reader = res.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** → { ok:true, text } или { ok:false, reason: 'invalid'|'protocol'|'blocked'|'unreachable'|'status'|'too_large'|'not_calendar', status? } */
export async function fetchCalendar(address, { lookup = dnsLookup } = {}) {
  let url
  try {
    url = new URL(address)
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const problem = await checkTarget(url, lookup)
      if (problem) return { ok: false, reason: problem }
      const res = await fetch(url.toString(), { headers: { 'User-Agent': 'StayFlow-PMS/1.0' }, redirect: 'manual', signal })
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location')
        if (!next) return { ok: false, reason: 'status', status: res.status }
        url = new URL(next, url)
        continue
      }
      if (!res.ok) return { ok: false, reason: 'status', status: res.status }
      const text = await readLimited(res)
      if (text == null) return { ok: false, reason: 'too_large' }
      // и краят трябва да го има: отрязан календар не бива да отменя резервации
      if (!text.includes('BEGIN:VCALENDAR') || !text.includes('END:VCALENDAR')) return { ok: false, reason: 'not_calendar' }
      return { ok: true, text }
    }
    return { ok: false, reason: 'unreachable' }
  } catch {
    return { ok: false, reason: 'unreachable' }
  }
}
