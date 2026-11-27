-- =====================================================================
--  ASG ERP · 10 — Service: installed equipment + warranty, AMC contracts,
--  complaints (service tickets) with SLA, technician visits, spare parts
--  (issued from store through post_stock_move) and chargeable service
--  payments (posted to cash book through record_receipt).
--  Access module 'service': view 1, technician 2, manager 3, admin 4.
--  Anyone approved can log a complaint (reception / sales).
--  Re-run safe. Writes only through functions.
-- =====================================================================

insert into public.app_settings (key, value) values ('service', jsonb_build_object(
  'sla_hours_urgent', 4, 'sla_hours_high', 24, 'sla_hours_normal', 48, 'sla_hours_low', 72,
  'default_warranty_months', 12, 'visit_charge', 3000
)) on conflict (key) do nothing;

create sequence if not exists public.ins_seq;
create sequence if not exists public.amc_seq;
create sequence if not exists public.srv_seq;
create sequence if not exists public.vis_seq;

-- ---------- installed equipment ----------
create table if not exists public.installations (
  id               uuid primary key default gen_random_uuid(),
  asset_no         text not null unique,
  company_id       uuid references public.companies(id),
  contact_id       uuid references public.contacts(id),
  quotation_id     uuid references public.quotations(id),
  item_id          uuid references public.items(id),
  description      text not null,
  serial_no        text,
  location         text,                 -- site / gate / floor
  install_date     date not null default current_date,
  warranty_months  int not null default 12 check (warranty_months between 0 and 240),
  warranty_end     date generated always as ((install_date + make_interval(months => warranty_months))::date - 1) stored,
  status           text not null default 'active' check (status in ('active','removed')),
  notes            text,
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now()
);
create unique index if not exists installations_serial_unique on public.installations (lower(serial_no)) where coalesce(serial_no,'') <> '';
create index if not exists installations_company_idx on public.installations (company_id);

-- ---------- AMC contracts ----------
create table if not exists public.amc_contracts (
  id               uuid primary key default gen_random_uuid(),
  contract_no      text not null unique,
  company_id       uuid not null references public.companies(id),
  start_date       date not null,
  end_date         date not null,
  visits_per_year  int not null default 4 check (visits_per_year between 0 and 52),
  amount           numeric(14,2) not null default 0 check (amount >= 0),
  billing          text not null default 'yearly' check (billing in ('yearly','half_yearly','quarterly','monthly')),
  scope            text,
  status           text not null default 'active' check (status in ('active','cancelled')),
  renewed_from     uuid references public.amc_contracts(id),
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  check (end_date > start_date)
);
create table if not exists public.amc_equipment (
  amc_id           uuid not null references public.amc_contracts(id) on delete cascade,
  installation_id  uuid not null references public.installations(id),
  primary key (amc_id, installation_id)
);

-- ---------- service tickets ----------
create table if not exists public.service_tickets (
  id               uuid primary key default gen_random_uuid(),
  ticket_no        text not null unique,
  company_id       uuid references public.companies(id),
  installation_id  uuid references public.installations(id),
  amc_id           uuid references public.amc_contracts(id),
  caller_name      text,
  caller_phone     text,
  channel          text not null default 'phone' check (channel in ('phone','whatsapp','email','visit','website','amc_visit')),
  complaint        text not null,
  priority         text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  coverage         text not null check (coverage in ('warranty','amc','chargeable')),
  status           text not null default 'open' check (status in ('open','assigned','in_progress','on_hold','resolved','closed','cancelled')),
  sla_due          timestamptz not null,
  assigned_to      uuid references public.profiles(id),
  assigned_at      timestamptz,
  started_at       timestamptz,
  resolved_at      timestamptz,
  closed_at        timestamptz,
  resolution       text,
  root_cause       text,
  charge_amount    numeric(12,2) not null default 0 check (charge_amount >= 0),
  hold_reason      text,
  feedback_rating  int check (feedback_rating between 1 and 5),
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now()
);
create index if not exists tickets_status_idx on public.service_tickets (status);
create index if not exists tickets_assigned_idx on public.service_tickets (assigned_to) where status in ('assigned','in_progress','on_hold');

create table if not exists public.ticket_log (
  id          bigserial primary key,
  ticket_id   uuid not null references public.service_tickets(id) on delete cascade,
  action      text not null,
  note        text,
  by_user     uuid references public.profiles(id) default auth.uid(),
  at          timestamptz not null default now()
);

