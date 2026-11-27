-- =====================================================================
--  ASG ERP · 07 — Quotations (lines from items, totals, approval, revisions)
--  Re-run safe. Writes go only through functions (totals cannot be faked).
--  Flow: draft → (pending_approval → approved) → sent → accepted / rejected
--        any sent/approved/rejected quote can be revised → new revision (old = revised)
-- =====================================================================

-- ---------- settings (one row per key, edited by Master Admin) ----------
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

insert into public.app_settings (key, value) values ('quotation', jsonb_build_object(
  'tax_percent', 18,
  'approval_discount_pct', 10,
  'approval_amount', 5000000,
  'validity_days', 30,
  'company_name', 'ASG Systems',
  'company_tagline', 'Security & Automation Solutions',
  'company_address', 'Lahore, Pakistan',
  'company_phone', '',
  'company_email', 'info@asg.com.pk',
  'company_web', 'asg.com.pk',
  'company_ntn', '',
  'bank_details', '',
  'terms', E'1. Prices are in Pak Rupees and valid until the date shown.\n2. Payment: 50% advance with purchase order, balance on delivery / installation.\n3. Delivery: 2 to 4 weeks from advance payment, subject to stock.\n4. Warranty: 12 months from installation against manufacturing defects.\n5. Civil work, electrical supply and permissions are in client scope unless stated.'
)) on conflict (key) do nothing;

-- ---------- quotation columns ----------
alter table public.quotations add column if not exists subject          text;
alter table public.quotations add column if not exists contact_id       uuid references public.contacts(id) on delete set null;
alter table public.quotations add column if not exists parent_id        uuid references public.quotations(id) on delete set null;
alter table public.quotations add column if not exists discount_percent numeric(5,2) not null default 0;
alter table public.quotations add column if not exists subtotal         numeric(16,2) not null default 0;
alter table public.quotations add column if not exists discount_amount  numeric(16,2) not null default 0;
alter table public.quotations add column if not exists tax_amount       numeric(16,2) not null default 0;
alter table public.quotations add column if not exists total            numeric(16,2) not null default 0;
alter table public.quotations add column if not exists needs_approval   boolean not null default false;
alter table public.quotations add column if not exists approved_by      uuid references public.profiles(id);
alter table public.quotations add column if not exists approved_at      timestamptz;
alter table public.quotations add column if not exists approval_note    text;
alter table public.quotations add column if not exists sent_at          timestamptz;
alter table public.quotations add column if not exists decided_at       timestamptz;
alter table public.quotations add column if not exists decision_note    text;
alter table public.quotations add column if not exists parent_status    text;   -- status of the previous revision (restored if this draft is deleted)

alter table public.quotations drop constraint if exists quotations_status_check;
alter table public.quotations add constraint quotations_status_check
  check (status in ('draft','pending_approval','approved','sent','accepted','rejected','expired','revised'));

alter table public.quotation_items add column if not exists item_id uuid references public.items(id);
alter table public.quotation_items add column if not exists details text;

create index if not exists quotations_lead_idx on public.quotations (lead_id);
create index if not exists quotations_status_idx on public.quotations (status);

-- ---------- RLS: read as before, writes only via functions ----------
drop policy if exists q_insert on public.quotations;
drop policy if exists q_update on public.quotations;
drop policy if exists q_delete on public.quotations;
drop policy if exists qi_all  on public.quotation_items;
drop policy if exists qi_read on public.quotation_items;
create policy qi_read on public.quotation_items for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and public.can_see_lead(q.lead_id)));

-- ---------- helpers ----------
create or replace function public.quote_setting(k text) returns text
language sql stable security definer set search_path = public as $$
  select value->>k from public.app_settings where key = 'quotation'
$$;

