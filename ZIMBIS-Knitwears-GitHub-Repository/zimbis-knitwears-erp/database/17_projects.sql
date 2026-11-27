-- =====================================================================
--  ASG ERP · 17 — Projects: register → BOM (planned material) → material issued from store →
--  labour + expenses → milestones (progress %, billing) → site diary → bank guarantees →
--  handover (warranty starts) → real profit.
--  Costs are picked up from the documents that already exist:
--    * material  = store issues (Stock Out) with the project code, at average cost (returns reduce it)
--    * expenses  = paid expense claims with the project code + supplier bills linked to the project
--    * labour    = labour costing entries here (hours × rate; salaries themselves are paid by payroll)
--  Billing: a milestone becomes a sales invoice (needs 15_sales.sql).
--  Module 'projects': view 1, user 2 (project manager: only own projects), manager 3, admin 4.
--  Re-run safe.
-- =====================================================================

create table if not exists public.projects (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique,            -- e.g. AIIAP BHS (also typed on store issues / expense claims)
  name               text not null,
  company_id         uuid references public.companies(id),
  so_id              uuid references public.sales_orders(id),
  quotation_id       uuid references public.quotations(id),
  value              numeric(16,2) not null default 0, -- contract value excluding tax
  start_date         date,
  end_date           date,
  pm_id              uuid references public.profiles(id),
  site_address       text,
  store_id           int references public.stores(id),
  retention_percent  numeric(5,2) not null default 0,
  warranty_months    int not null default 12,
  handover_date      date,
  budget_material    numeric(16,2) not null default 0,
  budget_labour      numeric(16,2) not null default 0,
  budget_expense     numeric(16,2) not null default 0,
  status             text not null default 'planning' check (status in ('planning','active','on_hold','completed','closed','cancelled')),
  notes              text,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now()
);
create table if not exists public.project_bom (
  id           bigserial primary key,
  project_id   uuid not null references public.projects(id) on delete cascade,
  sort         int not null default 0,
  item_id      uuid references public.items(id),
  description  text not null,
  unit         text not null default 'pcs',
  qty          numeric(14,3) not null check (qty > 0),
  rate         numeric(14,2) not null default 0
);
create table if not exists public.project_milestones (
  id           bigserial primary key,
  project_id   uuid not null references public.projects(id) on delete cascade,
  sort         int not null default 0,
  name         text not null,
  weight       numeric(5,2) not null default 0 check (weight >= 0 and weight <= 100),  -- share of the work, for progress %
  amount       numeric(16,2) not null default 0,     -- billing amount (excluding tax)
  due_date     date,
  done_at      timestamptz,
  done_by      uuid references public.profiles(id),
  invoice_id   uuid references public.sales_invoices(id)
);
create table if not exists public.project_costs (
  id           bigserial primary key,
  project_id   uuid not null references public.projects(id),
  cost_date    date not null default current_date,
  kind         text not null check (kind in ('labour','subcontract','transport','other')),
  description  text not null,
  employee_id  uuid references public.employees(id),
  hours        numeric(10,2),
  rate         numeric(14,2),
  amount       numeric(16,2) not null check (amount > 0),
  status       text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create table if not exists public.project_diary (
  id           bigserial primary key,
  project_id   uuid not null references public.projects(id) on delete cascade,
  entry_date   date not null default current_date,
  weather      text,
  manpower     int,
  work_done    text not null,
  issues       text,
  photo_path   text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create table if not exists public.guarantees (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid references public.projects(id),
  tender_ref    text,                                   -- for bid security before a project exists
  kind          text not null check (kind in ('bid_security','performance','advance_payment','retention','other')),
  party         text,                                   -- in favour of (client)
  bank          text,
  instrument_no text,
  amount        numeric(16,2) not null check (amount > 0),
  issue_date    date,
  expiry_date   date,
  status        text not null default 'active' check (status in ('active','returned','encashed','cancelled')),
  notes         text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
alter table public.sales_invoices add column if not exists project_id uuid references public.projects(id);
alter table public.supplier_bills add column if not exists project_id uuid references public.projects(id);

alter table public.projects           enable row level security;
alter table public.project_bom        enable row level security;
alter table public.project_milestones enable row level security;
alter table public.project_costs      enable row level security;
alter table public.project_diary      enable row level security;
alter table public.guarantees         enable row level security;

create or replace function public.can_see_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('projects') >= 3 or public.access_level('accounts') >= 1 or public.access_level('reports') >= 1
      or exists (select 1 from public.projects where id = pid and pm_id = auth.uid() and public.access_level('projects') >= 1)
      or (public.access_level('projects') >= 1 and exists (select 1 from public.projects where id = pid and pm_id is null))
$$;
create or replace function public.can_edit_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('projects') >= 3 or exists (select 1 from public.projects where id = pid and pm_id = auth.uid() and public.access_level('projects') >= 2)
$$;
drop policy if exists prj_read on public.projects;
create policy prj_read on public.projects for select to authenticated using (public.can_see_project(id) or public.access_level('store') >= 1 or public.access_level('crm') >= 3);
drop policy if exists prjb_read on public.project_bom;
create policy prjb_read on public.project_bom for select to authenticated using (public.can_see_project(project_id) or public.access_level('store') >= 1);
drop policy if exists prjm_read on public.project_milestones;
create policy prjm_read on public.project_milestones for select to authenticated using (public.can_see_project(project_id));
drop policy if exists prjc_read on public.project_costs;
create policy prjc_read on public.project_costs for select to authenticated using (public.can_see_project(project_id));
drop policy if exists prjd_read on public.project_diary;
create policy prjd_read on public.project_diary for select to authenticated using (public.can_see_project(project_id));
drop policy if exists gua_read on public.guarantees;
create policy gua_read on public.guarantees for select to authenticated using (public.access_level('accounts') >= 1 or public.access_level('projects') >= 3 or public.access_level('crm') >= 3
  or (project_id is not null and public.can_see_project(project_id)));

drop trigger if exists audit_projects on public.projects;
create trigger audit_projects after insert or update on public.projects for each row execute function public.log_change();
drop trigger if exists audit_guarantees on public.guarantees;
create trigger audit_guarantees after insert or update on public.guarantees for each row execute function public.log_change();

-- project diary photos (private)
insert into storage.buckets (id, name, public) values ('project-photos', 'project-photos', false) on conflict (id) do nothing;
drop policy if exists project_photos_read on storage.objects;
create policy project_photos_read on storage.objects for select to authenticated using (bucket_id = 'project-photos' and public.access_level('projects') >= 1);
drop policy if exists project_photos_write on storage.objects;
create policy project_photos_write on storage.objects for insert to authenticated with check (bucket_id = 'project-photos' and public.access_level('projects') >= 2);

-- ---------- project ----------
create or replace function public.save_project(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid := nullif(p->>'id','')::uuid; pr public.projects;
begin
  if pid is null then
    if public.access_level('projects') < 3 then raise exception 'Only a Projects Manager can register a project.'; end if;
  elsif not public.can_edit_project(pid) then raise exception 'You can edit only your own projects.'; end if;
  if coalesce(trim(p->>'code'),'') = '' or coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the project code and name.'; end if;
  if nullif(p->>'end_date','')::date < nullif(p->>'start_date','')::date then raise exception 'End date is before the start date.'; end if;
  if pid is null then
    insert into public.projects (code, name, company_id, so_id, quotation_id, value, start_date, end_date, pm_id, site_address, store_id, retention_percent, warranty_months,
                                 budget_material, budget_labour, budget_expense, notes)
    values (trim(p->>'code'), trim(p->>'name'), nullif(p->>'company_id','')::uuid, nullif(p->>'so_id','')::uuid, nullif(p->>'quotation_id','')::uuid,
            coalesce(nullif(p->>'value','')::numeric, 0), nullif(p->>'start_date','')::date, nullif(p->>'end_date','')::date, nullif(p->>'pm_id','')::uuid,
            nullif(p->>'site_address',''), nullif(p->>'store_id','')::int, coalesce(nullif(p->>'retention_percent','')::numeric, 0), coalesce(nullif(p->>'warranty_months','')::int, 12),
            coalesce(nullif(p->>'budget_material','')::numeric, 0), coalesce(nullif(p->>'budget_labour','')::numeric, 0), coalesce(nullif(p->>'budget_expense','')::numeric, 0), nullif(p->>'notes',''))
    returning id into pid;
  else
    select * into pr from public.projects where id = pid for update;
    if pr.status in ('closed','cancelled') then raise exception 'Project % is % and cannot be edited.', pr.code, pr.status; end if;
    update public.projects set code = trim(p->>'code'), name = trim(p->>'name'), company_id = nullif(p->>'company_id','')::uuid, so_id = nullif(p->>'so_id','')::uuid,
      value = coalesce(nullif(p->>'value','')::numeric, 0), start_date = nullif(p->>'start_date','')::date, end_date = nullif(p->>'end_date','')::date,
      pm_id = case when public.access_level('projects') >= 3 then nullif(p->>'pm_id','')::uuid else pm_id end,
      site_address = nullif(p->>'site_address',''), store_id = nullif(p->>'store_id','')::int, retention_percent = coalesce(nullif(p->>'retention_percent','')::numeric, 0),
      warranty_months = coalesce(nullif(p->>'warranty_months','')::int, 12), budget_material = coalesce(nullif(p->>'budget_material','')::numeric, 0),
      budget_labour = coalesce(nullif(p->>'budget_labour','')::numeric, 0), budget_expense = coalesce(nullif(p->>'budget_expense','')::numeric, 0), notes = nullif(p->>'notes','')
    where id = pid;
  end if;
  if nullif(p->>'pm_id','') is not null then
    insert into public.notifications (user_id, type, title, body, link, ref_id)
    select (p->>'pm_id')::uuid, 'project', 'Project assigned: ' || trim(p->>'code'), trim(p->>'name'), '/projects/' || pid, pid
    where (p->>'pm_id')::uuid is distinct from auth.uid();
  end if;
  return pid;
end $$;
grant execute on function public.save_project(jsonb) to authenticated;

create or replace function public.project_action(pid uuid, action text, p jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare pr public.projects; nxt text;
begin
  select * into pr from public.projects where id = pid for update;
  if pr.id is null then raise exception 'Project not found.'; end if;
  if not public.can_edit_project(pid) then raise exception 'You can update only your own projects.'; end if;
  nxt := case action when 'start' then 'active' when 'hold' then 'on_hold' when 'resume' then 'active' when 'complete' then 'completed' when 'close' then 'closed' when 'cancel' then 'cancelled' end;
  if nxt is null then raise exception 'Unknown action %', action; end if;
  if action = 'start' and pr.status <> 'planning' then raise exception 'Only a planned project can start.'; end if;
  if action in ('hold') and pr.status <> 'active' then raise exception 'Only an active project can be put on hold.'; end if;
  if action = 'resume' and pr.status <> 'on_hold' then raise exception 'Project is not on hold.'; end if;
  if action = 'complete' and pr.status not in ('active','on_hold') then raise exception 'Only an active project can be completed.'; end if;
  if action in ('close','cancel') and public.access_level('projects') < 3 then raise exception 'Only a Projects Manager can close or cancel a project.'; end if;
  if action = 'close' and pr.status <> 'completed' then raise exception 'Complete (hand over) the project first.'; end if;
  if action = 'cancel' and coalesce(trim(p->>'note'),'') = '' then raise exception 'Give a reason.'; end if;
  update public.projects set status = nxt,
    start_date = case when action = 'start' then coalesce(start_date, current_date) else start_date end,
    handover_date = case when action = 'complete' then coalesce(nullif(p->>'handover_date','')::date, current_date) else handover_date end,
    notes = case when nullif(p->>'note','') is not null then coalesce(notes || E'\n', '') || initcap(action) || ': ' || (p->>'note') else notes end
  where id = pid;
  if action = 'complete' then
    perform public.notify_module('projects', 'manager', 'project', 'Project handed over: ' || pr.code, 'Warranty starts ' || to_char(coalesce(nullif(p->>'handover_date','')::date, current_date), 'DD Mon YYYY') || ' for ' || pr.warranty_months || ' months.', '/projects/' || pid, pid);
  end if;
  return nxt;
end $$;
grant execute on function public.project_action(uuid, text, jsonb) to authenticated;

create or replace function public.save_project_bom(pid uuid, lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare l jsonb; k int := 0; it public.items;
begin
  if not public.can_edit_project(pid) then raise exception 'You can edit only your own projects.'; end if;
  delete from public.project_bom where project_id = pid;
  for l in select * from jsonb_array_elements(lines) loop
    if coalesce(nullif(l->>'qty','')::numeric, 0) <= 0 then continue; end if;
    it := null;
    if nullif(l->>'item_id','') is not null then select * into it from public.items where id = (l->>'item_id')::uuid; end if;
    if coalesce(nullif(trim(l->>'description'),''), it.name) is null then raise exception 'Every BOM line needs an item or a description.'; end if;
    k := k + 1;
    insert into public.project_bom (project_id, sort, item_id, description, unit, qty, rate)
    values (pid, k, it.id, coalesce(nullif(trim(l->>'description'),''), it.name), coalesce(nullif(l->>'unit',''), it.unit, 'pcs'), (l->>'qty')::numeric,
            coalesce(nullif(l->>'rate','')::numeric, public.item_avg_cost(it.id), 0));
  end loop;
  update public.projects set budget_material = (select coalesce(sum(qty * rate), 0) from public.project_bom where project_id = pid) where id = pid and k > 0;
end $$;
grant execute on function public.save_project_bom(uuid, jsonb) to authenticated;

create or replace function public.save_milestones(pid uuid, lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare l jsonb; k int := 0; keep bigint[] := '{}'; mid bigint;
begin
  if not public.can_edit_project(pid) then raise exception 'You can edit only your own projects.'; end if;
  if (select coalesce(sum(coalesce(nullif(x->>'weight','')::numeric, 0)), 0) from jsonb_array_elements(lines) x) > 100 then raise exception 'Milestone weights add up to more than 100%%.'; end if;
  for l in select * from jsonb_array_elements(lines) loop
    if coalesce(trim(l->>'name'),'') = '' then continue; end if;
    k := k + 1;
    if nullif(l->>'id','') is not null then
      update public.project_milestones set sort = k, name = trim(l->>'name'), weight = coalesce(nullif(l->>'weight','')::numeric, 0),
        amount = case when invoice_id is null then coalesce(nullif(l->>'amount','')::numeric, 0) else amount end, due_date = nullif(l->>'due_date','')::date
      where id = (l->>'id')::bigint and project_id = pid returning id into mid;
    else
      insert into public.project_milestones (project_id, sort, name, weight, amount, due_date)
      values (pid, k, trim(l->>'name'), coalesce(nullif(l->>'weight','')::numeric, 0), coalesce(nullif(l->>'amount','')::numeric, 0), nullif(l->>'due_date','')::date) returning id into mid;
    end if;
    keep := keep || mid;
  end loop;
  if exists (select 1 from public.project_milestones where project_id = pid and not (id = any(keep)) and (invoice_id is not null or done_at is not null)) then
    raise exception 'A milestone that is done or billed cannot be removed.'; end if;
  delete from public.project_milestones where project_id = pid and not (id = any(keep));
end $$;
grant execute on function public.save_milestones(uuid, jsonb) to authenticated;

create or replace function public.milestone_done(mid bigint, done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m public.project_milestones;
begin
  select * into m from public.project_milestones where id = mid for update;
  if m.id is null then raise exception 'Milestone not found.'; end if;
  if not public.can_edit_project(m.project_id) then raise exception 'You can update only your own projects.'; end if;
  if not done and m.invoice_id is not null then raise exception 'This milestone is already billed.'; end if;
  update public.project_milestones set done_at = case when done then now() end, done_by = case when done then auth.uid() end where id = mid;
  if done and m.amount > 0 then
    perform public.notify_module('accounts', 'user', 'milestone', 'Milestone ready to bill: ' || (select code from public.projects where id = m.project_id), m.name || ' · Rs ' || to_char(m.amount, 'FM999,999,999,990'), '/projects/' || m.project_id, m.project_id);
  end if;
end $$;
grant execute on function public.milestone_done(bigint, boolean) to authenticated;

-- milestone → direct sales invoice
create or replace function public.bill_milestone(mid bigint, inv_date date default current_date) returns uuid
language plpgsql security definer set search_path = public as $$
declare m public.project_milestones; pr public.projects; iid uuid;
begin
  select * into m from public.project_milestones where id = mid for update;
  if m.id is null then raise exception 'Milestone not found.'; end if;
  if m.invoice_id is not null and exists (select 1 from public.sales_invoices where id = m.invoice_id and status <> 'cancelled') then raise exception 'This milestone is already billed.'; end if;
  if m.done_at is null then raise exception 'Mark the milestone as done first.'; end if;
  if m.amount <= 0 then raise exception 'The milestone has no billing amount.'; end if;
  select * into pr from public.projects where id = m.project_id;
  if pr.company_id is null then raise exception 'Set the client of the project first.'; end if;
  iid := public.create_invoice(jsonb_build_object('company_id', pr.company_id, 'inv_date', coalesce(inv_date, current_date), 'notes', 'Project ' || pr.code || ' · milestone billing',
           'lines', jsonb_build_array(jsonb_build_object('description', pr.name || ' — ' || m.name, 'qty', 1, 'rate', m.amount, 'unit', 'milestone'))));
  update public.sales_invoices set project_id = pr.id where id = iid;
  update public.project_milestones set invoice_id = iid where id = mid;
  return iid;
end $$;
grant execute on function public.bill_milestone(bigint, date) to authenticated;

-- ---------- costs, diary, guarantees ----------
create or replace function public.add_project_cost(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare cid bigint; a numeric;
begin
  if not public.can_edit_project((p->>'project_id')::uuid) then raise exception 'You can add costs only on your own projects.'; end if;
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe the cost.'; end if;
  a := coalesce(nullif(p->>'amount','')::numeric, nullif(p->>'hours','')::numeric * nullif(p->>'rate','')::numeric);
  if coalesce(a, 0) <= 0 then raise exception 'Enter the amount (or hours and rate).'; end if;
  insert into public.project_costs (project_id, cost_date, kind, description, employee_id, hours, rate, amount)
  values ((p->>'project_id')::uuid, coalesce(nullif(p->>'cost_date','')::date, current_date), coalesce(nullif(p->>'kind',''), 'labour'), trim(p->>'description'),
          nullif(p->>'employee_id','')::uuid, nullif(p->>'hours','')::numeric, nullif(p->>'rate','')::numeric, round(a, 2))
  returning id into cid;
  return cid;
end $$;
grant execute on function public.add_project_cost(jsonb) to authenticated;

create or replace function public.cancel_project_cost(cid bigint, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.project_costs;
begin
  select * into c from public.project_costs where id = cid for update;
  if c.id is null or c.status = 'cancelled' then raise exception 'Cost not found or already cancelled.'; end if;
  if not public.can_edit_project(c.project_id) then raise exception 'You can update only your own projects.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  update public.project_costs set status = 'cancelled', cancel_reason = reason where id = cid;
end $$;
grant execute on function public.cancel_project_cost(bigint, text) to authenticated;

create or replace function public.add_diary(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare did bigint;
begin
  if not public.can_edit_project((p->>'project_id')::uuid) and public.access_level('projects') < 2 then raise exception 'You cannot write in this site diary.'; end if;
  if coalesce(trim(p->>'work_done'),'') = '' then raise exception 'Write the work done today.'; end if;
  insert into public.project_diary (project_id, entry_date, weather, manpower, work_done, issues, photo_path)
  values ((p->>'project_id')::uuid, coalesce(nullif(p->>'entry_date','')::date, current_date), nullif(p->>'weather',''), nullif(p->>'manpower','')::int, trim(p->>'work_done'), nullif(p->>'issues',''), nullif(p->>'photo_path',''))
  returning id into did;
  return did;
end $$;
grant execute on function public.add_diary(jsonb) to authenticated;

create or replace function public.save_guarantee(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid := nullif(p->>'id','')::uuid;
begin
  if public.access_level('accounts') < 2 and public.access_level('projects') < 3 and public.access_level('crm') < 3 then raise exception 'You do not have permission to record guarantees.'; end if;
  if coalesce(nullif(p->>'amount','')::numeric, 0) <= 0 then raise exception 'Enter the amount.'; end if;
  if gid is null then
    insert into public.guarantees (project_id, tender_ref, kind, party, bank, instrument_no, amount, issue_date, expiry_date, notes)
    values (nullif(p->>'project_id','')::uuid, nullif(p->>'tender_ref',''), coalesce(nullif(p->>'kind',''), 'performance'), nullif(p->>'party',''), nullif(p->>'bank',''),
            nullif(p->>'instrument_no',''), (p->>'amount')::numeric, nullif(p->>'issue_date','')::date, nullif(p->>'expiry_date','')::date, nullif(p->>'notes',''))
    returning id into gid;
  else
    update public.guarantees set kind = coalesce(nullif(p->>'kind',''), kind), party = nullif(p->>'party',''), bank = nullif(p->>'bank',''), instrument_no = nullif(p->>'instrument_no',''),
      amount = (p->>'amount')::numeric, issue_date = nullif(p->>'issue_date','')::date, expiry_date = nullif(p->>'expiry_date','')::date, notes = nullif(p->>'notes',''),
      status = coalesce(nullif(p->>'status',''), status), tender_ref = nullif(p->>'tender_ref',''), project_id = nullif(p->>'project_id','')::uuid
    where id = gid;
  end if;
  return gid;
end $$;
grant execute on function public.save_guarantee(jsonb) to authenticated;

create or replace function public.link_bill_project(bid uuid, pid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('accounts') < 2 and public.access_level('purchase') < 2 then raise exception 'You do not have permission.'; end if;
  update public.supplier_bills set project_id = pid where id = bid;
end $$;
grant execute on function public.link_bill_project(uuid, uuid) to authenticated;

-- ---------- summary: budget vs actual, real profit ----------
create or replace function public.project_match(pr public.projects, txt text) returns boolean
language sql immutable as $$ select lower(trim(coalesce(txt,''))) in (lower(trim(pr.code)), lower(trim(pr.name))) $$;

create or replace function public.project_summary(pid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.projects; mat numeric; ret numeric; exp_claims numeric; bills numeric; lab numeric; oth numeric; inv numeric; rec numeric; prog numeric; wsum numeric;
begin
  select * into pr from public.projects where id = pid;
  if pr.id is null or not public.can_see_project(pid) then return null; end if;
  select coalesce(sum(l.qty * public.item_avg_cost(l.item_id)), 0) into mat from public.stock_moves m join public.stock_move_lines l on l.move_id = m.id
   where m.type = 'out' and m.status = 'posted' and public.project_match(pr, m.project);
  select coalesce(sum(l.qty * coalesce(l.rate, public.item_avg_cost(l.item_id))), 0) into ret from public.stock_moves m join public.stock_move_lines l on l.move_id = m.id
   where m.type = 'in' and m.status = 'posted' and public.project_match(pr, m.project);
  select coalesce(sum(amount), 0) into exp_claims from public.expense_claims where status = 'paid' and public.project_match(pr, project);
  select coalesce(sum(subtotal), 0) into bills from public.supplier_bills where project_id = pid and status in ('approved','partial','paid');
  select coalesce(sum(amount) filter (where kind = 'labour'), 0), coalesce(sum(amount) filter (where kind <> 'labour'), 0) into lab, oth from public.project_costs where project_id = pid and status = 'posted';
  select coalesce(sum(subtotal - discount_amount), 0) into inv from public.sales_invoices where status <> 'cancelled' and inv_no not like 'TMP-%' and (project_id = pid or (pr.so_id is not null and so_id = pr.so_id));
  select coalesce(sum(r.amount), 0) into rec from public.customer_receipts r join public.sales_invoices i on i.id = r.invoice_id
   where r.status = 'posted' and (i.project_id = pid or (pr.so_id is not null and i.so_id = pr.so_id));
  select coalesce(sum(weight) filter (where done_at is not null), 0), coalesce(sum(weight), 0) into prog, wsum from public.project_milestones where project_id = pid;
  return jsonb_build_object(
    'value', pr.value, 'invoiced', inv, 'received', rec, 'retention', round(inv * pr.retention_percent / 100, 2),
    'material', mat - ret, 'material_issued', mat, 'material_returned', ret, 'expenses', exp_claims + bills, 'expense_claims', exp_claims, 'supplier_bills', bills,
    'labour', lab, 'other', oth, 'cost', mat - ret + exp_claims + bills + lab + oth,
    'profit_now', inv - (mat - ret + exp_claims + bills + lab + oth), 'profit_expected', pr.value - (mat - ret + exp_claims + bills + lab + oth),
    'budget', pr.budget_material + pr.budget_labour + pr.budget_expense,
    'progress', case when wsum > 0 then round(100 * prog / wsum, 1) else 0 end,
    'warranty_end', case when pr.handover_date is not null then (pr.handover_date + make_interval(months => pr.warranty_months))::date end);
end $$;
grant execute on function public.project_summary(uuid) to authenticated;

create or replace function public.projects_overview() returns table (project_id uuid, summary jsonb)
language sql stable security definer set search_path = public as $$
  select id, public.project_summary(id) from public.projects where public.can_see_project(id)
$$;
grant execute on function public.projects_overview() to authenticated;

-- material issued / returned for a project (for the project page)
create or replace function public.project_material(pid uuid) returns table (move_id uuid, move_no text, move_date date, type text, item_id uuid, item text, unit text, qty numeric, value numeric)
language sql stable security definer set search_path = public as $$
  select m.id, m.move_no, m.move_date, m.type, l.item_id, i.name, i.unit, l.qty, round(l.qty * coalesce(case when m.type = 'in' then l.rate end, public.item_avg_cost(l.item_id)), 2)
  from public.projects pr join public.stock_moves m on public.project_match(pr, m.project) and m.status = 'posted' and m.type in ('out','in')
  join public.stock_move_lines l on l.move_id = m.id join public.items i on i.id = l.item_id
  where pr.id = pid and public.can_see_project(pid) order by m.move_date, m.move_no
$$;
grant execute on function public.project_material(uuid) to authenticated;
grant execute on function public.can_edit_project(uuid) to authenticated;
