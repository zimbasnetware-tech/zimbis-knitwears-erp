-- =====================================================================
--  ASG ERP · 12 — Client Management (service clients: sites, systems, complaints)
--  Clients = sites (site address, contact person, contact no, WhatsApp, file no, app id)
--  with any number of systems (type, install date, warranty), complaints with an
--  auto number, technician, equipment changed + parts, invoice and payment,
--  optional monthly bills, payments (cash / online with channel + reference),
--  dues, field staff,
--  daily cash book (opening balance carried forward, expense heads,
--  staff floats: handover / staff expense / return, approval above a
--  limit, day closing lock, bill photo), month-wise reports, Excel import.
--
--  Access: module 'cms'  view 1 · user 2 (enter data) · manager 3
--          (approve, generate bills, cancel, close day) · admin 4 (settings, import)
--
--  STANDALONE: needs only 01, 03, 04, 05 (login, access, notifications).
--  It does not use stores, cash book or any other module, so the same file
--  runs in a separate "Client Manager" database and, later, in the ERP —
--  the merge is a straight copy of the cm_* tables.
--  Re-run safe. Writes only through functions.
-- =====================================================================

-- module key 'cms' in user access
alter table public.user_access drop constraint if exists user_access_module_check;
alter table public.user_access add constraint user_access_module_check check (module in
  ('crm','store','purchase','import','sales','hr','payroll','service','accounts','projects','reports','cms'));

-- Client Management level: own 'cms' access, and an Accounts Manager counts as a CMS manager (full cash book access)
create or replace function public.cm_lvl() returns int
language sql stable security definer set search_path = public as $$
  select greatest(public.access_level('cms'), case when public.access_level('accounts') >= 3 then 3 else 0 end)
$$;
grant execute on function public.cm_lvl() to authenticated;

-- settings table (also created by 07; repeated so this file runs standalone)
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references public.profiles(id) default auth.uid(),
  updated_at  timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists settings_read on public.app_settings;
create policy settings_read on public.app_settings for select to authenticated using (public.is_approved());
drop policy if exists settings_write on public.app_settings;
create policy settings_write on public.app_settings for all to authenticated using (public.is_master()) with check (public.is_master());

insert into public.app_settings (key, value) values ('cms', jsonb_build_object(
  'company_name', 'ASG Systems',
  'due_days', 10,
  'approval_limit', 5000,
  'heads', jsonb_build_array('Petrol / Patrol','Bike Service / Repair','Staff Lunch','Tea / Refreshment','Water','Utility Bills','Office Supplies','Medical','Guest','Repair / Maintenance','Transport','Miscellaneous'),
  'channels', jsonb_build_array('Bank Transfer','JazzCash','Easypaisa','Cheque','Other'),
  'categories', jsonb_build_array('Not Working','Remote Issue','Battery','Wiring','Motor Fault','Sensor / Photocell','Fence Voltage Low','Shifting','Billing','Other'),
  'system_types', jsonb_build_array(
    jsonb_build_object('name','Fence','warranty_months',12), jsonb_build_object('name','D5 Evo','warranty_months',12),
    jsonb_build_object('name','D10','warranty_months',12), jsonb_build_object('name','D3','warranty_months',12),
    jsonb_build_object('name','D2 Turbo','warranty_months',12), jsonb_build_object('name','Swing System','warranty_months',12),
    jsonb_build_object('name','Sliding Gate','warranty_months',12), jsonb_build_object('name','Traffic Barrier','warranty_months',12),
    jsonb_build_object('name','CCTV','warranty_months',12)),
  'areas', jsonb_build_array(),
  'wa_template', 'Dear {name}, your balance with {company} for {site} is Rs {amount}. Kindly pay at your earliest. Thank you.'
)) on conflict (key) do nothing;

create sequence if not exists public.cm_client_seq;
create sequence if not exists public.cm_bill_seq;
create sequence if not exists public.cm_rcp_seq;
create sequence if not exists public.cm_cmp_seq;
create sequence if not exists public.cm_cash_seq;

