-- =====================================================================
--  ASG ERP · 20 — Activity notifications · messages from Master Admin · employee documents
--  1. Every add / change / cancel in the ERP sends a bell notification to
--       * all Master Admins (except the person who did it), per module — switchable in settings 'notify'
--       * the RELEVANT person: whoever the record is assigned to / owned by / about (lead owner,
--         project manager, claimant, the employee himself, the person who made the record …)
--     Repeated changes on the same record within 10 minutes update one notification (no flood).
--  2. send_message(): a Master Admin sends a message (with an optional link) to one or more users;
--     anyone can reply to the Master Admins.  notifications.sender shows who sent it.
--  3. Employee documents: CNIC, police verification, CV, certificates … per employee, with file,
--     number, expiry and HR verification.  Document types are owner-editable (settings 'hr'.doc_types).
--  Re-run safe.
-- =====================================================================

alter table public.notifications add column if not exists sender uuid references public.profiles(id);

insert into public.app_settings (key, value) values ('notify', jsonb_build_object(
  'masters', true, 'people', true, 'team', true,
  'modules', jsonb_build_object('crm', true, 'store', true, 'purchase', true, 'import', true, 'sales', true, 'accounts', true, 'hr', true,
                                'payroll', true, 'projects', true, 'service', true, 'cms', true, 'assets', true, 'documents', true, 'admin', true)))
on conflict (key) do nothing;

-- ---------- what a table means: module, label, number field, link, relevant people ----------
create or replace function public.activity_meta(t text) returns jsonb
language sql immutable as $$
  select case t
    when 'leads' then '{"m":"crm","l":"Lead","no":"lead_no","link":"/leads/","who":["assigned_to","created_by"]}'
    when 'companies' then '{"m":"crm","l":"Client","no":"name","link":"/clients/"}'
    when 'contacts' then '{"m":"crm","l":"Contact","no":"full_name"}'
    when 'quotations' then '{"m":"crm","l":"Quotation","no":"quote_no","link":"/quotations/","who":["created_by","approved_by"]}'
    when 'tenders' then '{"m":"crm","l":"Tender","no":"tender_no","link":"/tenders","who":["owner_id","created_by"]}'
    when 'items' then '{"m":"store","l":"Item","no":"item_code","link":"/items"}'
    when 'stock_moves' then '{"m":"store","l":"Stock movement","no":"move_no","link":"/moves","who":["created_by"]}'
    when 'gate_passes' then '{"m":"store","l":"Gate pass","no":"gp_no","link":"/gatepasses/","who":["created_by"]}'
    when 'suppliers' then '{"m":"purchase","l":"Supplier","no":"name","link":"/suppliers"}'
    when 'purchase_requests' then '{"m":"purchase","l":"Purchase request","no":"pr_no","link":"/purchase","who":["created_by","decided_by"]}'
    when 'purchase_orders' then '{"m":"purchase","l":"Purchase order","no":"po_no","link":"/purchase/","who":["created_by"]}'
    when 'supplier_bills' then '{"m":"purchase","l":"Supplier bill","no":"bill_no","link":"/payables","who":["entered_by","created_by"]}'
    when 'supplier_payments' then '{"m":"accounts","l":"Supplier payment","no":"pay_no","link":"/payables"}'
    when 'import_files' then '{"m":"import","l":"Import file","no":"imp_no","link":"/import/","who":["created_by"]}'
    when 'import_costs' then '{"m":"import","l":"Import cost","no":"head","link":"/import/","linkid":"import_id","who":["created_by"]}'
    when 'sales_orders' then '{"m":"sales","l":"Sales order","no":"so_no","link":"/sales/","who":["created_by"]}'
    when 'delivery_challans' then '{"m":"sales","l":"Delivery challan","no":"dc_no","link":"/dc/","who":["created_by"]}'
    when 'sales_invoices' then '{"m":"sales","l":"Invoice","no":"inv_no","link":"/invoices/","who":["created_by"]}'
    when 'customer_receipts' then '{"m":"accounts","l":"Receipt","no":"receipt_no","link":"/cash","who":["created_by"]}'
    when 'expense_claims' then '{"m":"accounts","l":"Expense claim","no":"claim_no","link":"/expenses","who":["claimant"]}'
    when 'cash_accounts' then '{"m":"accounts","l":"Cash / bank account","no":"name","link":"/cash"}'
    when 'journal' then '{"m":"accounts","l":"Journal voucher","no":"jv_no","link":"/accounts","skip_auto":true}'
    when 'gl_accounts' then '{"m":"accounts","l":"Ledger account","no":"code","link":"/accounts"}'
    when 'employees' then '{"m":"hr","l":"Employee","no":"full_name","link":"/employees","emp":"id"}'
    when 'salary_advances' then '{"m":"hr","l":"Salary advance","no":"adv_no","link":"/advances","emp":"employee_id"}'
    when 'payroll_runs' then '{"m":"payroll","l":"Payroll","no":"month","link":"/payroll","who":["generated_by","approved_by"]}'
    when 'employee_documents' then '{"m":"hr","l":"Employee document","no":"title","link":"/employees","emp":"employee_id","who":["uploaded_by"]}'
    when 'projects' then '{"m":"projects","l":"Project","no":"code","link":"/projects/","who":["pm_id","created_by"]}'
    when 'guarantees' then '{"m":"projects","l":"Bank guarantee","no":"instrument_no","link":"/projects","who":["created_by"]}'
    when 'service_tickets' then '{"m":"service","l":"Service ticket","no":"ticket_no","link":"/service/","who":["assigned_to","created_by"]}'
    when 'installations' then '{"m":"service","l":"Installation","no":"serial_no","link":"/equipment"}'
    when 'amc_contracts' then '{"m":"service","l":"AMC","no":"contract_no","link":"/amc"}'
    when 'cm_clients' then '{"m":"cms","l":"Client","no":"name","link":"/cm-clients/","who":["created_by"]}'
    when 'cm_complaints' then '{"m":"cms","l":"Complaint","no":"complaint_no","link":"/cm-complaints","who":["created_by"],"staff":"staff_id"}'
    when 'cm_payments' then '{"m":"cms","l":"Client payment","no":"receipt_no","link":"/cm-billing","who":["created_by"]}'
    when 'cm_bills' then '{"m":"cms","l":"Client invoice","no":"bill_no","link":"/cm-billing","who":["created_by"]}'
    when 'cm_cash' then '{"m":"cms","l":"Client cash entry","no":"entry_no","link":"/cm-cash","who":["created_by"],"staff":"staff_id"}'
    when 'assets' then '{"m":"assets","l":"Asset","no":"asset_code","link":"/assets","emp":"holder_employee_id"}'
    when 'documents' then '{"m":"documents","l":"Document","no":"title","link":"/documents","who":["uploaded_by"]}'
    when 'user_access' then '{"m":"admin","l":"Access","no":"module","link":"/users","who":["user_id"]}'
  end::jsonb
