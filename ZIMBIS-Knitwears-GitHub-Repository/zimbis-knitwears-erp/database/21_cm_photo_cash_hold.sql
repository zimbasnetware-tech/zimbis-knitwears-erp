-- =====================================================================
--  ASG ERP · 21 — Client Management: optional photo when closing a complaint,
--  and an alert when a technician / staff member holds cash for more than 24 hours.
--  * cm_complaints.photos  (text[] of paths in the private bucket 'cm-bills'), added by cm_complaint_photo()
--  * cm_cash_holding()     every staff member with cash in hand and since when (FIFO from the last time
--                          the balance was zero); settings 'cms'.cash_hold_hours (default 24)
--  * The alert goes to Client Management managers, Master Admins and the staff member himself (if linked
--    to a login) — once a day while the cash is not handed in. It also shows on the dashboards.
--  Re-run safe.  Needs 12 and 20.
-- =====================================================================

alter table public.cm_complaints add column if not exists photos text[] not null default '{}';
update public.app_settings set value = value || jsonb_build_object('cash_hold_hours', 24) where key = 'cms' and not (value ? 'cash_hold_hours');

create or replace function public.cm_complaint_photo(cid uuid, path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.cm_need(2, 'add photos');
  if coalesce(trim(path),'') = '' then raise exception 'No photo.'; end if;
  update public.cm_complaints set photos = array_append(photos, path) where id = cid;
  if not found then raise exception 'Complaint not found.'; end if;
end $$;
grant execute on function public.cm_complaint_photo(uuid, text) to authenticated;

-- cash in each staff member's hand and the time the oldest unreturned rupee came to him
create or replace function public.cm_cash_holding() returns table (staff_id int, staff text, profile_id uuid, balance numeric, since timestamptz, hours numeric)
language sql stable security definer set search_path = public as $$
  with e as (
    select c.staff_id, c.created_at,
           case c.kind when 'handover' then c.amount when 'collection' then c.amount when 'staff_expense' then -c.amount when 'staff_return' then -c.amount else 0 end v
    from public.cm_cash c where c.staff_id is not null and c.status = 'posted'),
  r as (select staff_id, created_at, v, sum(v) over (partition by staff_id order by created_at, v desc rows unbounded preceding) bal from e),
  z as (select staff_id, max(created_at) filter (where bal <= 0) last_zero, sum(v) balance from r group by staff_id),
  s as (select z.staff_id, z.balance, (select min(r.created_at) from r where r.staff_id = z.staff_id and r.v > 0 and (z.last_zero is null or r.created_at > z.last_zero)) since from z where z.balance > 0)
  select s.staff_id, st.name, st.profile_id, s.balance, s.since, round(extract(epoch from now() - s.since) / 3600, 1)
  from s join public.cm_staff st on st.id = s.staff_id
  where public.cm_lvl() >= 1 or st.profile_id = auth.uid() or public.is_system()
  order by s.since
$$;
grant execute on function public.cm_cash_holding() to authenticated;

create or replace function public.extra_alerts(horizon int) returns table (kind text, title text, detail text, due date, days int, link text, ref uuid)
language sql stable security definer set search_path = public as $$
  select 'cash_hold', 'Cash with ' || h.staff || ' for ' || floor(h.hours)::int || ' hours: Rs ' || to_char(h.balance, 'FM999,999,990'), 'Client Cash Book · hand it in',
         h.since::date, (h.since::date - current_date), '/cm-cash', null::uuid
  from public.cm_cash_holding() h
  where h.hours > coalesce((select (value->>'cash_hold_hours')::numeric from public.app_settings where key = 'cms'), 24)
$$;

create or replace function public.run_extra_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare h record; n int := 0; lim numeric := coalesce((select (value->>'cash_hold_hours')::numeric from public.app_settings where key = 'cms'), 24); t text; b text;
begin
  for h in select * from public.cm_cash_holding() where hours > lim loop
    insert into public.alert_sent (key) values ('cashhold:' || h.staff_id) on conflict do nothing;   -- once a day per person
    if found then
      t := 'Cash not handed in: ' || h.staff || ' · Rs ' || to_char(h.balance, 'FM999,999,990');
      b := 'In hand for ' || floor(h.hours)::int || ' hours (since ' || to_char(h.since at time zone 'Asia/Karachi', 'DD Mon HH24:MI') || ').';
      perform public.notify_module_all('cms', 'manager', 'cash_hold', t, b, '/cm-cash', null);
      insert into public.notifications (user_id, type, title, body, link)
      select ua.user_id, 'cash_hold', t, b, '/cm-cash' from public.user_access ua join public.profiles p on p.id = ua.user_id
      where ua.module = 'accounts' and ua.level in ('manager','admin') and p.active
        and not exists (select 1 from public.user_access x where x.user_id = ua.user_id and x.module = 'cms' and x.level in ('manager','admin')) and not p.is_master;
      if h.profile_id is not null then
        insert into public.notifications (user_id, type, title, body, link)
        values (h.profile_id, 'cash_hold', 'Please hand in Rs ' || to_char(h.balance, 'FM999,999,990'), b || ' Give it to the office today.', '/cm-cash');
      end if;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
