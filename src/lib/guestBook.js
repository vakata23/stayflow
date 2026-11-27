/**
 * Базата с гости: събира резервациите по човек (по телефон или имейл). Чиста логика — scripts/test-guest-book.mjs.
 * Отказаните не се броят. Заетости от външен календар без телефон и имейл („Reserved“) не са гости и се пропускат.
 */

/** Последните 9 цифри: „0888 123 456“ и „+359 888 123456“ са един и същи човек. */
export function phoneKey(phone) {
  const d = String(phone ?? '').replace(/\D/g, '')
  return d.length >= 8 ? d.slice(-9) : null
}
const emailKey = (email) => String(email ?? '').trim().toLowerCase() || null
const nameKey = (name) => String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const nights = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000))

/**
 * bookings: [{ id, property_id, guest_name, guest_phone, guest_email, check_in, check_out, total_price, status, external_uid }]
 * → [{ key, name, phone, email, stays, nights, total, upcoming, lastStay, lastBookingId, propertyIds }]
 * Подредба: първо тези с предстоящ или текущ престой (най-близкият отгоре), после по последен престой.
 */
export function buildGuests(bookings, today) {
  const byKey = new Map()
  const guests = []
  const sorted = [...(bookings ?? [])].filter((b) => b.status !== 'cancelled').sort((a, b) => a.check_in.localeCompare(b.check_in))
  for (const b of sorted) {
    const phone = phoneKey(b.guest_phone)
    const email = emailKey(b.guest_email)
    if (!phone && !email && b.external_uid) continue
    const name = nameKey(b.guest_name)
    if (!name) continue
    const keys = [phone && `p:${phone}`, email && `e:${email}`].filter(Boolean)
    if (!keys.length) keys.push(`n:${name}`)
    let g = keys.map((k) => byKey.get(k)).find(Boolean)
    if (!g) {
      g = { key: keys[0], name: '', phone: '', email: '', stays: 0, nights: 0, total: 0, upcoming: null, lastStay: null, lastBookingId: null, propertyIds: [] }
      guests.push(g)
    }
    for (const k of keys) byKey.set(k, g)
    // по-новата резервация дава актуалните данни
    g.name = String(b.guest_name).trim()
    g.phone = b.guest_phone || g.phone
    g.email = b.guest_email || g.email
    g.stays += 1
    g.nights += nights(b.check_in, b.check_out)
    g.total = Math.round((g.total + (Number(b.total_price) || 0)) * 100) / 100
    if (b.check_out >= today) g.upcoming ??= b.check_in
    if (b.check_in <= today) g.lastStay = b.check_in
    g.lastBookingId = b.id
    if (!g.propertyIds.includes(b.property_id)) g.propertyIds.push(b.property_id)
  }
  return guests.sort((a, b) => {
    if (a.upcoming && b.upcoming) return a.upcoming.localeCompare(b.upcoming)
    if (a.upcoming || b.upcoming) return a.upcoming ? -1 : 1
    return (b.lastStay ?? '').localeCompare(a.lastStay ?? '')
  })
}

export function searchGuests(guests, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return guests
  const digits = q.replace(/\D/g, '')
  return guests.filter(
    (g) => g.name.toLowerCase().includes(q) || g.email.toLowerCase().includes(q) || (digits.length >= 3 && g.phone.replace(/\D/g, '').includes(digits)),
  )
}

export const GUEST_CSV_HEADERS = ['Гост', 'Телефон', 'Имейл', 'Престои', 'Нощувки', 'Обща сума (€)', 'Последен престой', 'Следващ престой']
export const guestCsvRows = (guests) =>
  guests.map((g) => [g.name, g.phone, g.email, g.stays, g.nights, g.total.toFixed(2), g.lastStay ?? '', g.upcoming ?? ''])
