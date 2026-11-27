/**
 * Избор на дати с докосване в календара за гости.
 * Първо докосване → настаняване; второ, по-късно → напускане, ако между тях няма заета нощ
 * (денят на напускане може да е зает — тогава пристига следващият гост); иначе докоснатият свободен ден
 * става ново настаняване. busy: Set от заети нощи ('YYYY-MM-DD').
 */
export function pickRange({ checkIn, checkOut }, iso, busy) {
  if (checkIn && !checkOut && iso > checkIn) {
    const blocked = [...busy].some((n) => n >= checkIn && n < iso)
    if (!blocked) return { checkIn, checkOut: iso }
  }
  return busy.has(iso) ? { checkIn: checkIn || '', checkOut: checkOut || '' } : { checkIn: iso, checkOut: '' }
}