create table if not exists public.ticket_parts (
  id          bigserial primary key,
  ticket_id   uuid not null references public.service_tickets(id) on delete cascade,
  item_id     uuid not null references public.items(id),
  qty         numeric(14,3) not null check (qty > 0),
  status      text not null default 'requested' check (status in ('requested','issued','cancelled')),
  move_id     uuid references public.stock_moves(id),
  requested_by uuid references public.profiles(id) default auth.uid(),
  requested_at timestamptz not null default now(),
  issued_by   uuid references public.profiles(id),
  issued_at   timestamptz
);

-- ---------- visits (AMC preventive + ticket visits) ----------
create table if not exists public.service_visits (
  id           uuid primary key default gen_random_uuid(),
  visit_no     text not null unique,
  amc_id       uuid references public.amc_contracts(id) on delete cascade,
  ticket_id    uuid references public.service_tickets(id) on delete cascade,
  company_id   uuid references public.companies(id),
  kind         text not null check (kind in ('preventive','breakdown')),
  planned_date date not null,
  technician   uuid references public.profiles(id),
  status       text not null default 'planned' check (status in ('planned','done','missed','cancelled')),
  report       text,
  done_at      timestamptz,
  done_by      uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);
create index if not exists visits_planned_idx on public.service_visits (planned_date) where status = 'planned';

-- receipts can now also be against a service ticket (chargeable work)
alter table public.customer_receipts add column if not exists ticket_id uuid references public.service_tickets(id);

-- ---------- RLS ----------
alter table public.installations  enable row level security;
alter table public.amc_contracts  enable row level security;
alter table public.amc_equipment  enable row level security;
alter table public.service_tickets enable row level security;
alter table public.ticket_log     enable row level security;
alter table public.ticket_parts   enable row level security;
alter table public.service_visits enable row level security;

drop policy if exists ins_read on public.installations;
create policy ins_read on public.installations for select to authenticated using (public.access_level('service') >= 1 or public.access_level('crm') >= 1);
drop policy if exists amc_read on public.amc_contracts;
create policy amc_read on public.amc_contracts for select to authenticated using (public.access_level('service') >= 1 or public.access_level('crm') >= 1 or public.access_level('accounts') >= 1);
drop policy if exists amceq_read on public.amc_equipment;
create policy amceq_read on public.amc_equipment for select to authenticated using (public.access_level('service') >= 1 or public.access_level('crm') >= 1);
-- tickets: service team sees all; anyone else sees the ones they logged
drop policy if exists tk_read on public.service_tickets;
create policy tk_read on public.service_tickets for select to authenticated
  using (public.access_level('service') >= 1 or public.access_level('crm') >= 3 or created_by = auth.uid()
         or (public.access_level('store') >= 2 and exists (select 1 from public.ticket_parts tp where tp.ticket_id = service_tickets.id)));
drop policy if exists tkl_read on public.ticket_log;
create policy tkl_read on public.ticket_log for select to authenticated using (public.access_level('service') >= 1 or public.access_level('crm') >= 3);
drop policy if exists tkp_read on public.ticket_parts;
create policy tkp_read on public.ticket_parts for select to authenticated using (public.access_level('service') >= 1 or public.access_level('store') >= 1);
drop policy if exists vis_read on public.service_visits;
create policy vis_read on public.service_visits for select to authenticated using (public.access_level('service') >= 1);

drop trigger if exists audit_installations on public.installations;
create trigger audit_installations after insert or update or delete on public.installations for each row execute function public.log_change();
drop trigger if exists audit_tickets on public.service_tickets;
create trigger audit_tickets after insert or update on public.service_tickets for each row execute function public.log_change();
drop trigger if exists audit_amc on public.amc_contracts;
create trigger audit_amc after insert or update on public.amc_contracts for each row execute function public.log_change();

create or replace function public.svc_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'service' $$;

-- which AMC (if any) covers an installation today
create or replace function public.amc_covering(iid uuid, on_date date default current_date) returns uuid
language sql stable security definer set search_path = public as $$
  select a.id from public.amc_contracts a join public.amc_equipment e on e.amc_id = a.id
  where e.installation_id = iid and a.status = 'active' and on_date between a.start_date and a.end_date
  order by a.end_date desc limit 1
$$;

