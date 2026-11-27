-- =====================================================================
--  ASG ERP · 18 — Tenders · Assets & vehicles · Documents & compliance · Daily alerts
--  Tenders   : register (PPRA / newspaper / portal), deadline, bid security, documents checklist,
--              submission, result (win / loss, competitor rates).  Module 'crm' (tender team).
--  Assets    : tools, machines, laptops, vehicles — who has it, maintenance log, insurance / token /
--              fitness expiry.  New module 'assets'.
--  Documents : upload with category and expiry; visible only to the module it belongs to (or
--              confidential = Master Admin + uploader).  Private storage bucket 'erp-docs'.
--  Alerts    : run_daily_alerts() sends each expiry / deadline alert once a day (bell), and
--              upcoming_alerts() feeds the CEO dashboard.  Called by the app on open (and by a
--              scheduled job later).
--  Re-run safe.
-- =====================================================================

alter table public.user_access drop constraint if exists user_access_module_check;
alter table public.user_access add constraint user_access_module_check check (module in
  ('crm','store','purchase','import','sales','hr','payroll','service','accounts','projects','reports','cms','assets'));

insert into public.app_settings (key, value) values ('tenders', jsonb_build_object(
  'checklist', jsonb_build_array('Tender documents purchased', 'Pre-bid meeting / site visit', 'Technical proposal', 'Financial proposal (BOQ priced)',
    'Bid security (pay order / CDR / bank guarantee)', 'Company registration, NTN, STRN, PEC', 'Affidavit / undertaking on stamp paper', 'Past experience and client letters',
    'Audited accounts / bank statement', 'Bid sealed, signed and stamped'),
  'alert_days', jsonb_build_array(7, 3, 1)))
on conflict (key) do nothing;

-- ================= TENDERS =================
create sequence if not exists public.tnd_seq;
create table if not exists public.tenders (
  id                   uuid primary key default gen_random_uuid(),
  tender_no            text not null unique,
  title                text not null,
  organization         text not null,
  company_id           uuid references public.companies(id),
  source               text not null default 'ppra' check (source in ('ppra','newspaper','portal','email','direct','other')),
  ref_no               text,
  category             text,
  publish_date         date,
  deadline             timestamptz not null,
  opening_at           timestamptz,
  est_value            numeric(16,2),
  doc_fee              numeric(14,2),
  bid_security_amount  numeric(16,2),
  bid_security_form    text,
  bid_amount           numeric(16,2),
  status               text not null default 'identified' check (status in ('identified','preparing','submitted','won','lost','cancelled','not_bidding')),
  submitted_at         timestamptz,
  result_date          date,
  winner               text,
  winning_amount       numeric(16,2),
  our_rank             int,
  competitors          jsonb not null default '[]',   -- [{name, amount}]
  checklist            jsonb not null default '[]',   -- [{item, done}]
  lead_id              uuid references public.leads(id),
  owner_id             uuid references public.profiles(id) default auth.uid(),
  notes                text,
  created_by           uuid references public.profiles(id) default auth.uid(),
  created_at           timestamptz not null default now()
);
alter table public.tenders enable row level security;
drop policy if exists tnd_read on public.tenders;
create policy tnd_read on public.tenders for select to authenticated using (public.access_level('crm') >= 1 or public.access_level('projects') >= 3 or public.access_level('reports') >= 1);
drop trigger if exists audit_tenders on public.tenders;
create trigger audit_tenders after insert or update on public.tenders for each row execute function public.log_change();