-- ---------- tables ----------
create table if not exists public.cm_staff (
  id          serial primary key,
  name        text not null,
  phone       text,
  role        text,
  profile_id  uuid references public.profiles(id),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists cm_staff_name_unique on public.cm_staff (lower(name));

create table if not exists public.cm_clients (
  id             uuid primary key default gen_random_uuid(),
  client_no      text not null unique,
  name           text not null,
  contact_person text,
  mobile         text,
  mobile_norm    text,
  alt_phone      text,
  email          text,
  address        text,
  area           text,
  city           text,
  service        text,                 -- what they get (package / plan)
  monthly_fee    numeric(14,2) not null default 0 check (monthly_fee >= 0),
  billing_start  date not null default date_trunc('month', current_date)::date,
  status         text not null default 'active' check (status in ('active','paused','closed')),
  pay_ref        text,                 -- reference the client writes on online transfers
  company_id     uuid,                 -- optional link to ERP companies after merge
  notes          text,
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
alter table public.cm_clients add column if not exists file_no text;
alter table public.cm_clients add column if not exists app_id text;
alter table public.cm_clients add column if not exists whatsapp text;
alter table public.cm_clients add column if not exists ref_by text;
create unique index if not exists cm_clients_appid on public.cm_clients (lower(app_id)) where coalesce(app_id,'') <> '';
create index if not exists cm_clients_name on public.cm_clients (lower(name));

-- systems installed at a client's site (any number)
create table if not exists public.cm_systems (
  id               serial primary key,
  client_id        uuid not null references public.cm_clients(id) on delete cascade,
  system_type      text not null,
  install_date     date,
  warranty_months  int not null default 12 check (warranty_months between 0 and 120),
  serial_no        text,
  notes            text,
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);
create index if not exists cm_systems_client on public.cm_systems (client_id);

create unique index if not exists cm_clients_payref on public.cm_clients (lower(pay_ref)) where coalesce(pay_ref,'') <> '';
create index if not exists cm_clients_mobile on public.cm_clients (mobile_norm);

create table if not exists public.cm_bills (
  id           uuid primary key default gen_random_uuid(),
  bill_no      text not null unique,
  client_id    uuid not null references public.cm_clients(id),
  period       date not null,          -- first day of the billed month
  kind         text not null default 'monthly' check (kind in ('monthly','extra','complaint')),
  description  text,
  amount       numeric(14,2) not null check (amount > 0),
  due_date     date not null,
  status       text not null default 'open' check (status in ('open','cancelled')),
  cancel_reason text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create unique index if not exists cm_bills_one_monthly on public.cm_bills (client_id, period) where kind = 'monthly' and status = 'open';
create index if not exists cm_bills_period on public.cm_bills (period);

create table if not exists public.cm_payments (
  id            uuid primary key default gen_random_uuid(),
  receipt_no    text not null unique,
  client_id     uuid not null references public.cm_clients(id),
  pay_date      date not null default current_date,
  amount        numeric(14,2) not null check (amount > 0),
  mode          text not null check (mode in ('cash','online')),
  channel       text,
  reference     text,
  staff_id      int references public.cm_staff(id),   -- who collected it
  notes         text,
  status        text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists cm_payments_date on public.cm_payments (pay_date);

create table if not exists public.cm_complaints (
  id            uuid primary key default gen_random_uuid(),
  complaint_no  text not null unique,
  client_id     uuid not null references public.cm_clients(id),
  opened_at     timestamptz not null default now(),
  category      text,
  description   text not null,
  priority      text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  staff_id      int references public.cm_staff(id),
  status        text not null default 'new' check (status in ('new','in_progress','done','cancelled')),
  resolved_at   timestamptz,
  resolution    text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists public.cm_complaint_log (
  id            bigserial primary key,
  complaint_id  uuid not null references public.cm_complaints(id) on delete cascade,
  at            timestamptz not null default now(),
  by_user       uuid references public.profiles(id) default auth.uid(),
  action        text not null,
  note          text
);

alter table public.cm_complaints add column if not exists system_id int references public.cm_systems(id);
alter table public.cm_complaints add column if not exists contact_person text;
alter table public.cm_complaints add column if not exists contact_no text;
alter table public.cm_complaints add column if not exists equipment_changed boolean not null default false;
alter table public.cm_complaints add column if not exists parts text;
alter table public.cm_complaints add column if not exists charge numeric(14,2) not null default 0 check (charge >= 0);
alter table public.cm_complaints add column if not exists bill_id uuid references public.cm_bills(id);
alter table public.cm_bills add column if not exists complaint_id uuid references public.cm_complaints(id);

-- daily cash book: 'in' + 'staff_return' add to the box; 'out' + 'handover' take from it.
-- staff float: handover gives cash to a staff member, staff_expense is what they spent from it,
-- staff_return is what they gave back. staff_expense does not touch the box.
create table if not exists public.cm_cash (
  id             bigserial primary key,
  entry_no       text not null unique,
  entry_date     date not null default current_date,
  kind           text not null,
  staff_id       int references public.cm_staff(id),
  party          text,
  description    text not null,
  head           text,
  amount         numeric(14,2) not null check (amount > 0),
  status         text not null default 'posted' check (status in ('posted','pending','rejected','cancelled')),
  approved_by    uuid references public.profiles(id),
  approved_at    timestamptz,
  decision_note  text,
  photo_path     text,
  cancel_reason  text,
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create index if not exists cm_cash_date on public.cm_cash (entry_date);
-- 'collection' = cash a staff member collected from a client (in their hand until handed in with 'staff_return')
alter table public.cm_cash drop constraint if exists cm_cash_kind_check;
alter table public.cm_cash add constraint cm_cash_kind_check check (kind in ('in','out','handover','staff_expense','staff_return','collection'));
alter table public.cm_cash add column if not exists payment_id uuid references public.cm_payments(id);
create unique index if not exists cm_cash_payment on public.cm_cash (payment_id) where payment_id is not null;

create table if not exists public.cm_day_close (
  close_date    date primary key,
  book_balance  numeric(14,2) not null,
  counted       numeric(14,2) not null,
  difference    numeric(14,2) not null,
  note          text,
  closed_by     uuid references public.profiles(id) default auth.uid(),
  closed_at     timestamptz not null default now()
);

-- ---------- RLS: anyone with Client Management access reads; writes only via functions ----------
alter table public.cm_staff         enable row level security;
alter table public.cm_clients       enable row level security;
alter table public.cm_bills         enable row level security;
alter table public.cm_payments      enable row level security;
alter table public.cm_complaints    enable row level security;
alter table public.cm_complaint_log enable row level security;
alter table public.cm_cash          enable row level security;
alter table public.cm_systems       enable row level security;
drop policy if exists cm_systems_read on public.cm_systems;
create policy cm_systems_read on public.cm_systems for select to authenticated using (public.cm_lvl() >= 1);
alter table public.cm_day_close     enable row level security;
drop policy if exists cm_staff_read on public.cm_staff;
create policy cm_staff_read on public.cm_staff for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_clients_read on public.cm_clients;
create policy cm_clients_read on public.cm_clients for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_bills_read on public.cm_bills;
create policy cm_bills_read on public.cm_bills for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_payments_read on public.cm_payments;
create policy cm_payments_read on public.cm_payments for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_complaints_read on public.cm_complaints;
create policy cm_complaints_read on public.cm_complaints for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_clog_read on public.cm_complaint_log;
create policy cm_clog_read on public.cm_complaint_log for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_cash_read on public.cm_cash;
create policy cm_cash_read on public.cm_cash for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_close_read on public.cm_day_close;
create policy cm_close_read on public.cm_day_close for select to authenticated using (public.cm_lvl() >= 1);

-- private bucket for expense bill photos (opened with short-lived signed links)
insert into storage.buckets (id, name, public) values ('cm-bills', 'cm-bills', false) on conflict (id) do nothing;
drop policy if exists cm_bills_photo_read on storage.objects;
create policy cm_bills_photo_read on storage.objects for select to authenticated using (bucket_id = 'cm-bills' and public.cm_lvl() >= 1);
drop policy if exists cm_bills_photo_write on storage.objects;
create policy cm_bills_photo_write on storage.objects for insert to authenticated with check (bucket_id = 'cm-bills' and public.cm_lvl() >= 2);

-- ---------- helpers ----------
create or replace function public.cm_setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value->k from public.app_settings where key = 'cms'
$$;

create or replace function public.cm_notify(min_level int, ntype text, ttl text, bdy text, lnk text) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link)
  select pr.id, ntype, ttl, bdy, lnk from public.profiles pr
  where pr.active and pr.status = 'approved' and pr.id is distinct from auth.uid()
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'cms'
         and (case ua.level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end) >= min_level))
$$;
revoke all on function public.cm_notify(int, text, text, text, text) from public;
revoke all on function public.cm_notify(int, text, text, text, text) from authenticated;
do $$ begin execute 'revoke all on function public.cm_notify(int, text, text, text, text) from anon'; exception when undefined_object then null; end $$;

create or replace function public.cm_need(n int, what text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.cm_lvl() < n then
    raise exception 'You do not have permission to %. (Client Management % level needed)', what,
      case n when 1 then 'view' when 2 then 'user' when 3 then 'manager' else 'admin' end;
  end if;
end $$;

create or replace function public.cm_last_close() returns date
language sql stable security definer set search_path = public as $$ select max(close_date) from public.cm_day_close $$;

-- ---------- settings ----------
create or replace function public.cm_save_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.cm_need(4, 'change Client Management settings');
  if coalesce((v->>'approval_limit')::numeric, 0) < 0 or coalesce((v->>'due_days')::int, 0) < 0 then raise exception 'Limits cannot be negative.'; end if;
  insert into public.app_settings (key, value, updated_at) values ('cms', v, now())
  on conflict (key) do update set value = excluded.value, updated_by = auth.uid(), updated_at = now();
end $$;
grant execute on function public.cm_save_settings(jsonb) to authenticated;

-- ---------- staff ----------
create or replace function public.cm_save_staff(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare sid int := nullif(p->>'id','')::int;
begin
  perform public.cm_need(3, 'add or edit staff');
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the staff name.'; end if;
  begin
    if sid is null then
      insert into public.cm_staff (name, phone, role) values (trim(p->>'name'), p->>'phone', p->>'role') returning id into sid;
    else
      update public.cm_staff set name = trim(p->>'name'), phone = p->>'phone', role = p->>'role',
        active = coalesce((p->>'active')::boolean, active) where id = sid;
    end if;
  exception when unique_violation then raise exception 'A staff member named "%" already exists.', trim(p->>'name');
  end;
  return sid;
end $$;
grant execute on function public.cm_save_staff(jsonb) to authenticated;

-- ---------- clients ----------
create or replace function public.cm_save_client(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid := nullif(p->>'id','')::uuid; mn text := right(regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'), 10); dup text; no text; sy jsonb;
begin
  perform public.cm_need(2, 'add or edit clients');
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the site address.'; end if;
  if coalesce((p->>'monthly_fee')::numeric, 0) < 0 then raise exception 'Monthly fee cannot be negative.'; end if;
  if length(mn) = 10 and not coalesce((p->>'allow_duplicate')::boolean, false) then
    select coalesce(nullif(app_id,''), client_no) || ' ' || name into dup from public.cm_clients where mobile_norm = mn and status <> 'closed' and id is distinct from cid limit 1;
    if dup is not null then raise exception 'This contact number is already saved for %. Tick "same number allowed" to save anyway (one owner, two sites).', dup; end if;
  end if;
  if jsonb_typeof(p->'systems') = 'array' then
    for sy in select * from jsonb_array_elements(p->'systems') loop
      if coalesce(trim(sy->>'system_type'),'') = '' and not coalesce((sy->>'remove')::boolean, false) then raise exception 'Choose the type for every system, or remove the empty row.'; end if;
      if nullif(sy->>'install_date','')::date > current_date then raise exception 'Install date of % cannot be in the future.', sy->>'system_type'; end if;
    end loop;
  end if;
  begin
    if cid is null then
      no := 'CL-' || lpad(nextval('public.cm_client_seq')::text, 4, '0');
      insert into public.cm_clients (client_no, name, pay_ref) values (no, trim(p->>'name'), no) returning id into cid;
    end if;
    update public.cm_clients set name = trim(p->>'name'), contact_person = p->>'contact_person', mobile = p->>'mobile', mobile_norm = nullif(mn,''),
      whatsapp = p->>'whatsapp', alt_phone = p->>'alt_phone', email = p->>'email', address = coalesce(p->>'address', address), area = p->>'area', city = p->>'city',
      service = p->>'service', file_no = nullif(trim(p->>'file_no'),''), app_id = nullif(trim(p->>'app_id'),''), ref_by = p->>'ref_by',
      monthly_fee = coalesce(nullif(p->>'monthly_fee','')::numeric, monthly_fee),
      billing_start = coalesce(date_trunc('month', nullif(p->>'billing_start','')::date)::date, billing_start),
      status = coalesce(nullif(p->>'status',''), status), company_id = nullif(p->>'company_id','')::uuid, notes = p->>'notes'
    where id = cid;
  exception when unique_violation then raise exception 'App ID "%" is already used by another client.', p->>'app_id';
  end;
  if jsonb_typeof(p->'systems') = 'array' then
    for sy in select * from jsonb_array_elements(p->'systems') loop
      if coalesce((sy->>'remove')::boolean, false) then
        if nullif(sy->>'id','') is not null then
          if exists (select 1 from public.cm_complaints where system_id = (sy->>'id')::int) then
            update public.cm_systems set active = false where id = (sy->>'id')::int and client_id = cid;
          else
            delete from public.cm_systems where id = (sy->>'id')::int and client_id = cid;
          end if;
        end if;
      elsif nullif(sy->>'id','') is null then
        insert into public.cm_systems (client_id, system_type, install_date, warranty_months, serial_no, notes)
        values (cid, trim(sy->>'system_type'), nullif(sy->>'install_date','')::date,
                coalesce(nullif(sy->>'warranty_months','')::int,
                         (select (t->>'warranty_months')::int from jsonb_array_elements(coalesce(public.cm_setting('system_types'), '[]'::jsonb)) t where lower(t->>'name') = lower(trim(sy->>'system_type')) limit 1), 12),
                nullif(sy->>'serial_no',''), nullif(sy->>'notes',''));
      else
        update public.cm_systems set system_type = trim(sy->>'system_type'), install_date = nullif(sy->>'install_date','')::date,
          warranty_months = coalesce(nullif(sy->>'warranty_months','')::int, warranty_months), serial_no = nullif(sy->>'serial_no',''),
          notes = nullif(sy->>'notes',''), active = true
        where id = (sy->>'id')::int and client_id = cid;
      end if;
    end loop;
  end if;
  return cid;
end $$;
grant execute on function public.cm_save_client(jsonb) to authenticated;

-- ---------- bills ----------
create or replace function public.cm_generate_bills(month date) returns int
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', month)::date; n int := 0; c record; dd int := coalesce((public.cm_setting('due_days'))::text::int, 10);
begin
  perform public.cm_need(3, 'generate monthly bills');
  if m > date_trunc('month', current_date + 31)::date then raise exception 'You can bill at most one month ahead.'; end if;
  for c in select * from public.cm_clients where status = 'active' and monthly_fee > 0 and billing_start <= m
           and not exists (select 1 from public.cm_bills b where b.client_id = cm_clients.id and b.period = m and b.kind = 'monthly' and b.status = 'open')
           order by client_no loop
    insert into public.cm_bills (bill_no, client_id, period, kind, description, amount, due_date)
    values ('BL-' || to_char(m, 'YYYY') || '-' || lpad(nextval('public.cm_bill_seq')::text, 5, '0'), c.id, m, 'monthly',
            'Monthly charges ' || to_char(m, 'Mon YYYY'), c.monthly_fee, m + dd);
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.cm_generate_bills(date) to authenticated;

create or replace function public.cm_add_bill(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare bid uuid; m date := date_trunc('month', coalesce(nullif(p->>'period','')::date, current_date))::date; k text := coalesce(nullif(p->>'kind',''), 'extra');
begin
  perform public.cm_need(2, 'add bills');
  if not exists (select 1 from public.cm_clients where id = (p->>'client_id')::uuid) then raise exception 'Choose the client.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Amount must be more than zero.'; end if;
  if k = 'extra' and coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe what this bill is for.'; end if;
  begin
    insert into public.cm_bills (bill_no, client_id, period, kind, description, amount, due_date)
    values ('BL-' || to_char(m, 'YYYY') || '-' || lpad(nextval('public.cm_bill_seq')::text, 5, '0'), (p->>'client_id')::uuid, m, k,
            coalesce(nullif(trim(p->>'description'),''), 'Monthly charges ' || to_char(m, 'Mon YYYY')), (p->>'amount')::numeric,
            coalesce(nullif(p->>'due_date','')::date, m + coalesce((public.cm_setting('due_days'))::text::int, 10)))
    returning id into bid;
  exception when unique_violation then raise exception 'This client already has a monthly bill for %.', to_char(m, 'Mon YYYY');
  end;
  return bid;
end $$;
grant execute on function public.cm_add_bill(jsonb) to authenticated;

create or replace function public.cm_cancel_bill(bid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.cm_need(3, 'cancel bills');
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
  update public.cm_bills set status = 'cancelled', cancel_reason = reason where id = bid and status = 'open';
  if not found then raise exception 'Bill not found or already cancelled.'; end if;
end $$;
grant execute on function public.cm_cancel_bill(uuid, text) to authenticated;

-- ---------- payments ----------
create or replace function public.cm_record_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; d date := coalesce(nullif(p->>'pay_date','')::date, current_date); md text := p->>'mode'; rno text; sid int := nullif(p->>'staff_id','')::int;
        cl public.cm_clients; lc date;
begin
  perform public.cm_need(2, 'record payments');
  select * into cl from public.cm_clients where id = (p->>'client_id')::uuid;
  if cl.id is null then raise exception 'Choose the client.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Amount must be more than zero.'; end if;
  if md not in ('cash','online') then raise exception 'Choose cash or online.'; end if;
  if md = 'online' and coalesce(trim(p->>'channel'),'') = '' then raise exception 'Choose how the online payment came (bank, JazzCash, Easypaisa...).'; end if;
  if d > current_date then raise exception 'Payment date cannot be in the future.'; end if;
  if md = 'online' and coalesce(trim(p->>'reference'),'') <> '' and exists (select 1 from public.cm_payments where status = 'posted' and lower(reference) = lower(trim(p->>'reference')) and channel = p->>'channel') then
    raise exception 'A payment with reference % via % is already recorded.', trim(p->>'reference'), p->>'channel';
  end if;
  if md = 'cash' then
    lc := public.cm_last_close();
    if lc is not null and d <= lc then raise exception 'The client cash book is closed up to %. Use a later date.', to_char(lc, 'DD Mon YYYY'); end if;
    if sid is not null and not exists (select 1 from public.cm_staff where id = sid and active) then raise exception 'Choose an active staff member.'; end if;
  end if;
  rno := 'RC-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.cm_rcp_seq')::text, 5, '0');
  insert into public.cm_payments (receipt_no, client_id, pay_date, amount, mode, channel, reference, staff_id, notes)
  values (rno, cl.id, d, (p->>'amount')::numeric, md, case when md = 'online' then p->>'channel' end, nullif(trim(p->>'reference'),''), sid, p->>'notes')
  returning id into pid;
  -- cash goes into the client cash book by itself: to the box (office) or into the collecting staff member's hand
  if md = 'cash' then
    insert into public.cm_cash (entry_no, entry_date, kind, staff_id, party, description, amount, payment_id)
    values ('CB-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.cm_cash_seq')::text, 5, '0'), d, case when sid is null then 'in' else 'collection' end, sid,
            cl.name, 'Client payment ' || rno || coalesce(' · ' || nullif(p->>'notes',''), ''), (p->>'amount')::numeric, pid);
  end if;
  return pid;
end $$;
grant execute on function public.cm_record_payment(jsonb) to authenticated;

create or replace function public.cm_cancel_payment(pid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.cm_cash; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'cancel payments');
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
  if not exists (select 1 from public.cm_payments where id = pid and status = 'posted') then raise exception 'Payment not found or already cancelled.'; end if;
  select * into e from public.cm_cash where payment_id = pid and status = 'posted';
  if e.id is not null then
    if lc is not null and e.entry_date <= lc then raise exception 'This cash was counted in a closed day (%). It can no longer be cancelled.', to_char(lc, 'DD Mon YYYY'); end if;
    if e.kind = 'collection' and public.cm_staff_balance(e.staff_id) < e.amount then
      raise exception 'The staff member has already handed in this cash. Cancel the hand-in entry first.'; end if;
    update public.cm_cash set status = 'cancelled', cancel_reason = 'Payment cancelled: ' || reason where id = e.id;
  end if;
  update public.cm_payments set status = 'cancelled', cancel_reason = reason where id = pid;
end $$;
grant execute on function public.cm_cancel_payment(uuid, text) to authenticated;

-- dues per client: unpaid bills are settled oldest first
create or replace function public.cm_dues() returns table (client_id uuid, billed numeric, paid numeric, balance numeric, oldest_unpaid date, months_due int, last_payment date)
language sql stable security definer set search_path = public as $$
  with b as (
    select client_id, period, amount, sum(amount) over (partition by client_id order by period, created_at) as cum
    from public.cm_bills where status = 'open'
  ), pay as (
    select client_id, sum(amount) as paid, max(pay_date) as last_payment from public.cm_payments where status = 'posted' group by client_id
  ), t as (select client_id, sum(amount) as billed from b group by client_id)
  select c.id, coalesce(t.billed, 0), coalesce(pay.paid, 0), coalesce(t.billed, 0) - coalesce(pay.paid, 0),
         (select min(period) from b where b.client_id = c.id and b.cum > coalesce(pay.paid, 0)),
         (select count(*)::int from b where b.client_id = c.id and b.cum > coalesce(pay.paid, 0)),
         pay.last_payment
  from public.cm_clients c left join t on t.client_id = c.id left join pay on pay.client_id = c.id
  where public.cm_lvl() >= 1
$$;
grant execute on function public.cm_dues() to authenticated;

-- each open bill: how much of it is still unpaid (payments settle the oldest bills first)
create or replace function public.cm_bill_status() returns table (bill_id uuid, client_id uuid, amount numeric, due numeric)
language sql stable security definer set search_path = public as $$
  with b as (
    select id, client_id, amount, sum(amount) over (partition by client_id order by period, created_at, bill_no) as cum
    from public.cm_bills where status = 'open'
  ), pay as (select client_id, sum(amount) as paid from public.cm_payments where status = 'posted' group by client_id)
  select b.id, b.client_id, b.amount, greatest(0, least(b.amount, b.cum - coalesce(pay.paid, 0)))
  from b left join pay on pay.client_id = b.client_id
  where public.cm_lvl() >= 1
$$;
grant execute on function public.cm_bill_status() to authenticated;

-- ---------- complaints ----------
create or replace function public.cm_next_complaint_no() returns bigint
language sql stable security definer set search_path = public as $$
  select case when is_called then last_value + 1 else last_value end from public.cm_cmp_seq
$$;
grant execute on function public.cm_next_complaint_no() to authenticated;

-- invoice for a complaint (+ optional payment at the same time); called only from cm_complaint_action
create or replace function public.cm_complaint_invoice(cid uuid, amt numeric, pay jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.cm_complaints; bid uuid;
begin
  select * into c from public.cm_complaints where id = cid;
  if c.bill_id is not null then raise exception 'This complaint already has invoice %.', (select bill_no from public.cm_bills where id = c.bill_id); end if;
  if coalesce(amt, 0) <= 0 then return null; end if;
  bid := public.cm_add_bill(jsonb_build_object('client_id', c.client_id, 'period', current_date, 'kind', 'complaint', 'amount', amt,
           'description', 'Service charges, complaint #' || c.complaint_no || coalesce(' (' || nullif(c.parts,'') || ')', '')));
  update public.cm_bills set complaint_id = cid where id = bid;
  update public.cm_complaints set charge = amt, bill_id = bid where id = cid;
  if coalesce(pay->>'mode','') in ('cash','online') then
    perform public.cm_record_payment(jsonb_build_object('client_id', c.client_id, 'amount', coalesce(nullif(pay->>'amount','')::numeric, amt), 'mode', pay->>'mode',
      'channel', pay->>'channel', 'reference', pay->>'reference', 'staff_id', coalesce(nullif(pay->>'staff_id',''), c.staff_id::text), 'notes', 'Complaint #' || c.complaint_no));
  end if;
  return bid;
end $$;
revoke all on function public.cm_complaint_invoice(uuid, numeric, jsonb) from public;
revoke all on function public.cm_complaint_invoice(uuid, numeric, jsonb) from authenticated;

create or replace function public.cm_complaint_create(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; no text; cl uuid := nullif(p->>'client_id','')::uuid; sid int := nullif(p->>'system_id','')::int;
begin
  perform public.cm_need(2, 'register complaints');
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe the complaint.'; end if;
  if cl is null and jsonb_typeof(p->'new_client') = 'object' then
    cl := public.cm_save_client((p->'new_client') || jsonb_build_object('allow_duplicate', true));
  end if;
  if cl is null or not exists (select 1 from public.cm_clients where id = cl) then raise exception 'Choose the client from the list, or add them as a new client.'; end if;
  if sid is not null and not exists (select 1 from public.cm_systems where id = sid and client_id = cl) then raise exception 'That system does not belong to this client.'; end if;
  no := nextval('public.cm_cmp_seq')::text;
  insert into public.cm_complaints (complaint_no, client_id, system_id, contact_person, contact_no, opened_at, category, description, priority, staff_id, status)
  values (no, cl, sid, coalesce(nullif(trim(p->>'contact_person'),''), (select contact_person from public.cm_clients where id = cl)),
          coalesce(nullif(trim(p->>'contact_no'),''), (select mobile from public.cm_clients where id = cl)),
          coalesce(nullif(p->>'opened_at','')::timestamptz, now()), p->>'category', trim(p->>'description'),
          coalesce(nullif(p->>'priority',''), 'normal'), nullif(p->>'staff_id','')::int, case when nullif(p->>'staff_id','') is null then 'new' else 'in_progress' end)
  returning id into cid;
  insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'opened', trim(p->>'description'));
  if nullif(p->>'staff_id','') is not null then
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'assigned', (select name from public.cm_staff where id = (p->>'staff_id')::int));
  end if;
  if (p->>'priority') = 'urgent' then perform public.cm_notify(3, 'cm_complaint', 'Urgent complaint #' || no, trim(p->>'description'), '/cm-complaints'); end if;
  return cid;
end $$;
grant execute on function public.cm_complaint_create(jsonb) to authenticated;

create or replace function public.cm_complaint_action(cid uuid, action text, p jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c public.cm_complaints; nm text; amt numeric := coalesce(nullif(p->>'charge','')::numeric, 0); chg boolean := coalesce((p->>'equipment_changed')::boolean, false);
begin
  perform public.cm_need(2, 'update complaints');
  select * into c from public.cm_complaints where id = cid for update;
  if not found then raise exception 'Complaint not found.'; end if;
  if action = 'assign' then
    select name into nm from public.cm_staff where id = nullif(p->>'staff_id','')::int and active;
    if nm is null then raise exception 'Choose an active technician.'; end if;
    if c.status in ('done','cancelled') then raise exception 'This complaint is closed. Reopen it first.'; end if;
    update public.cm_complaints set staff_id = (p->>'staff_id')::int, status = 'in_progress' where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'assigned', nm);
  elsif action = 'update' then
    if c.status in ('done','cancelled') then raise exception 'This complaint is closed. Reopen it first.'; end if;
    if nullif(p->>'system_id','') is not null and not exists (select 1 from public.cm_systems where id = (p->>'system_id')::int and client_id = c.client_id) then
      raise exception 'That system does not belong to this client.'; end if;
    update public.cm_complaints set contact_person = coalesce(p->>'contact_person', contact_person), contact_no = coalesce(p->>'contact_no', contact_no),
      system_id = case when p ? 'system_id' then nullif(p->>'system_id','')::int else system_id end, category = coalesce(p->>'category', category),
      priority = coalesce(nullif(p->>'priority',''), priority), description = coalesce(nullif(trim(p->>'description'),''), description)
    where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'edited', null);
  elsif action = 'done' then
    if c.status in ('done','cancelled') then raise exception 'This complaint is already closed.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Write what was done to resolve it.'; end if;
    if c.staff_id is null and nullif(p->>'staff_id','') is null then raise exception 'Choose the technician who attended it.'; end if;
    if chg and coalesce(trim(p->>'parts'),'') = '' then raise exception 'Write which equipment or parts were changed.'; end if;
    if amt < 0 then raise exception 'Amount cannot be negative.'; end if;
    update public.cm_complaints set status = 'done', resolved_at = now(), resolution = trim(p->>'note'),
      staff_id = coalesce(nullif(p->>'staff_id','')::int, staff_id), equipment_changed = chg, parts = case when chg then nullif(trim(p->>'parts'),'') end
    where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'resolved',
      trim(p->>'note') || case when chg then ' · Changed: ' || trim(p->>'parts') else '' end || case when amt > 0 then ' · Rs ' || to_char(amt, 'FM999,999,990') else '' end);
    perform public.cm_complaint_invoice(cid, amt, p->'pay');
  elsif action = 'invoice' then
    if c.status <> 'done' then raise exception 'Close the complaint first, then make the invoice.'; end if;
    if amt <= 0 then raise exception 'Enter the amount.'; end if;
    perform public.cm_complaint_invoice(cid, amt, p->'pay');
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'invoiced', 'Rs ' || to_char(amt, 'FM999,999,990'));
  elsif action = 'cancel' then
    if c.status in ('done','cancelled') then raise exception 'This complaint is already closed.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
    update public.cm_complaints set status = 'cancelled', resolved_at = now(), resolution = trim(p->>'note') where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'cancelled', trim(p->>'note'));
  elsif action = 'reopen' then
    perform public.cm_need(3, 'reopen complaints');
    if c.status not in ('done','cancelled') then raise exception 'This complaint is still open.'; end if;
    update public.cm_complaints set status = case when staff_id is null then 'new' else 'in_progress' end, resolved_at = null where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'reopened', p->>'note');
  elsif action = 'note' then
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Write the note.'; end if;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'note', trim(p->>'note'));
  else raise exception 'Unknown action %', action;
  end if;
