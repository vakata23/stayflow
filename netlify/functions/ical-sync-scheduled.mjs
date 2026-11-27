import { syncAllCalendars } from '../../src/lib/icalSyncServer.js'

/**
 * На всеки 30 минути внася календарите на имотите, за които собственикът е въвел адрес (Airbnb, Booking.com…).
 * Няма `path` нарочно: само планировчикът на Netlify може да я задейства.
 */
export default async () => {
  const result = await syncAllCalendars({
    supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    today: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date()),
  })
  console.log('ical-sync', JSON.stringify(result))
  return new Response(JSON.stringify(result), { status: result.error ? 500 : 200, headers: { 'Content-Type': 'application/json' } })
}

export const config = { schedule: '*/30 * * * *' }
