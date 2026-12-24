/**
 * Апликацията за телефон зарежда екраните от самия телефон (https://localhost на Android, capacitor://localhost на
 * iPhone), затова за /api заявките ѝ е нужно разрешение (CORS). Само тези два адреса; достъпът пак е с ключа на влезлия.
 */
const APP_ORIGINS = ['https://localhost', 'capacitor://localhost']

export default async (request, context) => {
  const origin = request.headers.get('origin')
  if (!APP_ORIGINS.includes(origin)) return undefined
  const headers = { 'access-control-allow-origin': origin, vary: 'Origin' }
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...headers, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400' },
    })
  }
  const upstream = await context.next()
  const res = new Response(upstream.body, upstream)
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v)
  return res
}

export const config = { path: '/api/*' }