end $$;
grant execute on function public.cm_complaint_action(uuid, text, jsonb) to authenticated;

-- ---------- cash book ----------
create or replace function public.cm_staff_balance(sid int) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case kind when 'handover' then amount when 'collection' then amount when 'staff_expense' then -amount when 'staff_return' then -amount else 0 end), 0)
  from public.cm_cash where staff_id = sid and status = 'posted'
$$;

create or replace function public.cm_cash_entry(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare k text := p->>'kind'; d date := coalesce(nullif(p->>'entry_date','')::date, current_date); amt numeric := coalesce((p->>'amount')::numeric, 0);
        sid int := nullif(p->>'staff_id','')::int; lc date := public.cm_last_close(); st text := 'posted'; eid bigint; no text; sname text; bal numeric;
        lim numeric := coalesce((public.cm_setting('approval_limit'))::text::numeric, 0);
begin
  perform public.cm_need(2, 'make cash book entries');
  if k not in ('in','out','handover','staff_expense','staff_return') then raise exception 'Choose the entry type.'; end if;
  if amt <= 0 then raise exception 'Amount must be more than zero.'; end if;
  if d > current_date then raise exception 'Date cannot be in the future.'; end if;
  if lc is not null and d <= lc then raise exception 'The cash book is closed up to %. Enter it on a later date.', to_char(lc, 'DD Mon YYYY'); end if;
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Write a description.'; end if;
  if k in ('out','staff_expense') and coalesce(trim(p->>'head'),'') = '' then raise exception 'Choose the expense head.'; end if;
  if k in ('handover','staff_expense','staff_return') then
    select name into sname from public.cm_staff where id = sid and active;
    if sname is null then raise exception 'Choose the staff member.'; end if;
  end if;
  if k in ('staff_expense','staff_return') then
    bal := public.cm_staff_balance(sid);
    if amt > bal then raise exception '% has only Rs % in hand. Record the cash handed over first.', sname, to_char(bal, 'FM999,999,999,990.##'); end if;
  end if;
  if k in ('out','staff_expense') and lim > 0 and amt > lim and public.cm_lvl() < 3 then st := 'pending'; end if;
  no := 'CB-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.cm_cash_seq')::text, 5, '0');
  insert into public.cm_cash (entry_no, entry_date, kind, staff_id, party, description, head, amount, status, photo_path)
  values (no, d, k, sid, coalesce(nullif(trim(p->>'party'),''), sname), trim(p->>'description'),
          case when k in ('out','staff_expense') then trim(p->>'head') end, amt, st, nullif(p->>'photo_path',''))
  returning id into eid;
  if st = 'pending' then
    perform public.cm_notify(3, 'cm_approval', 'Expense needs approval: Rs ' || to_char(amt, 'FM999,999,990'), trim(p->>'description'), '/cm-cash');
  end if;
  return eid;
