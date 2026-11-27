-- =====================================================================
--  ASG ERP · 06 — Store: stock in / out / transfer / adjustment,
--                 store-wise balances, gate passes (QR), returnable items
--  Re-run safe. All stock changes go through functions (no direct writes),
--  so stock can never go negative and every change is in the ledger.
-- =====================================================================

-- ---------- Store scope: user_access.store_ids (null = all stores) ----------
create or replace function public.can_use_store(sid int) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_master() or coalesce((
    select ua.store_ids is null or sid = any(ua.store_ids)
    from public.user_access ua where ua.user_id = auth.uid() and ua.module = 'store'), false)
$$;

-- ---------- Tables ----------
create sequence if not exists public.grn_seq;
create sequence if not exists public.iss_seq;
create sequence if not exists public.trf_seq;
create sequence if not exists public.adj_seq;
create sequence if not exists public.gp_seq;

create table if not exists public.stock_moves (
  id            uuid primary key default gen_random_uuid(),
  move_no       text unique not null,
  type          text not null check (type in ('in','out','transfer','adjust')),
  store_id      int  not null references public.stores(id),
  to_store_id   int  references public.stores(id),
  move_date     date not null default current_date,
  party         text,            -- supplier / customer / site / person
  reference     text,            -- PO, invoice, DC, GRN paper no.
  project       text,
  notes         text,
  status        text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason text,
  cancelled_by  uuid references public.profiles(id),
  cancelled_at  timestamptz,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists stock_moves_date_idx on public.stock_moves (move_date desc, created_at desc);

create table if not exists public.stock_move_lines (
  id       bigserial primary key,
  move_id  uuid not null references public.stock_moves(id) on delete cascade,
  item_id  uuid not null references public.items(id),
  qty      numeric(14,3) not null check (qty <> 0),
  rate     numeric(14,2),
  remarks  text
);
create index if not exists sml_move_idx on public.stock_move_lines (move_id);

create table if not exists public.stock_ledger (
  id        bigserial primary key,
  move_id   uuid not null references public.stock_moves(id),
  item_id   uuid not null references public.items(id),
  store_id  int  not null references public.stores(id),
  qty       numeric(14,3) not null,          -- + into store, - out of store
  rate      numeric(14,2),
  reversal  boolean not null default false,
  at        timestamptz not null default now()
);
create index if not exists ledger_item_store_idx on public.stock_ledger (item_id, store_id);

create or replace view public.stock_balance with (security_invoker = on) as
  select item_id, store_id, sum(qty) as qty
  from public.stock_ledger group by item_id, store_id;

create table if not exists public.gate_passes (
  id               uuid primary key default gen_random_uuid(),
  gp_no            text unique not null,
  direction        text not null default 'out' check (direction in ('out','in')),
  returnable       boolean not null default false,
  expected_return  date,
  move_id          uuid references public.stock_moves(id),
  store_id         int references public.stores(id),
  party            text,             -- to / from (customer, site, supplier)
  person           text,             -- person carrying the goods
  person_phone     text,
  vehicle_no       text,
  destination      text,
  purpose          text,
  notes            text,
  status           text not null default 'open' check (status in ('open','exited','returned','closed','cancelled')),
  exited_at        timestamptz,
  exited_by        uuid references public.profiles(id),
  returned_at      timestamptz,
  return_move_id   uuid references public.stock_moves(id),
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now()
);
create index if not exists gp_status_idx on public.gate_passes (status, expected_return);

create table if not exists public.gate_pass_lines (
  id            bigserial primary key,
  gate_pass_id  uuid not null references public.gate_passes(id) on delete cascade,
  item_id       uuid references public.items(id),
  description   text,
  qty           numeric(14,3) not null check (qty > 0),
  returned_qty  numeric(14,3) not null default 0
);

-- ---------- Security: read for store users, writes only via functions ----------
alter table public.stock_moves      enable row level security;
alter table public.stock_move_lines enable row level security;
alter table public.stock_ledger     enable row level security;
alter table public.gate_passes      enable row level security;
alter table public.gate_pass_lines  enable row level security;

drop policy if exists sm_read on public.stock_moves;
create policy sm_read on public.stock_moves for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists sml_read on public.stock_move_lines;
create policy sml_read on public.stock_move_lines for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists sl_read on public.stock_ledger;
create policy sl_read on public.stock_ledger for select to authenticated
  using (public.access_level('store') >= 1 or public.access_level('sales') >= 1 or public.access_level('crm') >= 1);
drop policy if exists gp_read on public.gate_passes;
create policy gp_read on public.gate_passes for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists gpl_read on public.gate_pass_lines;
create policy gpl_read on public.gate_pass_lines for select to authenticated using (public.access_level('store') >= 1);

drop trigger if exists audit_stock_moves on public.stock_moves;
create trigger audit_stock_moves after insert or update on public.stock_moves for each row execute function public.log_change();
drop trigger if exists audit_gate_passes on public.gate_passes;
create trigger audit_gate_passes after insert or update on public.gate_passes for each row execute function public.log_change();

-- ---------- helper: fail if any touched item/store went below zero ----------
create or replace function public.assert_no_negative(pairs jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select i.name, s.name as store, b.qty
    from (select distinct (p->>'item_id')::uuid as item_id, (p->>'store_id')::int as store_id from jsonb_array_elements(pairs) p) t
    join public.stock_balance b on b.item_id = t.item_id and b.store_id = t.store_id
    join public.items i on i.id = t.item_id
    join public.stores s on s.id = t.store_id
    where b.qty < 0
  loop
    raise exception 'Not enough stock: % in % (would become %)', r.name, r.store, r.qty;
  end loop;
end $$;

-- ---------- post a stock movement (atomic) ----------
-- p = {type, store_id, to_store_id, move_date, party, reference, project, notes,
--      lines: [{item_id, qty, rate, remarks}]}
create or replace function public.post_stock_move(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t text := p->>'type';
  sid int := (p->>'store_id')::int;
  tid int := nullif(p->>'to_store_id', '')::int;
  mid uuid;
  no text;
  l jsonb;
  q numeric;
  touched jsonb := '[]'::jsonb;
  need int;
begin
  if t not in ('in','out','transfer','adjust') then raise exception 'Unknown movement type'; end if;
  need := (case when t = 'adjust' then 3 else 2 end);
  if public.access_level('store') < need then
    raise exception 'You do not have permission for this stock movement'; end if;
  if sid is null or not exists (select 1 from public.stores where id = sid and active) then raise exception 'Please choose a store'; end if;
  if not public.can_use_store(sid) then raise exception 'You do not have access to this store'; end if;
  if t = 'transfer' then
    if tid is null or tid = sid then raise exception 'Choose a different destination store'; end if;
    if not exists (select 1 from public.stores where id = tid and active) then raise exception 'Destination store not found'; end if;
  else tid := null; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  -- lock the items so two people cannot take the same last piece
  perform 1 from public.items where id in (select (x->>'item_id')::uuid from jsonb_array_elements(p->'lines') x) for update;

  -- check availability BEFORE taking a document number (no gaps in numbering)
  if t in ('out','transfer') then
    declare r record;
    begin
      for r in
        select i.name, s.name as store, coalesce(b.qty, 0) as avail, need.q
        from (select (x->>'item_id')::uuid as item_id, sum((x->>'qty')::numeric) as q
              from jsonb_array_elements(p->'lines') x group by 1) need
        join public.items i on i.id = need.item_id
        join public.stores s on s.id = sid
        left join public.stock_balance b on b.item_id = need.item_id and b.store_id = sid
        where coalesce(b.qty, 0) < need.q
      loop
        raise exception 'Not enough stock: % in % (available %, needed %)', r.name, r.store, r.avail, r.q;
      end loop;
    end;
  end if;

  no := case t
    when 'in'       then 'GRN-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.grn_seq')::text, 4, '0')
    when 'out'      then 'ISS-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.iss_seq')::text, 4, '0')
    when 'transfer' then 'TRF-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.trf_seq')::text, 4, '0')
    else                 'ADJ-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.adj_seq')::text, 4, '0') end;

  insert into public.stock_moves (move_no, type, store_id, to_store_id, move_date, party, reference, project, notes)
  values (no, t, sid, tid, coalesce(nullif(p->>'move_date','')::date, current_date),
          nullif(p->>'party',''), nullif(p->>'reference',''), nullif(p->>'project',''), nullif(p->>'notes',''))
  returning id into mid;

  for l in select * from jsonb_array_elements(p->'lines') loop
    q := (l->>'qty')::numeric;
    if q is null or q = 0 then raise exception 'Quantity cannot be zero'; end if;
    if t <> 'adjust' and q < 0 then raise exception 'Quantity must be more than zero'; end if;
    if not exists (select 1 from public.items where id = (l->>'item_id')::uuid and active) then raise exception 'Item not found or inactive'; end if;

    insert into public.stock_move_lines (move_id, item_id, qty, rate, remarks)
    values (mid, (l->>'item_id')::uuid, q, nullif(l->>'rate','')::numeric, nullif(l->>'remarks',''));

    if t in ('in','adjust') then
      insert into public.stock_ledger (move_id, item_id, store_id, qty, rate) values (mid, (l->>'item_id')::uuid, sid, q, nullif(l->>'rate','')::numeric);
    elsif t = 'out' then
      insert into public.stock_ledger (move_id, item_id, store_id, qty) values (mid, (l->>'item_id')::uuid, sid, -q);
    else
      insert into public.stock_ledger (move_id, item_id, store_id, qty) values (mid, (l->>'item_id')::uuid, sid, -q);
      insert into public.stock_ledger (move_id, item_id, store_id, qty) values (mid, (l->>'item_id')::uuid, tid, q);
    end if;
    touched := touched || jsonb_build_object('item_id', l->>'item_id', 'store_id', sid);
    if tid is not null then touched := touched || jsonb_build_object('item_id', l->>'item_id', 'store_id', tid); end if;
  end loop;

  perform public.assert_no_negative(touched);

  -- low stock alert to store managers/admins + masters
  insert into public.notifications (user_id, type, title, body, link)
  select distinct u.id, 'low_stock', 'Low stock: ' || i.name,
         i.name || ' total stock is ' || tot.qty || ' ' || i.unit || ' (minimum ' || i.min_level || ').', '/stock'
  from (select item_id, sum(qty) qty from public.stock_ledger
        where item_id in (select (x->>'item_id')::uuid from jsonb_array_elements(p->'lines') x) group by item_id) tot
  join public.items i on i.id = tot.item_id and i.min_level > 0 and tot.qty < i.min_level
  cross join lateral (
    select pr.id from public.profiles pr
    where pr.active and pr.status = 'approved'
      and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'store' and ua.level in ('manager','admin')))
  ) u
  where t in ('out','transfer','adjust');

  return mid;