-- ---------- installed equipment ----------
create or replace function public.save_installation(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare iid uuid := nullif(p->>'id','')::uuid; q public.quotations;
begin
  if public.access_level('service') < 2 then raise exception 'You do not have permission to register equipment (Service user level needed).'; end if;
  if coalesce(trim(p->>'description'),'') = '' and nullif(p->>'item_id','') is null then raise exception 'Describe the equipment.'; end if;
  if nullif(p->>'quotation_id','') is not null then select * into q from public.quotations where id = (p->>'quotation_id')::uuid; end if;
  if coalesce(nullif(p->>'company_id','')::uuid, q.company_id) is null then raise exception 'Choose the client.'; end if;
  begin
    if iid is null then
      insert into public.installations (asset_no, company_id, contact_id, quotation_id, item_id, description, serial_no, location, install_date, warranty_months, notes)
      values ('INS-' || lpad(nextval('public.ins_seq')::text, 5, '0'), coalesce(nullif(p->>'company_id','')::uuid, q.company_id), coalesce(nullif(p->>'contact_id','')::uuid, q.contact_id),
              q.id, nullif(p->>'item_id','')::uuid,
              coalesce(nullif(trim(p->>'description'),''), (select name from public.items where id = nullif(p->>'item_id','')::uuid)),
              nullif(trim(p->>'serial_no'),''), p->>'location', coalesce(nullif(p->>'install_date','')::date, current_date),
              coalesce(nullif(p->>'warranty_months','')::int, public.svc_setting('default_warranty_months')::int, 12), p->>'notes')
      returning id into iid;
    else
      if public.access_level('service') < 3 then raise exception 'Only a Service Manager can edit registered equipment.'; end if;
      update public.installations set company_id = coalesce(nullif(p->>'company_id','')::uuid, company_id), item_id = nullif(p->>'item_id','')::uuid,
        description = coalesce(nullif(trim(p->>'description'),''), description), serial_no = nullif(trim(p->>'serial_no'),''), location = p->>'location',
        install_date = coalesce(nullif(p->>'install_date','')::date, install_date), warranty_months = coalesce(nullif(p->>'warranty_months','')::int, warranty_months),
        status = coalesce(nullif(p->>'status',''), status), notes = p->>'notes'
      where id = iid;
    end if;
  exception when unique_violation then
    raise exception 'Serial number % is already registered.', p->>'serial_no';
  end;
  return iid;
end $$;
grant execute on function public.save_installation(jsonb) to authenticated;

-- ---------- AMC: create (with equipment) → preventive visits scheduled automatically ----------
create or replace function public.save_amc(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare aid uuid; a public.amc_contracts; n int; i int; span int; ins uuid; d date;
begin
  if public.access_level('service') < 3 then raise exception 'Only a Service Manager can create AMC contracts.'; end if;
  if nullif(p->>'company_id','') is null then raise exception 'Choose the client.'; end if;
  if nullif(p->>'start_date','') is null or nullif(p->>'end_date','') is null then raise exception 'Enter start and end dates.'; end if;
  if (p->>'end_date')::date <= (p->>'start_date')::date then raise exception 'End date must be after the start date.'; end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(p->'equipment','[]')) x
             join public.installations ii on ii.id = x::uuid where ii.company_id <> (p->>'company_id')::uuid) then
    raise exception 'All equipment in the AMC must belong to the same client.'; end if;
  insert into public.amc_contracts (contract_no, company_id, start_date, end_date, visits_per_year, amount, billing, scope, renewed_from)
  values ('AMC-' || to_char((p->>'start_date')::date, 'YYYY') || '-' || lpad(nextval('public.amc_seq')::text, 4, '0'), (p->>'company_id')::uuid,
          (p->>'start_date')::date, (p->>'end_date')::date, coalesce(nullif(p->>'visits_per_year','')::int, 4), coalesce(nullif(p->>'amount','')::numeric, 0),
          coalesce(nullif(p->>'billing',''), 'yearly'), p->>'scope', nullif(p->>'renewed_from','')::uuid)
  returning * into a;
  for ins in select x::uuid from jsonb_array_elements_text(coalesce(p->'equipment','[]')) x loop
    insert into public.amc_equipment (amc_id, installation_id) values (a.id, ins) on conflict do nothing;
  end loop;
  -- preventive visits spread evenly across the contract
  span := a.end_date - a.start_date;
  n := round(a.visits_per_year * span / 365.0);
  for i in 1..greatest(n, 0) loop
    d := a.start_date + (span * i / (n + 1));
    insert into public.service_visits (visit_no, amc_id, company_id, kind, planned_date)
    values ('VIS-' || lpad(nextval('public.vis_seq')::text, 5, '0'), a.id, a.company_id, 'preventive', d);
  end loop;
  if a.renewed_from is not null then update public.amc_contracts set status = status where id = a.renewed_from; end if;
  return a.id;
