import { verifyOwnerProfile } from '../../src/lib/outboxProcessor.js'

/** Свързано ли е изпращането на имейли — за влязъл собственик. Връща само да/не, никога ключове. */
export default async (request) => {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  const profileId = await verifyOwnerProfile({
    token: (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''),
    supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  })
  if (!profileId) return json(401, { ok: false })
  return json(200, { ok: true, configured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) })
}

export const config = { path: '/api/guest-mail-status' }
