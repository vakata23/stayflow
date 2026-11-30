import { sendGuestMessages } from '../../src/lib/guestMessagesServer.js'

/**
 * На всеки 30 минути праща дължимите автоматични имейли до гостите (само за имоти, където собственикът ги е включил,
 * и само между 8 и 20 ч.). Без RESEND_API_KEY не прави нищо. Няма `path` нарочно: само планировчикът я задейства.
 */
export default async () => {
  const result = await sendGuestMessages({
    supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    resendApiKey: process.env.RESEND_API_KEY,
    resendFrom: process.env.RESEND_FROM_EMAIL,
    appUrl: process.env.URL || 'http://localhost:5173',
  })
  console.log('guest-messages', JSON.stringify(result))
  return new Response(JSON.stringify(result), { status: result.error ? 500 : 200, headers: { 'Content-Type': 'application/json' } })
}

export const config = { schedule: '*/30 * * * *' }