end $$;
grant execute on function public.post_stock_move(jsonb) to authenticated;

-- ---------- cancel a movement (reverses the ledger) ----------
create or replace function public.cancel_stock_move(mid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.stock_moves; touched jsonb;
begin
  if public.access_level('store') < 3 then raise exception 'Only a Store Manager or Admin can cancel'; end if;
  select * into m from public.stock_moves where id = mid for update;
  if m.id is null then raise exception 'Movement not found'; end if;
  if m.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Please give a reason'; end if;

  insert into public.stock_ledger (move_id, item_id, store_id, qty, rate, reversal)
  select move_id, item_id, store_id, -qty, rate, true from public.stock_ledger where move_id = mid and not reversal;

  select jsonb_agg(jsonb_build_object('item_id', item_id, 'store_id', store_id)) into touched
  from public.stock_ledger where move_id = mid;
  perform public.assert_no_negative(touched);

  update public.stock_moves set status = 'cancelled', cancel_reason = reason, cancelled_by = auth.uid(), cancelled_at = now() where id = mid;
end $$;
grant execute on function public.cancel_stock_move(uuid, text) to authenticated;

-- ---------- gate passes ----------
-- p = {direction, returnable, expected_return, move_id, store_id, party, person, person_phone,
--      vehicle_no, destination, purpose, notes, lines: [{item_id, description, qty}]}
create or replace function public.create_gate_pass(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid; l jsonb; sid int := nullif(p->>'store_id','')::int;
begin
  if public.access_level('store') < 2 then raise exception 'You do not have permission to create gate passes'; end if;
  if sid is not null and not public.can_use_store(sid) then raise exception 'You do not have access to this store'; end if;
  if coalesce((p->>'returnable')::boolean, false) and nullif(p->>'expected_return','') is null then
    raise exception 'Returnable gate pass needs an expected return date'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  insert into public.gate_passes (gp_no, direction, returnable, expected_return, move_id, store_id, party, person, person_phone,
                                  vehicle_no, destination, purpose, notes)
  values ('GP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.gp_seq')::text, 4, '0'),
          coalesce(nullif(p->>'direction',''), 'out'), coalesce((p->>'returnable')::boolean, false),
          nullif(p->>'expected_return','')::date, nullif(p->>'move_id','')::uuid, sid,
          nullif(p->>'party',''), nullif(p->>'person',''), nullif(p->>'person_phone',''), nullif(p->>'vehicle_no',''),
          nullif(p->>'destination',''), nullif(p->>'purpose',''), nullif(p->>'notes',''))
  returning id into gid;

  for l in select * from jsonb_array_elements(p->'lines') loop
    if nullif(l->>'item_id','') is null and coalesce(trim(l->>'description'),'') = '' then raise exception 'Each line needs an item or description'; end if;
    insert into public.gate_pass_lines (gate_pass_id, item_id, description, qty)
    values (gid, nullif(l->>'item_id','')::uuid, nullif(l->>'description',''), (l->>'qty')::numeric);
  end loop;
  return gid;
