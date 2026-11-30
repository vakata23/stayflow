/**
 * Автоматичните имейли до гостите — чиста логика (без база и мрежа): кое съобщение е дължимо и какъв е текстът му.
 * Текстовете са документи към госта (български, гръцки, английски) и не се превеждат като екран.
 * Тества се в scripts/test-guest-messages.mjs. Изпращането е в guestMessagesServer.js.
 */
import { buildContext, renderTemplate } from './messageTemplates.js'
import { escapeHtml, oneLine } from './notificationAdapters.js'
import { guestLink } from './guestLink.js'

export const AUTO_KINDS = ['confirm', 'before_arrival', 'after_stay']
export const AUTO_LANGS = ['bg', 'el', 'en']
export const LANG_NAMES = { bg: 'Български', el: 'Ελληνικά', en: 'English' }
export const MAX_ATTEMPTS = 3
export const SEND_FROM_HOUR = 8
export const SEND_TO_HOUR = 20
const PLATFORMS = new Set(['airbnb', 'booking']) // гостът пише с платформата, не с нас

export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
export const sofiaDate = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date(value))
export const sofiaHour = (value) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', hour: '2-digit', hourCycle: 'h23' }).format(new Date(value)))
export const inSendingHours = (value) => sofiaHour(value) >= SEND_FROM_HOUR && sofiaHour(value) < SEND_TO_HOUR

export const isEmail = (v) => /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']{2,}$/.test(String(v ?? '').trim()) && String(v).trim().length <= 200

/** Изобщо подлежи ли резервацията на автоматични имейли. */
export const canReceive = (booking) =>
  booking?.status === 'confirmed' && !booking.no_auto_messages && !PLATFORMS.has(booking.source) && isEmail(booking.guest_email)

/**
 * Кои съобщения са дължими днес. since: кога собственикът е включил имейлите (ISO време).
 *   confirm        — резервация, създадена след включването, с предстоящо настаняване;
 *   before_arrival — настаняване днес или утре; не и за резервация, направена в последния момент (тя получава само потвърждението);
 *   after_stay     — напуснал вчера или завчера, и то след включването (не пишем на стари гости).
 */
export function dueKinds({ booking, since, today }) {
  if (!canReceive(booking) || !since) return []
  const sinceDay = sofiaDate(since)
  const createdDay = booking.created_at ? sofiaDate(booking.created_at) : ''
  const out = []
  if (booking.created_at && Date.parse(booking.created_at) >= Date.parse(since) && booking.check_in >= today) out.push('confirm')
  if (booking.check_in >= today && booking.check_in <= addDays(today, 1) && createdDay <= addDays(booking.check_in, -2)) out.push('before_arrival')
  if (booking.check_out >= addDays(today, -2) && booking.check_out <= addDays(today, -1) && booking.check_out >= sinceDay) out.push('after_stay')
  return out
}

const TEXTS = {
  bg: {
    confirm: ['Потвърдена резервация — {property}', 'Здравейте, {name}!\nРезервацията ви за {property} е потвърдена.\nПристигане: {checkin}\nНапускане: {checkout} ({nights})\nВашата лична страница с адреса и правилата: {link}\nКодът за входа и Wi-Fi се показват там от 7 дни преди пристигането.'],
    before_arrival: ['Очакваме ви на {checkin} — {property}', 'Здравейте, {name}!\nОчакваме ви на {checkin} в {property}.\nАдресът, кодът за входа, Wi-Fi и правилата са тук: {link}\nДо скоро!'],
    after_stay: ['Благодарим за престоя — {property}', 'Здравейте, {name}!\nБлагодарим, че отседнахте в {property}. Надяваме се да сте останали доволни и ще се радваме да ви приемем отново.'],
    footer: 'Съобщението е изпратено автоматично чрез StayFlow от името на домакина ви. Отговорете на този имейл, за да се свържете с него или да спрете тези съобщения.',
  },
  el: {
    confirm: ['Επιβεβαίωση κράτησης — {property}', 'Γεια σας {name}!\nΗ κράτησή σας για {property} επιβεβαιώθηκε.\nΆφιξη: {checkin}\nΑναχώρηση: {checkout} ({nights})\nΗ προσωπική σας σελίδα με τη διεύθυνση και τους κανόνες: {link}\nΟ κωδικός της πόρτας και το Wi-Fi εμφανίζονται εκεί από 7 ημέρες πριν την άφιξη.'],
    before_arrival: ['Σας περιμένουμε στις {checkin} — {property}', 'Γεια σας {name}!\nΣας περιμένουμε στις {checkin} στο {property}.\nΔιεύθυνση, κωδικός πόρτας, Wi-Fi και κανόνες εδώ: {link}\nΤα λέμε σύντομα!'],
    after_stay: ['Ευχαριστούμε για τη διαμονή — {property}', 'Γεια σας {name}!\nΕυχαριστούμε που μείνατε στο {property}. Ελπίζουμε να μείνατε ευχαριστημένοι και θα χαρούμε να σας φιλοξενήσουμε ξανά.'],
    footer: 'Το μήνυμα στάλθηκε αυτόματα μέσω StayFlow εκ μέρους του οικοδεσπότη σας. Απαντήστε σε αυτό το email για να επικοινωνήσετε μαζί του ή για να σταματήσετε αυτά τα μηνύματα.',
  },
  en: {
    confirm: ['Booking confirmed — {property}', 'Hello {name}!\nYour booking at {property} is confirmed.\nCheck-in: {checkin}\nCheck-out: {checkout} ({nights})\nYour personal page with the address and house rules: {link}\nThe door code and Wi-Fi appear there from 7 days before you arrive.'],
    before_arrival: ['See you on {checkin} — {property}', 'Hello {name}!\nWe look forward to welcoming you on {checkin} at {property}.\nAddress, door code, Wi-Fi and house rules are here: {link}\nSee you soon!'],
    after_stay: ['Thank you for staying — {property}', 'Hello {name}!\nThank you for staying at {property}. We hope you enjoyed your visit and would be happy to host you again.'],
    footer: 'This message was sent automatically by StayFlow on behalf of your host. Reply to this email to reach them or to stop these messages.',
  },
}

/** Готовият имейл: { subject, text, html }. contact: { name, phone } на домакина. */
export function composeEmail({ kind, lang, booking, property, contact = {}, appUrl }) {
  const t = TEXTS[AUTO_LANGS.includes(lang) ? lang : 'en']
  const l = AUTO_LANGS.includes(lang) ? lang : 'en'
  const link = guestLink(String(appUrl ?? '').replace(/\/$/, ''), booking)
  const ctx = buildContext({
    booking: { ...booking, guest_name: oneLine(booking.guest_name, 40) },
    property: { name: oneLine(property?.name, 80) },
    owner: {},
    link,
    lang: l,
  })
  const [subject, body] = t[kind]
  const signature = [oneLine(contact.name, 80), oneLine(contact.phone, 40)].filter(Boolean)
  const lines = [...renderTemplate(body, ctx).split('\n'), ...signature]
  const text = [...lines, '', t.footer].join('\n')
  const para = (line) =>
    `<p>${escapeHtml(line).replace(escapeHtml(link), `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`)}</p>`
  const html = [...lines.map(para), `<p style="color:#666;font-size:12px">${escapeHtml(t.footer)}</p>`].join('\n')
  return { subject: renderTemplate(subject, ctx), text, html }
}
