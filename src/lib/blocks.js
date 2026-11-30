import { supabase } from './supabase'

/**
 * Блокирани дати (миграция 023): ред в bookings с is_block — заема дните навсякъде (застъпване, страницата за гости,
 * iCal), но не е гост: няма го в списъка с резервации, гостите, съобщенията, фактурите и декларациите.
 */
export const BLOCK_NAME = 'Блокирани дати'
export const isBlock = (b) => b?.is_block === true
export const guestsOnly = (rows) => (rows ?? []).filter((r) => !isBlock(r))

let known = null // true/false, щом се разбере; мрежова грешка не се помни

/** Има ли колоната is_block (пусната ли е миграция 023). */
export async function hasBlocks() {
  if (known != null) return known
  const { error } = await supabase.from('bookings').select('is_block').limit(1)
  if (!error) known = true
  else if (error.code === '42703' || /is_block/.test(error.message ?? '')) known = false
  return known ?? false
}
