// „Кое е свободно от–до“: свободните имоти, цената и готовият отговор за госта. Чиста логика (scripts/test-calendar.mjs).
// Отговорът е документ към госта (български, гръцки, английски) и не се превежда като екран.
import { priceForDay } from './priceRules.js'
import { seasonForDay } from './seasonLogic.js'
import { periodsOverlap } from './dates.js'

export const REPLY_LANGS = ['bg', 'el', 'en']

export const nightsOf = (from, to) => {
  const out = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t < Date.parse(`${to}T00:00:00Z`) && out.length <= 366; t += 86400000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

/** Имотите без резервация или блокирани дати в периода, които побират гостите. */
export const freeProperties = (properties, bookings, from, to, guests) =>
  properties.filter(
    (p) => Number(p.max_guests ?? 1) >= guests && !bookings.some((b) => b.property_id === p.id && b.status !== 'cancelled' && periodsOverlap(from, to, b.check_in, b.check_out)),
  )

/**
 * Цената без офертите (пакетите): за всяка нощ правило за дати → сезон → основна цена, плюс таксата за почистване.
 * total е null, ако за някоя нощ няма цена. minNights — най-големият минимум сред нощите.
 */
export function stayPrice({ nights, rules = [], seasons = [], base = 0, cleaning = 0 }) {
  let sum = 0
  let minNights = 1
  for (const night of nights) {
    const hit = priceForDay(rules, night) ?? seasonForDay(seasons, night)
    const price = Number(hit ? hit.price_per_night : base)
    minNights = Math.max(minNights, Number(hit?.min_nights) || 1)
    if (!(price > 0)) return { total: null, minNights }
    sum += price
  }
  return { total: nights.length ? Math.round((sum + Number(cleaning || 0)) * 100) / 100 : null, minNights }
}

/** Стаите от един вид в един хотел се обединяват: „Двойна стая — 3 свободни, от 320 €“. */
export function groupOffers(items) {
  const groups = new Map()
  for (const item of items) {
    const key = item.property.parent_id ? `${item.property.parent_id}:${item.property.room_type || item.property.name}` : item.property.id
    const g = groups.get(key)
    if (!g) {
      groups.set(key, { ...item, key, count: 1, name: item.property.parent_id ? [item.hotel, item.property.room_type || item.property.name].filter(Boolean).join(' · ') : item.property.name })
      continue
    }
    g.count++
    if (item.total != null && (g.total == null || item.total < g.total)) Object.assign(g, { total: item.total, link: item.link, minNights: item.minNights })
  }
  return [...groups.values()]
}

const WORDS = {
  bg: { hello: 'Здравейте!', free: 'За {from} – {to} ({nights}), {guests}, свободни са:', none: 'За {from} – {to} ({nights}), {guests}, за съжаление няма свободно място.', night: ['нощувка', 'нощувки'], guest: ['гост', 'гости'], rooms: '{n} свободни', price: 'цена {x}', ask: 'цена при запитване', min: 'минимум {n} нощувки', bye: 'Пишете ми кое ви харесва.' },
  el: { hello: 'Γεια σας!', free: 'Για {from} – {to} ({nights}), {guests}, είναι διαθέσιμα:', none: 'Για {from} – {to} ({nights}), {guests}, δυστυχώς δεν υπάρχει διαθεσιμότητα.', night: ['διανυκτέρευση', 'διανυκτερεύσεις'], guest: ['επισκέπτης', 'επισκέπτες'], rooms: '{n} διαθέσιμα', price: 'τιμή {x}', ask: 'τιμή κατόπιν ερώτησης', min: 'ελάχιστο {n} διανυκτερεύσεις', bye: 'Γράψτε μου ποιο σας αρέσει.' },
  en: { hello: 'Hello!', free: 'For {from} – {to} ({nights}), {guests}, these are free:', none: 'For {from} – {to} ({nights}), {guests}, I am afraid nothing is free.', night: ['night', 'nights'], guest: ['guest', 'guests'], rooms: '{n} free', price: 'price {x}', ask: 'price on request', min: 'minimum {n} nights', bye: 'Let me know which one you like.' },
}
const dmy = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (m, k) => values[k] ?? m)

/** Готовият отговор. Имотите с по-голям минимален престой се отбелязват, а не се крият. */
export function replyText({ lang, from, to, guests, offers, owner = '' }) {
  const w = WORDS[lang] ?? WORDS.en
  const n = nightsOf(from, to).length
  const values = { from: dmy(from), to: dmy(to), nights: `${n} ${w.night[n === 1 ? 0 : 1]}`, guests: `${guests} ${w.guest[guests === 1 ? 0 : 1]}` }
  if (!offers.length) return [w.hello, fill(w.none, values), owner].filter(Boolean).join('\n')
  const lines = offers.map((o) => {
    const parts = [
      o.count > 1 ? fill(w.rooms, { n: o.count }) : null,
      o.total != null ? fill(w.price, { x: `${o.total.toFixed(2).replace(/\.00$/, '')} €` }) : w.ask,
      o.minNights > n ? fill(w.min, { n: o.minNights }) : null,
    ].filter(Boolean)
    return `• ${o.name} — ${parts.join(', ')}${o.link ? `\n  ${o.link}${o.link.includes('?') ? '&' : '?'}lang=${lang}` : ''}`
  })
  return [w.hello, fill(w.free, values), ...lines, w.bye, owner].filter(Boolean).join('\n')
}
