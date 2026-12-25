-- =====================================================================
-- 024: Собственикът сам изтрива акаунта си (изискване на Google Play и App Store)
--   • delete_my_account() трие САМО акаунта на влезлия потребител; няма параметър, с който да се посочи чужд.
--   • Иска вход с парола от последните 10 минути — открадната стара сесия не стига.
--   • Файловете (снимки, касови бележки) се трият ПРЕДИ това през Storage API (src/lib/deleteAccount.js):
--     Supabase не позволява триене на файлове със SQL.
-- Не променя таблици и данни. Безопасна за повторно пускане.
-- =====================================================================
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where a ->> 'method' = 'password'
      and (a ->> 'timestamp')::bigint > extract(epoch from now()) - 600
  ) then
    raise exception 'reauth_required' using errcode = '42501';
  end if;

  -- invoices пази резервацията от триене (on delete restrict), затова фактурите се махат първи
  delete from public.invoices i
  using public.bookings b, public.properties p, public.profiles pr
  where i.booking_id = b.id and b.property_id = p.id and p.owner_id = pr.id and pr.user_id = v_user;

  -- заявката „Заяви достъп“ не е вързана за акаунта, а съдържа име, телефон и имейл
  delete from public.access_requests r
  using auth.users u
  where u.id = v_user and u.email_confirmed_at is not null and lower(r.email) = lower(u.email);

  -- всичко останало пада каскадно: профил → имоти → резервации, приходи, известия…
  delete from auth.users where id = v_user;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
