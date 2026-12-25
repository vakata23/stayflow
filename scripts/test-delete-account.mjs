// Изтриване на акаунт (миграция 024) върху истинската схема в памет + файловете през src/lib/deleteAccount.js.
//   node scripts/test-delete-account.mjs      (иска: npm i --no-save @electric-sql/pglite)
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { removeAllFiles, FILE_BUCKETS } from '../src/lib/deleteAccount.js'

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) pass++
  else {
    fail++
    console.log('  ПРОВАЛ:', name, extra)
  }
}
const dir = new URL('../supabase/', import.meta.url)
const db = new PGlite({ extensions: { btree_gist, pgcrypto } })
await db.exec(`
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb not null default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select case when auth.uid() is null then 'anon' else 'authenticated' end $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  create role anon; create role authenticated; create role service_role;
  grant usage on schema auth, public, storage to anon, authenticated;
  alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`)
for (const f of ['schema.sql', ...readdirSync(new URL('migrations/', dir)).sort().map((f) => `migrations/${f}`)]) {
  await db.exec(readFileSync(new URL(f, dir), 'utf8')).catch((e) => {
    console.log('  ПРОВАЛ при', f, e.message)
    process.exit(1)
  })
}

const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'
const one = async (sql) => (await db.query(sql)).rows[0]
async function fill(user, email, n) {
  await db.exec(`insert into auth.users (id, email) values ('${user}', '${email}')`)
  const { id: pr } = await one(`select id from profiles where user_id = '${user}'`)
  const add = async (table, cols) => (await one(`insert into ${table} (${Object.keys(cols)}) values (${Object.values(cols).map((v) => (v === null ? 'null' : `'${v}'`))}) returning *`))
  const hotel = await add('properties', { owner_id: pr, name: 'Хотел' })
  const room = await add('properties', { owner_id: pr, name: 'Стая', parent_id: hotel.id })
  const booking = await add('bookings', { property_id: room.id, guest_name: 'Гост', check_in: '2026-10-01', check_out: '2026-10-04', total_price: 90, status: 'confirmed' })
  await add('invoices', { booking_id: booking.id, invoice_number: `${n}`, amount: 90 })
  await add('payments', { booking_id: booking.id, amount: 30, kind: 'deposit', method: 'cash' })
  const task = await add('cleaning_tasks', { property_id: room.id, booking_id: booking.id, due_date: '2026-10-04' })
  await add('cleaning_notes', { property_id: room.id, task_id: task.id, note_text: 'счупена лампа' })
  // автоматични записи: трите тригера при триене (012) се задействат взаимно
  await add('recurring_rules', { profile_id: pr, property_id: null, kind: 'expense', category: 'Друго', label: 'Ток', amount: 5, frequency: 'monthly', day_of_month: 1, starts_on: '2026-08-01' })
  await add('recurring_rules', { profile_id: pr, property_id: room.id, kind: 'expense', category: 'Друго', label: 'Пране', amount: 5, frequency: 'per_stay', starts_on: '2026-08-01' })
  await db.exec(`select generate_auto_entries('${pr}', '2026-12-01')`)
  await db.exec(`delete from money_entries where id = (select id from money_entries where profile_id = '${pr}' and booking_id is null limit 1)`) // ръчно изтрит → auto_entry_skips
  const target = await add('notification_targets', { profile_id: pr, channel: 'email', address: email })
  await add('outbox', { profile_id: pr, target_id: target.id, channel: 'email', recipient: email, event: 'test' })
  await add('property_calendars', { property_id: room.id, url: 'https://www.airbnb.com/x.ics' })
  await add('guest_messages', { booking_id: booking.id, kind: 'confirm' })
  await add('access_requests', { name: 'Собственик', email: email.toUpperCase(), consent_at: '2026-08-01' })
}
await fill(A, 'a@example.bg', 1)
await fill(B, 'b@example.bg', 2)

const tables = (await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`)).rows.map((r) => r.relname)
const counts = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, Number((await one(`select count(*) n from ${t}`)).n)])))
const before = await counts()
ok('има автоматични записи и за двамата', before.money_entries >= 4, JSON.stringify(before))

const now = Math.floor(Date.now() / 1000)
const call = async (role, uid, amr) => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ''}', false), set_config('request.jwt.claims', '${JSON.stringify({ amr })}', false); set role ${role}`)
  try {
    await db.query('select public.delete_my_account()')
    return null
  } catch (e) {
    return e.message
  } finally {
    await db.exec('reset role')
  }
}
ok('без вход няма право', /permission denied/.test(await call('anon', null, [])))
ok('стара сесия → иска парола', (await call('authenticated', A, [{ method: 'password', timestamp: now - 3600 }])) === 'reauth_required')
ok('сесия без данни за входа → иска парола', (await call('authenticated', A, undefined)) === 'reauth_required')
ok('отказаните опити не са изтрили нищо', JSON.stringify(await counts()) === JSON.stringify(before))

const err = await call('authenticated', A, [{ method: 'password', timestamp: now }])
ok('пресен вход → акаунтът е изтрит', err === null, err)
const after = await counts()
for (const t of tables) ok(`${t}: останали са само редовете на другия собственик`, after[t] === before[t] / 2, `${before[t]} → ${after[t]}`)
ok('другият собственик си има акаунта', (await db.query('select id from auth.users')).rows.map((r) => r.id).join() === B)

/* ---- файлове ---- */
const fake = (files, { stuck = false } = {}) => ({
  storage: {
    from: (bucket) => ({
      list: async (folder, { limit }) => ({ data: files.filter((f) => f.startsWith(`${bucket}/${folder}/`)).slice(0, limit).map((f) => ({ name: f.split('/')[2] })), error: null }),
      remove: async (paths) => {
        const gone = stuck ? [] : paths.filter((p) => files.includes(`${bucket}/${p}`))
        for (const p of gone) files.splice(files.indexOf(`${bucket}/${p}`), 1)
        return { data: gone, error: null }
      },
    }),
  },
})
const files = [...FILE_BUCKETS.flatMap((b) => [`${b}/${A}/1.webp`, `${b}/${B}/1.webp`]), ...Array.from({ length: 250 }, (_, i) => `receipts/${A}/r${i}.webp`)]
await removeAllFiles(fake(files), A)
ok('всички файлове на човека са изтрити (и над 100), чуждите стоят', files.length === FILE_BUCKETS.length && files.every((f) => f.includes(B)), String(files.length))
ok('ако файл не се трие → грешка, а не безкраен цикъл', await removeAllFiles(fake([`receipts/${A}/1.webp`], { stuck: true }), A).then(() => false, () => true))
const buckets = (await db.query('select id from storage.buckets')).rows.map((r) => r.id).sort().join()
ok('списъкът с папки за файлове е пълен', [...FILE_BUCKETS].sort().join() === buckets, buckets)

console.log(`test-delete-account: ${pass} успешни, ${fail} провалени`)
process.exit(fail ? 1 : 0)