create or replace function public.save_tender(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := nullif(p->>'id','')::uuid; t public.tenders; cl jsonb;
begin
  if public.access_level('crm') < 2 then raise exception 'Only the tender team (CRM user or above) can edit tenders.'; end if;
  if coalesce(trim(p->>'title'),'') = '' or coalesce(trim(p->>'organization'),'') = '' then raise exception 'Enter the tender title and the organization.'; end if;
  if nullif(p->>'deadline','') is null then raise exception 'Enter the submission deadline.'; end if;
  if tid is null then
    select coalesce(jsonb_agg(jsonb_build_object('item', x, 'done', false)), '[]') into cl from jsonb_array_elements_text(coalesce((select value->'checklist' from public.app_settings where key = 'tenders'), '[]')) x;
    insert into public.tenders (tender_no, title, organization, company_id, source, ref_no, category, publish_date, deadline, opening_at, est_value, doc_fee, bid_security_amount, bid_security_form, owner_id, notes, checklist, status)
    values ('TND-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.tnd_seq')::text, 3, '0'), trim(p->>'title'), trim(p->>'organization'), nullif(p->>'company_id','')::uuid,
            coalesce(nullif(p->>'source',''), 'ppra'), nullif(p->>'ref_no',''), nullif(p->>'category',''), nullif(p->>'publish_date','')::date, (p->>'deadline')::timestamptz,
            nullif(p->>'opening_at','')::timestamptz, nullif(p->>'est_value','')::numeric, nullif(p->>'doc_fee','')::numeric, nullif(p->>'bid_security_amount','')::numeric,
            nullif(p->>'bid_security_form',''), coalesce(nullif(p->>'owner_id','')::uuid, auth.uid()), nullif(p->>'notes',''), cl, 'identified')
    returning id into tid;
  else
    select * into t from public.tenders where id = tid for update;
    if t.status in ('won','lost','cancelled','not_bidding') then raise exception 'Tender % is closed (%).', t.tender_no, t.status; end if;
    update public.tenders set title = trim(p->>'title'), organization = trim(p->>'organization'), company_id = nullif(p->>'company_id','')::uuid, source = coalesce(nullif(p->>'source',''), source),
      ref_no = nullif(p->>'ref_no',''), category = nullif(p->>'category',''), publish_date = nullif(p->>'publish_date','')::date, deadline = (p->>'deadline')::timestamptz,
      opening_at = nullif(p->>'opening_at','')::timestamptz, est_value = nullif(p->>'est_value','')::numeric, doc_fee = nullif(p->>'doc_fee','')::numeric,
      bid_security_amount = nullif(p->>'bid_security_amount','')::numeric, bid_security_form = nullif(p->>'bid_security_form',''),
      owner_id = coalesce(nullif(p->>'owner_id','')::uuid, owner_id), notes = nullif(p->>'notes','') where id = tid;
  end if;
  return tid;
end $$;
grant execute on function public.save_tender(jsonb) to authenticated;

