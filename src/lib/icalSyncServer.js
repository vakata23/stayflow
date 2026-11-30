/**
 * Автоматичната синхронизация на сървъра: за всеки имот с въведен адрес за импорт тегли календара и прилага
 * същите правила като бутона (icalSync.js). Пише със service role. Имот без адрес не се пипа.
 */
import { parseIcs } from './ical.js'
import { runIcalSync, syncSummary } from './icalSync.js'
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

  // миграция 022: по няколко календара на имот; без нея — единственият адрес в properties.ical_url
  let calendars = null
  // най-отдавна невнасяните са първи — при малко време никой не чака с часове
  const calRes = await rest('property_calendars?select=id,property_id,url&order=last_synced_at.asc.nullsfirst&limit=1000')
  if (calRes.ok) calendars = await calRes.json()
  else {
    const listRes = await rest('properties?ical_url=not.is.null&select=id,ical_url&order=id.asc&limit=500')
    if (!listRes.ok) return { ...summary, error: 'Неуспешно четене на имотите.' }
    calendars = (await listRes.json()).map((p) => ({ id: null, property_id: p.id, url: p.ical_url }))
  }
  const all = calendars.map((c) => ({ ...c, url: String(c.url ?? '').trim() })).filter((c) => c.url)
  // без дневник (преди миграция 022): всяко пускане започва от различно място, за да стигне ред до всички
  const offset = all.length && !all[0].id ? Math.floor(started / 1_800_000) % all.length : 0
  const list = [...all.slice(offset), ...all.slice(0, offset)]
  const seen = new Set()
  const note = async (calendar, ok, result) => {
    if (calendar.id) await rest(`property_calendars?id=eq.${calendar.id}`, { method: 'PATCH', body: { last_synced_at: new Date(now()).toISOString(), last_ok: ok, last_result: result } })
  }

  for (const calendar of list) {
    if (now() - started > budgetMs) {
      summary.skipped++
      continue
    }
    if (!seen.has(calendar.property_id)) {
      seen.add(calendar.property_id)
      summary.properties++
    }
    const { url, property_id: propertyId } = calendar
    try {
      const feed = await fetchCalendar(url, lookup ? { lookup } : {})
      if (!feed.ok) {
        summary.failed++
        await note(calendar, false, feed.reason)
        continue
      }
      const db = {
        list: async () => {
          const res = await rest(`bookings?property_id=eq.${propertyId}&external_uid=not.is.null&select=id,external_uid,check_in,check_out,status,notes`)
          return res.ok ? { data: await res.json(), error: null } : { data: null, error: { message: `HTTP ${res.status}` } }
        },
        update: async (id, patch) => written(await rest(`bookings?id=eq.${id}`, { method: 'PATCH', body: patch })),
        insert: async (row) => written(await rest('bookings', { method: 'POST', body: row })),
        elsewhere: async (uids) => {
          const data = []
          for (let i = 0; i < uids.length; i += 40) {
            const list = uids.slice(i, i + 40).map((u) => encodeURIComponent(JSON.stringify(u))).join(',')
            const res = await rest(`bookings?property_id=neq.${propertyId}&external_uid=in.(${list})&select=external_uid,notes`)
            if (res.ok) data.push(...(await res.json()))
          }
          return { data }
        },
        moveCleaning: async (id, from, to) => {
          await rest(`cleaning_tasks?booking_id=eq.${id}&due_date=eq.${from}&status=neq.done`, { method: 'PATCH', body: { due_date: to } })
        },
        ownSameDates: async (from, to) => {
          const res = await rest(`bookings?property_id=eq.${propertyId}&external_uid=is.null&status=neq.cancelled&check_in=eq.${from}&check_out=eq.${to}&select=id&limit=1`)
          return res.ok && (await res.json()).length > 0
        },
      }
      const otherUrls = all.filter((c) => c.property_id === propertyId && c.url !== url).map((c) => c.url)
      const r = await runIcalSync(db, { propertyId, url, events: parseIcs(feed.text), today, otherUrls })
      await note(calendar, true, syncSummary(r))
      summary.added += r.added
      summary.updated += r.updated
      summary.cancelled += r.cancelled
      summary.conflicts += r.conflicts.length
    } catch {
      summary.failed++
      await note(calendar, false, 'error').catch(() => {})
    }
  }
  return summary
}
