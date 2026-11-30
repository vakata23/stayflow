// Подредба на резервациите в календара — чиста логика (тества се в scripts/test-calendar.mjs).
// Всеки ден е две половинки: сутрин (напускане) и следобед (настаняване). Резервацията заема от следобеда на
// check_in до сутринта на check_out, затова напуснал и пристигащ гост делят един ден, без да се застъпват.

/** Къде е резервацията в ред от дни: първа и последна половинка (0…2n-1). Извън показаното → null. */
export function halfSpan(booking, days) {
  if (booking.status === 'cancelled' || !days.length) return null
  const first = days[0]
  const last = days[days.length - 1]
  if (booking.check_out < first || booking.check_in > last) return null
  const cutLeft = booking.check_in < first
  const cutRight = booking.check_out > last
  const from = cutLeft ? 0 : 2 * days.indexOf(booking.check_in) + 1
  const to = cutRight ? 2 * days.length - 1 : 2 * days.indexOf(booking.check_out)
  return to >= from ? { from, to, cutLeft, cutRight } : null
}

/**
 * Лентите за една седмица: всяка резервация получава един ред (lane) за цялата седмица, така че не прескача между
 * редовете. order(b) подрежда тези, които започват заедно. Връща { bars, lanes } — lanes е броят на редовете.
 */
export function weekBars(week, bookings, order = () => '') {
  const bars = []
  for (const booking of bookings) {
    const span = halfSpan(booking, week)
    if (span) bars.push({ booking, ...span })
  }
  bars.sort((a, b) => a.from - b.from || String(order(a.booking)).localeCompare(String(order(b.booking)), 'bg', { numeric: true }) || String(a.booking.id).localeCompare(String(b.booking.id)))
  const ends = []
  for (const bar of bars) {
    let lane = ends.findIndex((end) => end < bar.from)
    if (lane < 0) lane = ends.length
    ends[lane] = bar.to
    bar.lane = lane
  }
  return { bars, lanes: ends.length }
}

/** Колко резервации, нощуващи на този ден, не се виждат (редът им е извън показаните). */
export const hiddenOn = (bars, iso, shown) => bars.filter((x) => x.lane >= shown && x.booking.check_in <= iso && iso < x.booking.check_out).length
