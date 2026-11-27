-- ============================================================================
-- Миграция 021: останалите поправки от прегледа (2026-11-27). Изисква 016 и 019.
--   1) Картата на госта: отделна връзка за всяка резервация (bookings.guest_token). Wi-Fi и кодът се виждат само
--      от 7 дни преди настаняването до 1 ден след напускането. Старата връзка по номер на имот вече не ги показва.
--   2) Платеният достъп се пази и в базата: спрян, изтекъл или чакащ акаунт не може да добавя и променя
--      (четенето и триенето остават, за да може човек да си изтегли или изтрие данните).
--   3) Тестовите известия — най-много 5 на час.
--   4) Фактура може да се анулира (invoices.cancelled_at); номерът остава зает.
--   5) Страницата за гости получава малките снимки и описания на още езици (properties.description_i18n).
-- ============================================================================

-- 1. Картата на госта ---------------------------------------------------------
alter table public.bookings add column if not exists guest_token uuid not null default gen_random_uuid();
create unique index if not exists bookings_guest_token_key on public.bookings (guest_token);

create or replace function public.guest_card_by_booking(p_token uuid)
returns table (
  name text, address text, city text, wifi_name text, wifi_password text, access_code text, house_rules text,
  cover_image_url text, contact_name text, contact_phone text, check_in date, check_out date, access_state text
)
language sql
stable
security definer
set search_path = public
as $$
  with b as (
    select bk.property_id, bk.check_in, bk.check_out,
      case
        when (now() at time zone 'Europe/Sofia')::date < bk.check_in - 7 then 'early'
        when (now() at time zone 'Europe/Sofia')::date > bk.check_out + 1 then 'over'
        else 'open'
      end as access_state
    from public.bookings bk
    where bk.guest_token = p_token and bk.status <> 'cancelled'
  )
  select
    p.name,
    coalesce(nullif(p.address, ''), h.address),
    coalesce(nullif(p.city, ''), h.city),
    case when b.access_state = 'open' then coalesce(nullif(p.wifi_name, ''), h.wifi_name) end,
    case when b.access_state = 'open' then coalesce(nullif(p.wifi_password, ''), h.wifi_password) end,
    case when b.access_state = 'open' then coalesce(nullif(p.access_code, ''), h.access_code) end,
    coalesce(nullif(p.house_rules, ''), h.house_rules),
    coalesce(p.cover_image_url, h.cover_image_url),
    coalesce(nullif(pr.company_name, ''), nullif(pr.full_name, '')),
    pr.phone,
    b.check_in,
    b.check_out,
    b.access_state
  from b
  join public.properties p on p.id = b.property_id
  join public.profiles pr on pr.id = p.owner_id
  left join public.properties h on h.id = p.parent_id;
$$;

revoke all on function public.guest_card_by_booking(uuid) from public;
grant execute on function public.guest_card_by_booking(uuid) to anon, authenticated;

-- старата връзка /guest/<имот>: адресът и правилата остават, тайните — не
create or replace function public.guest_card(p_property_id uuid)
returns table (
  name            text,
  address         text,
  city            text,
  wifi_name       text,
  wifi_password   text,
  access_code     text,
  house_rules     text,
  cover_image_url text,
  contact_name    text,
  contact_phone   text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.name,
    p.address,
    p.city,
    null::text,
    null::text,
    null::text,
    p.house_rules,
    p.cover_image_url,
    coalesce(nullif(pr.company_name, ''), nullif(pr.full_name, '')) as contact_name,
    pr.phone as contact_phone
  from public.properties p
  join public.profiles pr on pr.id = p.owner_id
  where p.id = p_property_id;
$$;

-- 2. Платеният достъп ---------------------------------------------------------
create or replace function public.has_paid_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid())
      or exists (
        select 1
          from public.profiles p
          join public.access_grants g on g.profile_id = p.id
         where p.user_id = auth.uid()
           and g.status = 'active'
           and (g.active_until is null or g.active_until >= (now() at time zone 'Europe/Sofia')::date)
      );
$$;

revoke all on function public.has_paid_access() from public, anon;
grant execute on function public.has_paid_access() to authenticated;

do $pol$
declare t text;
begin
  foreach t in array array['properties', 'bookings', 'booking_requests', 'property_settings', 'pricing_rules', 'price_seasons', 'stay_packages', 'payments', 'invoices', 'cleaning_tasks', 'cleaning_notes', 'money_entries', 'recurring_rules', 'notification_targets', 'property_photos', 'property_registry', 'stay_declarations', 'property_safety_items', 'reviews'] loop
    execute format('drop policy if exists paid_access_insert on public.%I', t);
    execute format('create policy paid_access_insert on public.%I as restrictive for insert to authenticated with check ((select public.has_paid_access()))', t);
    execute format('drop policy if exists paid_access_update on public.%I', t);
    execute format('create policy paid_access_update on public.%I as restrictive for update to authenticated using ((select public.has_paid_access())) with check ((select public.has_paid_access()))', t);
  end loop;
end
$pol$;