create or replace function public.tender_action(tid uuid, action text, p jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare t public.tenders; nxt text;
begin
  if public.access_level('crm') < 2 then raise exception 'Only the tender team can update tenders.'; end if;
  select * into t from public.tenders where id = tid for update;
  if t.id is null then raise exception 'Tender not found.'; end if;
  if action = 'checklist' then
    update public.tenders set checklist = coalesce(p->'checklist', checklist), status = case when status = 'identified' then 'preparing' else status end where id = tid;
    return (select status from public.tenders where id = tid);
  elsif action = 'prepare' then
    if t.status <> 'identified' then raise exception 'Tender is already %.', t.status; end if; nxt := 'preparing';
  elsif action = 'submit' then
    if t.status not in ('identified','preparing') then raise exception 'Tender is already %.', t.status; end if;
    if coalesce(nullif(p->>'bid_amount','')::numeric, 0) <= 0 then raise exception 'Enter our bid amount.'; end if;
    update public.tenders set bid_amount = (p->>'bid_amount')::numeric, submitted_at = coalesce(nullif(p->>'submitted_at','')::timestamptz, now()) where id = tid;
    nxt := 'submitted';
  elsif action in ('won','lost') then
    if t.status <> 'submitted' then raise exception 'Submit the bid first.'; end if;
    update public.tenders set result_date = coalesce(nullif(p->>'result_date','')::date, current_date), winner = case when action = 'won' then 'ASG Systems' else nullif(p->>'winner','') end,
      winning_amount = coalesce(nullif(p->>'winning_amount','')::numeric, case when action = 'won' then bid_amount end), our_rank = nullif(p->>'our_rank','')::int,
      competitors = coalesce(p->'competitors', competitors) where id = tid;
    nxt := action;
  elsif action in ('cancel','not_bidding') then
    if t.status in ('won','lost') then raise exception 'Result is already recorded.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Give a reason.'; end if;
    nxt := case when action = 'cancel' then 'cancelled' else 'not_bidding' end;
  else raise exception 'Unknown action %', action; end if;
  update public.tenders set status = nxt, notes = case when nullif(p->>'note','') is not null then coalesce(notes || E'\n', '') || initcap(replace(action, '_', ' ')) || ': ' || (p->>'note') else notes end where id = tid;
  if nxt = 'won' then
    perform public.notify_module('projects', 'manager', 'tender_won', 'Tender won: ' || t.title, t.organization || ' · Rs ' || to_char(coalesce(t.bid_amount, 0), 'FM999,999,999,990') || '. Register the project.', '/tenders', tid);
  end if;
  return nxt;
end $$;
grant execute on function public.tender_action(uuid, text, jsonb) to authenticated;

-- ================= ASSETS =================
create sequence if not exists public.ast_seq;
create table if not exists public.assets (
  id                uuid primary key default gen_random_uuid(),
  asset_code        text not null unique,
  name              text not null,
  category          text not null default 'tool' check (category in ('tool','machine','laptop','mobile','vehicle','furniture','equipment','other')),
  make_model        text,
  serial_no         text,
  purchase_date     date,
  cost              numeric(16,2),
  supplier          text,
  holder_employee_id uuid references public.employees(id),
  holder_site_id    int references public.work_sites(id),
  location          text,
  status            text not null default 'in_store' check (status in ('in_use','in_store','repair','disposed','lost')),
  condition         text,
  reg_no            text,                 -- vehicle registration
  insurance_expiry  date,
  token_tax_expiry  date,
  fitness_expiry    date,
  warranty_expiry   date,
  notes             text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create table if not exists public.asset_log (
  id           bigserial primary key,
  asset_id     uuid not null references public.assets(id) on delete cascade,
  action       text not null check (action in ('created','assign','return','maintenance','status','dispose','note')),
  employee_id  uuid references public.employees(id),
  note         text,
  cost         numeric(14,2),
  by_user      uuid references public.profiles(id) default auth.uid(),
  at           timestamptz not null default now()
);
alter table public.assets    enable row level security;
alter table public.asset_log enable row level security;
drop policy if exists ast_read on public.assets;
create policy ast_read on public.assets for select to authenticated using (public.access_level('assets') >= 1 or public.access_level('reports') >= 1
  or holder_employee_id in (select id from public.employees where profile_id = auth.uid()));
drop policy if exists astl_read on public.asset_log;
create policy astl_read on public.asset_log for select to authenticated using (public.access_level('assets') >= 1);
drop trigger if exists audit_assets on public.assets;
create trigger audit_assets after insert or update on public.assets for each row execute function public.log_change();

create or replace function public.save_asset(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare aid uuid := nullif(p->>'id','')::uuid;
begin
  if public.access_level('assets') < 2 then raise exception 'Only an assets user can add or edit assets.'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the asset name.'; end if;
  if aid is null then
    insert into public.assets (asset_code, name, category, make_model, serial_no, purchase_date, cost, supplier, location, condition, reg_no, insurance_expiry, token_tax_expiry, fitness_expiry, warranty_expiry, notes)
    values ('AST-' || lpad(nextval('public.ast_seq')::text, 4, '0'), trim(p->>'name'), coalesce(nullif(p->>'category',''), 'tool'), nullif(p->>'make_model',''), nullif(p->>'serial_no',''),
            nullif(p->>'purchase_date','')::date, nullif(p->>'cost','')::numeric, nullif(p->>'supplier',''), nullif(p->>'location',''), nullif(p->>'condition',''), nullif(p->>'reg_no',''),
            nullif(p->>'insurance_expiry','')::date, nullif(p->>'token_tax_expiry','')::date, nullif(p->>'fitness_expiry','')::date, nullif(p->>'warranty_expiry','')::date, nullif(p->>'notes',''))
    returning id into aid;
    insert into public.asset_log (asset_id, action, note) values (aid, 'created', null);
  else
    update public.assets set name = trim(p->>'name'), category = coalesce(nullif(p->>'category',''), category), make_model = nullif(p->>'make_model',''), serial_no = nullif(p->>'serial_no',''),
      purchase_date = nullif(p->>'purchase_date','')::date, cost = nullif(p->>'cost','')::numeric, supplier = nullif(p->>'supplier',''), location = nullif(p->>'location',''),
      condition = nullif(p->>'condition',''), reg_no = nullif(p->>'reg_no',''), insurance_expiry = nullif(p->>'insurance_expiry','')::date, token_tax_expiry = nullif(p->>'token_tax_expiry','')::date,
      fitness_expiry = nullif(p->>'fitness_expiry','')::date, warranty_expiry = nullif(p->>'warranty_expiry','')::date, notes = nullif(p->>'notes','')
    where id = aid and status not in ('disposed');
  end if;
  return aid;
end $$;
grant execute on function public.save_asset(jsonb) to authenticated;

create or replace function public.asset_action(aid uuid, action text, p jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare a public.assets;
begin
  if public.access_level('assets') < 2 then raise exception 'Only an assets user can update assets.'; end if;
  select * into a from public.assets where id = aid for update;
  if a.id is null then raise exception 'Asset not found.'; end if;
  if a.status = 'disposed' and action <> 'note' then raise exception 'This asset is disposed.'; end if;
  if action = 'assign' then
    if nullif(p->>'employee_id','') is null and nullif(p->>'site_id','') is null then raise exception 'Choose the employee or the site.'; end if;
    update public.assets set holder_employee_id = nullif(p->>'employee_id','')::uuid, holder_site_id = nullif(p->>'site_id','')::int,
      location = coalesce(nullif(p->>'location',''), location), status = 'in_use' where id = aid;
    insert into public.asset_log (asset_id, action, employee_id, note) values (aid, 'assign', nullif(p->>'employee_id','')::uuid,
      coalesce((select full_name from public.employees where id = nullif(p->>'employee_id','')::uuid), (select name from public.work_sites where id = nullif(p->>'site_id','')::int)) || coalesce(' · ' || nullif(p->>'note',''), ''));
  elsif action = 'return' then
    insert into public.asset_log (asset_id, action, employee_id, note) values (aid, 'return', a.holder_employee_id, coalesce(nullif(p->>'note',''), 'Returned to store') || coalesce(' · condition ' || nullif(p->>'condition',''), ''));
    update public.assets set holder_employee_id = null, holder_site_id = null, status = 'in_store', location = coalesce(nullif(p->>'location',''), 'Store'), condition = coalesce(nullif(p->>'condition',''), condition) where id = aid;
  elsif action = 'maintenance' then
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Describe the maintenance.'; end if;
    insert into public.asset_log (asset_id, action, note, cost) values (aid, 'maintenance', trim(p->>'note'), nullif(p->>'cost','')::numeric);
    if coalesce((p->>'in_repair')::boolean, false) then update public.assets set status = 'repair' where id = aid; end if;
  elsif action = 'status' then
    if p->>'status' not in ('in_use','in_store','repair','lost') then raise exception 'Choose a status.'; end if;
    update public.assets set status = p->>'status' where id = aid;
    insert into public.asset_log (asset_id, action, note) values (aid, 'status', initcap(replace(p->>'status', '_', ' ')) || coalesce(' · ' || nullif(p->>'note',''), ''));
  elsif action = 'dispose' then
    if public.access_level('assets') < 3 then raise exception 'Only an Assets Manager can dispose of an asset.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Give the reason (sold, scrapped, …).'; end if;
    update public.assets set status = 'disposed', holder_employee_id = null, holder_site_id = null where id = aid;
    insert into public.asset_log (asset_id, action, note, cost) values (aid, 'dispose', trim(p->>'note'), nullif(p->>'value','')::numeric);
  elsif action = 'note' then
    insert into public.asset_log (asset_id, action, note) values (aid, 'note', trim(p->>'note'));
  else raise exception 'Unknown action %', action; end if;
end $$;
grant execute on function public.asset_action(uuid, text, jsonb) to authenticated;

-- ================= DOCUMENTS =================
create table if not exists public.documents (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  category      text not null default 'other' check (category in ('contract','drawing','approval','license','agreement','warranty','insurance','tax','hr','tender','other')),
  module        text not null default 'any',   -- who can see: 'any' (all approved users) or a module key
  party         text,
  ref_no        text,
  issue_date    date,
  expiry_date   date,
  remind_days   int not null default 30,
  confidential  boolean not null default false,  -- only Master Admin and the uploader
  file_path     text,
  file_name     text,
  notes         text,
  status        text not null default 'active' check (status in ('active','archived')),
  uploaded_by   uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
alter table public.documents enable row level security;
create or replace function public.can_see_document(d public.documents) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_master() or d.uploaded_by = auth.uid()
      or (not d.confidential and public.is_approved() and (d.module = 'any' or public.access_level(d.module) >= 1))
$$;
drop policy if exists doc_read on public.documents;
create policy doc_read on public.documents for select to authenticated using (public.can_see_document(documents));
drop trigger if exists audit_documents on public.documents;
create trigger audit_documents after insert or update on public.documents for each row execute function public.log_change();

insert into storage.buckets (id, name, public) values ('erp-docs', 'erp-docs', false) on conflict (id) do nothing;
drop policy if exists erp_docs_read on storage.objects;
create policy erp_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'erp-docs' and exists (select 1 from public.documents d where d.file_path = storage.objects.name and public.can_see_document(d)));
drop policy if exists erp_docs_write on storage.objects;
create policy erp_docs_write on storage.objects for insert to authenticated with check (bucket_id = 'erp-docs' and public.is_approved());

create or replace function public.save_document(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare did uuid := nullif(p->>'id','')::uuid; d public.documents; m text := coalesce(nullif(p->>'module',''), 'any');
begin
  if not public.is_approved() then raise exception 'Your account is not approved yet.'; end if;
  if coalesce(trim(p->>'title'),'') = '' then raise exception 'Enter the document title.'; end if;
  if m <> 'any' and public.access_level(m) < 2 and not public.is_master() then raise exception 'You can file documents only in modules where you are a user or above.'; end if;
  if did is null then
    insert into public.documents (title, category, module, party, ref_no, issue_date, expiry_date, remind_days, confidential, file_path, file_name, notes)
    values (trim(p->>'title'), coalesce(nullif(p->>'category',''), 'other'), m, nullif(p->>'party',''), nullif(p->>'ref_no',''), nullif(p->>'issue_date','')::date,
            nullif(p->>'expiry_date','')::date, coalesce(nullif(p->>'remind_days','')::int, 30), coalesce((p->>'confidential')::boolean, false), nullif(p->>'file_path',''), nullif(p->>'file_name',''), nullif(p->>'notes',''))
    returning id into did;
  else
    select * into d from public.documents where id = did for update;
    if d.id is null then raise exception 'Document not found.'; end if;
    if d.uploaded_by <> auth.uid() and not public.is_master() and public.access_level(d.module) < 3 then raise exception 'Only the uploader or a manager can edit this document.'; end if;
    update public.documents set title = trim(p->>'title'), category = coalesce(nullif(p->>'category',''), category), module = m, party = nullif(p->>'party',''), ref_no = nullif(p->>'ref_no',''),
      issue_date = nullif(p->>'issue_date','')::date, expiry_date = nullif(p->>'expiry_date','')::date, remind_days = coalesce(nullif(p->>'remind_days','')::int, 30),
      confidential = coalesce((p->>'confidential')::boolean, confidential), file_path = coalesce(nullif(p->>'file_path',''), file_path), file_name = coalesce(nullif(p->>'file_name',''), file_name),
      notes = nullif(p->>'notes',''), status = coalesce(nullif(p->>'status',''), status)
    where id = did;
  end if;
  return did;
end $$;
grant execute on function public.save_document(jsonb) to authenticated;

-- ================= ALERTS (all modules) =================
-- everything with a date that needs action, for the dashboard (only what the caller may see)
create or replace function public.upcoming_alerts(horizon int default 30) returns table (kind text, title text, detail text, due date, days int, link text, ref uuid)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'document' as kind, 'Document expiry: ' || d.title as title, coalesce(d.party, initcap(d.category)) as detail, d.expiry_date as due, d.expiry_date - current_date as days, '/documents' as link, d.id as ref
      from public.documents d where d.status = 'active' and d.expiry_date is not null and d.expiry_date - current_date <= greatest(d.remind_days, 0) and public.can_see_document(d)
    union all
    select 'asset', x.what || ': ' || a.name || coalesce(' (' || a.reg_no || ')', ''), a.asset_code, x.d, x.d - current_date, '/assets', a.id
      from public.assets a cross join lateral (values ('Insurance', a.insurance_expiry), ('Token tax', a.token_tax_expiry), ('Fitness', a.fitness_expiry), ('Warranty', a.warranty_expiry)) x(what, d)
      where a.status <> 'disposed' and x.d is not null and x.d - current_date <= 15 and public.access_level('assets') >= 1
    union all
    select 'guarantee', initcap(replace(g.kind, '_', ' ')) || ' expiry' || coalesce(' · ' || g.instrument_no, ''), coalesce(p.code, g.tender_ref, g.party), g.expiry_date, g.expiry_date - current_date, '/projects', g.id
      from public.guarantees g left join public.projects p on p.id = g.project_id
      where g.status = 'active' and g.expiry_date is not null and g.expiry_date - current_date <= 15 and (public.access_level('accounts') >= 1 or public.access_level('projects') >= 3)
    union all
    select 'tender', 'Tender deadline: ' || t.title, t.organization, t.deadline::date, t.deadline::date - current_date, '/tenders', t.id
      from public.tenders t where t.status in ('identified','preparing') and t.deadline::date - current_date <= 7 and public.access_level('crm') >= 1
    union all
    select 'milestone', 'Milestone due: ' || m.name, p.code, m.due_date, m.due_date - current_date, '/projects/' || p.id, p.id
      from public.project_milestones m join public.projects p on p.id = m.project_id
      where m.done_at is null and m.due_date is not null and m.due_date - current_date <= 7 and p.status in ('active','on_hold') and public.can_see_project(p.id)
    union all
    select 'import', a.imp_no || ': ' || a.title, null, a.due, a.days, '/import/' || a.import_id, a.import_id from public.import_alerts() a
    union all
    select 'gate_pass', 'Returnable gate pass overdue: ' || gp.gp_no, gp.party, gp.expected_return, gp.expected_return - current_date, '/gatepasses/' || gp.id, gp.id
      from public.gate_passes gp where gp.returnable and gp.status = 'exited' and gp.expected_return < current_date and public.access_level('store') >= 1
  ) x where x.days <= horizon
  order by x.due
$$;
grant execute on function public.upcoming_alerts(int) to authenticated;

-- send each alert once a day to the right people (bell). Returns how many were sent.
create or replace function public.run_daily_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; tdays int[];
begin
  select array(select (x)::int from jsonb_array_elements_text(coalesce((select value->'alert_days' from public.app_settings where key = 'tenders'), '[7,3,1]')) x) into tdays;
  n := n + coalesce(public.notify_import_alerts(), 0);
  -- documents: uploader + managers of the module + masters
  for r in select d.* from public.documents d where d.status = 'active' and d.expiry_date is not null and d.expiry_date - current_date <= d.remind_days loop
    insert into public.alert_sent (key) values ('doc:' || r.id) on conflict do nothing;
    if found then
      insert into public.notifications (user_id, type, title, body, link, ref_id)
      select pr.id, 'doc_expiry', 'Document expiry: ' || r.title, case when r.expiry_date < current_date then 'Expired ' else 'Expires ' end || to_char(r.expiry_date, 'DD Mon YYYY') || '. Renew it.', '/documents', r.id
      from public.profiles pr where pr.active and pr.status = 'approved' and (pr.is_master or pr.id = r.uploaded_by
        or (not r.confidential and r.module <> 'any' and exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = r.module and ua.level in ('manager','admin'))));
      n := n + 1;
    end if;
  end loop;
  -- assets (vehicle papers): assets managers + masters
  for r in select a.id, a.name, a.reg_no, x.what, x.d from public.assets a cross join lateral (values ('Insurance', a.insurance_expiry), ('Token tax', a.token_tax_expiry), ('Fitness', a.fitness_expiry)) x(what, d)
           where a.status <> 'disposed' and x.d is not null and x.d - current_date <= 15 loop
    insert into public.alert_sent (key) values ('ast:' || r.id || ':' || r.what) on conflict do nothing;
    if found then
      perform public.notify_module('assets', 'manager', 'asset_expiry', r.what || ' renewal: ' || r.name || coalesce(' (' || r.reg_no || ')', ''), 'Due ' || to_char(r.d, 'DD Mon YYYY'), '/assets', r.id);
      n := n + 1;
    end if;
  end loop;
  -- bank guarantees
  for r in select g.* from public.guarantees g where g.status = 'active' and g.expiry_date is not null and g.expiry_date - current_date <= 15 loop
    insert into public.alert_sent (key) values ('gua:' || r.id) on conflict do nothing;
    if found then
      perform public.notify_module('accounts', 'manager', 'guarantee', 'Guarantee expiring: ' || coalesce(r.instrument_no, initcap(replace(r.kind, '_', ' '))), 'Rs ' || to_char(r.amount, 'FM999,999,999,990') || ' · ' || to_char(r.expiry_date, 'DD Mon YYYY') || '. Extend or get it back.', '/projects', r.id);
      n := n + 1;
    end if;
  end loop;
  -- tender deadlines: 7, 3 and 1 day before
  for r in select t.* from public.tenders t where t.status in ('identified','preparing') and (t.deadline::date - current_date) = any(tdays) loop
    insert into public.alert_sent (key) values ('tnd:' || r.id || ':' || (r.deadline::date - current_date)) on conflict do nothing;
    if found then
      perform public.notify_module('crm', 'user', 'tender_deadline', 'Tender due in ' || (r.deadline::date - current_date) || ' day(s): ' || r.title, r.organization || ' · ' || to_char(r.deadline, 'DD Mon YYYY HH24:MI'), '/tenders', r.id);
      n := n + 1;
    end if;
  end loop;
  -- every alert is also put in the caller's bell when they may see it (notify_module skips the caller)
  return n;
end $$;
grant execute on function public.run_daily_alerts() to authenticated;

-- names of active employees and sites (for asset assignment) without opening HR data
create or replace function public.employee_names() returns table (id uuid, emp_code text, full_name text, designation text)
language sql stable security definer set search_path = public as $$
  select e.id, e.emp_code, e.full_name, e.designation from public.employees e
  where e.status = 'active' and (public.access_level('assets') >= 1 or public.access_level('projects') >= 1 or public.access_level('hr') >= 1) order by e.full_name
$$;
grant execute on function public.employee_names() to authenticated;
create or replace function public.site_names() returns table (id int, name text)
language sql stable security definer set search_path = public as $$ select id, name from public.work_sites where active and public.is_approved() order by name $$;
grant execute on function public.site_names() to authenticated;
