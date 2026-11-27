-- =====================================================================
--  ASG ERP · 11 — Purchase: suppliers, purchase requests, purchase orders
--  (approval above a limit), receiving against PO (posts a GRN stock-in),
--  supplier bills (3-way match: billed qty <= received qty, approved by
--  accounts manager), supplier payments (posted to cash book automatically),
--  payables + ageing.
--  Access: module 'purchase' (view 1, user 2, manager 3, admin 4)
--          store user (2) receives goods; accounts manager (3) approves bills;
--          accounts user (2) pays.
--  Re-run safe. Writes only through functions.
-- =====================================================================

insert into public.app_settings (key, value) values ('purchase', jsonb_build_object(
  'po_approval_amount', 500000, 'default_tax_percent', 18, 'default_payment_days', 30,
  'po_terms', E'1. Please quote our PO number on the invoice and delivery challan.\n2. Goods must match the specification; rejected goods will be returned at supplier cost.\n3. Payment as per agreed terms after receipt of goods and correct invoice.'
)) on conflict (key) do nothing;

create sequence if not exists public.sup_seq;
create sequence if not exists public.pr_seq;
create sequence if not exists public.po_seq;
create sequence if not exists public.sb_seq;
create sequence if not exists public.sp_seq;

-- ---------- suppliers ----------
create table if not exists public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  supplier_code   text not null unique,
  name            text not null,
  kind            text not null default 'local' check (kind in ('local','foreign')),
  contact_person  text,
  phone           text,
  email           text,
  address         text,
  city            text,
  country         text default 'Pakistan',
  ntn             text,
  strn            text,
  payment_days    int not null default 30 check (payment_days between 0 and 365),
  bank_details    text,
  categories      text,           -- what they supply
  active          boolean not null default true,
  notes           text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create unique index if not exists suppliers_name_unique on public.suppliers (lower(name));

