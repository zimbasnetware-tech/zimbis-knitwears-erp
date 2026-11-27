-- =====================================================================
--  ASG ERP · 15 — Sales: Sales Order → Delivery Challan (stock out) → Tax Invoice → Payment
--  * A sales order is made from an ACCEPTED quotation (or entered directly).
--  * Delivery challan posts a Stock Out (no negative stock) for item lines.
--  * Invoice: item lines only up to what is delivered; service lines up to the ordered qty.
--    Direct invoices (no order, e.g. project milestone) are allowed.
--  * Payments post to the Office Cash & Bank book (customer_receipts + cash_post).
--    An advance received on the quotation can be applied to an invoice later.
--  Module 'sales' (view 1, user 2, manager 3, admin 4); CRM users ≥2 can also make orders.
--  Re-run safe.
-- =====================================================================

insert into public.app_settings (key, value) values ('sales', jsonb_build_object(
  'tax_percent', 18, 'due_days', 30,
  'invoice_terms', E'1. Please pay within the due date by cheque / bank transfer in the name of ASG Systems.\n2. Goods once delivered and accepted will not be taken back.\n3. Warranty as per quotation.'))
on conflict (key) do nothing;

create sequence if not exists public.so_seq;
create sequence if not exists public.dc_seq;
create sequence if not exists public.si_seq;