end $$;
grant execute on function public.save_amc(jsonb) to authenticated;

create or replace function public.cancel_amc(aid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('service') < 3 then raise exception 'Only a Service Manager can cancel an AMC.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  update public.amc_contracts set status = 'cancelled', scope = coalesce(scope || E'\n', '') || 'Cancelled: ' || reason where id = aid and status = 'active';
  update public.service_visits set status = 'cancelled' where amc_id = aid and status = 'planned' and planned_date >= current_date;
end $$;
grant execute on function public.cancel_amc(uuid, text) to authenticated;

-- ---------- tickets ----------
create or replace function public.create_ticket(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; ins public.installations; cov text; amc uuid; pr text := coalesce(nullif(p->>'priority',''), 'normal'); hrs int; no text; comp uuid;
begin
  if not public.is_approved() then raise exception 'Your account is not approved yet.'; end if;
  if coalesce(trim(p->>'complaint'),'') = '' then raise exception 'Describe the complaint.'; end if;
  if nullif(p->>'installation_id','') is not null then select * into ins from public.installations where id = (p->>'installation_id')::uuid; end if;
  comp := coalesce(ins.company_id, nullif(p->>'company_id','')::uuid);
  if comp is null then raise exception 'Choose the client or the equipment.'; end if;
  amc := case when ins.id is not null then public.amc_covering(ins.id) end;
  cov := case when ins.id is not null and ins.warranty_end >= current_date then 'warranty' when amc is not null then 'amc' else 'chargeable' end;
  hrs := coalesce(public.svc_setting('sla_hours_' || pr)::int, 48);
  no := 'SRV-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.srv_seq')::text, 4, '0');
  insert into public.service_tickets (ticket_no, company_id, installation_id, amc_id, caller_name, caller_phone, channel, complaint, priority, coverage, sla_due)
  values (no, comp, ins.id, amc, p->>'caller_name', p->>'caller_phone', coalesce(nullif(p->>'channel',''), 'phone'), trim(p->>'complaint'), pr, cov, now() + make_interval(hours => hrs))
  returning id into tid;
  insert into public.ticket_log (ticket_id, action, note) values (tid, 'created', cov || ' · ' || pr || ' priority');
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr2.id, 'service_ticket', 'New complaint ' || no || case when pr in ('urgent','high') then ' (' || pr || ')' else '' end,
         (select name from public.companies where id = comp) || ' · ' || left(trim(p->>'complaint'), 120), '/service/' || tid, tid
  from public.profiles pr2 where pr2.active and pr2.status = 'approved' and pr2.id is distinct from auth.uid()
    and (pr2.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr2.id and ua.module = 'service' and ua.level in ('manager','admin')));
  return tid;
end $$;
grant execute on function public.create_ticket(jsonb) to authenticated;

