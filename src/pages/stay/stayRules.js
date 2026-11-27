import { todayISO } from '../../lib/dates.js'
import { MAX_NIGHTS } from '../../lib/bookingRequestServer.js'

/** Ясно съобщение за грешни дати/гости, преди да питаме базата. Връща ключ за превод или null. */
export function checkStay(checkIn, checkOut, guests, today = todayISO()) {
  if (checkIn < today) return 'errPast'
  if ((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000 > MAX_NIGHTS) return 'errTooLong'
  const n = Number(guests)
  if (!Number.isInteger(n) || n < 1) return 'errGuests'
  return null
}