-- ---------- purchase requests ----------
create table if not exists public.purchase_requests (
  id            uuid primary key default gen_random_uuid(),
  pr_no         text not null unique,
  req_date      date not null default current_date,
  needed_by     date,
  store_id      int references public.stores(id),
  purpose       text,              -- project / site / reason
  status        text not null default 'submitted' check (status in ('submitted','approved','rejected','ordered','cancelled')),
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  decision_note text,
  po_id         uuid,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists public.purchase_request_lines (
  id        bigserial primary key,
  pr_id     uuid not null references public.purchase_requests(id) on delete cascade,
  item_id   uuid not null references public.items(id),
  qty       numeric(14,3) not null check (qty > 0),
  remarks   text
);

-- ---------- purchase orders ----------
create table if not exists public.purchase_orders (
  id                uuid primary key default gen_random_uuid(),
  po_no             text not null unique,
  supplier_id       uuid not null references public.suppliers(id),
  po_date           date not null default current_date,
  expected_date     date,
  store_id          int not null references public.stores(id),
  pr_id             uuid references public.purchase_requests(id),
  tax_percent       numeric(5,2) not null default 0 check (tax_percent between 0 and 100),
  discount_percent  numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  subtotal          numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  discount_amount   numeric(16,2) not null default 0,
  total             numeric(16,2) not null default 0,
  terms             text,
  notes             text,
  status            text not null default 'draft' check (status in ('draft','pending_approval','approved','sent','partial','received','closed','cancelled')),
  needs_approval    boolean not null default false,
  approved_by       uuid references public.profiles(id),
  approved_at       timestamptz,
  approval_note     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
alter table public.purchase_requests drop constraint if exists purchase_requests_po_fk;
alter table public.purchase_requests add constraint purchase_requests_po_fk foreign key (po_id) references public.purchase_orders(id);

create table if not exists public.po_lines (
  id            bigserial primary key,
  po_id         uuid not null references public.purchase_orders(id) on delete cascade,
  sort          int not null default 0,
  item_id       uuid not null references public.items(id),
  description   text,
  qty           numeric(14,3) not null check (qty > 0),
  rate          numeric(14,2) not null check (rate >= 0),
  amount        numeric(16,2) generated always as (round(qty * rate, 2)) stored,
  received_qty  numeric(14,3) not null default 0 check (received_qty >= 0),
  billed_qty    numeric(14,3) not null default 0 check (billed_qty >= 0)
);

-- which GRN came from which PO
create table if not exists public.po_receipts (
  id         bigserial primary key,
  po_id      uuid not null references public.purchase_orders(id),
  move_id    uuid not null unique references public.stock_moves(id),
  lines      jsonb not null,              -- [{line_id, qty}]
  received_by uuid references public.profiles(id) default auth.uid(),
  received_at timestamptz not null default now()
);

-- ---------- supplier bills ----------
create table if not exists public.supplier_bills (
  id                uuid primary key default gen_random_uuid(),
  bill_no           text not null unique,
  supplier_id       uuid not null references public.suppliers(id),
  po_id             uuid references public.purchase_orders(id),
  supplier_invoice  text,
  bill_date         date not null default current_date,
  due_date          date not null,
  description       text,
  subtotal          numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  total             numeric(16,2) not null check (total > 0),
  status            text not null default 'pending' check (status in ('pending','approved','partial','paid','rejected','cancelled')),
  approved_by       uuid references public.profiles(id),
  approved_at       timestamptz,
  decision_note     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create unique index if not exists supplier_bills_inv_unique on public.supplier_bills (supplier_id, lower(supplier_invoice)) where coalesce(supplier_invoice,'') <> '' and status <> 'cancelled';
create table if not exists public.supplier_bill_lines (
  id          bigserial primary key,
  bill_id     uuid not null references public.supplier_bills(id) on delete cascade,
  po_line_id  bigint references public.po_lines(id),
  description text not null,
  qty         numeric(14,3) not null check (qty > 0),
  rate        numeric(14,2) not null check (rate >= 0),
  amount      numeric(16,2) generated always as (round(qty * rate, 2)) stored
);

-- ---------- supplier payments ----------
create table if not exists public.supplier_payments (
  id             uuid primary key default gen_random_uuid(),
  pay_no         text not null unique,
  supplier_id    uuid not null references public.suppliers(id),
  bill_id        uuid not null references public.supplier_bills(id),
  pay_date       date not null default current_date,
  account_id     int not null references public.cash_accounts(id),
  amount         numeric(16,2) not null check (amount > 0),
  mode           text not null default 'bank_transfer' check (mode in ('cash','cheque','bank_transfer','online')),
  instrument_no  text,
  notes          text,
  status         text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason  text,
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);

-- ---------- RLS ----------
alter table public.suppliers              enable row level security;
alter table public.purchase_requests      enable row level security;
alter table public.purchase_request_lines enable row level security;
alter table public.purchase_orders        enable row level security;
alter table public.po_lines               enable row level security;
alter table public.po_receipts            enable row level security;
alter table public.supplier_bills         enable row level security;
alter table public.supplier_bill_lines    enable row level security;
alter table public.supplier_payments      enable row level security;

create or replace function public.can_see_purchase() returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1 or public.access_level('store') >= 1
$$;
drop policy if exists sup_read on public.suppliers;
create policy sup_read on public.suppliers for select to authenticated using (public.can_see_purchase() or public.access_level('import') >= 1);
drop policy if exists pr_read on public.purchase_requests;
create policy pr_read on public.purchase_requests for select to authenticated using (public.can_see_purchase() or created_by = auth.uid());
drop policy if exists prl_read on public.purchase_request_lines;
create policy prl_read on public.purchase_request_lines for select to authenticated
  using (exists (select 1 from public.purchase_requests r where r.id = pr_id and (public.can_see_purchase() or r.created_by = auth.uid())));
drop policy if exists po_read on public.purchase_orders;
create policy po_read on public.purchase_orders for select to authenticated using (public.can_see_purchase());
drop policy if exists pol_read on public.po_lines;
create policy pol_read on public.po_lines for select to authenticated using (public.can_see_purchase());
drop policy if exists por_read on public.po_receipts;
create policy por_read on public.po_receipts for select to authenticated using (public.can_see_purchase());
drop policy if exists sb_read on public.supplier_bills;
create policy sb_read on public.supplier_bills for select to authenticated using (public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1);
drop policy if exists sbl_read on public.supplier_bill_lines;
create policy sbl_read on public.supplier_bill_lines for select to authenticated using (public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1);
drop policy if exists spay_read on public.supplier_payments;
create policy spay_read on public.supplier_payments for select to authenticated using (public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1);

drop trigger if exists audit_suppliers on public.suppliers;
create trigger audit_suppliers after insert or update or delete on public.suppliers for each row execute function public.log_change();
drop trigger if exists audit_pos on public.purchase_orders;
create trigger audit_pos after insert or update or delete on public.purchase_orders for each row execute function public.log_change();
drop trigger if exists audit_sbills on public.supplier_bills;
create trigger audit_sbills after insert or update on public.supplier_bills for each row execute function public.log_change();
drop trigger if exists audit_spay on public.supplier_payments;
create trigger audit_spay after insert or update on public.supplier_payments for each row execute function public.log_change();

create or replace function public.pur_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'purchase' $$;

-- notify everyone with module >= level (plus masters)
create or replace function public.notify_module(mod text, min_level text, ntype text, ttl text, bdy text, lnk text, ref uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, ntype, ttl, bdy, lnk, ref from public.profiles pr
  where pr.active and pr.status = 'approved' and pr.id is distinct from auth.uid()
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = mod
         and (case ua.level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end) >=
             (case min_level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end)))
$$;

-- ---------- suppliers ----------
create or replace function public.save_supplier(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(p->>'id','')::uuid;
begin
  if public.access_level('purchase') < 2 and public.access_level('import') < 2 then raise exception 'You do not have permission to add or edit suppliers (Purchase user level needed).'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the supplier name.'; end if;
  begin
    if sid is null then
      insert into public.suppliers (supplier_code, name) values ('SUP-' || lpad(nextval('public.sup_seq')::text, 4, '0'), trim(p->>'name')) returning id into sid;
    end if;
    update public.suppliers set name = trim(p->>'name'), kind = coalesce(nullif(p->>'kind',''), kind), contact_person = p->>'contact_person', phone = p->>'phone',
      email = p->>'email', address = p->>'address', city = p->>'city', country = coalesce(nullif(p->>'country',''), country), ntn = p->>'ntn', strn = p->>'strn',
      payment_days = coalesce(nullif(p->>'payment_days','')::int, payment_days), bank_details = p->>'bank_details', categories = p->>'categories',
      active = coalesce((p->>'active')::boolean, active), notes = p->>'notes'
    where id = sid;
  exception when unique_violation then raise exception 'A supplier named "%" already exists.', trim(p->>'name');
  end;
  return sid;
end $$;
grant execute on function public.save_supplier(jsonb) to authenticated;

-- ---------- purchase requests ----------
create or replace function public.submit_pr(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; l jsonb; n int := 0; no text;
begin
  if public.access_level('store') < 2 and public.access_level('purchase') < 2 and public.access_level('projects') < 2 and public.access_level('service') < 3 then
    raise exception 'You do not have permission to request purchases.'; end if;
  no := 'PR-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.pr_seq')::text, 4, '0');
  insert into public.purchase_requests (pr_no, needed_by, store_id, purpose)
  values (no, nullif(p->>'needed_by','')::date, nullif(p->>'store_id','')::int, p->>'purpose') returning id into rid;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if nullif(l->>'item_id','') is null or coalesce((l->>'qty')::numeric, 0) <= 0 then continue; end if;
    insert into public.purchase_request_lines (pr_id, item_id, qty, remarks) values (rid, (l->>'item_id')::uuid, (l->>'qty')::numeric, l->>'remarks');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Add at least one item with quantity.'; end if;
  perform public.notify_module('purchase', 'manager', 'purchase_request', 'Purchase request ' || no, n || ' item(s)' || coalesce(' · ' || (p->>'purpose'), ''), '/purchase', rid);
  return rid;
end $$;
grant execute on function public.submit_pr(jsonb) to authenticated;

create or replace function public.decide_pr(rid uuid, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.purchase_requests;
begin
  if public.access_level('purchase') < 3 then raise exception 'Only a Purchase Manager can approve purchase requests.'; end if;
  select * into r from public.purchase_requests where id = rid for update;
  if r.id is null or r.status <> 'submitted' then raise exception 'This request is not waiting for approval.'; end if;
  if not approve and coalesce(trim(note),'') = '' then raise exception 'Give a reason for rejecting.'; end if;
  update public.purchase_requests set status = case when approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = note where id = rid;
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  values (r.created_by, 'pr_' || case when approve then 'approved' else 'rejected' end, r.pr_no || case when approve then ' approved' else ' rejected' end, note, '/purchase', rid);
end $$;
grant execute on function public.decide_pr(uuid, boolean, text) to authenticated;

-- ---------- purchase orders ----------
create or replace function public.po_recalc(pid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare po public.purchase_orders; sub numeric; disc numeric; tax numeric;
begin
  select * into po from public.purchase_orders where id = pid;
  select coalesce(sum(amount), 0) into sub from public.po_lines where po_id = pid;
  disc := round(sub * po.discount_percent / 100, 2);
  tax := round((sub - disc) * po.tax_percent / 100, 2);
  update public.purchase_orders set subtotal = sub, discount_amount = disc, tax_amount = tax, total = sub - disc + tax,
         needs_approval = (sub - disc + tax) > coalesce(public.pur_setting('po_approval_amount')::numeric, 500000)
  where id = pid;
end $$;

create or replace function public.save_po(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid := nullif(p->>'id','')::uuid; po public.purchase_orders; l jsonb; n int := 0; pr public.purchase_requests;
begin
  if public.access_level('purchase') < 2 then raise exception 'You do not have permission to make purchase orders (Purchase user level needed).'; end if;
  if nullif(p->>'supplier_id','') is null then raise exception 'Choose the supplier.'; end if;
  if nullif(p->>'store_id','') is null then raise exception 'Choose the store where goods will be delivered.'; end if;
  if not exists (select 1 from public.suppliers where id = (p->>'supplier_id')::uuid and active) then raise exception 'Supplier not found or inactive.'; end if;
  if pid is null then
    if nullif(p->>'pr_id','') is not null then
      select * into pr from public.purchase_requests where id = (p->>'pr_id')::uuid for update;
      if pr.status <> 'approved' then raise exception 'Purchase request % is not approved.', pr.pr_no; end if;
    end if;
    insert into public.purchase_orders (po_no, supplier_id, po_date, expected_date, store_id, pr_id, tax_percent, discount_percent, terms, notes)
    values ('PO-' || to_char(coalesce(nullif(p->>'po_date','')::date, current_date), 'YYYY') || '-' || lpad(nextval('public.po_seq')::text, 4, '0'),
            (p->>'supplier_id')::uuid, coalesce(nullif(p->>'po_date','')::date, current_date), nullif(p->>'expected_date','')::date, (p->>'store_id')::int, pr.id,
            coalesce(nullif(p->>'tax_percent','')::numeric, public.pur_setting('default_tax_percent')::numeric, 0), coalesce(nullif(p->>'discount_percent','')::numeric, 0),
            coalesce(p->>'terms', public.pur_setting('po_terms')), p->>'notes')
    returning * into po;
    if pr.id is not null then update public.purchase_requests set status = 'ordered', po_id = po.id where id = pr.id; end if;
  else
    select * into po from public.purchase_orders where id = pid for update;
    if po.id is null then raise exception 'Purchase order not found.'; end if;
    if po.status not in ('draft','pending_approval','approved') then raise exception 'PO % is already % and cannot be edited.', po.po_no, po.status; end if;
    if not (public.access_level('purchase') >= 3 or po.created_by = auth.uid()) then raise exception 'Only the person who made this PO or a Purchase Manager can edit it.'; end if;
    update public.purchase_orders set supplier_id = (p->>'supplier_id')::uuid, po_date = coalesce(nullif(p->>'po_date','')::date, po_date),
      expected_date = nullif(p->>'expected_date','')::date, store_id = (p->>'store_id')::int,
      tax_percent = coalesce(nullif(p->>'tax_percent','')::numeric, tax_percent), discount_percent = coalesce(nullif(p->>'discount_percent','')::numeric, discount_percent),
      terms = coalesce(p->>'terms', terms), notes = coalesce(p->>'notes', notes), status = 'draft', approved_by = null, approved_at = null
    where id = pid returning * into po;
  end if;
  if p ? 'lines' then
    delete from public.po_lines where po_id = po.id;
    for l in select * from jsonb_array_elements(p->'lines') loop
      if nullif(l->>'item_id','') is null then continue; end if;
      if coalesce((l->>'qty')::numeric, 0) <= 0 then raise exception 'Quantity must be more than 0.'; end if;
      if coalesce((l->>'rate')::numeric, -1) < 0 then raise exception 'Enter the rate for every line.'; end if;
      n := n + 1;
      insert into public.po_lines (po_id, sort, item_id, description, qty, rate)
      values (po.id, n, (l->>'item_id')::uuid, nullif(l->>'description',''), (l->>'qty')::numeric, (l->>'rate')::numeric);
    end loop;
    if n = 0 then raise exception 'Add at least one item to the PO.'; end if;
  end if;
  perform public.po_recalc(po.id);
  return po.id;
end $$;
grant execute on function public.save_po(jsonb) to authenticated;

-- submit | approve | return | send | cancel | close
create or replace function public.po_action(pid uuid, action text, note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare po public.purchase_orders; mgr boolean := public.access_level('purchase') >= 3;
begin
  select * into po from public.purchase_orders where id = pid for update;
  if po.id is null then raise exception 'Purchase order not found.'; end if;
  if action = 'submit' then
    if po.status <> 'draft' then raise exception 'PO % is not a draft.', po.po_no; end if;
    if not po.needs_approval then update public.purchase_orders set status = 'approved', approved_at = now() where id = pid; return 'approved'; end if;
    update public.purchase_orders set status = 'pending_approval', approval_note = null where id = pid;
    perform public.notify_module('purchase', 'manager', 'po_approval', 'PO approval needed: ' || po.po_no,
      (select name from public.suppliers where id = po.supplier_id) || ' · Rs ' || to_char(po.total, 'FM999,999,999,990'), '/purchase/' || pid, pid);
    return 'pending_approval';
  elsif action in ('approve','return') then
    if not mgr then raise exception 'Only a Purchase Manager can approve purchase orders.'; end if;
    if po.status <> 'pending_approval' then raise exception 'PO % is not waiting for approval.', po.po_no; end if;
    if po.created_by = auth.uid() and not public.is_master() then raise exception 'You cannot approve your own purchase order.'; end if;
    if action = 'approve' then update public.purchase_orders set status = 'approved', approved_by = auth.uid(), approved_at = now(), approval_note = note where id = pid;
    else update public.purchase_orders set status = 'draft', approval_note = coalesce(note, 'Returned for changes') where id = pid; end if;
    insert into public.notifications (user_id, type, title, body, link, ref_id)
    values (po.created_by, 'po_' || action, po.po_no || case when action = 'approve' then ' approved' else ' returned for changes' end, note, '/purchase/' || pid, pid);
    return case when action = 'approve' then 'approved' else 'draft' end;
  elsif action = 'send' then
    if po.status = 'draft' and po.needs_approval then raise exception 'PO % needs approval before it can be sent.', po.po_no; end if;
    if po.status not in ('draft','approved') then raise exception 'PO % cannot be sent (status %).', po.po_no, po.status; end if;
    update public.purchase_orders set status = 'sent', approved_at = coalesce(approved_at, now()) where id = pid;
    perform public.notify_module('store', 'user', 'po_sent', 'Goods expected: ' || po.po_no,
      (select name from public.suppliers where id = po.supplier_id) || coalesce(' · by ' || to_char(po.expected_date, 'DD Mon'), ''), '/purchase/' || pid, pid);
    return 'sent';
  elsif action = 'cancel' then
    if not (mgr or po.created_by = auth.uid()) then raise exception 'Only a Purchase Manager can cancel this PO.'; end if;
    if exists (select 1 from public.po_lines where po_id = pid and received_qty > 0) then raise exception 'Goods have been received on this PO. Close it instead of cancelling.'; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Give a reason.'; end if;
    update public.purchase_orders set status = 'cancelled', approval_note = note where id = pid;
    update public.purchase_requests set status = 'approved', po_id = null where po_id = pid;
    return 'cancelled';
  elsif action = 'close' then
    if not mgr then raise exception 'Only a Purchase Manager can close a PO.'; end if;
    if po.status not in ('partial','sent','approved') then raise exception 'PO % cannot be closed (status %).', po.po_no, po.status; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Why is the rest not needed?'; end if;
    update public.purchase_orders set status = 'closed', approval_note = note where id = pid;
    return 'closed';
  end if;
  raise exception 'Unknown action %', action;
end $$;
grant execute on function public.po_action(uuid, text, text) to authenticated;

-- ---------- receive goods against PO → GRN (stock in at PO rate) ----------
create or replace function public.receive_po(pid uuid, lines jsonb, notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare po public.purchase_orders; l jsonb; pl public.po_lines; mv jsonb := '[]'; got jsonb := '[]'; mid uuid; q numeric;
begin
  if public.access_level('store') < 2 then raise exception 'Only a store user can receive goods.'; end if;
  select * into po from public.purchase_orders where id = pid for update;
  if po.id is null then raise exception 'Purchase order not found.'; end if;
  if po.status not in ('sent','approved','partial') then raise exception 'Goods can be received only on an approved or sent PO (this one is %).', po.status; end if;
  for l in select * from jsonb_array_elements(lines) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    select * into pl from public.po_lines where id = (l->>'line_id')::bigint and po_id = pid for update;
    if pl.id is null then raise exception 'Line not found on this PO.'; end if;
    if pl.received_qty + q > pl.qty then
      raise exception 'Cannot receive more than ordered for % (ordered %, already received %).', (select name from public.items where id = pl.item_id), pl.qty, pl.received_qty; end if;
    mv := mv || jsonb_build_object('item_id', pl.item_id, 'qty', q, 'rate', pl.rate);
    got := got || jsonb_build_object('line_id', pl.id, 'qty', q);
  end loop;
  if jsonb_array_length(mv) = 0 then raise exception 'Enter the quantity received.'; end if;
  mid := public.post_stock_move(jsonb_build_object('type','in','store_id',po.store_id,'party',(select name from public.suppliers where id = po.supplier_id),
           'reference', po.po_no, 'notes', coalesce(notes, 'Received against ' || po.po_no), 'lines', mv));
  for l in select * from jsonb_array_elements(got) loop
    update public.po_lines set received_qty = received_qty + (l->>'qty')::numeric where id = (l->>'line_id')::bigint;
  end loop;
  insert into public.po_receipts (po_id, move_id, lines) values (pid, mid, got);
  -- remember last purchase rate on the item
  update public.items i set purchase_rate = pl2.rate from public.po_lines pl2
  where pl2.po_id = pid and pl2.item_id = i.id and exists (select 1 from jsonb_array_elements(got) g where (g->>'line_id')::bigint = pl2.id);
  update public.purchase_orders set status = case when exists (select 1 from public.po_lines where po_id = pid and received_qty < qty) then 'partial' else 'received' end where id = pid;
  perform public.notify_module('purchase', 'user', 'po_received', 'Goods received: ' || po.po_no, (select move_no from public.stock_moves where id = mid), '/purchase/' || pid, pid);
  return mid;
end $$;
grant execute on function public.receive_po(uuid, jsonb, text) to authenticated;

-- if a GRN that came from a PO is cancelled in Store, undo the received qty (blocked if already billed)
create or replace function public.trg_po_grn_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.po_receipts; l jsonb;
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    select * into r from public.po_receipts where move_id = new.id;
    if r.id is not null then
      for l in select * from jsonb_array_elements(r.lines) loop
        if exists (select 1 from public.po_lines where id = (l->>'line_id')::bigint and received_qty - (l->>'qty')::numeric < billed_qty) then
          raise exception 'This GRN is already billed by the supplier. Cancel the supplier bill first.'; end if;
        update public.po_lines set received_qty = received_qty - (l->>'qty')::numeric where id = (l->>'line_id')::bigint;
      end loop;
      update public.purchase_orders set status = case when exists (select 1 from public.po_lines where po_id = r.po_id and received_qty > 0) then 'partial' else 'sent' end
      where id = r.po_id and status in ('partial','received');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_po_grn_cancel on public.stock_moves;
create trigger trg_po_grn_cancel after update of status on public.stock_moves for each row execute function public.trg_po_grn_cancel();

-- ---------- supplier bills ----------
-- p: {supplier_id, po_id?, supplier_invoice, bill_date, due_date?, description,
--     lines: [{po_line_id, qty}]  (from PO: qty <= received - billed, rate = PO rate)
--     or amount + tax_amount for a bill without PO (services, transport, rent)}
create or replace function public.create_supplier_bill(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare bid uuid; s public.suppliers; po public.purchase_orders; l jsonb; pl public.po_lines; q numeric; sub numeric := 0; tax numeric; n int := 0; d date;
begin
  if public.access_level('purchase') < 2 and public.access_level('accounts') < 2 then raise exception 'You do not have permission to enter supplier bills.'; end if;
  select * into s from public.suppliers where id = nullif(p->>'supplier_id','')::uuid;
  if s.id is null then raise exception 'Choose the supplier.'; end if;
  d := coalesce(nullif(p->>'bill_date','')::date, current_date);
  if d > current_date then raise exception 'Bill date cannot be in the future.'; end if;
  -- all checks first, so a rejected bill never uses up a bill number
  if coalesce(trim(p->>'supplier_invoice'),'') <> '' and exists (select 1 from public.supplier_bills where supplier_id = s.id
       and lower(supplier_invoice) = lower(trim(p->>'supplier_invoice')) and status <> 'cancelled') then
    raise exception 'Supplier invoice % is already entered for this supplier.', p->>'supplier_invoice'; end if;
  if nullif(p->>'po_id','') is not null then
    select * into po from public.purchase_orders where id = (p->>'po_id')::uuid;
    if po.id is null or po.supplier_id <> s.id then raise exception 'This PO does not belong to the supplier.'; end if;
    for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
      q := coalesce(nullif(l->>'qty','')::numeric, 0);
      if q <= 0 then continue; end if;
      select * into pl from public.po_lines where id = (l->>'po_line_id')::bigint and po_id = po.id;
      if pl.id is null then raise exception 'Line not on this PO.'; end if;
      if pl.billed_qty + q > pl.received_qty then
        raise exception 'Bill quantity for % is more than received (received %, already billed %). Receive the goods first.',
          (select name from public.items where id = pl.item_id), pl.received_qty, pl.billed_qty; end if;
      n := n + 1;
    end loop;
    if n = 0 then raise exception 'Enter the quantity being billed.'; end if;
    n := 0;
  else
    if coalesce(nullif(p->>'amount','')::numeric, 0) <= 0 then raise exception 'Enter the bill amount.'; end if;
    if coalesce(nullif(p->>'tax_amount','')::numeric, 0) < 0 then raise exception 'Tax cannot be negative.'; end if;
    if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe what this bill is for.'; end if;
  end if;
  begin
    insert into public.supplier_bills (bill_no, supplier_id, supplier_invoice, bill_date, due_date, description, total)
    values ('SB-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.sb_seq')::text, 4, '0'), s.id, nullif(trim(p->>'supplier_invoice'),''), d,
            coalesce(nullif(p->>'due_date','')::date, d + s.payment_days), p->>'description', 1)
    returning id into bid;
  exception when unique_violation then raise exception 'Supplier invoice % is already entered for this supplier.', p->>'supplier_invoice';
  end;
  if nullif(p->>'po_id','') is not null then
    select * into po from public.purchase_orders where id = (p->>'po_id')::uuid for update;
    if po.id is null or po.supplier_id <> s.id then raise exception 'This PO does not belong to the supplier.'; end if;
    for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
      q := coalesce(nullif(l->>'qty','')::numeric, 0);
      if q <= 0 then continue; end if;
      select * into pl from public.po_lines where id = (l->>'po_line_id')::bigint and po_id = po.id for update;
      if pl.id is null then raise exception 'Line not on this PO.'; end if;
      if pl.billed_qty + q > pl.received_qty then
        raise exception 'Bill quantity for % is more than received (received %, already billed %). Receive the goods first.',
          (select name from public.items where id = pl.item_id), pl.received_qty, pl.billed_qty; end if;
      insert into public.supplier_bill_lines (bill_id, po_line_id, description, qty, rate)
      values (bid, pl.id, coalesce(pl.description, (select name from public.items where id = pl.item_id)), q, pl.rate);
      update public.po_lines set billed_qty = billed_qty + q where id = pl.id;
      sub := sub + round(q * pl.rate, 2); n := n + 1;
    end loop;
    if n = 0 then raise exception 'Enter the quantity being billed.'; end if;
    sub := round(sub * (1 - po.discount_percent / 100), 2);
    tax := round(sub * po.tax_percent / 100, 2);
    update public.supplier_bills set po_id = po.id, subtotal = sub, tax_amount = tax, total = sub + tax where id = bid;
  else
    sub := coalesce(nullif(p->>'amount','')::numeric, 0); tax := coalesce(nullif(p->>'tax_amount','')::numeric, 0);
    if sub <= 0 then raise exception 'Enter the bill amount.'; end if;
    if tax < 0 then raise exception 'Tax cannot be negative.'; end if;
    if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe what this bill is for.'; end if;
    insert into public.supplier_bill_lines (bill_id, description, qty, rate) values (bid, trim(p->>'description'), 1, sub);
    update public.supplier_bills set subtotal = sub, tax_amount = tax, total = sub + tax where id = bid;
  end if;
  perform public.notify_module('accounts', 'manager', 'supplier_bill', 'Supplier bill to approve',
    s.name || ' · Rs ' || to_char((select total from public.supplier_bills where id = bid), 'FM999,999,999,990'), '/payables', bid);
  return bid;
end $$;
grant execute on function public.create_supplier_bill(jsonb) to authenticated;

create or replace function public.bill_paid(bid uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0) from public.supplier_payments where bill_id = bid and status = 'posted'
$$;

-- approve | reject | cancel
create or replace function public.bill_action(bid uuid, action text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.supplier_bills;
begin
  select * into b from public.supplier_bills where id = bid for update;
  if b.id is null then raise exception 'Bill not found.'; end if;
  if action in ('approve','reject') then
    if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can approve supplier bills.'; end if;
    if b.status <> 'pending' then raise exception 'Bill % is not waiting for approval.', b.bill_no; end if;
    if b.created_by = auth.uid() and not public.is_master() then raise exception 'You cannot approve a bill you entered.'; end if;
    if action = 'reject' and coalesce(trim(note),'') = '' then raise exception 'Give a reason for rejecting.'; end if;
    update public.supplier_bills set status = case when action = 'approve' then 'approved' else 'rejected' end, approved_by = auth.uid(), approved_at = now(), decision_note = note where id = bid;
    if action = 'reject' then
      update public.po_lines pl set billed_qty = pl.billed_qty - bl.qty from public.supplier_bill_lines bl where bl.bill_id = bid and bl.po_line_id = pl.id;
    end if;
  elsif action = 'cancel' then
    if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel a bill.'; end if;
    if public.bill_paid(bid) > 0 then raise exception 'This bill has payments. Cancel the payments first.'; end if;
    if b.status in ('cancelled','rejected') then raise exception 'Bill is already %.', b.status; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Give a reason.'; end if;
    update public.supplier_bills set status = 'cancelled', decision_note = note where id = bid;
    update public.po_lines pl set billed_qty = pl.billed_qty - bl.qty from public.supplier_bill_lines bl where bl.bill_id = bid and bl.po_line_id = pl.id;
  else raise exception 'Unknown action %', action;
  end if;
end $$;
grant execute on function public.bill_action(uuid, text, text) to authenticated;

-- ---------- pay supplier → cash book OUT ----------
create or replace function public.pay_supplier(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.supplier_bills; s public.suppliers; amt numeric := (p->>'amount')::numeric; bal numeric; pid uuid; no text; d date := coalesce(nullif(p->>'pay_date','')::date, current_date);
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay suppliers.'; end if;
  select * into b from public.supplier_bills where id = (p->>'bill_id')::uuid for update;
  if b.id is null then raise exception 'Bill not found.'; end if;
  if b.status not in ('approved','partial') then raise exception 'Bill % must be approved before payment (status %).', b.bill_no, b.status; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  bal := b.total - public.bill_paid(b.id);
  if amt > bal then raise exception 'Amount is more than the balance of % (Rs %).', b.bill_no, to_char(bal, 'FM999,999,999,990.00'); end if;
  if coalesce(p->>'mode','bank_transfer') <> 'cash' and (select kind from public.cash_accounts where id = (p->>'account_id')::int) = 'cash' then
    raise exception 'Cheque / bank / online payments must go from a bank account.'; end if;
  select * into s from public.suppliers where id = b.supplier_id;
  no := 'SP-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.sp_seq')::text, 4, '0');
  insert into public.supplier_payments (pay_no, supplier_id, bill_id, pay_date, account_id, amount, mode, instrument_no, notes)
  values (no, s.id, b.id, d, (p->>'account_id')::int, amt, coalesce(nullif(p->>'mode',''), 'bank_transfer'), p->>'instrument_no', p->>'notes')
  returning id into pid;
  perform public.cash_post((p->>'account_id')::int, d, -amt, 'supplier_payment', pid, no, s.name, 'Payment for ' || b.bill_no || coalesce(' (inv ' || b.supplier_invoice || ')', ''));
  update public.supplier_bills set status = case when public.bill_paid(b.id) >= total then 'paid' else 'partial' end where id = b.id;
  return pid;
end $$;
grant execute on function public.pay_supplier(jsonb) to authenticated;

create or replace function public.cancel_supplier_payment(pid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare sp public.supplier_payments;
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel a payment.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into sp from public.supplier_payments where id = pid for update;
  if sp.id is null or sp.status = 'cancelled' then raise exception 'Payment not found or already cancelled.'; end if;
  perform public.cash_post(sp.account_id, current_date, sp.amount, 'reversal', sp.id, sp.pay_no, (select name from public.suppliers where id = sp.supplier_id), 'Cancelled: ' || reason);
  update public.supplier_payments set status = 'cancelled', cancel_reason = reason where id = pid;
  update public.supplier_bills set status = case when public.bill_paid(id) = 0 then 'approved' else 'partial' end where id = sp.bill_id;
end $$;
grant execute on function public.cancel_supplier_payment(uuid, text) to authenticated;

-- ---------- payables: per bill with ageing ----------
create or replace function public.payables() returns table (
  bill_id uuid, bill_no text, supplier_id uuid, supplier text, supplier_invoice text, bill_date date, due_date date,
  total numeric, paid numeric, balance numeric, status text, days_overdue int)
language sql stable security definer set search_path = public as $$
  select b.id, b.bill_no, s.id, s.name, b.supplier_invoice, b.bill_date, b.due_date, b.total, public.bill_paid(b.id),
         b.total - public.bill_paid(b.id), b.status, greatest(current_date - b.due_date, 0)
  from public.supplier_bills b join public.suppliers s on s.id = b.supplier_id
  where b.status in ('pending','approved','partial') and (public.access_level('accounts') >= 1 or public.access_level('purchase') >= 1)
  order by b.due_date
$$;
grant execute on function public.payables() to authenticated;

-- cash book: supplier_payment already allowed in 08
