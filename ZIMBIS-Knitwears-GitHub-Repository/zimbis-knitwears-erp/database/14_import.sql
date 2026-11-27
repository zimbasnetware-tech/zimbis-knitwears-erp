-- =====================================================================
--  ASG ERP · 14 — Import (international purchase): PI → LC / TT → Shipment →
--  Port arrival → Clearing (GD, duty) → Receive into store at LANDED COST.
--  Landed cost / unit = (invoice × exchange rate + freight + insurance + duty and
--  non-claimable taxes + LC / bank charges + port / agent charges + transport) / qty,
--  shared between lines by invoice value.
--  Every payment posts to the Office Cash & Bank book through cash_post('import_cost').
--  Module 'import': view 1, user 2 (import officer), manager 3, admin 4.
--  Re-run safe.
-- =====================================================================

insert into public.app_settings (key, value) values ('import', jsonb_build_object(
  'lc_alert_days', 15, 'lc_alert_days2', 7, 'eta_alert_days', 5, 'default_free_days', 7, 'default_currency', 'USD',
  'landing_charge_percent', 1))
on conflict (key) do nothing;

-- alerts already sent (one per key per day) — shared by later modules
create table if not exists public.alert_sent (
  key      text not null,
  sent_on  date not null default current_date,
  primary key (key, sent_on)
);
alter table public.alert_sent enable row level security;

-- ---------- registers ----------
create table if not exists public.hs_codes (
  id            serial primary key,
  code          text not null unique,
  description   text not null,
  cd            numeric(6,2) not null default 0,   -- customs duty %
  acd           numeric(6,2) not null default 0,   -- additional customs duty %
  rd            numeric(6,2) not null default 0,   -- regulatory duty %
  st            numeric(6,2) not null default 18,  -- sales tax %
  wht           numeric(6,2) not null default 6,   -- income tax (withholding) %
  note          text,                              -- exemption / SRO
  active        boolean not null default true,
  updated_at    timestamptz not null default now()
);
create table if not exists public.clearing_agents (
  id                 serial primary key,
  name               text not null unique,
  license_no         text,
  contact_person     text,
  phone              text,
  email              text,
  rate_per_gd        numeric(14,2),
  rate_per_container numeric(14,2),
  notes              text,
  active             boolean not null default true,
  created_at         timestamptz not null default now()
);
alter table public.items add column if not exists hs_code_id int references public.hs_codes(id);

create sequence if not exists public.imp_seq;