-- actions: assign | start | hold | resolve | close | reopen | cancel | note | feedback
create or replace function public.ticket_action(tid uuid, action text, p jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare t public.service_tickets; mgr boolean := public.access_level('service') >= 3; mine boolean; tech uuid; note text := nullif(trim(p->>'note'),'');
begin
  select * into t from public.service_tickets where id = tid for update;
  if t.id is null then raise exception 'Ticket not found.'; end if;
  mine := t.assigned_to = auth.uid();
  if action = 'assign' then
    if not mgr then raise exception 'Only a Service Manager can assign tickets.'; end if;
    tech := nullif(p->>'technician','')::uuid;
    if tech is null then raise exception 'Choose the technician.'; end if;
    if t.status in ('resolved','closed','cancelled') then raise exception 'This ticket is already %.', t.status; end if;
    update public.service_tickets set assigned_to = tech, assigned_at = now(), status = case when status = 'open' then 'assigned' else status end where id = tid;
    insert into public.service_visits (visit_no, ticket_id, company_id, kind, planned_date, technician)
    values ('VIS-' || lpad(nextval('public.vis_seq')::text, 5, '0'), tid, t.company_id, 'breakdown', coalesce(nullif(p->>'visit_date','')::date, current_date), tech);
    insert into public.notifications (user_id, type, title, body, link, ref_id)
    values (tech, 'ticket_assigned', 'Job assigned: ' || t.ticket_no, left(t.complaint, 140), '/service/' || tid, tid);
    note := coalesce(note, 'Assigned to ' || (select full_name from public.profiles where id = tech));
  elsif action in ('start','hold','resolve') then
    if not (mine or mgr) then raise exception 'Only the assigned technician or a Service Manager can update this job.'; end if;
    if t.status in ('resolved','closed','cancelled') then raise exception 'This ticket is already %.', t.status; end if;
    if t.assigned_to is null then raise exception 'Assign a technician first.'; end if;
    if action = 'start' then
      update public.service_tickets set status = 'in_progress', started_at = coalesce(started_at, now()), hold_reason = null where id = tid;
    elsif action = 'hold' then
      if note is null then raise exception 'Why is the job on hold? (e.g. waiting for parts)'; end if;
      update public.service_tickets set status = 'on_hold', hold_reason = note where id = tid;
    else
      if coalesce(trim(p->>'resolution'),'') = '' then raise exception 'Write what was done to fix it.'; end if;
      if exists (select 1 from public.ticket_parts where ticket_id = tid and status = 'requested') then raise exception 'Some parts are still waiting to be issued by the store.'; end if;
      update public.service_tickets set status = 'resolved', resolved_at = now(), resolution = trim(p->>'resolution'), root_cause = nullif(p->>'root_cause',''),
             charge_amount = case when coverage = 'chargeable' then coalesce(nullif(p->>'charge_amount','')::numeric, public.svc_setting('visit_charge')::numeric, 0) else 0 end
      where id = tid;
      update public.service_visits set status = 'done', done_at = now(), done_by = auth.uid(), report = trim(p->>'resolution')
      where ticket_id = tid and status = 'planned';
      note := coalesce(note, trim(p->>'resolution'));
    end if;
  elsif action = 'close' then
    if not mgr then raise exception 'Only a Service Manager can close tickets.'; end if;
    if t.status <> 'resolved' then raise exception 'Only a resolved ticket can be closed.'; end if;
    update public.service_tickets set status = 'closed', closed_at = now(), feedback_rating = coalesce(nullif(p->>'rating','')::int, feedback_rating) where id = tid;
  elsif action = 'reopen' then
    if not mgr then raise exception 'Only a Service Manager can reopen tickets.'; end if;
    if t.status not in ('resolved','closed') then raise exception 'Only a resolved or closed ticket can be reopened.'; end if;
    if note is null then raise exception 'Why is it being reopened?'; end if;
    update public.service_tickets set status = case when assigned_to is null then 'open' else 'assigned' end, resolved_at = null, closed_at = null where id = tid;
  elsif action = 'cancel' then
    if not (mgr or t.created_by = auth.uid()) then raise exception 'Only a Service Manager can cancel tickets.'; end if;
    if t.status in ('closed','cancelled') then raise exception 'This ticket is already %.', t.status; end if;
    if note is null then raise exception 'Give a reason.'; end if;
    update public.service_tickets set status = 'cancelled' where id = tid;
    update public.service_visits set status = 'cancelled' where ticket_id = tid and status = 'planned';
    update public.ticket_parts set status = 'cancelled' where ticket_id = tid and status = 'requested';
  elsif action = 'note' then
    if not (public.access_level('service') >= 1 or t.created_by = auth.uid()) then raise exception 'No access.'; end if;
    if note is null then raise exception 'Write the note.'; end if;
  else
    raise exception 'Unknown action %', action;
  end if;
  insert into public.ticket_log (ticket_id, action, note) values (tid, action, note);
end $$;
grant execute on function public.ticket_action(uuid, text, jsonb) to authenticated;

-- ---------- spare parts: technician requests → store issues (stock out) ----------
create or replace function public.request_parts(tid uuid, lines jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare t public.service_tickets; l jsonb; n int := 0;
begin
  select * into t from public.service_tickets where id = tid;
  if t.id is null then raise exception 'Ticket not found.'; end if;
  if not (t.assigned_to = auth.uid() or public.access_level('service') >= 3) then raise exception 'Only the assigned technician or a Service Manager can request parts.'; end if;
  if t.status in ('resolved','closed','cancelled') then raise exception 'This ticket is already %.', t.status; end if;
  for l in select * from jsonb_array_elements(lines) loop
    if nullif(l->>'item_id','') is null or coalesce((l->>'qty')::numeric, 0) <= 0 then continue; end if;
    insert into public.ticket_parts (ticket_id, item_id, qty) values (tid, (l->>'item_id')::uuid, (l->>'qty')::numeric);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Add at least one part with quantity.'; end if;
  insert into public.ticket_log (ticket_id, action, note) values (tid, 'parts_requested', n || ' part line(s)');
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, 'parts_request', 'Parts needed for ' || t.ticket_no, n || ' item(s) to issue', '/service/' || tid, tid
  from public.profiles pr where pr.active and pr.status = 'approved'
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'store' and ua.level in ('user','manager','admin')));
  return n;
