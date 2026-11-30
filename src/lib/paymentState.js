// Платено ли е — за знака върху лентата в календара. Чиста логика (scripts/test-calendar.mjs).

export const PAYMENT_MARKS = {
  paid: { sign: '✓', label: 'платено' },
  part: { sign: '½', label: 'частично платено' },
  unpaid: { sign: '€', label: 'неплатено' },
}

/**
 * row: ред от booking_balances (due, paid). Платформите (Airbnb, Booking.com) плащат отделно, а резервация без цена
 * и блокираните дати нямат какво да се плати → null.
 */
export function paymentState(booking, row) {
  if (!row || booking.is_block || booking.source === 'airbnb' || booking.source === 'booking') return null
  if (!(Number(booking.total_price) > 0)) return null
  const due = Number(row.due)
  const paid = Number(row.paid)
  if (!(due > 0)) return null
  if (paid >= due - 0.005) return 'paid'
  return paid > 0 ? 'part' : 'unpaid'
}
