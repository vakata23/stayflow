/**
 * iCal (RFC 5545) генериране и парсване.
 * Файлът е чист JavaScript без браузър-специфични API, за да може да
 * се използва както в клиента, така и в serverless функцията.
 */

const CRLF = '\r\n'

function escapeText(value = '') {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
}

/** 'YYYY-MM-DD' → 'YYYYMMDD' */
function toIcsDate(iso) {
  return iso.replace(/-/g, '')
}

/** Прегъва редове над 75 октета, както изисква RFC 5545. */
function foldLine(line) {
  if (line.length <= 75) return line
  const parts = []
  let rest = line
  parts.push(rest.slice(0, 75))
  rest = rest.slice(75)
  while (rest.length > 74) {
    parts.push(' ' + rest.slice(0, 74))
    rest = rest.slice(74)
  }
  if (rest.length) parts.push(' ' + rest)
  return parts.join(CRLF)
}

/**
 * Съставя .ics календар от резервации.
 * events: [{ uid, start: 'YYYY-MM-DD', end: 'YYYY-MM-DD', summary, description?, alarms?: ['-PT6H'] }]
 * DTEND е изключващ — точно както Airbnb/Booking очакват
 * (денят на напускане е свободен).
 */
export function buildIcs({ calendarName, events, stamp, refreshHours }) {
  const dtstamp = (stamp || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d{3}/, '')

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StayFlow//PMS//BG',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`,
  ]
  if (refreshHours) lines.push(`REFRESH-INTERVAL;VALUE=DURATION:PT${refreshHours}H`, `X-PUBLISHED-TTL:PT${refreshHours}H`)

  for (const ev of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ev.uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${toIcsDate(ev.start)}`,
      `DTEND;VALUE=DATE:${toIcsDate(ev.end)}`,
      `SUMMARY:${escapeText(ev.summary)}`
    )
    if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`)
    for (const trigger of ev.alarms ?? []) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${trigger}`, `DESCRIPTION:${escapeText(ev.summary)}`, 'END:VALARM')
    }
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join(CRLF) + CRLF
}

/** Разгъва прегънатите редове обратно в цели редове. */
function unfold(text) {
  return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '')
}

/** 'YYYYMMDD' или 'YYYYMMDDTHHMMSS' → 'YYYY-MM-DD'; време в UTC („…Z“) се чете като дата в Гърция/България */
function parseIcsDate(value) {
  const utc = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/)
  if (utc) {
    const [, y, mo, d, h, mi, s] = utc.map(Number)
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date(Date.UTC(y, mo - 1, d, h, mi, s)))
  }
  const m = value.match(/^(\d{4})(\d{2})(\d{2})/)
  if (!m) return null
  return `${m[1]}-${m[2]}-${m[3]}`
}

/** Краят, когато събитието няма DTEND: DURATION в дни или седмици; цял ден без нищо — една нощувка. */
function endWithoutDtend(event) {
  const m = event.duration?.match(/^P(?:(\d+)W)?(?:(\d+)D)?/)
  const days = m ? Number(m[1] ?? 0) * 7 + Number(m[2] ?? 0) : 0
  if (!days && !event.allDay) return null
  return new Date(Date.parse(`${event.start}T00:00:00Z`) + (days || 1) * 86400000).toISOString().slice(0, 10)
}

/**
 * Извлича VEVENT записите от .ics текст.
 * Връща [{ uid, start, end, summary }] — само събития с валидни дати; отмененото носи и cancelled: true.
 */
export function parseIcs(text) {
  const content = unfold(text)
  const events = []
  const blocks = content.split('BEGIN:VEVENT').slice(1)

  for (const block of blocks) {
    const body = block.split('END:VEVENT')[0]
    const event = {}

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) continue

      const colon = line.indexOf(':')
      if (colon === -1) continue

      const name = line.slice(0, colon).split(';')[0].toUpperCase()
      const value = line.slice(colon + 1)

      if (name === 'UID') event.uid = value
      else if (name === 'STATUS') event.cancelled = value.trim().toUpperCase() === 'CANCELLED'
      else if (name === 'DURATION') event.duration = value.trim()
      else if (name === 'DTSTART') {
        event.start = parseIcsDate(value)
        event.allDay = /^\d{8}$/.test(value.trim())
      }
      else if (name === 'DTEND') event.end = parseIcsDate(value)
      else if (name === 'SUMMARY') {
        event.summary = value.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/g, ' ').trim()
      }
    }

    if (event.start && !event.end) event.end = endWithoutDtend(event)
    if (event.start && event.end && event.end > event.start) {
      events.push({
        uid: event.uid || `${event.start}-${event.end}`,
        start: event.start,
        end: event.end,
        summary: event.summary || '',
        ...(event.cancelled ? { cancelled: true } : {}),
      })
    }
  }

  return events
}

/** Познава платформата по iCal адреса, за да зададем source на резервацията. */
export function detectSource(url = '') {
  const u = url.toLowerCase()
  if (u.includes('airbnb')) return 'airbnb'
  if (u.includes('booking.com')) return 'booking'
  return 'direct'
}