end $$;
grant execute on function public.request_parts(uuid, jsonb) to authenticated;

-- store person issues the requested parts: posts a normal Stock Out (no negative stock, store scope)
create or replace function public.issue_parts(tid uuid, store int) returns uuid
language plpgsql security definer set search_path = public as $$
declare t public.service_tickets; mid uuid;
begin
  select * into t from public.service_tickets where id = tid;
  if not exists (select 1 from public.ticket_parts where ticket_id = tid and status = 'requested') then raise exception 'No parts waiting to be issued.'; end if;
  mid := public.post_stock_move(jsonb_build_object('type','out','store_id',store,'party',(select name from public.companies where id = t.company_id),
           'reference', t.ticket_no, 'project', 'Service', 'notes', 'Spare parts for ' || t.ticket_no,
           'lines', (select jsonb_agg(jsonb_build_object('item_id', item_id, 'qty', qty)) from public.ticket_parts where ticket_id = tid and status = 'requested')));
  update public.ticket_parts set status = 'issued', move_id = mid, issued_by = auth.uid(), issued_at = now() where ticket_id = tid and status = 'requested';
  insert into public.ticket_log (ticket_id, action, note) values (tid, 'parts_issued', (select move_no from public.stock_moves where id = mid));
  if t.assigned_to is not null then
    insert into public.notifications (user_id, type, title, link, ref_id) values (t.assigned_to, 'parts_issued', 'Parts issued for ' || t.ticket_no, '/service/' || tid, tid);
  end if;
  return mid;
end $$;
grant execute on function public.issue_parts(uuid, int) to authenticated;