end $$;
grant execute on function public.create_gate_pass(jsonb) to authenticated;

-- guard / store marks the goods as passed through the gate
create or replace function public.gate_pass_exit(gid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('store') < 1 then raise exception 'No access'; end if;
  update public.gate_passes set status = 'exited', exited_at = now(), exited_by = auth.uid()
   where id = gid and status = 'open';
  if not found then raise exception 'This gate pass is not open (already used or cancelled)'; end if;
end $$;
grant execute on function public.gate_pass_exit(uuid) to authenticated;

-- record returned quantities; stock comes back automatically if the pass came from a stock issue
-- lines = [{line_id, qty}]
create or replace function public.gate_pass_return(gid uuid, lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare g public.gate_passes; l jsonb; gl public.gate_pass_lines; back jsonb := '[]'::jsonb; rm uuid;
begin
  if public.access_level('store') < 2 then raise exception 'You do not have permission'; end if;
  select * into g from public.gate_passes where id = gid for update;
  if g.id is null then raise exception 'Gate pass not found'; end if;
  if not g.returnable then raise exception 'This gate pass is not returnable'; end if;
  if g.status not in ('open','exited') then raise exception 'This gate pass is already closed'; end if;

  for l in select * from jsonb_array_elements(lines) loop
    select * into gl from public.gate_pass_lines where id = (l->>'line_id')::bigint and gate_pass_id = gid;
    if gl.id is null or coalesce((l->>'qty')::numeric, 0) <= 0 then continue; end if;
    if gl.returned_qty + (l->>'qty')::numeric > gl.qty then raise exception 'Returned quantity is more than sent'; end if;
    update public.gate_pass_lines set returned_qty = returned_qty + (l->>'qty')::numeric where id = gl.id;
    if gl.item_id is not null then back := back || jsonb_build_object('item_id', gl.item_id, 'qty', (l->>'qty')::numeric); end if;
  end loop;

  if g.move_id is not null and g.store_id is not null and jsonb_array_length(back) > 0 then
    rm := public.post_stock_move(jsonb_build_object('type','in','store_id',g.store_id,'party',g.party,
            'reference', g.gp_no || ' (return)', 'notes', 'Returned against gate pass ' || g.gp_no, 'lines', back));
  end if;

  update public.gate_passes set
    status = case when not exists (select 1 from public.gate_pass_lines where gate_pass_id = gid and returned_qty < qty) then 'returned' else status end,
    returned_at = case when not exists (select 1 from public.gate_pass_lines where gate_pass_id = gid and returned_qty < qty) then now() else returned_at end,
    return_move_id = coalesce(rm, return_move_id)
  where id = gid;
end $$;
grant execute on function public.gate_pass_return(uuid, jsonb) to authenticated;

create or replace function public.gate_pass_cancel(gid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('store') < 3 then raise exception 'Only a Store Manager or Admin can cancel'; end if;
  update public.gate_passes set status = 'cancelled' where id = gid and status = 'open';
  if not found then raise exception 'Only an open (not yet used) gate pass can be cancelled'; end if;
end $$;
grant execute on function public.gate_pass_cancel(uuid) to authenticated;