end $$;
grant execute on function public.cm_cash_entry(jsonb) to authenticated;

create or replace function public.cm_cash_decide(eid bigint, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e public.cm_cash; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'approve expenses');
  select * into e from public.cm_cash where id = eid for update;
  if not found or e.status <> 'pending' then raise exception 'This entry is not waiting for approval.'; end if;
  if e.created_by = auth.uid() and not public.is_master() then raise exception 'You cannot approve your own entry.'; end if;
  if lc is not null and e.entry_date <= lc then raise exception 'That day is already closed.'; end if;
  if approve and e.kind = 'staff_expense' and e.amount > public.cm_staff_balance(e.staff_id) then raise exception 'The staff member no longer has enough cash in hand for this.'; end if;
  update public.cm_cash set status = case when approve then 'posted' else 'rejected' end, approved_by = auth.uid(), approved_at = now(), decision_note = note where id = eid;
  insert into public.notifications (user_id, type, title, body, link)
  values (e.created_by, 'cm_decision', e.entry_no || case when approve then ' approved' else ' rejected' end, coalesce(note, e.description), '/cm-cash');
end $$;
grant execute on function public.cm_cash_decide(bigint, boolean, text) to authenticated;

create or replace function public.cm_cash_cancel(eid bigint, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.cm_cash; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'cancel cash entries');
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
  select * into e from public.cm_cash where id = eid for update;
  if not found or e.status not in ('posted','pending') then raise exception 'Entry not found or already cancelled.'; end if;
  if lc is not null and e.entry_date <= lc then raise exception 'That day is closed; entries can no longer be cancelled.'; end if;
  if e.payment_id is not null then raise exception 'This line comes from receipt %. Cancel the payment instead.', (select receipt_no from public.cm_payments where id = e.payment_id); end if;
  if e.kind = 'handover' and e.status = 'posted' and public.cm_staff_balance(e.staff_id) < e.amount then
    raise exception 'The staff member has already spent part of this cash. Cancel those entries first.';
  end if;
  update public.cm_cash set status = 'cancelled', cancel_reason = reason where id = eid;