-- ---------- AMC preventive visit done / missed ----------
create or replace function public.visit_action(vid uuid, action text, report text default null, tech uuid default null, d date default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.service_visits;
begin
  select * into v from public.service_visits where id = vid for update;
  if v.id is null then raise exception 'Visit not found.'; end if;
  if action = 'plan' then
    if public.access_level('service') < 3 then raise exception 'Only a Service Manager can plan visits.'; end if;
    update public.service_visits set technician = coalesce(tech, technician), planned_date = coalesce(d, planned_date) where id = vid and status = 'planned';
    if tech is not null then
      insert into public.notifications (user_id, type, title, body, link) values (tech, 'visit_planned', 'Preventive visit ' || v.visit_no, 'Planned for ' || to_char(coalesce(d, v.planned_date), 'DD Mon'), '/amc');
    end if;
  elsif action in ('done','missed') then
    if not (v.technician = auth.uid() or public.access_level('service') >= 3) then raise exception 'Only the technician or a Service Manager can update this visit.'; end if;
    if v.status <> 'planned' then raise exception 'This visit is already %.', v.status; end if;
    if action = 'done' and coalesce(trim(report),'') = '' then raise exception 'Write the visit report (what was checked / serviced).'; end if;
    if action = 'done' and v.planned_date > current_date + 7 then raise exception 'This visit is planned for %. It cannot be marked done this early.', to_char(v.planned_date, 'DD Mon YYYY'); end if;
    update public.service_visits set status = action, report = coalesce(report, v.report), done_at = now(), done_by = auth.uid() where id = vid;
  else raise exception 'Unknown action %', action;
  end if;
end $$;
grant execute on function public.visit_action(uuid, text, text, uuid, date) to authenticated;

-- ---------- receipts: also against a chargeable service ticket ----------
create or replace function public.record_receipt(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; no text; q public.quotations; t public.service_tickets; amt numeric := (p->>'amount')::numeric; d date := coalesce(nullif(p->>'receipt_date','')::date, current_date);
  comp uuid := nullif(p->>'company_id','')::uuid; pty text := nullif(trim(p->>'received_from'),''); tag text;
begin
  if public.access_level('accounts') < 2 then raise exception 'You do not have permission to record receipts (Accounts user level needed).'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  if nullif(p->>'quotation_id','') is not null then
    select * into q from public.quotations where id = (p->>'quotation_id')::uuid;
    if q.id is null then raise exception 'Quotation not found.'; end if;
    if q.status <> 'accepted' then raise exception 'Payments can be linked only to an accepted quotation.'; end if;
    comp := coalesce(comp, q.company_id); tag := q.quote_no;
  end if;
  if nullif(p->>'ticket_id','') is not null then
    select * into t from public.service_tickets where id = (p->>'ticket_id')::uuid;
    if t.id is null then raise exception 'Service ticket not found.'; end if;
    if t.coverage <> 'chargeable' then raise exception 'This ticket is covered (%), no payment is due.', t.coverage; end if;
    if t.status not in ('resolved','closed') then raise exception 'Service charges can be received after the job is resolved.'; end if;
    if amt > t.charge_amount - coalesce((select sum(amount) from public.customer_receipts where ticket_id = t.id and status = 'posted'), 0) then
      raise exception 'Amount is more than the balance due on % (Rs %).', t.ticket_no,
        to_char(t.charge_amount - coalesce((select sum(amount) from public.customer_receipts where ticket_id = t.id and status = 'posted'), 0), 'FM999,999,990'); end if;
    comp := coalesce(comp, t.company_id); tag := t.ticket_no;
  end if;
  if pty is null then select name into pty from public.companies where id = comp; end if;
  if pty is null and q.contact_id is not null then select full_name into pty from public.contacts where id = q.contact_id; end if;
  if pty is null then pty := t.caller_name; end if;
  if pty is null then raise exception 'Enter who the payment is received from.'; end if;
  if coalesce(p->>'mode','cash') in ('cheque','bank_transfer','online') and (select kind from public.cash_accounts where id = (p->>'account_id')::int) = 'cash' then
    raise exception 'Cheque / bank / online payments must go to a bank account.'; end if;
  no := 'RCV-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.rcv_seq')::text, 4, '0');
  insert into public.customer_receipts (receipt_no, receipt_date, account_id, company_id, quotation_id, ticket_id, received_from, amount, mode, instrument_no, purpose, notes)
  values (no, d, (p->>'account_id')::int, comp, q.id, t.id, pty, amt, coalesce(p->>'mode','cash'), p->>'instrument_no', p->>'purpose', p->>'notes')
  returning id into rid;
  perform public.cash_post((p->>'account_id')::int, d, amt, 'receipt', rid, no, pty,
          coalesce(p->>'purpose', case when t.id is not null then 'Service charges' else 'Customer payment' end) || coalesce(' · ' || tag, ''));
  if t.id is not null then insert into public.ticket_log (ticket_id, action, note) values (t.id, 'payment', no || ' · Rs ' || to_char(amt, 'FM999,999,990')); end if;
  return rid;
end $$;
grant execute on function public.record_receipt(jsonb) to authenticated;

-- ---------- service dues: chargeable resolved tickets vs payments ----------
create or replace function public.service_dues() returns table (ticket_id uuid, ticket_no text, company text, charge numeric, received numeric, balance numeric, resolved_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, t.ticket_no, c.name, t.charge_amount,
         coalesce(sum(r.amount) filter (where r.status = 'posted'), 0),
         t.charge_amount - coalesce(sum(r.amount) filter (where r.status = 'posted'), 0), t.resolved_at
  from public.service_tickets t left join public.companies c on c.id = t.company_id
  left join public.customer_receipts r on r.ticket_id = t.id
  where t.coverage = 'chargeable' and t.charge_amount > 0 and t.status in ('resolved','closed')
    and (public.access_level('accounts') >= 1 or public.access_level('service') >= 3)
  group by t.id, c.name order by t.resolved_at desc
$$;
grant execute on function public.service_dues() to authenticated;

-- ---------- read access needed by service users ----------
-- anyone approved may see client names (needed to log a complaint); leads stay protected by their own policies
drop policy if exists companies_read_approved on public.companies;
create policy companies_read_approved on public.companies for select to authenticated using (public.is_approved());
-- technicians need the item list to request spare parts
drop policy if exists items_read_service on public.items;
create policy items_read_service on public.items for select to authenticated using (public.access_level('service') >= 1);