create table if not exists public.import_files (
  id              uuid primary key default gen_random_uuid(),
  imp_no          text not null unique,
  supplier_id     uuid not null references public.suppliers(id),
  po_id           uuid references public.purchase_orders(id),
  currency        text not null default 'USD',
  fx_rate         numeric(12,4) not null default 1 check (fx_rate > 0),
  incoterm        text not null default 'FOB',
  pi_no           text,
  pi_date         date,
  ready_date      date,
  pay_mode        text not null default 'tt' check (pay_mode in ('lc','tt','open')),
  lc_no           text,
  lc_bank         text,
  lc_open_date    date,
  lc_expiry       date,
  tt_date         date,
  ship_mode       text not null default 'sea' check (ship_mode in ('sea','air','road','courier')),
  vessel          text,
  bl_no           text,
  container_no    text,
  etd             date,
  eta             date,
  arrival_date    date,
  free_days       int,
  agent_id        int references public.clearing_agents(id),
  gd_no           text,
  gd_date         date,
  cleared_date    date,
  store_id        int references public.stores(id),
  status          text not null default 'pi' check (status in ('pi','payment','shipped','arrived','cleared','received','closed','cancelled')),
  notes           text,
  cancel_reason   text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create table if not exists public.import_lines (
  id            bigserial primary key,
  import_id     uuid not null references public.import_files(id) on delete cascade,
  sort          int not null default 0,
  item_id       uuid not null references public.items(id),
  description   text,
  hs_code_id    int references public.hs_codes(id),
  qty           numeric(14,3) not null check (qty > 0),
  fc_rate       numeric(14,4) not null default 0 check (fc_rate >= 0),
  received_qty  numeric(14,3) not null default 0,
  landed_rate   numeric(14,2)
);
create index if not exists import_lines_imp on public.import_lines (import_id);
create table if not exists public.import_costs (
  id           uuid primary key default gen_random_uuid(),
  import_id    uuid not null references public.import_files(id),
  head         text not null check (head in ('supplier_payment','lc_charges','bank_charges','freight','insurance','customs_duty','acd','rd',
                                             'sales_tax','income_tax','excise','port_charges','agent_fee','transport','other')),
  amount       numeric(16,2) not null check (amount > 0),
  fc_amount    numeric(16,2),
  claimable    boolean not null default false,     -- input sales tax / adjustable income tax: not part of landed cost
  paid_to      text,
  ref_no       text,                               -- PSID, challan, invoice no.
  cost_date    date not null default current_date,
  account_id   int references public.cash_accounts(id),
  status       text not null default 'unpaid' check (status in ('unpaid','paid','cancelled')),
  paid_by      uuid references public.profiles(id),
  paid_at      timestamptz,
  cancel_reason text,
  notes        text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists import_costs_imp on public.import_costs (import_id);
create table if not exists public.import_log (
  id         bigserial primary key,
  import_id  uuid not null references public.import_files(id) on delete cascade,
  action     text not null,
  note       text,
  by_user    uuid references public.profiles(id) default auth.uid(),
  at         timestamptz not null default now()
);
create table if not exists public.import_receipts (
  id          bigserial primary key,
  import_id   uuid not null references public.import_files(id),
  move_id     uuid not null references public.stock_moves(id),
  lines       jsonb not null,
  received_by uuid references public.profiles(id) default auth.uid(),
  received_at timestamptz not null default now()
);

alter table public.hs_codes        enable row level security;
alter table public.clearing_agents enable row level security;
alter table public.import_files    enable row level security;
alter table public.import_lines    enable row level security;
alter table public.import_costs    enable row level security;
alter table public.import_log      enable row level security;
alter table public.import_receipts enable row level security;

-- true only for the scheduled job that connects to the database directly (not through the app / API)
create or replace function public.is_system() returns boolean
language sql stable as $$ select auth.uid() is null and session_user not in ('authenticator', 'anon', 'authenticated') $$;

create or replace function public.can_see_import() returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('import') >= 1 or public.access_level('accounts') >= 1 or public.access_level('purchase') >= 1 or public.is_system()
$$;
drop policy if exists hs_read on public.hs_codes;
create policy hs_read on public.hs_codes for select to authenticated using (public.can_see_import() or public.access_level('store') >= 1);
drop policy if exists ca_read on public.clearing_agents;
create policy ca_read on public.clearing_agents for select to authenticated using (public.can_see_import());
drop policy if exists imp_read on public.import_files;
create policy imp_read on public.import_files for select to authenticated using (public.can_see_import() or (public.access_level('store') >= 1 and status in ('cleared','received','closed')));
drop policy if exists impl_read on public.import_lines;
create policy impl_read on public.import_lines for select to authenticated using (public.can_see_import() or public.access_level('store') >= 1);
drop policy if exists impc_read on public.import_costs;
create policy impc_read on public.import_costs for select to authenticated using (public.can_see_import());
drop policy if exists impg_read on public.import_log;
create policy impg_read on public.import_log for select to authenticated using (public.can_see_import());
drop policy if exists impr_read on public.import_receipts;
create policy impr_read on public.import_receipts for select to authenticated using (public.can_see_import() or public.access_level('store') >= 1);

drop trigger if exists audit_import_files on public.import_files;
create trigger audit_import_files after insert or update on public.import_files for each row execute function public.log_change();
drop trigger if exists audit_import_costs on public.import_costs;
create trigger audit_import_costs after insert or update on public.import_costs for each row execute function public.log_change();

create or replace function public.imp_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'import' $$;

create or replace function public.save_import_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('import') < 4 then raise exception 'Only an Import Admin or Master Admin can change import settings.'; end if;
  insert into public.app_settings (key, value) values ('import', v) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
grant execute on function public.save_import_settings(jsonb) to authenticated;

-- ---------- registers ----------
create or replace function public.save_hs_code(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare hid int := nullif(p->>'id','')::int;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can edit HS codes.'; end if;
  if coalesce(trim(p->>'code'),'') = '' or coalesce(trim(p->>'description'),'') = '' then raise exception 'Enter the HS code and description.'; end if;
  if hid is null then
    insert into public.hs_codes (code, description, cd, acd, rd, st, wht, note)
    values (trim(p->>'code'), trim(p->>'description'), coalesce(nullif(p->>'cd','')::numeric,0), coalesce(nullif(p->>'acd','')::numeric,0),
            coalesce(nullif(p->>'rd','')::numeric,0), coalesce(nullif(p->>'st','')::numeric,18), coalesce(nullif(p->>'wht','')::numeric,6), nullif(p->>'note',''))
    returning id into hid;
  else
    update public.hs_codes set code = trim(p->>'code'), description = trim(p->>'description'), cd = coalesce(nullif(p->>'cd','')::numeric,0),
      acd = coalesce(nullif(p->>'acd','')::numeric,0), rd = coalesce(nullif(p->>'rd','')::numeric,0), st = coalesce(nullif(p->>'st','')::numeric,0),
      wht = coalesce(nullif(p->>'wht','')::numeric,0), note = nullif(p->>'note',''), active = coalesce((p->>'active')::boolean, active), updated_at = now()
    where id = hid;
  end if;
  return hid;
end $$;
grant execute on function public.save_hs_code(jsonb) to authenticated;

create or replace function public.save_clearing_agent(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare aid int := nullif(p->>'id','')::int;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can edit clearing agents.'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the agent name.'; end if;
  if aid is null then
    insert into public.clearing_agents (name, license_no, contact_person, phone, email, rate_per_gd, rate_per_container, notes)
    values (trim(p->>'name'), p->>'license_no', p->>'contact_person', p->>'phone', p->>'email', nullif(p->>'rate_per_gd','')::numeric, nullif(p->>'rate_per_container','')::numeric, p->>'notes')
    returning id into aid;
  else
    update public.clearing_agents set name = trim(p->>'name'), license_no = p->>'license_no', contact_person = p->>'contact_person', phone = p->>'phone', email = p->>'email',
      rate_per_gd = nullif(p->>'rate_per_gd','')::numeric, rate_per_container = nullif(p->>'rate_per_container','')::numeric, notes = p->>'notes',
      active = coalesce((p->>'active')::boolean, active) where id = aid;
  end if;
  return aid;
end $$;
grant execute on function public.save_clearing_agent(jsonb) to authenticated;

-- ---------- import file ----------
create or replace function public.save_import(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare iid uuid := nullif(p->>'id','')::uuid; f public.import_files; s public.suppliers; po public.purchase_orders; l jsonb; k int := 0;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can create or edit import files.'; end if;
  select * into s from public.suppliers where id = (p->>'supplier_id')::uuid;
  if s.id is null then raise exception 'Choose the foreign supplier.'; end if;
  if coalesce(nullif(p->>'fx_rate','')::numeric, 0) <= 0 then raise exception 'Enter the exchange rate (PKR per 1 %).', coalesce(p->>'currency','USD'); end if;
  if nullif(p->>'po_id','') is not null then
    select * into po from public.purchase_orders where id = (p->>'po_id')::uuid;
    if po.id is null or po.supplier_id <> s.id then raise exception 'This PO does not belong to the supplier.'; end if;
    if po.status not in ('approved','sent','partial') then raise exception 'Only an approved PO can be imported (this one is %).', po.status; end if;
  end if;
  if iid is null then
    insert into public.import_files (imp_no, supplier_id, po_id, currency, fx_rate, incoterm, pi_no, pi_date, ready_date, ship_mode, store_id, agent_id, notes)
    values ('IMP-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.imp_seq')::text, 4, '0'), s.id, po.id,
            upper(coalesce(nullif(p->>'currency',''), 'USD')), (p->>'fx_rate')::numeric, coalesce(nullif(p->>'incoterm',''), 'FOB'),
            nullif(p->>'pi_no',''), nullif(p->>'pi_date','')::date, nullif(p->>'ready_date','')::date, coalesce(nullif(p->>'ship_mode',''), 'sea'),
            nullif(p->>'store_id','')::int, nullif(p->>'agent_id','')::int, nullif(p->>'notes',''))
    returning * into f;
    insert into public.import_log (import_id, action, note) values (f.id, 'created', coalesce('PI ' || f.pi_no, null));
  else
    select * into f from public.import_files where id = iid for update;
    if f.id is null then raise exception 'Import file not found.'; end if;
    if f.status in ('received','closed','cancelled') then raise exception 'Import % is % and cannot be edited.', f.imp_no, f.status; end if;
    update public.import_files set supplier_id = s.id, po_id = po.id, currency = upper(coalesce(nullif(p->>'currency',''), currency)), fx_rate = (p->>'fx_rate')::numeric,
      incoterm = coalesce(nullif(p->>'incoterm',''), incoterm), pi_no = nullif(p->>'pi_no',''), pi_date = nullif(p->>'pi_date','')::date,
      ready_date = nullif(p->>'ready_date','')::date, ship_mode = coalesce(nullif(p->>'ship_mode',''), ship_mode), store_id = nullif(p->>'store_id','')::int,
      agent_id = nullif(p->>'agent_id','')::int, notes = nullif(p->>'notes','')
    where id = f.id returning * into f;
  end if;
  -- lines: editable until the goods are shipped
  if p ? 'lines' then
    if f.status not in ('pi','payment') then raise exception 'Items are locked after shipment (status %).', f.status; end if;
    delete from public.import_lines where import_id = f.id;
    for l in select * from jsonb_array_elements(p->'lines') loop
      if coalesce(nullif(l->>'qty','')::numeric, 0) <= 0 then continue; end if;
      k := k + 1;
      insert into public.import_lines (import_id, sort, item_id, description, hs_code_id, qty, fc_rate)
      values (f.id, k, (l->>'item_id')::uuid, nullif(l->>'description',''),
              coalesce(nullif(l->>'hs_code_id','')::int, (select coalesce(i.hs_code_id, (select h.id from public.hs_codes h where h.code = i.hs_code)) from public.items i where i.id = (l->>'item_id')::uuid)),
              (l->>'qty')::numeric, coalesce(nullif(l->>'fc_rate','')::numeric, 0));
    end loop;
  elsif po.id is not null and not exists (select 1 from public.import_lines where import_id = f.id) then
    insert into public.import_lines (import_id, sort, item_id, description, hs_code_id, qty, fc_rate)
    select f.id, pl.sort, pl.item_id, pl.description, coalesce(i.hs_code_id, (select h.id from public.hs_codes h where h.code = i.hs_code)), pl.qty - pl.received_qty, round(pl.rate / f.fx_rate, 4)
    from public.po_lines pl join public.items i on i.id = pl.item_id where pl.po_id = po.id and pl.qty > pl.received_qty;
    get diagnostics k = row_count;
  else
    select count(*) into k from public.import_lines where import_id = f.id;
  end if;
  if k = 0 then raise exception 'Add at least one item with quantity.'; end if;
  return f.id;
end $$;
grant execute on function public.save_import(jsonb) to authenticated;

-- status steps: payment (LC opened / TT sent) → ship → arrive → clear → (receive) → close; cancel; note
create or replace function public.import_action(iid uuid, action text, p jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare f public.import_files; nxt text; msg text;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can update import files.'; end if;
  select * into f from public.import_files where id = iid for update;
  if f.id is null then raise exception 'Import file not found.'; end if;
  if action = 'note' then
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Write the note.'; end if;
    insert into public.import_log (import_id, action, note) values (iid, 'note', trim(p->>'note')); return f.status;
  elsif action = 'payment' then
    if f.status not in ('pi','payment') then raise exception 'Payment terms can be set before shipment only (status %).', f.status; end if;
    if coalesce(p->>'pay_mode','tt') = 'lc' then
      if coalesce(trim(p->>'lc_no'),'') = '' or nullif(p->>'lc_expiry','') is null then raise exception 'Enter the LC number and LC expiry date.'; end if;
    end if;
    update public.import_files set pay_mode = coalesce(nullif(p->>'pay_mode',''), 'tt'), lc_no = nullif(p->>'lc_no',''), lc_bank = nullif(p->>'lc_bank',''),
      lc_open_date = nullif(p->>'lc_open_date','')::date, lc_expiry = nullif(p->>'lc_expiry','')::date, tt_date = nullif(p->>'tt_date','')::date,
      fx_rate = coalesce(nullif(p->>'fx_rate','')::numeric, fx_rate), status = 'payment' where id = iid;
    nxt := 'payment'; msg := case when coalesce(p->>'pay_mode','tt') = 'lc' then 'LC ' || (p->>'lc_no') || ' opened, expiry ' || (p->>'lc_expiry') else upper(coalesce(p->>'pay_mode','tt')) || ' payment terms set' end;
  elsif action = 'ship' then
    if f.status not in ('pi','payment') then raise exception 'Shipment can be entered once (status %).', f.status; end if;
    if coalesce(trim(p->>'bl_no'),'') = '' or nullif(p->>'eta','') is null then raise exception 'Enter the B/L or AWB number and the ETA.'; end if;
    update public.import_files set bl_no = trim(p->>'bl_no'), vessel = nullif(p->>'vessel',''), container_no = nullif(p->>'container_no',''),
      etd = nullif(p->>'etd','')::date, eta = (p->>'eta')::date, ship_mode = coalesce(nullif(p->>'ship_mode',''), ship_mode), status = 'shipped' where id = iid;
    nxt := 'shipped'; msg := 'Shipped · ' || (p->>'bl_no') || ' · ETA ' || (p->>'eta');
  elsif action = 'arrive' then
    if f.status <> 'shipped' then raise exception 'Mark as shipped first (status %).', f.status; end if;
    update public.import_files set arrival_date = coalesce(nullif(p->>'arrival_date','')::date, current_date),
      free_days = coalesce(nullif(p->>'free_days','')::int, public.imp_setting('default_free_days')::int, 7),
      agent_id = coalesce(nullif(p->>'agent_id','')::int, agent_id), status = 'arrived' where id = iid;
    nxt := 'arrived'; msg := 'Arrived at port';
  elsif action = 'clear' then
    if f.status <> 'arrived' then raise exception 'The shipment must arrive at port first (status %).', f.status; end if;
    if coalesce(trim(p->>'gd_no'),'') = '' then raise exception 'Enter the GD number.'; end if;
    if nullif(p->>'store_id','') is null and f.store_id is null then raise exception 'Choose the store where the goods will be received.'; end if;
    update public.import_files set gd_no = trim(p->>'gd_no'), gd_date = coalesce(nullif(p->>'gd_date','')::date, current_date),
      cleared_date = coalesce(nullif(p->>'cleared_date','')::date, current_date), store_id = coalesce(nullif(p->>'store_id','')::int, store_id), status = 'cleared' where id = iid;
    nxt := 'cleared'; msg := 'Cleared from customs · GD ' || (p->>'gd_no');
    perform public.notify_module('store', 'user', 'import_cleared', 'Import cleared: ' || f.imp_no, 'Goods are on the way to the store. Receive them against ' || f.imp_no || '.', '/import/' || iid, iid);
  elsif action = 'close' then
    if public.access_level('import') < 3 then raise exception 'Only the Import Manager can close a file.'; end if;
    if f.status not in ('received','cleared') then raise exception 'Only a received file can be closed (status %).', f.status; end if;
    if exists (select 1 from public.import_costs where import_id = iid and status = 'unpaid') then raise exception 'Some costs are still unpaid. Pay or cancel them first.'; end if;
    update public.import_files set status = 'closed' where id = iid; nxt := 'closed'; msg := coalesce(nullif(p->>'note',''), 'File closed');
  elsif action = 'cancel' then
    if public.access_level('import') < 3 then raise exception 'Only the Import Manager can cancel a file.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Give a reason.'; end if;
    if exists (select 1 from public.import_costs where import_id = iid and status = 'paid') then raise exception 'Payments are posted on this file. Cancel them first.'; end if;
    if exists (select 1 from public.import_lines where import_id = iid and received_qty > 0) then raise exception 'Goods are already received on this file.'; end if;
    update public.import_files set status = 'cancelled', cancel_reason = p->>'note' where id = iid;
    update public.import_costs set status = 'cancelled', cancel_reason = 'File cancelled' where import_id = iid and status = 'unpaid';
    nxt := 'cancelled'; msg := p->>'note';
  else raise exception 'Unknown action %', action; end if;
  insert into public.import_log (import_id, action, note) values (iid, action, msg);
  return nxt;
end $$;
grant execute on function public.import_action(uuid, text, jsonb) to authenticated;

create or replace function public.imp_head(h text) returns text language sql immutable as $$
  select case h when 'supplier_payment' then 'Supplier payment (TT / LC)' when 'lc_charges' then 'LC charges' when 'bank_charges' then 'Bank charges'
    when 'customs_duty' then 'Customs duty' when 'acd' then 'Additional customs duty' when 'rd' then 'Regulatory duty' when 'sales_tax' then 'Sales tax (import)'
    when 'income_tax' then 'Income tax (import)' when 'port_charges' then 'Port / terminal charges' when 'agent_fee' then 'Clearing agent fee'
    else initcap(replace(h, '_', ' ')) end $$;

-- ---------- costs ----------
create or replace function public.pay_import_cost(cid uuid, acc int, d date default current_date, instrument text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c public.import_costs; f public.import_files; pty text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay import costs.'; end if;
  select * into c from public.import_costs where id = cid for update;
  if c.id is null or c.status <> 'unpaid' then raise exception 'Cost not found or already paid.'; end if;
  select * into f from public.import_files where id = c.import_id;
  if f.status = 'cancelled' then raise exception 'This import file is cancelled.'; end if;
  pty := coalesce(c.paid_to, case when c.head = 'supplier_payment' then (select name from public.suppliers where id = f.supplier_id)
                                  when c.head in ('customs_duty','acd','rd','sales_tax','income_tax','excise') then 'Pakistan Customs'
                                  when c.head = 'agent_fee' then (select name from public.clearing_agents where id = f.agent_id) end, 'Import cost');
  perform public.cash_post(acc, coalesce(d, current_date), -c.amount, 'import_cost', c.id, f.imp_no, pty,
          public.imp_head(c.head) || coalesce(' · ' || c.ref_no, '') || coalesce(' · ' || instrument, ''));
  update public.import_costs set status = 'paid', account_id = acc, cost_date = coalesce(d, current_date), paid_by = auth.uid(), paid_at = now(), paid_to = pty where id = cid;
  insert into public.import_log (import_id, action, note) values (f.id, 'paid', public.imp_head(c.head) || ' Rs ' || to_char(c.amount, 'FM999,999,999,990'));
end $$;
grant execute on function public.pay_import_cost(uuid, int, date, text) to authenticated;

create or replace function public.add_import_cost(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare f public.import_files; cid uuid; h text := p->>'head';
begin
  if public.access_level('import') < 2 and public.access_level('accounts') < 2 then raise exception 'You do not have permission to add import costs.'; end if;
  select * into f from public.import_files where id = (p->>'import_id')::uuid;
  if f.id is null or f.status in ('closed','cancelled') then raise exception 'Import file not found, closed or cancelled.'; end if;
  if coalesce(nullif(p->>'amount','')::numeric, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  insert into public.import_costs (import_id, head, amount, fc_amount, claimable, paid_to, ref_no, cost_date, notes)
  values (f.id, h, (p->>'amount')::numeric, nullif(p->>'fc_amount','')::numeric,
          coalesce((p->>'claimable')::boolean, h in ('sales_tax','income_tax')), nullif(p->>'paid_to',''), nullif(p->>'ref_no',''),
          coalesce(nullif(p->>'cost_date','')::date, current_date), nullif(p->>'notes',''))
  returning id into cid;
  insert into public.import_log (import_id, action, note) values (f.id, 'cost', public.imp_head(h) || ' Rs ' || to_char((p->>'amount')::numeric, 'FM999,999,999,990'));
  if nullif(p->>'account_id','') is not null then
    perform public.pay_import_cost(cid, (p->>'account_id')::int, coalesce(nullif(p->>'cost_date','')::date, current_date), p->>'instrument_no');
  elsif h in ('customs_duty','acd','rd','sales_tax','income_tax','excise') then
    perform public.notify_module('accounts', 'user', 'duty_due', 'Duty payment due: ' || f.imp_no, public.imp_head(h) || ' Rs ' || to_char((p->>'amount')::numeric, 'FM999,999,999,990') || coalesce(' · PSID ' || (p->>'ref_no'), ''), '/import/' || f.id, f.id);
  end if;
  return cid;
end $$;
grant execute on function public.add_import_cost(jsonb) to authenticated;

create or replace function public.cancel_import_cost(cid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.import_costs; f public.import_files;
begin
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into c from public.import_costs where id = cid for update;
  if c.id is null or c.status = 'cancelled' then raise exception 'Cost not found or already cancelled.'; end if;
  select * into f from public.import_files where id = c.import_id;
  if c.status = 'paid' then
    if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel a paid cost.'; end if;
    perform public.cash_post(c.account_id, current_date, c.amount, 'reversal', c.id, f.imp_no, c.paid_to, 'Cancelled: ' || reason);
  elsif public.access_level('import') < 2 and public.access_level('accounts') < 2 then raise exception 'You do not have permission.'; end if;
  update public.import_costs set status = 'cancelled', cancel_reason = reason where id = cid;
  insert into public.import_log (import_id, action, note) values (f.id, 'cost_cancelled', public.imp_head(c.head) || ': ' || reason);
end $$;
grant execute on function public.cancel_import_cost(uuid, text) to authenticated;

-- ---------- duty estimate (from HS code rates) ----------
-- assessable value = (invoice × rate + freight + insurance) + landing charge %; CD, ACD, RD on assessable;
-- sales tax on (assessable + duties); income tax on (assessable + duties + sales tax).
create or replace function public.import_duty_estimate(iid uuid) returns table (
  line_id bigint, item text, hs_code text, assessable numeric, cd numeric, acd numeric, rd numeric, sales_tax numeric, income_tax numeric)
language sql stable security definer set search_path = public as $$
  with f as (select * from public.import_files where id = iid and public.can_see_import()),
  v as (select l.id, i.name, l.hs_code_id, l.qty * l.fc_rate * f.fx_rate as val from public.import_lines l join f on f.id = l.import_id join public.items i on i.id = l.item_id),
  tot as (select coalesce(sum(val), 0) t from v),
  fi as (select coalesce(sum(amount), 0) fi from public.import_costs c where c.import_id = iid and c.status <> 'cancelled' and c.head in ('freight','insurance')),
  a as (select v.id, v.name, h.code, h.cd, h.acd, h.rd, h.st, h.wht,
          round((v.val + case when tot.t > 0 then fi.fi * v.val / tot.t else 0 end) * (1 + coalesce(public.imp_setting('landing_charge_percent')::numeric, 1) / 100), 2) as av
        from v cross join tot cross join fi left join public.hs_codes h on h.id = v.hs_code_id)
  select id, name, code, av, round(av * coalesce(cd,0) / 100, 2), round(av * coalesce(acd,0) / 100, 2), round(av * coalesce(rd,0) / 100, 2),
         round(av * (1 + (coalesce(cd,0) + coalesce(acd,0) + coalesce(rd,0)) / 100) * coalesce(st,0) / 100, 2),
         round(av * (1 + (coalesce(cd,0) + coalesce(acd,0) + coalesce(rd,0)) / 100) * (1 + coalesce(st,0) / 100) * coalesce(wht,0) / 100, 2)
  from a order by id
$$;
grant execute on function public.import_duty_estimate(uuid) to authenticated;

-- ---------- landed cost per line ----------
create or replace function public.import_landed_cost(iid uuid) returns table (
  line_id bigint, item_id uuid, item text, qty numeric, fc_rate numeric, value_pkr numeric, cost_share numeric, landed_total numeric, landed_rate numeric)
language sql stable security definer set search_path = public as $$
  with f as (select * from public.import_files where id = iid),
  v as (select l.id, l.item_id, i.name, l.qty, l.fc_rate, round(l.qty * l.fc_rate * f.fx_rate, 2) as val from public.import_lines l join f on f.id = l.import_id join public.items i on i.id = l.item_id),
  tot as (select coalesce(sum(val), 0) t, count(*) n from v),
  c as (select coalesce(sum(amount), 0) c from public.import_costs where import_id = iid and status <> 'cancelled' and not claimable and head <> 'supplier_payment')
  select v.id, v.item_id, v.name, v.qty, v.fc_rate, v.val,
         round(case when tot.t > 0 then c.c * v.val / tot.t else c.c / greatest(tot.n, 1) end, 2),
         round(v.val + case when tot.t > 0 then c.c * v.val / tot.t else c.c / greatest(tot.n, 1) end, 2),
         round((v.val + case when tot.t > 0 then c.c * v.val / tot.t else c.c / greatest(tot.n, 1) end) / v.qty, 2)
  from v cross join tot cross join c
  where public.can_see_import() or public.access_level('store') >= 3
  order by v.id
$$;
grant execute on function public.import_landed_cost(uuid) to authenticated;

-- ---------- receive into store at landed cost ----------
create or replace function public.receive_import(iid uuid, lines jsonb, notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare f public.import_files; l jsonb; il public.import_lines; q numeric; mv jsonb := '[]'; got jsonb := '[]'; mid uuid; lr numeric;
begin
  if public.access_level('store') < 2 then raise exception 'Only a store user can receive goods.'; end if;
  select * into f from public.import_files where id = iid for update;
  if f.id is null then raise exception 'Import file not found.'; end if;
  if f.status not in ('cleared','received') then raise exception 'Goods can be received after customs clearing (status %).', f.status; end if;
  for l in select * from jsonb_array_elements(lines) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    select * into il from public.import_lines where id = (l->>'line_id')::bigint and import_id = iid for update;
    if il.id is null then raise exception 'Line not found on this import.'; end if;
    if il.received_qty + q > il.qty then
      raise exception 'Cannot receive more than imported for % (imported %, already received %).', (select name from public.items where id = il.item_id), il.qty, il.received_qty; end if;
    select x.landed_rate into lr from public.import_landed_cost(iid) x where x.line_id = il.id;
    mv := mv || jsonb_build_object('item_id', il.item_id, 'qty', q, 'rate', lr);
    got := got || jsonb_build_object('line_id', il.id, 'qty', q, 'rate', lr);
  end loop;
  if jsonb_array_length(mv) = 0 then raise exception 'Enter the quantity received.'; end if;
  mid := public.post_stock_move(jsonb_build_object('type','in','store_id', f.store_id, 'party', (select name from public.suppliers where id = f.supplier_id),
           'reference', f.imp_no || coalesce(' / GD ' || f.gd_no, ''), 'notes', coalesce(notes, 'Import received at landed cost'), 'lines', mv));
  for l in select * from jsonb_array_elements(got) loop
    update public.import_lines set received_qty = received_qty + (l->>'qty')::numeric, landed_rate = (l->>'rate')::numeric where id = (l->>'line_id')::bigint;
    update public.items set purchase_rate = (l->>'rate')::numeric where id = (select item_id from public.import_lines where id = (l->>'line_id')::bigint);
  end loop;
  insert into public.import_receipts (import_id, move_id, lines) values (iid, mid, got);
  if f.po_id is not null then   -- the PO is fulfilled by the import
    update public.po_lines pl set received_qty = least(pl.qty, pl.received_qty + g.q)
    from (select il2.item_id, sum((x->>'qty')::numeric) q from jsonb_array_elements(got) x join public.import_lines il2 on il2.id = (x->>'line_id')::bigint group by il2.item_id) g
    where pl.po_id = f.po_id and pl.item_id = g.item_id;
    update public.purchase_orders set status = case when exists (select 1 from public.po_lines where po_id = f.po_id and received_qty < qty) then 'partial' else 'received' end
    where id = f.po_id and status in ('approved','sent','partial');
  end if;
  update public.import_files set status = 'received' where id = iid and not exists (select 1 from public.import_lines where import_id = iid and received_qty < qty);
  insert into public.import_log (import_id, action, note) values (iid, 'received', (select move_no from public.stock_moves where id = mid));
  perform public.notify_module('import', 'user', 'import_received', 'Import received: ' || f.imp_no, (select move_no from public.stock_moves where id = mid), '/import/' || iid, iid);
  return mid;
end $$;
grant execute on function public.receive_import(uuid, jsonb, text) to authenticated;

-- ---------- alerts ----------
create or replace function public.import_alerts() returns table (kind text, import_id uuid, imp_no text, title text, due date, days int)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'pi_payment', f.id, f.imp_no, 'PI received, payment / LC pending', f.pi_date, current_date - f.pi_date
      from public.import_files f where f.status = 'pi' and f.pi_date is not null
    union all
    select 'lc_expiry', f.id, f.imp_no, 'LC ' || coalesce(f.lc_no,'') || ' expires', f.lc_expiry, f.lc_expiry - current_date
      from public.import_files f where f.pay_mode = 'lc' and f.lc_expiry is not null and f.status in ('payment','shipped')
       and f.lc_expiry - current_date <= coalesce(public.imp_setting('lc_alert_days')::int, 15)
    union all
    select 'ready_date', f.id, f.imp_no, 'Supplier ready date passed, follow up', f.ready_date, current_date - f.ready_date
      from public.import_files f where f.status in ('pi','payment') and f.ready_date < current_date
    union all
    select 'eta', f.id, f.imp_no, 'Shipment arriving, send documents to the agent', f.eta, f.eta - current_date
      from public.import_files f where f.status = 'shipped' and f.eta - current_date <= coalesce(public.imp_setting('eta_alert_days')::int, 5)
    union all
    select 'free_days', f.id, f.imp_no, 'Port free days left (avoid demurrage)', f.arrival_date + coalesce(f.free_days, 0), f.arrival_date + coalesce(f.free_days, 0) - current_date
      from public.import_files f where f.status = 'arrived'
    union all
    select 'duty_due', f.id, f.imp_no, 'Duty / taxes unpaid: Rs ' || to_char(sum(c.amount), 'FM999,999,999,990'), min(c.cost_date), current_date - min(c.cost_date)
      from public.import_files f join public.import_costs c on c.import_id = f.id and c.status = 'unpaid' and c.head in ('customs_duty','acd','rd','sales_tax','income_tax','excise')
      where f.status not in ('cancelled','closed') group by f.id, f.imp_no
  ) x where public.can_see_import()
$$;
grant execute on function public.import_alerts() to authenticated;

-- send each alert once a day to import users (+ accounts for duty)  — called by the app on open / daily job
create or replace function public.notify_import_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare a record; n int := 0; b text;
begin
  for a in select * from public.import_alerts() loop
    insert into public.alert_sent (key) values ('imp:' || a.kind || ':' || a.import_id) on conflict do nothing;
    if found then
      b := case when a.kind in ('lc_expiry','eta','free_days') then a.days || ' day(s) left · ' || to_char(a.due, 'DD Mon YYYY') else to_char(a.due, 'DD Mon YYYY') end;
      perform public.notify_module(case when a.kind = 'duty_due' then 'accounts' else 'import' end, 'user', 'import_alert', a.imp_no || ': ' || a.title, b, '/import/' || a.import_id, a.import_id);
      insert into public.notifications (user_id, type, title, body, link, ref_id)   -- notify_module skips the caller
      select auth.uid(), 'import_alert', a.imp_no || ': ' || a.title, b, '/import/' || a.import_id, a.import_id where auth.uid() is not null;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
grant execute on function public.notify_import_alerts() to authenticated;

-- demo-free starting register: common HS codes for ASG goods (rates are examples — owner edits in Import > Setup)
insert into public.hs_codes (code, description, cd, acd, rd, st, wht, note) values
  ('8501.52', 'Electric motors, AC multi-phase 750 W to 75 kW', 20, 2, 0, 18, 6, 'Check current tariff'),
  ('8428.33', 'Belt type conveyors', 11, 2, 0, 18, 6, 'Check current tariff'),
  ('8536.50', 'Switches, relays, contactors', 20, 6, 0, 18, 6, 'Check current tariff'),
  ('8537.10', 'Control panels / PLC boards', 20, 6, 0, 18, 6, 'Check current tariff'),
  ('9031.80', 'Sensors / measuring instruments', 3, 2, 0, 18, 6, 'Check current tariff'),
  ('4010.12', 'Conveyor belts of rubber', 20, 6, 0, 18, 6, 'Check current tariff'),
  ('8525.89', 'CCTV cameras', 20, 6, 0, 18, 6, 'Check current tariff')
on conflict (code) do nothing;