end $$;
grant execute on function public.cm_cash_cancel(bigint, text) to authenticated;

-- cash in the box at the end of a day (posted entries only)
create or replace function public.cm_box_balance(upto date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case kind when 'in' then amount when 'staff_return' then amount when 'out' then -amount when 'handover' then -amount else 0 end), 0)
  from public.cm_cash where status = 'posted' and entry_date <= upto and public.cm_lvl() >= 1
$$;
grant execute on function public.cm_box_balance(date) to authenticated;

create or replace function public.cm_close_day(d date, counted numeric, note text default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare bk numeric; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'close the cash book');
  if d > current_date then raise exception 'You cannot close a future date.'; end if;
  if lc is not null and d <= lc then raise exception 'Already closed up to %.', to_char(lc, 'DD Mon YYYY'); end if;
  if exists (select 1 from public.cm_cash where status = 'pending' and entry_date <= d) then raise exception 'Some expenses up to this date still need approval.'; end if;
  if counted is null or counted < 0 then raise exception 'Enter the cash counted.'; end if;
  bk := public.cm_box_balance(d);
  if counted <> bk and coalesce(trim(note),'') = '' then raise exception 'Counted cash differs from the book by Rs %. Write a note explaining it.', to_char(counted - bk, 'FM999,999,990.##'); end if;
  insert into public.cm_day_close (close_date, book_balance, counted, difference, note) values (d, bk, counted, counted - bk, note);
  return counted - bk;
