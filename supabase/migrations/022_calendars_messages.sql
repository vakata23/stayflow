-- ============================================================================
-- Миграция 022: няколко календара на имот, автоматични съобщения до гостите и стягане на достъпа. Изисква 021.
--   1) property_calendars — по няколко адреса за внос на имот, с времето и резултата от последната синхронизация.
--   2) Автоматични съобщения по имейл (изключени, докато собственикът не ги включи за имота) и дневник guest_messages,
--      който не позволява едно съобщение да тръгне два пъти.
--   3) Защита: снимките на имотите не се изброяват анонимно (публичните им адреси работят както преди), тригерните
--      функции не се викат отвън, трите функции без search_path го получават.
--   4) busy_nights връща заетост само от днес нататък и до около две години напред.
-- Не трие данни. Идемпотентна.
-- ============================================================================

-- 1. Календари ----------------------------------------------------------------
create table if not exists public.property_calendars (
  id             uuid primary key default gen_random_uuid(),
  property_id    uuid not null references public.properties (id) on delete cascade,
  url            text not null check (url ~* '^https?://' and char_length(url) <= 1000),
  label          text check (label is null or char_length(label) <= 60),
  last_synced_at timestamptz,
  last_ok        boolean,
  last_result    text check (last_result is null or char_length(last_result) <= 300),
  created_at     timestamptz not null default now(),
  unique (property_id, url)
);
create index if not exists idx_property_calendars_property on public.property_calendars (property_id);
alter table public.property_calendars enable row level security;

drop policy if exists "calendars_select_own" on public.property_calendars;
create policy "calendars_select_own" on public.property_calendars for select to authenticated using (public.owns_property(property_id));
drop policy if exists "calendars_insert_own" on public.property_calendars;
create policy "calendars_insert_own" on public.property_calendars for insert to authenticated with check (public.owns_property(property_id));
drop policy if exists "calendars_update_own" on public.property_calendars;
create policy "calendars_update_own" on public.property_calendars for update to authenticated using (public.owns_property(property_id)) with check (public.owns_property(property_id));
drop policy if exists "calendars_delete_own" on public.property_calendars;
create policy "calendars_delete_own" on public.property_calendars for delete to authenticated using (public.owns_property(property_id));
drop policy if exists "paid_access_insert" on public.property_calendars;
create policy "paid_access_insert" on public.property_calendars as restrictive for insert to authenticated with check ((select public.has_paid_access()));
drop policy if exists "paid_access_update" on public.property_calendars;
create policy "paid_access_update" on public.property_calendars as restrictive for update to authenticated using ((select public.has_paid_access())) with check ((select public.has_paid_access()));

-- досегашният единствен адрес става първият календар
insert into public.property_calendars (property_id, url)
select p.id, trim(p.ical_url) from public.properties p
 where trim(coalesce(p.ical_url, '')) ~* '^https?://' and char_length(trim(p.ical_url)) <= 1000
on conflict (property_id, url) do nothing;

-- 2. Автоматични съобщения -----------------------------------------------------
alter table public.property_settings add column if not exists auto_messages boolean not null default false;
alter table public.property_settings add column if not exists auto_messages_since timestamptz;
alter table public.property_settings add column if not exists message_lang text not null default 'bg';
alter table public.property_settings drop constraint if exists property_settings_message_lang;
alter table public.property_settings add constraint property_settings_message_lang check (message_lang in ('bg', 'el', 'en'));
alter table public.bookings add column if not exists no_auto_messages boolean not null default false;

create table if not exists public.guest_messages (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  kind       text not null check (kind in ('confirm', 'before_arrival', 'after_stay')),
  status     text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  attempts   int not null default 1,
  error      text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  unique (booking_id, kind)
);
alter table public.guest_messages enable row level security;
-- само четене за собственика; пише единствено сървърът (service role)
drop policy if exists "guest_messages_select_own" on public.guest_messages;
create policy "guest_messages_select_own" on public.guest_messages for select to authenticated using (public.owns_booking(booking_id));

-- 3. Защита -------------------------------------------------------------------
drop policy if exists "property_images_public_read" on storage.objects;
drop policy if exists "property_images_owner_read" on storage.objects;
create policy "property_images_owner_read" on storage.objects for select
  using (bucket_id = 'property-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

do $sec$
declare f text;
begin
  foreach f in array array['public.handle_new_user()', 'public.access_grant_for_new_profile()', 'public.invoices_unique_number()'] loop
    if to_regprocedure(f) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', f);
    end if;
  end loop;
  if to_regprocedure('public.admin_clients()') is not null then
    revoke execute on function public.admin_clients() from public, anon;
    grant execute on function public.admin_clients() to authenticated;
  end if;
  for f in
    select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname in ('season_covers', 'money_entries_unauto_on_edit', 'access_grants_touch')
  loop
    execute format('alter function %s set search_path = public', f);
  end loop;
end
$sec$;

-- 4. Публичната заетост: само от днес нататък и до около две години напред (без миналото на имота) ----------
create or replace function public.busy_nights(p_slug text, p_from date, p_to date)
returns table (night date)
language sql
stable
security definer
set search_path = public
as $$
  with w as (
    select greatest(p_from, (now() at time zone 'Europe/Sofia')::date) as f,
           least(p_to, (now() at time zone 'Europe/Sofia')::date + 800) as t
  )
  select d::date as night
  from w
  join public.properties p on p.slug = p_slug and p.is_listed = true
  join public.bookings b on b.property_id = p.id and b.status <> 'cancelled' and b.check_in <= w.t and b.check_out > w.f
  cross join lateral generate_series(greatest(b.check_in, w.f)::timestamp, least(b.check_out - 1, w.t)::timestamp, interval '1 day') as d
  order by d;
$$;

select 'Миграция 022 е пусната успешно' as status;
