/**
 * Връща активното ценово правило за даден ден (или null).
 * При застъпващи се правила печели последно създаденото — така по-новото
 * правило „замазва“ старото за същия период без нужда от изтриване.
 */
export function priceForDay(rules, dayISO) {
  const matching = rules.filter((r) => r.start_date <= dayISO && dayISO <= r.end_date)
  if (matching.length === 0) return null
  return matching.reduce((latest, r) => (r.created_at > latest.created_at ? r : latest))
}