-- recompute totals + approval flag from lines
create or replace function public.quote_recalc(qid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotations; sub numeric; disc numeric; tax numeric;
begin
  select * into q from public.quotations where id = qid;
  select coalesce(sum(qty * rate), 0) into sub from public.quotation_items where quotation_id = qid;
  disc := round(sub * q.discount_percent / 100, 2);
  tax  := round((sub - disc) * q.tax_percent / 100, 2);
  update public.quotations set
    subtotal = sub, discount_amount = disc, tax_amount = tax, total = sub - disc + tax,
    needs_approval = q.discount_percent > coalesce(public.quote_setting('approval_discount_pct')::numeric, 10)
                  or (sub - disc + tax) > coalesce(public.quote_setting('approval_amount')::numeric, 5000000)
  where id = qid;
end $$;

-- ---------- create / edit a quotation ----------
create or replace function public.save_quotation(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  qid uuid := nullif(p->>'id', '')::uuid;
  q public.quotations;
  l public.leads;
  ln jsonb; n int := 0; it public.items;
begin
  if not public.can_write() then raise exception 'You do not have permission to create quotations (CRM user level needed).'; end if;

  if qid is null then
    select * into l from public.leads where id = (p->>'lead_id')::uuid;
    if l.id is null then raise exception 'Select the lead for this quotation.'; end if;
    if not public.can_see_lead(l.id) then raise exception 'You can only quote on your own leads.'; end if;
    insert into public.quotations (lead_id, company_id, contact_id, quote_date, valid_until, tax_percent, discount_percent, subject, terms, notes)
    values (l.id, l.company_id, l.contact_id,
            coalesce(nullif(p->>'quote_date','')::date, current_date),
            coalesce(nullif(p->>'valid_until','')::date,
                     coalesce(nullif(p->>'quote_date','')::date, current_date) + coalesce(public.quote_setting('validity_days')::int, 30)),
            coalesce(nullif(p->>'tax_percent','')::numeric, public.quote_setting('tax_percent')::numeric, 0),
            coalesce(nullif(p->>'discount_percent','')::numeric, 0),
            coalesce(nullif(p->>'subject',''), l.title),
            coalesce(p->>'terms', public.quote_setting('terms')),
            p->>'notes')
    returning * into q;
  else
    select * into q from public.quotations where id = qid for update;
    if q.id is null then raise exception 'Quotation not found.'; end if;
    if not public.can_see_lead(q.lead_id) or not (public.is_manager() or q.created_by = auth.uid()) then
      raise exception 'Only the person who made this quotation or a CRM manager can edit it.'; end if;
    if q.status not in ('draft','pending_approval','approved') then
      raise exception 'Quotation % is %. Make a revision to change it.', q.quote_no, q.status; end if;
    update public.quotations set
      quote_date = coalesce(nullif(p->>'quote_date','')::date, quote_date),
      valid_until = coalesce(nullif(p->>'valid_until','')::date, valid_until),
      tax_percent = coalesce(nullif(p->>'tax_percent','')::numeric, tax_percent),
      discount_percent = coalesce(nullif(p->>'discount_percent','')::numeric, discount_percent),
      subject = coalesce(nullif(p->>'subject',''), subject),
      terms = coalesce(p->>'terms', terms), notes = coalesce(p->>'notes', notes),
      status = 'draft', approved_by = null, approved_at = null      -- any edit needs fresh approval
    where id = qid returning * into q;
  end if;

  if q.discount_percent < 0 or q.discount_percent > 100 then raise exception 'Discount must be between 0 and 100%%.'; end if;
  if q.tax_percent < 0 or q.tax_percent > 100 then raise exception 'Tax must be between 0 and 100%%.'; end if;
  if q.valid_until < q.quote_date then raise exception 'Valid-until date cannot be before the quotation date.'; end if;

  if p ? 'lines' then
    delete from public.quotation_items where quotation_id = q.id;
    for ln in select * from jsonb_array_elements(p->'lines') loop
      it := null;
      if nullif(ln->>'item_id','') is not null then select * into it from public.items where id = (ln->>'item_id')::uuid; end if;
      if coalesce(nullif(trim(ln->>'description'),''), it.name) is null then continue; end if;
      if coalesce((ln->>'qty')::numeric, 0) <= 0 then raise exception 'Quantity must be more than 0 (%).', coalesce(nullif(ln->>'description',''), it.name); end if;
      if coalesce((ln->>'rate')::numeric, 0) < 0 then raise exception 'Rate cannot be negative.'; end if;
      n := n + 1;
      insert into public.quotation_items (quotation_id, sort, item_id, description, details, qty, unit, rate)
      values (q.id, n, it.id, coalesce(nullif(trim(ln->>'description'),''), it.name), nullif(ln->>'details',''),
              (ln->>'qty')::numeric, coalesce(nullif(ln->>'unit',''), it.unit, 'pcs'), coalesce((ln->>'rate')::numeric, 0));
    end loop;
    if n = 0 then raise exception 'Add at least one line to the quotation.'; end if;
  end if;

  perform public.quote_recalc(q.id);
  return q.id;
end $$;
grant execute on function public.save_quotation(jsonb) to authenticated;

-- ---------- status actions ----------
-- action: submit | approve | return | send | accept | reject | revise
create or replace function public.quote_action(qid uuid, action text, note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.quotations; nid uuid; st_sent int; st_won int; cur_sort int; lbl text;
begin
  select * into q from public.quotations where id = qid for update;
  if q.id is null or not public.can_see_lead(q.lead_id) then raise exception 'Quotation not found.'; end if;
  lbl := q.quote_no || case when q.revision > 0 then ' Rev ' || q.revision else '' end;

  if action in ('approve','return') then
    if not public.is_manager() then raise exception 'Only a CRM manager can approve quotations.'; end if;
    if q.status <> 'pending_approval' then raise exception '% is not waiting for approval.', lbl; end if;
    if action = 'approve' then
      update public.quotations set status = 'approved', approved_by = auth.uid(), approved_at = now(), approval_note = note where id = qid;
    else
      update public.quotations set status = 'draft', approval_note = coalesce(note, 'Returned for changes') where id = qid;
    end if;
    insert into public.notifications (user_id, type, title, body, link, ref_id)
    select q.created_by, 'quote_' || action, lbl || case when action = 'approve' then ' approved' else ' returned for changes' end,
           note, '/quotations/' || q.id, q.id
    where q.created_by is distinct from auth.uid();
    return jsonb_build_object('id', qid, 'status', case when action = 'approve' then 'approved' else 'draft' end);
  end if;

  if not public.can_write() or not (public.is_manager() or q.created_by = auth.uid()) then
    raise exception 'Only the person who made this quotation or a CRM manager can do this.'; end if;

  if action = 'submit' then
    if q.status <> 'draft' then raise exception '% is not a draft.', lbl; end if;
    if not q.needs_approval then
      update public.quotations set status = 'approved', approved_at = now() where id = qid;
      return jsonb_build_object('id', qid, 'status', 'approved');
    end if;
    update public.quotations set status = 'pending_approval', approval_note = null where id = qid;
    insert into public.notifications (user_id, type, title, body, link, ref_id)
    select pr.id, 'quote_approval', 'Approval needed: ' || lbl,
           'Total Rs ' || to_char(q.total, 'FM999,999,999,990') || ', discount ' || q.discount_percent || '%', '/quotations/' || q.id, q.id
    from public.profiles pr
    where pr.active and pr.status = 'approved' and pr.id is distinct from auth.uid()
      and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'crm' and ua.level in ('manager','admin')));
    return jsonb_build_object('id', qid, 'status', 'pending_approval');

  elsif action = 'send' then
    if q.status = 'draft' and q.needs_approval then raise exception '% needs manager approval before it can be sent.', lbl; end if;
    if q.status not in ('draft','approved') then raise exception '% cannot be sent (status %).', lbl, q.status; end if;
    update public.quotations set status = 'sent', sent_at = now() where id = qid;
    insert into public.lead_activities (lead_id, type, summary, done, created_by)
    values (q.lead_id, 'quotation', 'Quotation ' || lbl || ' sent · Rs ' || to_char(q.total, 'FM999,999,999,990'), true, auth.uid());
    -- move the lead forward to "Quotation Sent" (never backwards)
    select id, sort into st_sent, cur_sort from public.pipeline_stages where name = 'Quotation Sent';
    update public.leads l set stage_id = st_sent, est_value = coalesce(nullif(l.est_value, 0), q.total)
    where l.id = q.lead_id and l.status = 'open'
      and (select sort from public.pipeline_stages where id = l.stage_id) < cur_sort;
    return jsonb_build_object('id', qid, 'status', 'sent');

  elsif action in ('accept','reject') then
    if q.status <> 'sent' then raise exception 'Only a sent quotation can be marked %.', case when action = 'accept' then 'accepted' else 'rejected' end; end if;
    update public.quotations set status = case when action = 'accept' then 'accepted' else 'rejected' end,
           decided_at = now(), decision_note = note where id = qid;
    insert into public.lead_activities (lead_id, type, summary, done, created_by)
    values (q.lead_id, 'quotation', 'Client ' || case when action = 'accept' then 'accepted ' else 'rejected ' end || lbl || coalesce(' · ' || note, ''), true, auth.uid());
    if action = 'accept' then
      select id into st_won from public.pipeline_stages where is_won order by sort limit 1;
      update public.leads set stage_id = st_won, est_value = q.total where id = q.lead_id and status <> 'won';
    end if;
    return jsonb_build_object('id', qid, 'status', case when action = 'accept' then 'accepted' else 'rejected' end);

  elsif action = 'revise' then
    if q.status not in ('approved','sent','rejected','expired') then raise exception '% cannot be revised (status %). Edit the draft instead.', lbl, q.status; end if;
    if exists (select 1 from public.quotations where quote_no = q.quote_no and revision > q.revision) then
      raise exception 'A newer revision of % already exists.', q.quote_no; end if;
    insert into public.quotations (quote_no, revision, parent_id, parent_status, lead_id, company_id, contact_id, quote_date, valid_until,
                                   tax_percent, discount_percent, subject, terms, notes, status)
    values (q.quote_no, q.revision + 1, q.id, q.status, q.lead_id, q.company_id, q.contact_id, current_date,
            current_date + coalesce(public.quote_setting('validity_days')::int, 30),
            q.tax_percent, q.discount_percent, q.subject, q.terms, q.notes, 'draft')
    returning id into nid;
    insert into public.quotation_items (quotation_id, sort, item_id, description, details, qty, unit, rate)
    select nid, sort, item_id, description, details, qty, unit, rate from public.quotation_items where quotation_id = q.id;
    update public.quotations set status = 'revised', decision_note = coalesce(note, decision_note) where id = qid;
    perform public.quote_recalc(nid);
    return jsonb_build_object('id', nid, 'status', 'draft');
  end if;

  raise exception 'Unknown action %', action;
end $$;
grant execute on function public.quote_action(uuid, text, text) to authenticated;

-- delete a draft (never sent) — creator or manager
create or replace function public.delete_quotation(qid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotations;
begin
  select * into q from public.quotations where id = qid;
  if q.id is null or not public.can_see_lead(q.lead_id) then raise exception 'Quotation not found.'; end if;
  if not (public.is_manager() or q.created_by = auth.uid()) then raise exception 'You cannot delete this quotation.'; end if;
  if q.status not in ('draft','pending_approval') then raise exception 'Only drafts can be deleted. Sent quotations stay on record.'; end if;
  if q.parent_id is not null then update public.quotations set status = coalesce(q.parent_status, 'sent') where id = q.parent_id and status = 'revised'; end if;
  delete from public.quotations where id = qid;
end $$;
grant execute on function public.delete_quotation(uuid) to authenticated;
