-- =====================================================================
--  ASG ERP · 13 — Office cash clarity
--  * Expense claims get "Pay to" (who receives the money; blank = the claimant).
--    The cash-book line of a paid claim shows that name.
--  * When a claim or a salary advance is approved, everyone who can pay
--    (accounts user or above) is notified, so approved money never sits unseen.
--  Needs 08 and 09. Re-run safe.
-- =====================================================================

alter table public.expense_claims add column if not exists pay_to text;

create or replace function public.submit_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid; d date := coalesce(nullif(p->>'claim_date','')::date, current_date);
begin
  if not public.is_approved() then raise exception 'Your account is not approved yet.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe the expense.'; end if;
  if d > current_date then raise exception 'Date cannot be in the future.'; end if;
  insert into public.expense_claims (claim_no, claim_date, category, amount, description, project, bill_ref, pay_to)
  values ('EXP-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.exp_seq')::text, 4, '0'), d,
          coalesce(nullif(p->>'category',''), 'Other'), (p->>'amount')::numeric, trim(p->>'description'), p->>'project', p->>'bill_ref',
          nullif(trim(p->>'pay_to'),''))
  returning id into eid;
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, 'expense_claim', 'Expense claim to approve', (select full_name from public.profiles where id = auth.uid()) || ' · Rs ' || to_char((p->>'amount')::numeric, 'FM999,999,990') || ' · ' || trim(p->>'description'), '/expenses', eid
  from public.profiles pr
  where pr.active and pr.status = 'approved' and pr.id <> auth.uid()
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'accounts' and ua.level in ('manager','admin')));
  return eid;
end $$;
grant execute on function public.submit_expense(jsonb) to authenticated;

create or replace function public.pay_expense(eid uuid, acc int) returns void
language plpgsql security definer set search_path = public as $$
declare e public.expense_claims; who text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay claims.'; end if;
  select * into e from public.expense_claims where id = eid for update;
  if e.id is null or e.status <> 'approved' then raise exception 'Only an approved claim can be paid.'; end if;
  select coalesce(nullif(e.pay_to,''), full_name) into who from public.profiles where id = e.claimant;
  perform public.cash_post(acc, current_date, -e.amount, 'expense', e.id, e.claim_no, who, e.category || ' · ' || e.description);
  update public.expense_claims set status = 'paid', paid_account = acc, paid_by = auth.uid(), paid_at = now() where id = eid;
  insert into public.notifications (user_id, type, title, link, ref_id) values (e.claimant, 'expense_paid', e.claim_no || ' paid', '/expenses', eid);
end $$;
grant execute on function public.pay_expense(uuid, int) to authenticated;

-- tell the people who can pay
create or replace function public.notify_payers(ttl text, bdy text, lnk text, ref uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, 'to_pay', ttl, bdy, lnk, ref from public.profiles pr
  where pr.active and pr.status = 'approved'
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'accounts' and ua.level in ('user','manager','admin')))
$$;
revoke all on function public.notify_payers(text, text, text, uuid) from public;
revoke all on function public.notify_payers(text, text, text, uuid) from authenticated;

create or replace function public.trg_claim_approved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    perform public.notify_payers('Ready to pay: ' || new.claim_no || ' · Rs ' || to_char(new.amount, 'FM999,999,990'),
      coalesce(nullif(new.pay_to,''), (select full_name from public.profiles where id = new.claimant)) || ' · ' || new.description, '/cash', new.id);
  end if;
  return new;
end $$;
drop trigger if exists claim_approved_notify on public.expense_claims;
create trigger claim_approved_notify after update of status on public.expense_claims for each row execute function public.trg_claim_approved();

create or replace function public.trg_advance_approved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    perform public.notify_payers('Ready to pay: advance ' || new.adv_no || ' · Rs ' || to_char(new.amount, 'FM999,999,990'),
      (select full_name from public.employees where id = new.employee_id) || coalesce(' · ' || new.reason, ''), '/cash', new.id);
  end if;
  return new;
end $$;
drop trigger if exists advance_approved_notify on public.salary_advances;
create trigger advance_approved_notify after update of status on public.salary_advances for each row execute function public.trg_advance_approved();
