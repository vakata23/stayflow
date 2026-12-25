import { handleOwnerCalendar } from '../../src/lib/ownerCalendar.js'

/** Личният календар на собственика за Google Calendar и iPhone — таен адрес, виж ownerCalendar.js. */
export default async (request) => {
  const q = new URL(request.url).searchParams
  const result = await handleOwnerCalendar({
    user: q.get('u'),
    key: q.get('k'),
    lang: q.get('lang'),
    supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  })
  return new Response(result.body, { status: result.status, headers: { 'Content-Type': result.contentType, ...result.headers } })
}

export const config = { path: '/api/my-calendar' }
