import { supabase } from './supabase'

export { priceForDay } from './priceRules'

/** Проверка за застъпване с вече съществуващо правило (за предупреждение, не за блокиране). */
export async function findOverlappingRule({ propertyId, startDate, endDate, excludeId }) {
  let query = supabase
    .from('pricing_rules')
    .select('id, start_date, end_date, price_per_night')
    .eq('property_id', propertyId)
    .lte('start_date', endDate)
    .gte('end_date', startDate)

  if (excludeId) query = query.neq('id', excludeId)

  const { data } = await query.limit(1)
  return data?.[0] ?? null
}