create table if not exists public.sales_orders (
  id                uuid primary key default gen_random_uuid(),
  so_no             text not null unique,
  company_id        uuid not null references public.companies(id),
  contact_id        uuid references public.contacts(id),
  quotation_id      uuid references public.quotations(id),
  so_date           date not null default current_date,
  customer_po       text,
  delivery_date     date,
  store_id          int references public.stores(id),
  site_address      text,
  tax_percent       numeric(5,2) not null default 18,
  discount_percent  numeric(5,2) not null default 0,
  subtotal          numeric(16,2) not null default 0,
  discount_amount   numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  total             numeric(16,2) not null default 0,
  status            text not null default 'open' check (status in ('open','partial','delivered','closed','cancelled')),
  notes             text,
  cancel_reason     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create unique index if not exists so_one_per_quote on public.sales_orders (quotation_id) where quotation_id is not null and status <> 'cancelled';
create table if not exists public.so_lines (
  id             bigserial primary key,
  so_id          uuid not null references public.sales_orders(id) on delete cascade,
  sort           int not null default 0,
  item_id        uuid references public.items(id),
  description    text not null,
  unit           text not null default 'pcs',
  qty            numeric(14,3) not null check (qty > 0),
  rate           numeric(14,2) not null default 0 check (rate >= 0),
  delivered_qty  numeric(14,3) not null default 0,
  invoiced_qty   numeric(14,3) not null default 0
);
create index if not exists so_lines_so on public.so_lines (so_id);

create table if not exists public.delivery_challans (
  id            uuid primary key default gen_random_uuid(),
  dc_no         text not null unique,
  so_id         uuid not null references public.sales_orders(id),
  store_id      int not null references public.stores(id),
  dc_date       date not null default current_date,
  vehicle_no    text,
  driver        text,
  received_by   text,
  move_id       uuid references public.stock_moves(id),
  status        text not null default 'posted' check (status in ('posted','cancelled')),
  notes         text,
  cancel_reason text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists public.dc_lines (
  id          bigserial primary key,
  dc_id       uuid not null references public.delivery_challans(id) on delete cascade,
  so_line_id  bigint not null references public.so_lines(id),
  qty         numeric(14,3) not null check (qty > 0)
);

create table if not exists public.sales_invoices (
  id                uuid primary key default gen_random_uuid(),
  inv_no            text not null unique,
  so_id             uuid references public.sales_orders(id),
  company_id        uuid not null references public.companies(id),
  inv_date          date not null default current_date,
  due_date          date not null,
  tax_percent       numeric(5,2) not null default 18,
  discount_percent  numeric(5,2) not null default 0,
  subtotal          numeric(16,2) not null default 0,
  discount_amount   numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  total             numeric(16,2) not null default 0 check (total >= 0),
  status            text not null default 'unpaid' check (status in ('unpaid','partial','paid','cancelled')),
  notes             text,
  cancel_reason     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create table if not exists public.si_lines (
  id          bigserial primary key,
  invoice_id  uuid not null references public.sales_invoices(id) on delete cascade,
  sort        int not null default 0,
  so_line_id  bigint references public.so_lines(id),
  item_id     uuid references public.items(id),
  description text not null,
  unit        text not null default 'pcs',
  qty         numeric(14,3) not null check (qty > 0),
  rate        numeric(14,2) not null default 0,
  amount      numeric(16,2) generated always as (round(qty * rate, 2)) stored
);
create index if not exists si_lines_inv on public.si_lines (invoice_id);

alter table public.customer_receipts add column if not exists invoice_id uuid references public.sales_invoices(id);
create index if not exists receipts_invoice_idx on public.customer_receipts (invoice_id);

alter table public.sales_orders      enable row level security;
alter table public.so_lines          enable row level security;
alter table public.delivery_challans enable row level security;
alter table public.dc_lines          enable row level security;
alter table public.sales_invoices    enable row level security;
alter table public.si_lines          enable row level security;

create or replace function public.can_see_sales() returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('sales') >= 1 or public.access_level('crm') >= 3 or public.access_level('accounts') >= 1 or public.access_level('store') >= 1
$$;
drop policy if exists so_read on public.sales_orders;
create policy so_read on public.sales_orders for select to authenticated using (public.can_see_sales() or (public.access_level('crm') >= 2 and created_by = auth.uid()));
drop policy if exists sol_read on public.so_lines;
create policy sol_read on public.so_lines for select to authenticated using (exists (select 1 from public.sales_orders o where o.id = so_id));
drop policy if exists dc_read on public.delivery_challans;
create policy dc_read on public.delivery_challans for select to authenticated using (public.can_see_sales());
drop policy if exists dcl_read on public.dc_lines;
create policy dcl_read on public.dc_lines for select to authenticated using (public.can_see_sales());
drop policy if exists si_read on public.sales_invoices;
create policy si_read on public.sales_invoices for select to authenticated using (public.access_level('sales') >= 1 or public.access_level('crm') >= 3 or public.access_level('accounts') >= 1);
drop policy if exists sil_read on public.si_lines;
create policy sil_read on public.si_lines for select to authenticated using (exists (select 1 from public.sales_invoices i where i.id = invoice_id));

drop trigger if exists audit_so on public.sales_orders;
create trigger audit_so after insert or update on public.sales_orders for each row execute function public.log_change();
drop trigger if exists audit_dc on public.delivery_challans;
create trigger audit_dc after insert or update on public.delivery_challans for each row execute function public.log_change();
drop trigger if exists audit_si on public.sales_invoices;
create trigger audit_si after insert or update on public.sales_invoices for each row execute function public.log_change();

create or replace function public.sales_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'sales' $$;

create or replace function public.save_sales_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('sales') < 4 and public.access_level('accounts') < 4 then raise exception 'Only a Sales / Accounts Admin or Master Admin can change sales settings.'; end if;
  insert into public.app_settings (key, value) values ('sales', v) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
grant execute on function public.save_sales_settings(jsonb) to authenticated;

create or replace function public.can_sell() returns boolean
language sql stable security definer set search_path = public as $$ select public.access_level('sales') >= 2 or public.access_level('crm') >= 2 $$;

create or replace function public.so_recalc(sid uuid) returns void
language sql security definer set search_path = public as $$
  update public.sales_orders o set subtotal = x.sub, discount_amount = round(x.sub * o.discount_percent / 100, 2),
    tax_amount = round((x.sub - round(x.sub * o.discount_percent / 100, 2)) * o.tax_percent / 100, 2),
    total = x.sub - round(x.sub * o.discount_percent / 100, 2) + round((x.sub - round(x.sub * o.discount_percent / 100, 2)) * o.tax_percent / 100, 2)
  from (select coalesce(sum(round(qty * rate, 2)), 0) sub from public.so_lines where so_id = sid) x where o.id = sid
$$;

create or replace function public.so_refresh(sid uuid) returns void
language sql security definer set search_path = public as $$
  update public.sales_orders set status = case
      when status in ('cancelled','closed') then status
      when not exists (select 1 from public.so_lines where so_id = sid and item_id is not null and delivered_qty < qty)
           and exists (select 1 from public.so_lines where so_id = sid and item_id is not null) then 'delivered'
      when exists (select 1 from public.so_lines where so_id = sid and (delivered_qty > 0 or invoiced_qty > 0)) then 'partial'
      else 'open' end
  where id = sid
$$;

-- ---------- sales order ----------
create or replace function public.save_so(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(p->>'id','')::uuid; o public.sales_orders; l jsonb; k int := 0; it public.items;
begin
  if not public.can_sell() then raise exception 'You do not have permission to make sales orders.'; end if;
  if nullif(p->>'company_id','') is null then raise exception 'Choose the customer.'; end if;
  if sid is null then
    insert into public.sales_orders (so_no, company_id, contact_id, quotation_id, so_date, customer_po, delivery_date, store_id, site_address, tax_percent, discount_percent, notes)
    values ('SO-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.so_seq')::text, 4, '0'), (p->>'company_id')::uuid, nullif(p->>'contact_id','')::uuid,
            nullif(p->>'quotation_id','')::uuid, coalesce(nullif(p->>'so_date','')::date, current_date), nullif(p->>'customer_po',''), nullif(p->>'delivery_date','')::date,
            nullif(p->>'store_id','')::int, nullif(p->>'site_address',''), coalesce(nullif(p->>'tax_percent','')::numeric, public.sales_setting('tax_percent')::numeric, 18),
            coalesce(nullif(p->>'discount_percent','')::numeric, 0), nullif(p->>'notes',''))
    returning * into o;
  else
    select * into o from public.sales_orders where id = sid for update;
    if o.id is null then raise exception 'Sales order not found.'; end if;
    if o.status in ('closed','cancelled') then raise exception 'Order % is % and cannot be edited.', o.so_no, o.status; end if;
    update public.sales_orders set company_id = (p->>'company_id')::uuid, contact_id = nullif(p->>'contact_id','')::uuid, so_date = coalesce(nullif(p->>'so_date','')::date, so_date),
      customer_po = nullif(p->>'customer_po',''), delivery_date = nullif(p->>'delivery_date','')::date, store_id = nullif(p->>'store_id','')::int, site_address = nullif(p->>'site_address',''),
      notes = nullif(p->>'notes','') where id = sid returning * into o;
  end if;
  if p ? 'lines' then
    if exists (select 1 from public.so_lines where so_id = o.id and (delivered_qty > 0 or invoiced_qty > 0)) then
      raise exception 'Items are locked: something is already delivered or invoiced on %.', o.so_no; end if;
    update public.sales_orders set tax_percent = coalesce(nullif(p->>'tax_percent','')::numeric, tax_percent), discount_percent = coalesce(nullif(p->>'discount_percent','')::numeric, discount_percent) where id = o.id;
    delete from public.so_lines where so_id = o.id;
    for l in select * from jsonb_array_elements(p->'lines') loop
      if coalesce(nullif(l->>'qty','')::numeric, 0) <= 0 then continue; end if;
      it := null;
      if nullif(l->>'item_id','') is not null then select * into it from public.items where id = (l->>'item_id')::uuid; end if;
      if coalesce(nullif(trim(l->>'description'),''), it.name) is null then raise exception 'Every line needs an item or a description.'; end if;
      k := k + 1;
      insert into public.so_lines (so_id, sort, item_id, description, unit, qty, rate)
      values (o.id, k, it.id, coalesce(nullif(trim(l->>'description'),''), it.name), coalesce(nullif(l->>'unit',''), it.unit, 'pcs'), (l->>'qty')::numeric, coalesce(nullif(l->>'rate','')::numeric, 0));
    end loop;
    if k = 0 then raise exception 'Add at least one line.'; end if;
  end if;
  perform public.so_recalc(o.id);
  return o.id;
end $$;
grant execute on function public.save_so(jsonb) to authenticated;

create or replace function public.so_from_quote(qid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare q public.quotations; sid uuid;
begin
  if not public.can_sell() then raise exception 'You do not have permission to make sales orders.'; end if;
  select * into q from public.quotations where id = qid;
  if q.id is null then raise exception 'Quotation not found.'; end if;
  if q.status <> 'accepted' then raise exception 'Only an accepted quotation can become a sales order.'; end if;
  if q.company_id is null then raise exception 'The quotation has no customer company. Link a company first.'; end if;
  select id into sid from public.sales_orders where quotation_id = qid and status <> 'cancelled';
  if sid is not null then return sid; end if;
  insert into public.sales_orders (so_no, company_id, contact_id, quotation_id, tax_percent, discount_percent, notes)
  values ('SO-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.so_seq')::text, 4, '0'), q.company_id, q.contact_id, q.id, q.tax_percent, q.discount_percent,
          'From ' || q.quote_no || case when q.revision > 0 then ' Rev ' || q.revision else '' end)
  returning id into sid;
  insert into public.so_lines (so_id, sort, item_id, description, unit, qty, rate)
  select sid, row_number() over (order by sort), item_id, description, unit, qty, rate from public.quotation_items where quotation_id = qid and qty > 0;
  perform public.so_recalc(sid);
  return sid;
end $$;
grant execute on function public.so_from_quote(uuid) to authenticated;

create or replace function public.so_action(sid uuid, action text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o public.sales_orders;
begin
  select * into o from public.sales_orders where id = sid for update;
  if o.id is null then raise exception 'Sales order not found.'; end if;
  if action = 'cancel' then
    if not public.can_sell() then raise exception 'You do not have permission.'; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Give a reason.'; end if;
    if exists (select 1 from public.so_lines where so_id = sid and (delivered_qty > 0 or invoiced_qty > 0)) then raise exception 'Something is already delivered or invoiced. Cancel those first.'; end if;
    update public.sales_orders set status = 'cancelled', cancel_reason = note where id = sid;
  elsif action = 'close' then
    if public.access_level('sales') < 3 and public.access_level('crm') < 3 then raise exception 'Only a Sales Manager can close an order.'; end if;
    update public.sales_orders set status = 'closed', notes = coalesce(notes || E'\n', '') || 'Closed: ' || coalesce(note, '') where id = sid;
  elsif action = 'reopen' then
    if public.access_level('sales') < 3 and public.access_level('crm') < 3 then raise exception 'Only a Sales Manager can reopen an order.'; end if;
    if o.status <> 'closed' then raise exception 'Only a closed order can be reopened.'; end if;
    update public.sales_orders set status = 'open' where id = sid; perform public.so_refresh(sid);
  else raise exception 'Unknown action %', action; end if;
end $$;
grant execute on function public.so_action(uuid, text, text) to authenticated;

-- ---------- delivery challan (stock out) ----------
create or replace function public.create_dc(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.sales_orders; l jsonb; sl public.so_lines; q numeric; mv jsonb := '[]'; got jsonb := '[]'; mid uuid; did uuid; no text; st int;
begin
  if public.access_level('store') < 2 then raise exception 'Only a store user can make a delivery challan.'; end if;
  select * into o from public.sales_orders where id = (p->>'so_id')::uuid for update;
  if o.id is null then raise exception 'Sales order not found.'; end if;
  if o.status in ('closed','cancelled') then raise exception 'Order % is %.', o.so_no, o.status; end if;
  st := coalesce(nullif(p->>'store_id','')::int, o.store_id);
  if st is null then raise exception 'Choose the store to deliver from.'; end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    select * into sl from public.so_lines where id = (l->>'line_id')::bigint and so_id = o.id for update;
    if sl.id is null then raise exception 'Line not found on this order.'; end if;
    if sl.delivered_qty + q > sl.qty then raise exception 'Cannot deliver more than ordered for % (ordered %, delivered %).', sl.description, sl.qty, sl.delivered_qty; end if;
    if sl.item_id is not null then mv := mv || jsonb_build_object('item_id', sl.item_id, 'qty', q); end if;
    got := got || jsonb_build_object('line_id', sl.id, 'qty', q);
  end loop;
  if jsonb_array_length(got) = 0 then raise exception 'Enter the quantity to deliver.'; end if;
  if jsonb_array_length(mv) > 0 then   -- stock is checked first, the DC number is taken after (no gaps)
    mid := public.post_stock_move(jsonb_build_object('type','out','store_id', st, 'party', (select name from public.companies where id = o.company_id),
             'reference', o.so_no, 'project', p->>'project', 'notes', 'Delivery against ' || o.so_no, 'move_date', coalesce(nullif(p->>'dc_date',''), current_date::text), 'lines', mv));
  end if;
  no := 'DC-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.dc_seq')::text, 4, '0');
  if mid is not null then update public.stock_moves set reference = no || ' / ' || o.so_no where id = mid; end if;
  insert into public.delivery_challans (dc_no, so_id, store_id, dc_date, vehicle_no, driver, received_by, move_id, notes)
  values (no, o.id, st, coalesce(nullif(p->>'dc_date','')::date, current_date), nullif(p->>'vehicle_no',''), nullif(p->>'driver',''), nullif(p->>'received_by',''), mid, nullif(p->>'notes',''))
  returning id into did;
  for l in select * from jsonb_array_elements(got) loop
    insert into public.dc_lines (dc_id, so_line_id, qty) values (did, (l->>'line_id')::bigint, (l->>'qty')::numeric);
    update public.so_lines set delivered_qty = delivered_qty + (l->>'qty')::numeric where id = (l->>'line_id')::bigint;
  end loop;
  perform public.so_refresh(o.id);
  perform public.notify_module('sales', 'user', 'delivered', 'Delivered: ' || o.so_no, no || ' · ready to invoice', '/sales/' || o.id, o.id);
  return did;
end $$;
grant execute on function public.create_dc(jsonb) to authenticated;

create or replace function public.cancel_dc(did uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.delivery_challans; r record;
begin
  if public.access_level('store') < 3 then raise exception 'Only a Store Manager can cancel a delivery challan.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into d from public.delivery_challans where id = did for update;
  if d.id is null or d.status = 'cancelled' then raise exception 'Challan not found or already cancelled.'; end if;
  for r in select sl.*, dl.qty dq from public.dc_lines dl join public.so_lines sl on sl.id = dl.so_line_id where dl.dc_id = did loop
    if r.item_id is not null and r.delivered_qty - r.dq < r.invoiced_qty then raise exception '% is already invoiced. Cancel the invoice first.', r.description; end if;
  end loop;
  if d.move_id is not null then perform public.cancel_stock_move(d.move_id, 'DC cancelled: ' || reason); end if;
  update public.so_lines sl set delivered_qty = sl.delivered_qty - dl.qty from public.dc_lines dl where dl.dc_id = did and dl.so_line_id = sl.id;
  update public.delivery_challans set status = 'cancelled', cancel_reason = reason where id = did;
  perform public.so_refresh(d.so_id);
end $$;
grant execute on function public.cancel_dc(uuid, text) to authenticated;

-- ---------- invoice ----------
create or replace function public.si_refresh(iid uuid) returns void
language sql security definer set search_path = public as $$
  update public.sales_invoices i set status = case when i.status = 'cancelled' then 'cancelled'
      when coalesce(x.paid, 0) >= i.total then 'paid' when coalesce(x.paid, 0) > 0 then 'partial' else 'unpaid' end
  from (select coalesce(sum(amount), 0) paid from public.customer_receipts where invoice_id = iid and status = 'posted') x where i.id = iid
$$;

create or replace function public.create_invoice(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.sales_orders; iid uuid; l jsonb; sl public.so_lines; q numeric; k int := 0; d date := coalesce(nullif(p->>'inv_date','')::date, current_date);
  comp uuid; tx numeric; dp numeric; sub numeric; da numeric; ta numeric; it public.items;
begin
  if public.access_level('sales') < 2 and public.access_level('accounts') < 2 and public.access_level('crm') < 3 then raise exception 'You do not have permission to make invoices.'; end if;
  if d > current_date then raise exception 'Invoice date cannot be in the future.'; end if;
  if nullif(p->>'so_id','') is not null then
    select * into o from public.sales_orders where id = (p->>'so_id')::uuid for update;
    if o.id is null or o.status = 'cancelled' then raise exception 'Sales order not found or cancelled.'; end if;
    comp := o.company_id; tx := o.tax_percent; dp := o.discount_percent;
  else
    comp := nullif(p->>'company_id','')::uuid;
    if comp is null then raise exception 'Choose the customer.'; end if;
    tx := coalesce(nullif(p->>'tax_percent','')::numeric, public.sales_setting('tax_percent')::numeric, 18); dp := coalesce(nullif(p->>'discount_percent','')::numeric, 0);
  end if;
  insert into public.sales_invoices (inv_no, so_id, company_id, inv_date, due_date, tax_percent, discount_percent, notes)
  values ('TMP-' || gen_random_uuid(), o.id, comp, d,
          coalesce(nullif(p->>'due_date','')::date, d + coalesce(public.sales_setting('due_days')::int, 30)), tx, dp, nullif(p->>'notes',''))
  returning id into iid;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    if o.id is not null then
      select * into sl from public.so_lines where id = (l->>'line_id')::bigint and so_id = o.id for update;
      if sl.id is null then raise exception 'Line not found on this order.'; end if;
      if sl.item_id is not null and sl.invoiced_qty + q > sl.delivered_qty then
        raise exception 'Cannot invoice more than delivered for % (delivered %, invoiced %).', sl.description, sl.delivered_qty, sl.invoiced_qty; end if;
      if sl.item_id is null and sl.invoiced_qty + q > sl.qty then
        raise exception 'Cannot invoice more than ordered for % (ordered %, invoiced %).', sl.description, sl.qty, sl.invoiced_qty; end if;
      k := k + 1;
      insert into public.si_lines (invoice_id, sort, so_line_id, item_id, description, unit, qty, rate) values (iid, k, sl.id, sl.item_id, sl.description, sl.unit, q, sl.rate);
      update public.so_lines set invoiced_qty = invoiced_qty + q where id = sl.id;
    else
      it := null;
      if nullif(l->>'item_id','') is not null then select * into it from public.items where id = (l->>'item_id')::uuid; end if;
      if coalesce(nullif(trim(l->>'description'),''), it.name) is null then raise exception 'Every line needs a description.'; end if;
      k := k + 1;
      insert into public.si_lines (invoice_id, sort, item_id, description, unit, qty, rate)
      values (iid, k, it.id, coalesce(nullif(trim(l->>'description'),''), it.name), coalesce(nullif(l->>'unit',''), it.unit, 'job'), q, coalesce(nullif(l->>'rate','')::numeric, 0));
    end if;
  end loop;
  if k = 0 then raise exception 'Enter the quantity to invoice.'; end if;
  select coalesce(sum(amount), 0) into sub from public.si_lines where invoice_id = iid;
  da := round(sub * dp / 100, 2); ta := round((sub - da) * tx / 100, 2);
  update public.sales_invoices set subtotal = sub, discount_amount = da, tax_amount = ta, total = sub - da + ta,
    inv_no = 'SI-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.si_seq')::text, 4, '0') where id = iid;   -- number only when valid (no gaps)
  if o.id is not null then perform public.so_refresh(o.id); end if;
  perform public.notify_module('accounts', 'user', 'invoice', 'Invoice made: ' || (select inv_no from public.sales_invoices where id = iid),
          (select name from public.companies where id = comp) || ' · Rs ' || to_char(sub - da + ta, 'FM999,999,999,990'), '/invoices/' || iid, iid);
  return iid;
end $$;
grant execute on function public.create_invoice(jsonb) to authenticated;

create or replace function public.cancel_invoice(iid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare i public.sales_invoices;
begin
  if public.access_level('accounts') < 3 and public.access_level('sales') < 3 then raise exception 'Only an Accounts or Sales Manager can cancel an invoice.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into i from public.sales_invoices where id = iid for update;
  if i.id is null or i.status = 'cancelled' then raise exception 'Invoice not found or already cancelled.'; end if;
  if exists (select 1 from public.customer_receipts where invoice_id = iid and status = 'posted') then raise exception 'Payments are received on this invoice. Cancel or move them first.'; end if;
  update public.so_lines sl set invoiced_qty = sl.invoiced_qty - x.qty from public.si_lines x where x.invoice_id = iid and x.so_line_id = sl.id;
  update public.sales_invoices set status = 'cancelled', cancel_reason = reason where id = iid;
  if i.so_id is not null then perform public.so_refresh(i.so_id); end if;
end $$;
grant execute on function public.cancel_invoice(uuid, text) to authenticated;

-- ---------- payment against an invoice → cash book ----------
create or replace function public.receive_invoice_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare i public.sales_invoices; amt numeric := (p->>'amount')::numeric; bal numeric; rid uuid; no text; d date := coalesce(nullif(p->>'receipt_date','')::date, current_date); pty text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can receive payments.'; end if;
  select * into i from public.sales_invoices where id = (p->>'invoice_id')::uuid for update;
  if i.id is null or i.status = 'cancelled' then raise exception 'Invoice not found or cancelled.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  bal := i.total - coalesce((select sum(amount) from public.customer_receipts where invoice_id = i.id and status = 'posted'), 0);
  if amt > bal then raise exception 'Amount is more than the balance of % (Rs %).', i.inv_no, to_char(bal, 'FM999,999,999,990.00'); end if;
  if coalesce(p->>'mode','cash') in ('cheque','bank_transfer','online') and (select kind from public.cash_accounts where id = (p->>'account_id')::int) = 'cash' then
    raise exception 'Cheque / bank / online payments must go to a bank account.'; end if;
  select name into pty from public.companies where id = i.company_id;
  no := 'RCV-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.rcv_seq')::text, 4, '0');
  insert into public.customer_receipts (receipt_no, receipt_date, account_id, company_id, invoice_id, received_from, amount, mode, instrument_no, purpose, notes)
  values (no, d, (p->>'account_id')::int, i.company_id, i.id, pty, amt, coalesce(nullif(p->>'mode',''),'cash'), p->>'instrument_no', 'Invoice payment', p->>'notes')
  returning id into rid;
  perform public.cash_post((p->>'account_id')::int, d, amt, 'receipt', rid, no, pty, 'Payment for ' || i.inv_no);
  perform public.si_refresh(i.id);
  return rid;