$$;

-- fields that change by themselves and should not make a notification on their own
create or replace function public.activity_noise(j jsonb) returns jsonb
language sql immutable as $$
  select coalesce(j, '{}') - 'updated_at' - 'score' - 'last_activity_at' - 'first_response_at' - 'subtotal' - 'tax_amount' - 'total'
         - 'discount_amount' - 'delivered_qty' - 'invoiced_qty' - 'read_at'
$$;

create or replace function public.trg_activity_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := public.activity_meta(new.table_name); s jsonb; d jsonb := coalesce(new.new_data, new.old_data); actor text; what text; ttl text; lnk text;
  recips uuid[] := '{}'; k text; u uuid; mods jsonb; ref uuid; ch jsonb; st text; uname text;
begin
  if m is null then return new; end if;
  if new.action = 'UPDATE' and public.activity_noise(new.old_data) = public.activity_noise(new.new_data) then return new; end if;
  if (m->>'skip_auto')::boolean and d->>'kind' = 'auto' then return new; end if;   -- automatic ledger entries
  select value into s from public.app_settings where key = 'notify';
  s := coalesce(s, '{"masters":true,"people":true}');
  mods := coalesce(s->'modules', '{}');
  if coalesce((mods->>(m->>'m'))::boolean, true) = false then return new; end if;

  select coalesce(full_name, email) into actor from public.profiles where id = new.changed_by;
  st := d->>'status';
  what := case new.action
    when 'INSERT' then 'added'
    when 'DELETE' then 'deleted'
    else case when (new.old_data->>'status') is distinct from (new.new_data->>'status') and st is not null then 'set to ' || replace(st, '_', ' ') else 'updated' end end;
  ttl := (m->>'l') || coalesce(' ' || nullif(d->>(m->>'no'), ''), '') || ' ' || what;
  lnk := coalesce(m->>'link', '/') || case when right(coalesce(m->>'link', ''), 1) = '/' then coalesce(d->>coalesce(m->>'linkid', 'id'), '') else '' end;
  begin ref := coalesce(d->>coalesce(m->>'linkid', 'id'), '')::uuid; exception when others then ref := null; end;

  -- masters
  if coalesce((s->>'masters')::boolean, true) then
    select coalesce(array_agg(id), '{}') into recips from public.profiles where is_master and active and status = 'approved';
  end if;
  -- relevant people
  if coalesce((s->>'people')::boolean, true) then
    for k in select jsonb_array_elements_text(coalesce(m->'who', '[]')) loop
      begin u := nullif(d->>k, '')::uuid; exception when others then u := null; end;
      if u is not null then recips := recips || u; end if;
      if new.action = 'UPDATE' then
        begin u := nullif(new.old_data->>k, '')::uuid; exception when others then u := null; end;   -- e.g. lead re-assigned: old owner too
        if u is not null then recips := recips || u; end if;
      end if;
    end loop;
    -- the technician / staff member on the record (Client Management staff linked to a login)
    if m ? 'staff' then
      select profile_id into u from public.cm_staff where id = nullif(d->>(m->>'staff'), '')::int;
      if u is not null then recips := recips || u; end if;
    end if;
    if m ? 'emp' then
      select profile_id into u from public.employees where id = nullif(d->>(m->>'emp'), '')::uuid;
      if u is not null then recips := recips || u; end if;
    end if;
  end if;

  -- the module team: everyone who works in that module hears about NEW records (a client / complaint added by the
  -- Master Admin reaches the Client Management team, a new lead reaches CRM, …)
  if new.action = 'INSERT' and coalesce((s->>'team')::boolean, true) and m->>'m' not in ('admin','documents') then
    recips := recips || array(select ua.user_id from public.user_access ua join public.profiles p on p.id = ua.user_id
                               where ua.module = m->>'m' and ua.level in ('user','manager','admin') and p.active and p.status = 'approved');
    if m->>'m' = 'cms' then   -- accounts managers are Client Management managers too
      recips := recips || array(select ua.user_id from public.user_access ua where ua.module = 'accounts' and ua.level in ('manager','admin'));
    end if;
  end if;
  for u in select distinct x from unnest(recips) x loop
    if u is null or u = new.changed_by then continue; end if;
    if not exists (select 1 from public.profiles where id = u and active and status = 'approved') then continue; end if;
    -- one notification per record per person every 10 minutes
    update public.notifications set title = ttl, body = 'By ' || coalesce(actor, 'system') || ' · ' || to_char(now() at time zone 'Asia/Karachi', 'DD Mon HH24:MI'),
           created_at = now(), read_at = null
     where id = (select id from public.notifications where user_id = u and type = 'activity' and link = lnk and created_at > now() - interval '10 minutes' order by id desc limit 1);
    if not found then
      insert into public.notifications (user_id, type, title, body, link, ref_id, sender)
      values (u, 'activity', ttl, 'By ' || coalesce(actor, 'system') || ' · ' || to_char(now() at time zone 'Asia/Karachi', 'DD Mon HH24:MI'), lnk, ref, new.changed_by);
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists activity_notify on public.audit_log;
create trigger activity_notify after insert on public.audit_log for each row execute function public.trg_activity_notify();