-- 3. Функции, които пишат с повече права: същата проверка ---------------------
create or replace function public.send_test_notification(p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.notification_targets;
begin
  select * into t from public.notification_targets where id = p_target_id;

  if t.id is null or t.profile_id <> public.current_profile_id() then
    raise exception 'Нямате достъп до този адресат.';
  end if;

  if not public.has_paid_access() then
    raise exception 'Достъпът ви е на пауза.' using errcode = '42501';
  end if;
  -- най-много 5 тестови известия на час: иначе бутонът може да затрупа чужд адрес
  if (select count(*) from public.outbox o
       where o.profile_id = t.profile_id and o.event = 'test' and o.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Твърде много тестови известия. Опитайте след час.';
  end if;

  insert into public.outbox (profile_id, target_id, channel, recipient, event, payload)
  values (t.profile_id, t.id, t.channel, t.address, 'test', '{}'::jsonb);
end;
$$;

create or replace function public.start_ai_run(p_property_id uuid, p_photo_count int)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile uuid := public.current_profile_id();
  v_today   date := (now() at time zone 'Europe/Sofia')::date;
  v_used    int;
  v_id      uuid;
begin
  if v_profile is null or not public.owns_property(p_property_id) then
    raise exception 'Нямате достъп до този имот.';
  end if;
  if not public.has_paid_access() then
    raise exception 'Достъпът ви е на пауза.' using errcode = '42501';
  end if;
  if p_photo_count < 1 or p_photo_count > 30 then
    raise exception 'Автоматичната обработка приема между 1 и 30 снимки.';
  end if;

  -- Сериализира едновременни заявки за един имот, за да не се надхвърли лимитът.
  perform pg_advisory_xact_lock(hashtext(p_property_id::text));

  select count(*) into v_used
  from public.ai_runs
  where property_id = p_property_id
    and (created_at at time zone 'Europe/Sofia')::date = v_today;

  if v_used >= 3 then
    raise exception 'Достигнат е дневният лимит от 3 автоматични обработки за този имот. Опитайте утре.';
  end if;

  insert into public.ai_runs (property_id, profile_id, photo_count)
  values (p_property_id, v_profile, p_photo_count)
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.generate_my_auto_entries()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile uuid := public.current_profile_id();
begin
  if v_profile is null or not public.has_paid_access() then
    return 0;
  end if;
  return public.generate_auto_entries(v_profile, null);
end;
$$;

-- 4. Анулиране на фактура ------------------------------------------------------
alter table public.invoices add column if not exists cancelled_at timestamptz;

-- 5. Страницата за гости -------------------------------------------------------
alter table public.properties add column if not exists description_i18n jsonb not null default '{}'::jsonb;
alter table public.properties drop constraint if exists properties_description_i18n_object;
alter table public.properties add constraint properties_description_i18n_object
  check (jsonb_typeof(description_i18n) = 'object' and pg_column_size(description_i18n) <= 40000);

drop function if exists public.public_property(text);

create function public.public_property(p_slug text)
returns table (
  name text, city text, public_description text, public_description_en text,
  cover_image_url text, max_guests int, house_rules text, channels jsonb,
  bedrooms smallint, beds smallint, bathrooms numeric, area_m2 numeric,
  amenities jsonb, checkin_time text, checkout_time text,
  smoking_allowed boolean, parties_allowed boolean, cancellation_policy text,
  photos text[], public_lat numeric, public_lng numeric, base_price numeric,
  accent_color text, photo_thumbs text[], description_i18n jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.name, p.city, p.public_description, p.public_description_en,
    p.cover_image_url, p.max_guests, p.house_rules, p.channels,
    p.bedrooms, p.beds, p.bathrooms, p.area_m2,
    p.amenities, p.checkin_time, p.checkout_time,
    p.smoking_allowed, p.parties_allowed, p.cancellation_policy,
    coalesce(
      (select array_agg(ph.photo_url order by ph.position, ph.id)
       from public.property_photos ph
       where ph.property_id = p.id),
      '{}'::text[]
    ) as photos,
    case when p.lat is null or p.lng is null then null
      else p.lat + (hashtext(p.id::text || ':lat') % 1000) / 1000.0 * (300.0 / 111320.0)
    end as public_lat,
    case when p.lat is null or p.lng is null then null
      else p.lng + (hashtext(p.id::text || ':lng') % 1000) / 1000.0 * (300.0 / (111320.0 * cos(radians(p.lat))))
    end as public_lng,
    coalesce(ps.base_price, 0) as base_price,
    p.accent_color,
    coalesce(
      (select array_agg(coalesce(ph.thumb_url, ph.photo_url) order by ph.position, ph.id)
       from public.property_photos ph
       where ph.property_id = p.id),
      '{}'::text[]
    ) as photo_thumbs,
    p.description_i18n
  from public.properties p
  left join public.property_settings ps on ps.property_id = p.id
  where p.slug = p_slug and p.is_listed = true;
$$;

revoke execute on function public.public_property(text) from public;
grant execute on function public.public_property(text) to anon, authenticated;

select 'Миграция 021 е пусната успешно' as status;
