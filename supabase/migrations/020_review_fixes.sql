-- ============================================================================
-- Миграция 020: поправки от прегледа (2026-11-27). Изисква 019 (properties.parent_id).
--   1) quote_stay: минималният престой е най-големият сред всички нощувки; до 365 нощувки и 2 години напред.
--      (hotel_availability смята през quote_stay, затова получава същите правила.)
--   2) Приходи: хотелът със стаи не се брои като още една свободна единица.
--   3) Номерът на фактура е уникален за собственика (базата отказва повторен номер с код 23505).
-- Не променя съществуващи редове. Генерирана от функциите в 015 и 008.
-- ============================================================================

-- 1. quote_stay ----------------------------------------------------------------
create or replace function public.quote_stay(
  p_slug text, p_check_in date, p_check_out date, p_guests int
)
returns table (
  nights               int,
  accommodation_total  numeric,
  cleaning_fee         numeric,
  tourist_tax          numeric,
  total                numeric,
  deposit              numeric,
  min_nights           int,
  fits_guests          boolean,
  is_available         boolean,
  discount             numeric,
  package_id           uuid
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  prop    public.properties;
  s       public.property_settings;
  pk      public.stay_packages;
  v_night date;
  v_price numeric;
  v_min   int;
  v_today date;
  v_nightly numeric;
  v_prices  numeric[] := '{}';
  v_saving  numeric;
  v_best    numeric := 0;
  v_best_id uuid;
  v_free    int;
  v_ahead   int;
begin
  v_today := (now() at time zone 'Europe/Sofia')::date;

  select * into prop from public.properties where slug = p_slug and is_listed = true;
  if prop.id is null or p_check_out <= p_check_in or p_guests < 1 or p_check_in < v_today then
    return;
  end if;

  select * into s from public.property_settings where property_id = prop.id;

  -- най-много 365 нощувки и до две години напред: по-дълъг период само натоварва базата
  if p_check_out - p_check_in > 365 or p_check_in > v_today + 730 then
    return;
  end if;

  nights := p_check_out - p_check_in;
  accommodation_total := 0;
  min_nights := 1;
  v_night := p_check_in;
  while v_night < p_check_out loop
    v_price := null;
    v_min := null;
    -- 1) правило за конкретни дати
    select r.price_per_night, r.min_nights into v_price, v_min
      from public.pricing_rules r
     where r.property_id = prop.id
       and v_night >= r.start_date and v_night <= r.end_date
     order by r.created_at desc
     limit 1;
    -- 2) сезон, който се повтаря всяка година
    if v_price is null then
      select sn.price_per_night, sn.min_nights into v_price, v_min
        from public.price_seasons sn
       where sn.property_id = prop.id
         and public.season_covers(sn.start_month, sn.start_day, sn.end_month, sn.end_day, v_night)
       order by sn.created_at desc
       limit 1;
    end if;
    -- 3) основна цена
    v_nightly := coalesce(v_price, s.base_price, 0);
    v_prices := array_append(v_prices, v_nightly);
    accommodation_total := accommodation_total + v_nightly;
    -- важи най-големият минимум сред всички нощувки, не само този на първата
    min_nights := greatest(min_nights, coalesce(v_min, 1));
    v_night := v_night + 1;
  end loop;
  accommodation_total := round(accommodation_total, 2);

  -- Пакети: от всички подходящи се взема най-голямата отстъпка (при равенство — по-рано създаденият)
  v_ahead := p_check_in - v_today;
  for pk in
    select * from public.stay_packages
     where property_id = prop.id
       and is_active
       and (valid_from is null or p_check_in >= valid_from)
       and (valid_to is null or p_check_in <= valid_to)
     order by created_at, id
  loop
    v_saving := 0;
    if pk.kind = 'free_nights' then
      if nights >= pk.paid_nights + pk.free_nights then
        v_free := least(
          case when pk.repeat_block then (nights / (pk.paid_nights + pk.free_nights)) * pk.free_nights else pk.free_nights end,
          nights
        );
        -- безплатни са най-евтините нощувки
        select coalesce(sum(x), 0) into v_saving
          from (select x from unnest(v_prices) as x order by x asc limit v_free) cheapest;
      end if;
    elsif pk.kind = 'percent_off' then
      if nights >= pk.min_nights then
        v_saving := accommodation_total * pk.percent / 100.0;
      end if;
    elsif pk.kind = 'fixed_price' then
      if nights = pk.fixed_nights
         and (pk.checkin_weekday is null or extract(isodow from p_check_in)::int = pk.checkin_weekday)
         and pk.fixed_total < accommodation_total then
        v_saving := accommodation_total - pk.fixed_total;
      end if;
    elsif pk.kind = 'early_bird' then
      if v_ahead >= pk.days_before then
        v_saving := accommodation_total * pk.percent / 100.0;
      end if;
    elsif pk.kind = 'last_minute' then
      if v_ahead <= pk.days_before then
        v_saving := accommodation_total * pk.percent / 100.0;
      end if;
    end if;
    v_saving := round(least(v_saving, accommodation_total), 2);
    if v_saving > v_best then
      v_best := v_saving;
      v_best_id := pk.id;
    end if;
  end loop;
  discount := v_best;
  package_id := v_best_id;

  cleaning_fee := coalesce(s.cleaning_fee, 0);
  -- Турист таксата е отделна от total (виж 006/004).
  tourist_tax  := round(coalesce(s.tourist_tax, 0) * p_guests * nights, 2);
  total        := round(accommodation_total - discount + cleaning_fee, 2);
  deposit      := round(total * coalesce(s.deposit_pct, 30) / 100.0, 2);
  fits_guests  := p_guests <= prop.max_guests;
  -- Само bookings блокира дати (confirmed/pending) — booking_requests не участва нарочно.
  is_available := not exists (
    select 1 from public.bookings b
    where b.property_id = prop.id
      and b.status <> 'cancelled'
      and daterange(b.check_in, b.check_out, '[)') && daterange(p_check_in, p_check_out, '[)')
  );
  return next;