end $$;
grant execute on function public.cm_close_day(date, numeric, text) to authenticated;

-- ---------- reports ----------
create or replace function public.cm_month_report(y int) returns table (month date, billed numeric, cash numeric, online numeric, received numeric, balance numeric,
  complaints int, done int, pending int, in_progress int, cancelled int, expenses numeric)
language sql stable security definer set search_path = public as $$
  select m::date,
    coalesce((select sum(amount) from public.cm_bills where status = 'open' and period = m), 0),
    coalesce((select sum(amount) from public.cm_payments where status = 'posted' and mode = 'cash' and date_trunc('month', pay_date) = m), 0),
    coalesce((select sum(amount) from public.cm_payments where status = 'posted' and mode = 'online' and date_trunc('month', pay_date) = m), 0),
    coalesce((select sum(amount) from public.cm_payments where status = 'posted' and date_trunc('month', pay_date) = m), 0),
    coalesce((select sum(amount) from public.cm_bills where status = 'open' and period = m), 0) - coalesce((select sum(amount) from public.cm_payments where status = 'posted' and date_trunc('month', pay_date) = m), 0),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'done'),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'new'),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'in_progress'),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'cancelled'),
    coalesce((select sum(amount) from public.cm_cash where status = 'posted' and kind in ('out','staff_expense') and date_trunc('month', entry_date) = m), 0)
  from generate_series(make_date(y, 1, 1), make_date(y, 12, 1), interval '1 month') m
  where public.cm_lvl() >= 1
