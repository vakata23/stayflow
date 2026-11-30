import { supabase } from './supabase'

/**
 * Календарите на един имот (миграция 022). Докато таблицата я няма, loadCalendars връща null и екранът работи по
 * стария начин — с един адрес в properties.ical_url.
 */
export async function loadCalendars(propertyId) {
  const { data, error } = await supabase
    .from('property_calendars')
    .select('id, url, label, last_synced_at, last_ok, last_result')
    .eq('property_id', propertyId)
    .order('created_at')
  if (!error) return data ?? []
  if (error.code === '42P01' || error.code === 'PGRST205' || /property_calendars/.test(error.message ?? '')) return null
  throw error
}

export async function addCalendar(propertyId, url, label) {
  const { error } = await supabase.from('property_calendars').insert({ property_id: propertyId, url, label: label || null })
  if (error) throw error
}

export async function removeCalendar(id) {
  const { error } = await supabase.from('property_calendars').delete().eq('id', id)
  if (error) throw error
}

export async function markSynced(id, ok, result) {
  await supabase.from('property_calendars').update({ last_synced_at: new Date().toISOString(), last_ok: ok, last_result: result }).eq('id', id)
}