end;
$$;

-- 2. Приходи -------------------------------------------------------------------
create or replace function public.earnings_by_month(p_from date, p_to date)
returns table (
  month date, available_nights int, nights_sold int, occupancy_pct numeric,
  revenue numeric, commission numeric, net numeric, adr numeric, revpar numeric,
  direct_revenue numeric, ota_revenue numeric, direct_share_pct numeric, commission_saved numeric,
  other_income numeric, expenses numeric, profit numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with months as (
    select m::date as month_start,
           greatest(m::date, p_from) as d_from,
           least((m + interval '1 month')::date - 1, p_to) as d_to
    from generate_series(date_trunc('month', p_from::timestamp),
                         date_trunc('month', p_to::timestamp), interval '1 month') as m
  ),
  nights as (
    select
      d::date as night,
      b.source in ('airbnb', 'booking') as is_ota,
      b.total_price / (b.check_out - b.check_in) as rev,
      b.commission / (b.check_out - b.check_in) as comm,
      coalesce(ps.ota_commission_pct, 15.0) as pct
    from public.bookings b
    left join public.property_settings ps on ps.property_id = b.property_id
    cross join lateral generate_series(greatest(b.check_in, p_from)::timestamp,
                                       least(b.check_out - 1, p_to)::timestamp,
                                       interval '1 day') as d
    where b.status = 'confirmed'
      and b.total_price is not null
      and b.check_in <= p_to and b.check_out > p_from
  ),
  property_count as (
    -- самият хотел не е свободна единица: броят се стаите му
    select count(*)::int as n from public.properties p
     where not exists (select 1 from public.properties r where r.parent_id = p.id)
  ),
  money as (
    select
      date_trunc('month', me.entry_date)::date as month_start,
      sum(me.amount) filter (where me.kind = 'income') as income,
      sum(me.amount) filter (where me.kind = 'expense') as expense
    from public.money_entries me
    where me.entry_date between p_from and p_to
    group by 1
  )
  select
    mo.month_start,
    pc.n * (mo.d_to - mo.d_from + 1),
    count(n.night)::int,
    round(100.0 * count(n.night) / nullif(pc.n * (mo.d_to - mo.d_from + 1), 0), 1),
    round(coalesce(sum(n.rev), 0), 2),
    round(coalesce(sum(n.comm), 0), 2),
    round(coalesce(sum(n.rev), 0) - coalesce(sum(n.comm), 0), 2),
    round(sum(n.rev) / nullif(count(n.night), 0), 2),
    round(coalesce(sum(n.rev), 0) / nullif(pc.n * (mo.d_to - mo.d_from + 1), 0), 2),
    round(coalesce(sum(n.rev) filter (where not n.is_ota), 0), 2),
    round(coalesce(sum(n.rev) filter (where n.is_ota), 0), 2),
    round(100.0 * sum(n.rev) filter (where not n.is_ota) / nullif(sum(n.rev), 0), 1),
    round(coalesce(sum(n.rev * n.pct / 100.0) filter (where not n.is_ota), 0), 2),
    round(coalesce(mny.income, 0), 2),
    round(coalesce(mny.expense, 0), 2),
    round(coalesce(sum(n.rev), 0) - coalesce(sum(n.comm), 0) + coalesce(mny.income, 0) - coalesce(mny.expense, 0), 2)
  from months mo
  cross join property_count pc
  left join nights n on n.night between mo.d_from and mo.d_to
  left join money mny on mny.month_start = mo.month_start
  group by mo.month_start, mo.d_from, mo.d_to, pc.n, mny.income, mny.expense
  order by mo.month_start;
$$;

create or replace function public.earnings_by_property(p_from date, p_to date)
returns table (
  property_id uuid, property_name text, nights_sold int, occupancy_pct numeric,
  revenue numeric, net numeric, adr numeric, direct_share_pct numeric,
  other_income numeric, expenses numeric, profit numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with nights as (
    select
      b.property_id,
      b.source in ('airbnb', 'booking') as is_ota,
      b.total_price / (b.check_out - b.check_in) as rev,
      b.commission / (b.check_out - b.check_in) as comm
    from public.bookings b
    cross join lateral generate_series(greatest(b.check_in, p_from)::timestamp,
                                       least(b.check_out - 1, p_to)::timestamp,
                                       interval '1 day') as d
    where b.status = 'confirmed'
      and b.total_price is not null
      and b.check_in <= p_to and b.check_out > p_from
  ),
  money_by_property as (
    select
      me.property_id,
      sum(me.amount) filter (where me.kind = 'income') as income,
      sum(me.amount) filter (where me.kind = 'expense') as expense
    from public.money_entries me
    where me.entry_date between p_from and p_to
      and me.property_id is not null
    group by me.property_id
  ),
  general_money as (
    select
      sum(me.amount) filter (where me.kind = 'income') as income,
      sum(me.amount) filter (where me.kind = 'expense') as expense
    from public.money_entries me
    where me.entry_date between p_from and p_to
      and me.property_id is null
  ),
  per_property as (
    select
      p.id as property_id,
      p.name as property_name,
      count(n.rev)::int as nights_sold,
      case when exists (select 1 from public.properties r where r.parent_id = p.id) then null
           else round(100.0 * count(n.rev) / (p_to - p_from + 1), 1) end as occupancy_pct,
      round(coalesce(sum(n.rev), 0), 2) as revenue,
      round(coalesce(sum(n.rev), 0) - coalesce(sum(n.comm), 0), 2) as net,
      round(sum(n.rev) / nullif(count(n.rev), 0), 2) as adr,
      round(100.0 * sum(n.rev) filter (where not n.is_ota) / nullif(sum(n.rev), 0), 1) as direct_share_pct,
      round(coalesce(mp.income, 0), 2) as other_income,
      round(coalesce(mp.expense, 0), 2) as expenses,
      round(coalesce(sum(n.rev), 0) - coalesce(sum(n.comm), 0) + coalesce(mp.income, 0) - coalesce(mp.expense, 0), 2) as profit
    from public.properties p
    left join nights n on n.property_id = p.id
    left join money_by_property mp on mp.property_id = p.id
    -- хотел със стаи се показва само ако има свои приходи или разходи
    where mp.property_id is not null
       or not exists (select 1 from public.properties r where r.parent_id = p.id)
    group by p.id, p.name, mp.income, mp.expense
  )
  select * from per_property
  union all
  select
    null::uuid, 'Общи разходи'::text, 0, null::numeric, 0::numeric, 0::numeric, null::numeric, null::numeric,
    round(coalesce(gm.income, 0), 2),
    round(coalesce(gm.expense, 0), 2),
    round(coalesce(gm.income, 0) - coalesce(gm.expense, 0), 2)
  from general_money gm
  where coalesce(gm.income, 0) <> 0 or coalesce(gm.expense, 0) <> 0
  order by revenue desc nulls last;
$$;

-- 3. Уникален номер на фактура за собственика ------------------------------------
create or replace function public.invoices_unique_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select p.owner_id into v_owner
    from public.bookings b join public.properties p on p.id = b.property_id
   where b.id = new.booking_id;
  -- две едновременни фактури на един собственик чакат една друга
  perform pg_advisory_xact_lock(hashtext('invoice:' || coalesce(v_owner::text, '')));
  if exists (
    select 1
      from public.invoices i
      join public.bookings b on b.id = i.booking_id
      join public.properties p on p.id = b.property_id
     where p.owner_id = v_owner and i.invoice_number = new.invoice_number and i.id <> new.id
  ) then
    raise exception 'Номерът на фактурата вече е използван.' using errcode = '23505';
  end if;
  return new;
end;
$$;

revoke all on function public.invoices_unique_number() from public, anon, authenticated;

drop trigger if exists invoices_unique_number on public.invoices;
create trigger invoices_unique_number
  before insert or update of invoice_number, booking_id on public.invoices
  for each row execute function public.invoices_unique_number();

select 'Миграция 020 е пусната успешно' as status;