$$;
grant execute on function public.cm_month_report(int) to authenticated;

-- ---------- Excel import (admin): one row per object; bad rows are reported, good rows saved ----------
create or replace function public.cm_import(kind text, rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; i int := 0; ok int := 0; errs jsonb := '[]'::jsonb; cid uuid; sid int; msg text;
begin
  perform public.cm_need(4, 'import data');
  if jsonb_typeof(rows) <> 'array' then raise exception 'Nothing to import.'; end if;
  if jsonb_array_length(rows) > 5000 then raise exception 'Import at most 5,000 rows at a time.'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    i := i + 1;
    begin
      if kind <> 'clients' and kind <> 'staff' then
        select id into cid from public.cm_clients where lower(client_no) = lower(trim(r->>'client')) or lower(name) = lower(trim(r->>'client'))
               or lower(coalesce(app_id,'')) = lower(trim(r->>'client')) or coalesce(file_no,'') = trim(r->>'client')
               or (length(right(regexp_replace(coalesce(r->>'client',''), '\D', '', 'g'), 10)) = 10 and mobile_norm = right(regexp_replace(r->>'client', '\D', '', 'g'), 10))
        order by status = 'active' desc limit 1;
        if kind <> 'cash' and cid is null then raise exception 'Client "%" not found', r->>'client'; end if;
      end if;
      if nullif(trim(coalesce(r->>'staff','')),'') is not null then
        select id into sid from public.cm_staff where lower(name) = lower(trim(r->>'staff'));
        if sid is null then insert into public.cm_staff (name) values (trim(r->>'staff')) returning id into sid; end if;
      else sid := null;
      end if;
      if kind = 'staff' then
        if sid is null then raise exception 'Name is empty'; end if;
      elsif kind = 'clients' then
        perform public.cm_save_client(r || jsonb_build_object('allow_duplicate', true,
          'status', case when lower(coalesce(r->>'status','')) like 'no%' then 'paused' when lower(coalesce(r->>'status','')) like 'clos%' then 'closed' else 'active' end,
          'systems', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
              select jsonb_build_object('system_type', trim(r->>'sys_type'), 'install_date', nullif(r->>'install_date','')) x where coalesce(trim(r->>'sys_type'),'') <> ''
              union all
              select jsonb_build_object('system_type', trim(r->>'sys_type2'), 'install_date', coalesce(nullif(r->>'install_date2',''), nullif(r->>'install_date',''))) where coalesce(trim(r->>'sys_type2'),'') <> '') q)));
      elsif kind = 'bills' then
        if coalesce(r->>'period','') = '' then raise exception 'Month missing or not understood'; end if;
        perform public.cm_add_bill(jsonb_build_object('client_id', cid, 'period', r->>'period', 'amount', r->>'amount',
          'kind', case when coalesce(trim(r->>'description'),'') = '' then 'monthly' else coalesce(nullif(r->>'kind',''), 'extra') end, 'description', r->>'description'));
      elsif kind = 'payments' then
        if coalesce((r->>'amount')::numeric, 0) <= 0 then raise exception 'Amount missing'; end if;
        if coalesce(r->>'pay_date','') = '' then raise exception 'Date missing or not understood'; end if;
        if (r->>'pay_date')::date > current_date then raise exception 'Date is in the future'; end if;
        insert into public.cm_payments (receipt_no, client_id, pay_date, amount, mode, channel, reference, staff_id, notes)
        values ('RC-' || to_char(coalesce(nullif(r->>'pay_date','')::date, current_date), 'YYYY') || '-' || lpad(nextval('public.cm_rcp_seq')::text, 5, '0'), cid,
                coalesce(nullif(r->>'pay_date','')::date, current_date), (r->>'amount')::numeric,
                case when lower(coalesce(r->>'mode','cash')) like 'cash%' then 'cash' else 'online' end,
                case when lower(coalesce(r->>'mode','cash')) like 'cash%' then null else coalesce(nullif(r->>'channel',''), 'Other') end,
                nullif(r->>'reference',''), sid, 'Imported');
      elsif kind = 'complaints' then
        insert into public.cm_complaints (complaint_no, client_id, opened_at, category, description, priority, staff_id, status, resolved_at, resolution)
        values (nextval('public.cm_cmp_seq')::text, cid,
                coalesce(nullif(r->>'opened_at','')::timestamptz, now()), r->>'category', coalesce(nullif(trim(r->>'description'),''), 'Imported complaint'), 'normal', sid,
                case lower(coalesce(r->>'status','')) when 'done' then 'done' when 'pending' then 'new' when 'in progress' then 'in_progress' when 'canceled' then 'cancelled' when 'cancelled' then 'cancelled' else 'new' end,
                case when lower(coalesce(r->>'status','')) in ('done','canceled','cancelled') then coalesce(nullif(r->>'opened_at','')::timestamptz, now()) end,
                case when lower(coalesce(r->>'status','')) in ('done','canceled','cancelled') then 'Imported' end);
      elsif kind = 'cash' then
        if coalesce((r->>'amount')::numeric, 0) <= 0 then raise exception 'Amount missing'; end if;
        if public.cm_last_close() is not null and coalesce(nullif(r->>'entry_date','')::date, current_date) <= public.cm_last_close() then
          raise exception 'Cash book is closed up to %', to_char(public.cm_last_close(), 'DD Mon YYYY'); end if;
        insert into public.cm_cash (entry_no, entry_date, kind, staff_id, party, description, head, amount)
        values ('CB-' || to_char(coalesce(nullif(r->>'entry_date','')::date, current_date), 'YYYY') || '-' || lpad(nextval('public.cm_cash_seq')::text, 5, '0'),
                coalesce(nullif(r->>'entry_date','')::date, current_date),
                case when r->>'kind' in ('in','out','handover','staff_expense','staff_return') then r->>'kind' else 'out' end,
                sid, coalesce(nullif(trim(r->>'party'),''), r->>'staff'), coalesce(nullif(trim(r->>'description'),''), 'Imported'),
                coalesce(nullif(trim(r->>'head'),''), case when coalesce(r->>'kind','out') in ('out','staff_expense') then 'Miscellaneous' end), (r->>'amount')::numeric);
      else raise exception 'Unknown import type %', kind;
      end if;
      ok := ok + 1;
    exception when others then
      get stacked diagnostics msg = message_text;
      errs := errs || jsonb_build_object('row', i, 'error', msg);
    end;
  end loop;
  return jsonb_build_object('imported', ok, 'failed', jsonb_array_length(errs), 'errors', errs);
end $$;
grant execute on function public.cm_import(text, jsonb) to authenticated;
