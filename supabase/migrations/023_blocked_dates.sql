-- ============================================================================
-- Миграция 023: блокирани дати. Изисква 022.
--   Ред в bookings с is_block = true: заема дните навсякъде (без застъпване, страницата за гости, iCal към Airbnb и
--   Booking.com), но не е гост — не носи приход, не влиза в „Продадено“ и не създава автоматични разходи за престой.
-- Не трие данни. Идемпотентна.
-- ============================================================================

alter table public.bookings add column if not exists is_block boolean not null default false;
alter table public.bookings drop constraint if exists bookings_block_no_price;
alter table public.bookings add constraint bookings_block_no_price check (not is_block or total_price is null);

-- „Продадено“: блокираните дни не са продажба
create or replace function public.bookings_sold(p_from date, p_to date)
returns table (
  bookings_count int,
  revenue         numeric,
  commission      numeric,
  net             numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    count(*)::int,
    round(coalesce(sum(b.total_price), 0), 2),
    round(coalesce(sum(b.commission), 0), 2),
    round(coalesce(sum(b.total_price), 0) - coalesce(sum(b.commission), 0), 2)
  from public.bookings b
  where b.status <> 'cancelled'
    and not b.is_block
    and (b.created_at at time zone 'Europe/Sofia')::date >= p_from
    and (b.created_at at time zone 'Europe/Sofia')::date <= p_to;
$$;
revoke execute on function public.bookings_sold(date, date) from public, anon;
grant execute on function public.bookings_sold(date, date) to authenticated;

-- Автоматичните разходи „на престой“ и „на нощувка“: не за блокирани дни (останалото е както в миграция 012)
create or replace function public.generate_auto_entries(p_profile_id uuid, p_today date default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today   date := coalesce(p_today, (now() at time zone 'Europe/Sofia')::date);
  v_created int := 0;
  v_n       int;
begin
  -- Резервации, които вече не са потвърдени (отказани/върнати в запитване):
  -- махаме нередактираните им автоматични записи.
  perform set_config('stayflow.system_delete', 'on', true);
  delete from public.money_entries me
  using public.bookings b
  where me.booking_id = b.id
    and me.profile_id = p_profile_id
    and me.is_auto
    and (b.status <> 'confirmed' or b.is_block);
  perform set_config('stayflow.system_delete', 'off', true);

  -- На месец: от началото на правилото до днес.
  insert into public.money_entries
    (profile_id, property_id, kind, category, amount, entry_date, note, rule_id, is_auto, auto_period)
  select r.profile_id, r.property_id, r.kind, r.category, r.amount, due.d, r.label, r.id, true, due.m
  from public.recurring_rules r
  cross join lateral generate_series(
    date_trunc('month', r.starts_on::timestamp),
    date_trunc('month', v_today::timestamp),
    interval '1 month'
  ) as gs(m0)
  cross join lateral (
    select gs.m0::date as m,
           gs.m0::date + (least(r.day_of_month,
             extract(day from (gs.m0 + interval '1 month' - interval '1 day'))::int) - 1) as d
  ) as due
  where r.profile_id = p_profile_id
    and r.active
    and r.frequency = 'monthly'
    and due.d >= r.starts_on
    and due.d <= v_today
    and (r.ends_on is null or due.d <= r.ends_on)
    and not exists (
      select 1 from public.auto_entry_skips s where s.rule_id = r.id and s.auto_period = due.m
    )
  on conflict do nothing;
  get diagnostics v_n = row_count;
  v_created := v_created + v_n;

  -- На резервация / на нощувка: при check_out ≤ днес, само потвърдени.
  insert into public.money_entries
    (profile_id, property_id, kind, category, amount, entry_date, note, rule_id, is_auto, booking_id)
  select r.profile_id, b.property_id, r.kind, r.category,
         case r.frequency when 'per_night' then r.amount * (b.check_out - b.check_in) else r.amount end,
         b.check_out, r.label, r.id, true, b.id
  from public.recurring_rules r
  join public.properties p
    on p.owner_id = r.profile_id and (r.property_id is null or r.property_id = p.id)
  join public.bookings b on b.property_id = p.id
  where r.profile_id = p_profile_id
    and r.active
    and r.frequency in ('per_stay', 'per_night')
    and b.status = 'confirmed'
    and not b.is_block
    and b.check_out <= v_today
    and b.check_out >= r.starts_on
    and (r.ends_on is null or b.check_out <= r.ends_on)
    and not exists (
      select 1 from public.auto_entry_skips s where s.rule_id = r.id and s.booking_id = b.id
    )
  on conflict do nothing;
  get diagnostics v_n = row_count;
  v_created := v_created + v_n;

  return v_created;
end;
$$;
revoke execute on function public.generate_auto_entries(uuid, date) from public, anon, authenticated;

select 'Миграция 023 е пусната успешно' as status;