-- audit (and so activity) for tables that had no audit trigger yet
do $$
declare t text;
begin
  foreach t in array array['contacts','purchase_requests','payroll_runs','cm_clients','cm_complaints','cm_payments','cm_bills','cm_cash'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
      execute format('create trigger audit_%1$s after insert or update on public.%1$I for each row execute function public.log_change()', t);
    end if;
  end loop;
end $$;

create or replace function public.save_notify_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Only a Master Admin can change notification settings.'; end if;
  insert into public.app_settings (key, value) values ('notify', v) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
grant execute on function public.save_notify_settings(jsonb) to authenticated;

-- ---------- messages ----------
create or replace function public.send_message(to_users uuid[], ttl text, msg text, lnk text default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int; me text;
begin
  if not public.is_approved() then raise exception 'Your account is not approved yet.'; end if;
  if coalesce(trim(ttl),'') = '' then raise exception 'Write a subject.'; end if;
  if not public.is_master() and exists (select 1 from unnest(to_users) x join public.profiles p on p.id = x where not p.is_master) then
    raise exception 'You can send messages only to the Master Admins.'; end if;
  select coalesce(full_name, email) into me from public.profiles where id = auth.uid();
  insert into public.notifications (user_id, type, title, body, link, sender)
  select p.id, 'message', trim(ttl), 'From ' || me || coalesce(': ' || nullif(trim(msg), ''), ''), nullif(lnk, ''), auth.uid()
  from public.profiles p where p.id = any(to_users) and p.active and p.status = 'approved' and p.id <> auth.uid();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Choose at least one person.'; end if;
  return n;
end $$;
grant execute on function public.send_message(uuid[], text, text, text) to authenticated;

-- everyone can see the names of active users (to choose who gets a message)
create or replace function public.user_names() returns table (id uuid, full_name text, is_master boolean)
language sql stable security definer set search_path = public as $$
  select id, coalesce(full_name, email), is_master from public.profiles where active and status = 'approved' and public.is_approved() order by is_master desc, full_name
$$;
grant execute on function public.user_names() to authenticated;

-- ---------- employee documents ----------
update public.app_settings set value = value || jsonb_build_object('doc_types', jsonb_build_array(
  jsonb_build_object('name', 'CNIC (ID card) copy', 'required', true, 'expiry', true),
  jsonb_build_object('name', 'Police verification / character certificate', 'required', true, 'expiry', true),
  jsonb_build_object('name', 'CV / resume', 'required', true, 'expiry', false),
  jsonb_build_object('name', 'Photo', 'required', true, 'expiry', false),
  jsonb_build_object('name', 'Educational certificates', 'required', false, 'expiry', false),
  jsonb_build_object('name', 'Experience letters', 'required', false, 'expiry', false),
  jsonb_build_object('name', 'Appointment letter (signed)', 'required', true, 'expiry', false),
  jsonb_build_object('name', 'Guarantor / undertaking', 'required', false, 'expiry', false),
  jsonb_build_object('name', 'Medical certificate', 'required', false, 'expiry', true),
  jsonb_build_object('name', 'Driving license', 'required', false, 'expiry', true)))
where key = 'hr' and not (value ? 'doc_types');

create table if not exists public.employee_documents (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references public.employees(id) on delete cascade,
  doc_type     text not null,               -- one of settings hr.doc_types, or 'Other'
  title        text,                         -- free name for 'Other'
  doc_no       text,                         -- CNIC no., certificate no. …
  issue_date   date,
  expiry_date  date,
  file_path    text,
  file_name    text,
  notes        text,
  verified     boolean not null default false,
  verified_by  uuid references public.profiles(id),
  verified_at  timestamptz,
  status       text not null default 'active' check (status in ('active','archived')),
  uploaded_by  uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists empdoc_emp on public.employee_documents (employee_id);
alter table public.employee_documents enable row level security;
create or replace function public.is_my_employee(eid uuid) returns boolean
language sql stable security definer set search_path = public as $$ select exists (select 1 from public.employees where id = eid and profile_id = auth.uid()) $$;
drop policy if exists empdoc_read on public.employee_documents;
create policy empdoc_read on public.employee_documents for select to authenticated using (public.access_level('hr') >= 1 or public.is_my_employee(employee_id));
drop trigger if exists audit_employee_documents on public.employee_documents;
create trigger audit_employee_documents after insert or update on public.employee_documents for each row execute function public.log_change();

insert into storage.buckets (id, name, public) values ('hr-docs', 'hr-docs', false) on conflict (id) do nothing;
drop policy if exists hr_docs_read on storage.objects;
create policy hr_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'hr-docs' and exists (select 1 from public.employee_documents d where d.file_path = storage.objects.name and (public.access_level('hr') >= 1 or public.is_my_employee(d.employee_id))));
drop policy if exists hr_docs_write on storage.objects;
create policy hr_docs_write on storage.objects for insert to authenticated with check (bucket_id = 'hr-docs' and public.is_approved());

create or replace function public.save_employee_document(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare did uuid := nullif(p->>'id','')::uuid; eid uuid := (p->>'employee_id')::uuid; d public.employee_documents;
begin
  if public.access_level('hr') < 2 and not public.is_my_employee(eid) then raise exception 'Only HR (or the employee himself) can add documents.'; end if;
  if coalesce(trim(p->>'doc_type'),'') = '' then raise exception 'Choose the document type.'; end if;
  if p->>'doc_type' = 'Other' and coalesce(trim(p->>'title'),'') = '' then raise exception 'Write the name of the document.'; end if;
  if did is null then
    insert into public.employee_documents (employee_id, doc_type, title, doc_no, issue_date, expiry_date, file_path, file_name, notes)
    values (eid, trim(p->>'doc_type'), nullif(trim(p->>'title'),''), nullif(p->>'doc_no',''), nullif(p->>'issue_date','')::date, nullif(p->>'expiry_date','')::date,
            nullif(p->>'file_path',''), nullif(p->>'file_name',''), nullif(p->>'notes',''))
    returning id into did;
  else
    select * into d from public.employee_documents where id = did for update;
    if d.id is null then raise exception 'Document not found.'; end if;
    if d.verified and public.access_level('hr') < 2 then raise exception 'A verified document can be changed only by HR.'; end if;
    update public.employee_documents set doc_no = nullif(p->>'doc_no',''), title = nullif(trim(p->>'title'),''), issue_date = nullif(p->>'issue_date','')::date,
      expiry_date = nullif(p->>'expiry_date','')::date, file_path = coalesce(nullif(p->>'file_path',''), file_path), file_name = coalesce(nullif(p->>'file_name',''), file_name),
      notes = nullif(p->>'notes',''), status = coalesce(nullif(p->>'status',''), status),
      verified = case when nullif(p->>'file_path','') is not null and nullif(p->>'file_path','') is distinct from d.file_path then false else verified end
    where id = did;
  end if;
  return did;
end $$;
grant execute on function public.save_employee_document(jsonb) to authenticated;

create or replace function public.verify_employee_document(did uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('hr') < 3 then raise exception 'Only an HR Manager can verify documents.'; end if;
  update public.employee_documents set verified = ok, verified_by = case when ok then auth.uid() end, verified_at = case when ok then now() end where id = did;
end $$;
grant execute on function public.verify_employee_document(uuid, boolean) to authenticated;

-- missing required documents and expiry, per employee (HR list + asset hand-over warning)
create or replace function public.employee_doc_status() returns table (employee_id uuid, missing text[], expired text[], expiring text[], verified int, total int)
language sql stable security definer set search_path = public as $$
  with req as (select x->>'name' n from public.app_settings s, jsonb_array_elements(s.value->'doc_types') x where s.key = 'hr' and coalesce((x->>'required')::boolean, false)),
  d as (select * from public.employee_documents where status = 'active')
  select e.id,
    array(select r.n from req r where not exists (select 1 from d where d.employee_id = e.id and d.doc_type = r.n and d.file_path is not null) order by 1),
    array(select coalesce(d.title, d.doc_type) from d where d.employee_id = e.id and d.expiry_date < current_date),
    array(select coalesce(d.title, d.doc_type) from d where d.employee_id = e.id and d.expiry_date between current_date and current_date + 30),
    (select count(*)::int from d where d.employee_id = e.id and d.verified), (select count(*)::int from d where d.employee_id = e.id)
  from public.employees e
  where e.status = 'active' and (public.access_level('hr') >= 1 or public.access_level('assets') >= 1 or e.profile_id = auth.uid())
$$;
grant execute on function public.employee_doc_status() to authenticated;

-- like notify_module but the person who runs the alerts gets them too (alerts are not "actions")
create or replace function public.notify_module_all(mod text, min_level text, ntype text, ttl text, bdy text, lnk text, ref uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, ntype, ttl, bdy, lnk, ref from public.profiles pr
  where pr.active and pr.status = 'approved'
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = mod
         and (case ua.level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end) >=
             (case min_level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end)))
$$;

-- ---------- hooks so later files can add their own alerts ----------
create or replace function public.extra_alerts(horizon int) returns table (kind text, title text, detail text, due date, days int, link text, ref uuid)
language sql stable as $$ select null::text, null::text, null::text, null::date, null::int, null::text, null::uuid where false $$;
create or replace function public.run_extra_alerts() returns int language sql as $$ select 0 $$;

-- ---------- alerts now include employee documents ----------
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
    union all
    select 'employee_doc', 'Employee document expiry: ' || coalesce(d.title, d.doc_type), e.full_name, d.expiry_date, d.expiry_date - current_date, '/employees', e.id
      from public.employee_documents d join public.employees e on e.id = d.employee_id
      where d.status = 'active' and e.status = 'active' and d.expiry_date is not null and d.expiry_date - current_date <= 30 and (public.access_level('hr') >= 1 or e.profile_id = auth.uid())
    union all
    select * from public.extra_alerts(horizon)
  ) x where x.days <= horizon
  order by x.due
$$;
grant execute on function public.upcoming_alerts(int) to authenticated;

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
      perform public.notify_module_all('assets', 'manager', 'asset_expiry', r.what || ' renewal: ' || r.name || coalesce(' (' || r.reg_no || ')', ''), 'Due ' || to_char(r.d, 'DD Mon YYYY'), '/assets', r.id);
      n := n + 1;
    end if;
  end loop;
  -- bank guarantees
  for r in select g.* from public.guarantees g where g.status = 'active' and g.expiry_date is not null and g.expiry_date - current_date <= 15 loop
    insert into public.alert_sent (key) values ('gua:' || r.id) on conflict do nothing;
    if found then
      perform public.notify_module_all('accounts', 'manager', 'guarantee', 'Guarantee expiring: ' || coalesce(r.instrument_no, initcap(replace(r.kind, '_', ' '))), 'Rs ' || to_char(r.amount, 'FM999,999,999,990') || ' · ' || to_char(r.expiry_date, 'DD Mon YYYY') || '. Extend or get it back.', '/projects', r.id);
      n := n + 1;
    end if;
  end loop;
  -- tender deadlines: 7, 3 and 1 day before
  for r in select t.* from public.tenders t where t.status in ('identified','preparing') and (t.deadline::date - current_date) = any(tdays) loop
    insert into public.alert_sent (key) values ('tnd:' || r.id || ':' || (r.deadline::date - current_date)) on conflict do nothing;
    if found then
      perform public.notify_module_all('crm', 'user', 'tender_deadline', 'Tender due in ' || (r.deadline::date - current_date) || ' day(s): ' || r.title, r.organization || ' · ' || to_char(r.deadline, 'DD Mon YYYY HH24:MI'), '/tenders', r.id);
      n := n + 1;
    end if;
  end loop;
  -- employee documents (CNIC, police verification …): HR managers + the employee
  for r in select d.id, d.doc_type, d.title, d.expiry_date, e.full_name, e.profile_id from public.employee_documents d join public.employees e on e.id = d.employee_id
           where d.status = 'active' and e.status = 'active' and d.expiry_date is not null and d.expiry_date - current_date <= 30 loop
    insert into public.alert_sent (key) values ('edoc:' || r.id) on conflict do nothing;
    if found then
      perform public.notify_module_all('hr', 'manager', 'employee_doc', 'Renew ' || coalesce(r.title, r.doc_type) || ': ' || r.full_name, case when r.expiry_date < current_date then 'Expired ' else 'Expires ' end || to_char(r.expiry_date, 'DD Mon YYYY'), '/employees', null);
      if r.profile_id is not null then
        insert into public.notifications (user_id, type, title, body, link) values (r.profile_id, 'employee_doc', 'Your ' || coalesce(r.title, r.doc_type) || ' needs renewal', 'Expires ' || to_char(r.expiry_date, 'DD Mon YYYY') || '. Give the new copy to HR.', '/my-hr');
      end if;
      n := n + 1;
    end if;
  end loop;
  n := n + coalesce(public.run_extra_alerts(), 0);
  -- every alert is also put in the caller's bell when they may see it (notify_module skips the caller)
  return n;
end $$;
grant execute on function public.run_daily_alerts() to authenticated;
