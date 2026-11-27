/**
 * Автоматичната синхронизация на сървъра: за всеки имот с въведен адрес за импорт тегли календара и прилага
 * същите правила като бутона (icalSync.js). Пише със service role. Имот без адрес не се пипа.
 */
import { parseIcs } from './ical.js'
import { runIcalSync } from './icalSync.js'
import { fetchCalendar } from './safeCalendarFetch.js'

export async function syncAllCalendars({ supabaseUrl, serviceKey, today, budgetMs = 20000, lookup, now = () => Date.now() }) {
  const summary = { properties: 0, added: 0, updated: 0, cancelled: 0, conflicts: 0, failed: 0, skipped: 0 }
  if (!supabaseUrl || !serviceKey) return { ...summary, error: 'Сървърът не е конфигуриран.' }
  const started = now()
  const rest = (path, { method = 'GET', body } = {}) =>
    fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method,
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: body ? JSON.stringify(body) : undefined,
    })
  const written = async (res) => (res.ok ? { error: null } : { error: (await res.json().catch(() => null)) ?? { message: `HTTP ${res.status}` } })

  const listRes = await rest('properties?ical_url=not.is.null&select=id,ical_url&order=id.asc&limit=500')
  if (!listRes.ok) return { ...summary, error: 'Неуспешно четене на имотите.' }
  const all = (await listRes.json()).filter((p) => String(p.ical_url).trim())
  // при много имоти и малко време всяко пускане започва от различно място, за да стигне ред до всички
  const offset = all.length ? Math.floor(started / 1_800_000) % all.length : 0
  const list = [...all.slice(offset), ...all.slice(0, offset)]

  for (const property of list) {
    if (now() - started > budgetMs) {
      summary.skipped++
      continue
    }
    summary.properties++
    const url = String(property.ical_url).trim()
    try {
      const feed = await fetchCalendar(url, lookup ? { lookup } : {})
      if (!feed.ok) {
        summary.failed++
        continue
      }
      const db = {
        list: async () => {
          const res = await rest(`bookings?property_id=eq.${property.id}&external_uid=not.is.null&select=id,external_uid,check_in,check_out,status,notes`)
          return res.ok ? { data: await res.json(), error: null } : { data: null, error: { message: `HTTP ${res.status}` } }
        },
        update: async (id, patch) => written(await rest(`bookings?id=eq.${id}`, { method: 'PATCH', body: patch })),
        insert: async (row) => written(await rest('bookings', { method: 'POST', body: row })),
      }
      const r = await runIcalSync(db, { propertyId: property.id, url, events: parseIcs(feed.text), today })
      summary.added += r.added
      summary.updated += r.updated
      summary.cancelled += r.cancelled
      summary.conflicts += r.conflicts.length
    } catch {
      summary.failed++
    }
  }
  return summary
}
