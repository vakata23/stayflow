import { supabase } from './supabase'

/** { booking_id: { due, paid } } за показаните резервации. Грешка → празно (знаците за плащане просто липсват). */
export async function loadBalances(bookings) {
  const ids = (bookings ?? []).filter((b) => Number(b.total_price) > 0).map((b) => b.id)
  if (!ids.length) return {}
  const { data } = await supabase.from('booking_balances').select('booking_id, due, paid').in('booking_id', ids.slice(0, 200))
  return Object.fromEntries((data ?? []).map((r) => [r.booking_id, r]))
}
