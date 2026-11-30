import { todayISO } from '../../lib/dates.js'
import { MAX_NIGHTS } from '../../lib/bookingRequestServer.js'

export const MAX_DAYS_AHEAD = 730

/** Ясно съобщение за грешни дати/гости, преди да питаме базата. Връща ключ за превод или null. */
export function checkStay(checkIn, checkOut, guests, today = todayISO()) {
  if (checkIn < today) return 'errPast'
  if ((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000 > MAX_NIGHTS) return 'errTooLong'
  // базата не смята цена по-напред от две години (миграция 020)
  if ((Date.parse(checkIn) - Date.parse(today)) / 86400000 > MAX_DAYS_AHEAD) return 'errTooFar'
  const n = Number(guests)
  if (!Number.isInteger(n) || n < 1) return 'errGuests'
  return null
}