end $$;
grant execute on function public.receive_invoice_payment(jsonb) to authenticated;

-- an advance already received (on the quotation, no invoice) is applied to an invoice
create or replace function public.apply_receipt(rid uuid, iid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.customer_receipts; i public.sales_invoices; bal numeric;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only accounts can apply advances.'; end if;
  select * into r from public.customer_receipts where id = rid for update;
  select * into i from public.sales_invoices where id = iid for update;
  if r.id is null or r.status <> 'posted' then raise exception 'Receipt not found or cancelled.'; end if;
  if r.invoice_id is not null then raise exception 'Receipt % is already applied to an invoice.', r.receipt_no; end if;
  if i.id is null or i.status = 'cancelled' then raise exception 'Invoice not found or cancelled.'; end if;
  if r.company_id is distinct from i.company_id then raise exception 'The receipt and the invoice are for different customers.'; end if;
  bal := i.total - coalesce((select sum(amount) from public.customer_receipts where invoice_id = i.id and status = 'posted'), 0);
  if r.amount > bal then raise exception 'The advance (Rs %) is more than the invoice balance (Rs %).', to_char(r.amount, 'FM999,999,990'), to_char(bal, 'FM999,999,990'); end if;
  update public.customer_receipts set invoice_id = iid where id = rid;
  perform public.si_refresh(iid);
end $$;
grant execute on function public.apply_receipt(uuid, uuid) to authenticated;

-- a cancelled receipt re-opens the invoice
create or replace function public.trg_receipt_invoice() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.invoice_id is not null then perform public.si_refresh(new.invoice_id); end if;
  return new;
end $$;
drop trigger if exists receipt_invoice_refresh on public.customer_receipts;
create trigger receipt_invoice_refresh after update of status on public.customer_receipts for each row execute function public.trg_receipt_invoice();

-- ---------- receivables (per invoice, ageing) + unapplied advances ----------
create or replace function public.sales_receivables() returns table (
  invoice_id uuid, inv_no text, company_id uuid, company text, inv_date date, due_date date, total numeric, paid numeric, balance numeric, days_overdue int, status text)
language sql stable security definer set search_path = public as $$
  select i.id, i.inv_no, i.company_id, c.name, i.inv_date, i.due_date, i.total,
         coalesce(sum(r.amount) filter (where r.status = 'posted'), 0), i.total - coalesce(sum(r.amount) filter (where r.status = 'posted'), 0),
         greatest(current_date - i.due_date, 0), i.status
  from public.sales_invoices i join public.companies c on c.id = i.company_id
  left join public.customer_receipts r on r.invoice_id = i.id
  where i.status in ('unpaid','partial') and (public.access_level('accounts') >= 1 or public.access_level('sales') >= 1 or public.access_level('crm') >= 3)
  group by i.id, c.name order by i.due_date
$$;
grant execute on function public.sales_receivables() to authenticated;

create or replace function public.unapplied_receipts() returns table (receipt_id uuid, receipt_no text, receipt_date date, company_id uuid, company text, amount numeric, purpose text)
language sql stable security definer set search_path = public as $$
  select r.id, r.receipt_no, r.receipt_date, r.company_id, coalesce(c.name, r.received_from), r.amount, r.purpose
  from public.customer_receipts r left join public.companies c on c.id = r.company_id
  where r.status = 'posted' and r.invoice_id is null and r.ticket_id is null and r.company_id is not null and public.access_level('accounts') >= 1
  order by r.receipt_date
$$;
grant execute on function public.unapplied_receipts() to authenticated;
