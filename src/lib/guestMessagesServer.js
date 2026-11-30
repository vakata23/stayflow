/**
 * Изпращането на автоматичните имейли (планирана функция, service role). Правилата са в autoMessages.js.
 * Едно съобщение не тръгва два пъти: първо се записва ред в guest_messages (уникален за резервация + вид) и чак тогава
 * се праща. Без миграция 022 или без ключ за имейли не прави нищо.
 */
import { addDays, composeEmail, dueKinds, inSendingHours, sofiaDate, MAX_ATTEMPTS } from './autoMessages.js'
import { sendEmail, oneLine } from './notificationAdapters.js'
import { guestFacingContact } from './profileLogic.js'

export const MAX_PER_RUN = 40
const chunks = (list, size = 80) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

export async function sendGuestMessages({ supabaseUrl, serviceKey, resendApiKey, resendFrom, appUrl, now = () => Date.now(), budgetMs = 20000 }) {
  const summary = { sent: 0, failed: 0, skipped: 0 }
  if (!supabaseUrl || !serviceKey) return { ...summary, error: 'Сървърът не е конфигуриран.' }
  if (!resendApiKey || !resendFrom) return { ...summary, idle: 'no_mail_key' }
  const started = now()
  if (!inSendingHours(started)) return { ...summary, idle: 'night' }
  const today = sofiaDate(started)

  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }
  const rest = (path, { method = 'GET', body, prefer } = {}) =>
    fetch(`${supabaseUrl}/rest/v1/${path}`, { method, headers: prefer ? { ...headers, Prefer: prefer } : headers, body: body ? JSON.stringify(body) : undefined })
  const read = async (path) => {
    const res = await rest(path)
    if (!res.ok) throw new Error(`HTTP ${res.status} ${path.split('?')[0]}`)
    return res.json()
  }
  const readIn = async (ids, path) => {
    const rows = []
    for (const part of chunks(ids)) rows.push(...(await read(path(part.join(',')))))
    return rows
  }

  const settingsRes = await rest('property_settings?auto_messages=eq.true&select=property_id,auto_messages_since,message_lang&limit=1000')
  if (!settingsRes.ok) return { ...summary, idle: 'not_ready' } // миграция 022 още не е пусната
  const settings = new Map((await settingsRes.json()).map((s) => [s.property_id, s]))
  if (!settings.size) return summary

  try {
    // настройка на хотел важи и за стаите му
    const properties = await readIn([...settings.keys()], (ids) => `properties?or=(id.in.(${ids}),parent_id.in.(${ids}))&select=id,name,parent_id,owner_id`)
    const byId = new Map(properties.map((p) => [p.id, p]))
    if (!byId.size) return summary
    const bookings = await readIn(
      [...byId.keys()],
      (ids) =>
        `bookings?property_id=in.(${ids})&status=eq.confirmed&no_auto_messages=eq.false&guest_email=not.is.null&check_out=gte.${addDays(today, -2)}` +
        '&select=id,property_id,guest_name,guest_email,source,status,check_in,check_out,created_at,guest_token,no_auto_messages&order=check_in.asc&limit=1000',
    )

    const due = []
    for (const booking of bookings) {
      const property = byId.get(booking.property_id)
      const setting = settings.get(property.id) ?? settings.get(property.parent_id)
      for (const kind of dueKinds({ booking, since: setting?.auto_messages_since, today })) due.push({ booking, property, setting, kind })
    }
    if (!due.length) return summary

    const logged = await readIn([...new Set(due.map((d) => d.booking.id))], (ids) => `guest_messages?booking_id=in.(${ids})&select=id,booking_id,kind,status,attempts`)
    const log = new Map(logged.map((m) => [`${m.booking_id}:${m.kind}`, m]))
    const pending = due.filter((d) => {
      const m = log.get(`${d.booking.id}:${d.kind}`)
      return !m || (m.status === 'failed' && m.attempts < MAX_ATTEMPTS)
    })
    if (!pending.length) return summary

    const ownerIds = [...new Set(pending.map((d) => d.property.owner_id))]
    const profiles = await readIn(ownerIds, (ids) => `profiles?id=in.(${ids})&select=id,user_id,full_name,company_name,phone`)
    const grants = await readIn(ownerIds, (ids) => `access_grants?profile_id=in.(${ids})&select=profile_id,status,active_until`)
    const admins = new Set((await read('app_admins?select=user_id')).map((a) => a.user_id))
    const owners = new Map()
    for (const profile of profiles) {
      const paid = admins.has(profile.user_id) || grants.some((g) => g.profile_id === profile.id && g.status === 'active' && (!g.active_until || g.active_until >= today))
      if (!paid) continue
      // отговорите на гостите отиват на имейла на профила; без него не пращаме
      const res = await fetch(`${supabaseUrl}/auth/v1/admin/users/${profile.user_id}`, { headers })
      const email = res.ok ? (await res.json())?.email : null
      if (email) owners.set(profile.id, { email, contact: guestFacingContact(profile) })
    }

    let attempted = 0
    for (const item of pending) {
      const owner = owners.get(item.property.owner_id)
      if (!owner || attempted >= MAX_PER_RUN || now() - started > budgetMs) {
        summary.skipped++
        continue
      }
      const claim = await claimMessage(rest, item, log.get(`${item.booking.id}:${item.kind}`))
      if (!claim) {
        summary.skipped++
        continue
      }
      attempted++
      try {
        const mail = composeEmail({ kind: item.kind, lang: item.setting.message_lang, booking: item.booking, property: item.property, contact: owner.contact, appUrl })
        await sendEmail({ apiKey: resendApiKey, from: resendFrom, to: item.booking.guest_email.trim(), subject: mail.subject, html: mail.html, text: mail.text, replyTo: owner.email })
        summary.sent++
        await rest(`guest_messages?id=eq.${claim}`, { method: 'PATCH', body: { status: 'sent', sent_at: new Date(now()).toISOString(), error: null } })
      } catch (err) {
        summary.failed++
        await rest(`guest_messages?id=eq.${claim}`, { method: 'PATCH', body: { status: 'failed', error: oneLine(err.message, 200) } })
      }
    }
    return summary
  } catch (err) {
    return { ...summary, error: oneLine(err.message, 200) }
  }
}

/** Заключва съобщението за това пускане; връща id на реда или null, ако друг вече го е взел. */
async function claimMessage(rest, { booking, kind }, previous) {
  const res = previous
    ? await rest(`guest_messages?id=eq.${previous.id}&status=eq.failed&attempts=eq.${previous.attempts}`, {
        method: 'PATCH',
        body: { status: 'sending', attempts: previous.attempts + 1 },
        prefer: 'return=representation',
      })
    : await rest('guest_messages', { method: 'POST', body: { booking_id: booking.id, kind }, prefer: 'return=representation' })
  if (!res.ok) return null // 409: вече има такъв ред
  const rows = await res.json().catch(() => [])
  return rows?.[0]?.id ?? null
}
