-- =====================================================================
--  ASG ERP · 08 — Cash & Bank register (fully automatic)
--  Rule (owner approved): no manual cash entries. Every line in the cash book
--  is posted by a document: customer receipt, paid expense claim, account
--  transfer, opening balance (and later: supplier bills, salary, LC/TT, duty).
--  Manual input = only the daily closing count and expense claims.
--  Re-run safe. Writes only through functions.
--  Access module: 'accounts'  (view 1, user 2 = cashier, manager 3, admin 4)
-- =====================================================================

-- ---------- accounts (cash in hand, petty cash, bank) ----------
create table if not exists public.cash_accounts (
  id          serial primary key,
  name        text not null unique,
  kind        text not null default 'cash' check (kind in ('cash','bank')),
  bank_name   text,
  account_no  text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create sequence if not exists public.rcv_seq;
create sequence if not exists public.exp_seq;
create sequence if not exists public.cft_seq;

-- ---------- the cash book (append only) ----------
create table if not exists public.cash_book (
  id           bigserial primary key,
  account_id   int not null references public.cash_accounts(id),
  txn_date     date not null default current_date,
  amount       numeric(16,2) not null check (amount <> 0),     -- + in, - out
  source_type  text not null check (source_type in ('opening','receipt','expense','transfer','reversal',
                                                     'supplier_payment','salary','advance','import_cost')),
  source_id    uuid,
  doc_no       text,
  party        text,
  description  text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists cash_book_acc_idx on public.cash_book (account_id, txn_date);
create index if not exists cash_book_src_idx on public.cash_book (source_id);

create or replace view public.cash_balance with (security_invoker = on) as
  select a.id as account_id, a.name, a.kind, coalesce(sum(b.amount), 0) as balance,
         coalesce(sum(b.amount) filter (where b.txn_date = current_date and b.amount > 0), 0) as in_today,
         coalesce(-sum(b.amount) filter (where b.txn_date = current_date and b.amount < 0), 0) as out_today
  from public.cash_accounts a left join public.cash_book b on b.account_id = a.id
  group by a.id, a.name, a.kind;

-- ---------- customer receipts ----------
create table if not exists public.customer_receipts (
  id            uuid primary key default gen_random_uuid(),
  receipt_no    text not null unique,
  receipt_date  date not null default current_date,
  account_id    int not null references public.cash_accounts(id),
  company_id    uuid references public.companies(id),
  quotation_id  uuid references public.quotations(id),
  received_from text not null,
  amount        numeric(16,2) not null check (amount > 0),
  mode          text not null default 'cash' check (mode in ('cash','cheque','bank_transfer','online')),
  instrument_no text,              -- cheque / transaction no.
  purpose       text,              -- advance, progress payment, final payment
  notes         text,
  status        text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason text,
  cancelled_by  uuid references public.profiles(id),
  cancelled_at  timestamptz,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists receipts_quote_idx on public.customer_receipts (quotation_id);

-- ---------- expense claims ----------
create table if not exists public.expense_claims (
  id            uuid primary key default gen_random_uuid(),
  claim_no      text not null unique,
  claim_date    date not null default current_date,
  claimant      uuid not null references public.profiles(id) default auth.uid(),
  category      text not null,
  amount        numeric(14,2) not null check (amount > 0),
  description   text not null,
  project       text,
  bill_ref      text,
  status        text not null default 'submitted' check (status in ('submitted','approved','rejected','paid')),
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  decision_note text,
  paid_account  int references public.cash_accounts(id),
  paid_by       uuid references public.profiles(id),
  paid_at       timestamptz,
  created_at    timestamptz not null default now()
);

-- ---------- account transfers (cash deposited to bank, withdrawal) ----------
create table if not exists public.cash_transfers (
  id            uuid primary key default gen_random_uuid(),
  transfer_no   text not null unique,
  transfer_date date not null default current_date,
  from_account  int not null references public.cash_accounts(id),
  to_account    int not null references public.cash_accounts(id),
  amount        numeric(16,2) not null check (amount > 0),
  reference     text,
  notes         text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  check (from_account <> to_account)
);

-- ---------- daily closing count ----------
create table if not exists public.day_closings (
  id             bigserial primary key,
  account_id     int not null references public.cash_accounts(id),
  close_date     date not null,
  system_balance numeric(16,2) not null,
  counted        numeric(16,2) not null,
  difference     numeric(16,2) generated always as (counted - system_balance) stored,
  denominations  jsonb,
  note           text,
  closed_by      uuid references public.profiles(id) default auth.uid(),
  closed_at      timestamptz not null default now(),
  unique (account_id, close_date)
);

-- ---------- RLS ----------
alter table public.cash_accounts     enable row level security;
alter table public.cash_book         enable row level security;
alter table public.customer_receipts enable row level security;
alter table public.expense_claims    enable row level security;
alter table public.cash_transfers    enable row level security;
alter table public.day_closings      enable row level security;

drop policy if exists cacc_read on public.cash_accounts;
create policy cacc_read on public.cash_accounts for select to authenticated using (public.access_level('accounts') >= 1 or public.is_approved());
drop policy if exists cbook_read on public.cash_book;
create policy cbook_read on public.cash_book for select to authenticated using (public.access_level('accounts') >= 1);
drop policy if exists rcv_read on public.customer_receipts;
create policy rcv_read on public.customer_receipts for select to authenticated using (public.access_level('accounts') >= 1);
drop policy if exists exp_read on public.expense_claims;
create policy exp_read on public.expense_claims for select to authenticated using (public.access_level('accounts') >= 1 or claimant = auth.uid());
drop policy if exists cft_read on public.cash_transfers;
create policy cft_read on public.cash_transfers for select to authenticated using (public.access_level('accounts') >= 1);
drop policy if exists dclose_read on public.day_closings;
create policy dclose_read on public.day_closings for select to authenticated using (public.access_level('accounts') >= 1);

drop trigger if exists audit_receipts on public.customer_receipts;
create trigger audit_receipts after insert or update or delete on public.customer_receipts for each row execute function public.log_change();
drop trigger if exists audit_expenses on public.expense_claims;
create trigger audit_expenses after insert or update or delete on public.expense_claims for each row execute function public.log_change();
drop trigger if exists audit_cash_accounts on public.cash_accounts;
create trigger audit_cash_accounts after insert or update or delete on public.cash_accounts for each row execute function public.log_change();

-- ---------- core poster (internal — not callable by users) ----------
create or replace function public.cash_post(acc int, d date, amt numeric, st text, sid uuid, dno text, pty text, descr text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.cash_accounts; bal numeric; lastclose date;
begin
  select * into a from public.cash_accounts where id = acc for update;   -- serialises postings per account
  if a.id is null or not a.active then raise exception 'Cash / bank account not found or inactive.'; end if;
  if d > current_date then raise exception 'Date cannot be in the future.'; end if;
  select max(close_date) into lastclose from public.day_closings where account_id = acc;
  if lastclose is not null and d <= lastclose then
    raise exception 'Day closing for % is done up to %. New entries post from the next day.', a.name, to_char(lastclose, 'DD Mon YYYY'); end if;
  if amt < 0 then
    select coalesce(sum(amount), 0) into bal from public.cash_book where account_id = acc;
    if bal + amt < 0 then
      raise exception 'Not enough balance in %: available Rs %, needed Rs %.', a.name, to_char(bal, 'FM999,999,999,990'), to_char(-amt, 'FM999,999,999,990'); end if;
  end if;
  insert into public.cash_book (account_id, txn_date, amount, source_type, source_id, doc_no, party, description)
  values (acc, d, amt, st, sid, dno, pty, descr);
end $$;
revoke all on function public.cash_post(int, date, numeric, text, uuid, text, text, text) from public;
revoke all on function public.cash_post(int, date, numeric, text, uuid, text, text, text) from authenticated;
do $$ begin execute 'revoke all on function public.cash_post(int, date, numeric, text, uuid, text, text, text) from anon'; exception when undefined_object then null; end $$;

-- ---------- accounts setup (admin) — opening balance posts once ----------
create or replace function public.save_cash_account(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare aid int := nullif(p->>'id','')::int; ob numeric := coalesce(nullif(p->>'opening','')::numeric, 0);
begin
  if public.access_level('accounts') < 4 then raise exception 'Only an Accounts Admin or Master Admin can manage cash / bank accounts.'; end if;
  if aid is null then
    insert into public.cash_accounts (name, kind, bank_name, account_no)
    values (trim(p->>'name'), coalesce(p->>'kind','cash'), p->>'bank_name', p->>'account_no') returning id into aid;
    if ob < 0 then raise exception 'Opening balance cannot be negative.'; end if;
    if ob > 0 then perform public.cash_post(aid, current_date, ob, 'opening', null, 'OPENING', null, 'Opening balance'); end if;
  else
    update public.cash_accounts set name = trim(p->>'name'), bank_name = p->>'bank_name', account_no = p->>'account_no',
           active = coalesce((p->>'active')::boolean, active) where id = aid;
  end if;
  return aid;
end $$;
grant execute on function public.save_cash_account(jsonb) to authenticated;

-- ---------- customer receipt → cash book IN ----------
create or replace function public.record_receipt(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; no text; q public.quotations; amt numeric := (p->>'amount')::numeric; d date := coalesce(nullif(p->>'receipt_date','')::date, current_date);
  comp uuid := nullif(p->>'company_id','')::uuid; pty text := nullif(trim(p->>'received_from'),'');
begin
  if public.access_level('accounts') < 2 then raise exception 'You do not have permission to record receipts (Accounts user level needed).'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  if nullif(p->>'quotation_id','') is not null then
    select * into q from public.quotations where id = (p->>'quotation_id')::uuid;
    if q.id is null then raise exception 'Quotation not found.'; end if;
    if q.status <> 'accepted' then raise exception 'Payments can be linked only to an accepted quotation.'; end if;
    comp := coalesce(comp, q.company_id);
  end if;
  if pty is null then select name into pty from public.companies where id = comp; end if;
  if pty is null and q.contact_id is not null then select full_name into pty from public.contacts where id = q.contact_id; end if;
  if pty is null then raise exception 'Enter who the payment is received from.'; end if;
  if coalesce(p->>'mode','cash') in ('cheque','bank_transfer','online') and (select kind from public.cash_accounts where id = (p->>'account_id')::int) = 'cash' then
    raise exception 'Cheque / bank / online payments must go to a bank account.'; end if;
  no := 'RCV-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.rcv_seq')::text, 4, '0');
  insert into public.customer_receipts (receipt_no, receipt_date, account_id, company_id, quotation_id, received_from, amount, mode, instrument_no, purpose, notes)
  values (no, d, (p->>'account_id')::int, comp, q.id, pty, amt, coalesce(p->>'mode','cash'), p->>'instrument_no', p->>'purpose', p->>'notes')
  returning id into rid;
  perform public.cash_post((p->>'account_id')::int, d, amt, 'receipt', rid, no, pty,
          coalesce(p->>'purpose', 'Customer payment') || coalesce(' · ' || q.quote_no, ''));
  return rid;
end $$;
grant execute on function public.record_receipt(jsonb) to authenticated;

create or replace function public.cancel_receipt(rid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.customer_receipts;
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel a receipt.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Please give a reason.'; end if;
  select * into r from public.customer_receipts where id = rid for update;
  if r.id is null or r.status = 'cancelled' then raise exception 'Receipt not found or already cancelled.'; end if;
  perform public.cash_post(r.account_id, current_date, -r.amount, 'reversal', r.id, r.receipt_no, r.received_from, 'Cancelled: ' || reason);
  update public.customer_receipts set status = 'cancelled', cancel_reason = reason, cancelled_by = auth.uid(), cancelled_at = now() where id = rid;
end $$;
grant execute on function public.cancel_receipt(uuid, text) to authenticated;

-- ---------- expense claims: submit (anyone approved) → approve (manager) → pay (cashier) ----------
create or replace function public.submit_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid; d date := coalesce(nullif(p->>'claim_date','')::date, current_date);
begin
  if not public.is_approved() then raise exception 'Your account is not approved yet.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe the expense.'; end if;
  if d > current_date then raise exception 'Date cannot be in the future.'; end if;
  insert into public.expense_claims (claim_no, claim_date, category, amount, description, project, bill_ref)
  values ('EXP-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.exp_seq')::text, 4, '0'), d,
          coalesce(nullif(p->>'category',''), 'Other'), (p->>'amount')::numeric, trim(p->>'description'), p->>'project', p->>'bill_ref')
  returning id into eid;
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, 'expense_claim', 'Expense claim to approve', (select full_name from public.profiles where id = auth.uid()) || ' · Rs ' || to_char((p->>'amount')::numeric, 'FM999,999,990') || ' · ' || trim(p->>'description'), '/expenses', eid
  from public.profiles pr
  where pr.active and pr.status = 'approved' and pr.id <> auth.uid()
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'accounts' and ua.level in ('manager','admin')));
  return eid;
end $$;
grant execute on function public.submit_expense(jsonb) to authenticated;

create or replace function public.decide_expense(eid uuid, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e public.expense_claims;
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can approve expense claims.'; end if;
  select * into e from public.expense_claims where id = eid for update;
  if e.id is null or e.status <> 'submitted' then raise exception 'This claim is not waiting for approval.'; end if;
  if e.claimant = auth.uid() and not public.is_master() then raise exception 'You cannot approve your own claim.'; end if;
  if not approve and coalesce(trim(note),'') = '' then raise exception 'Give a reason for rejecting.'; end if;
  update public.expense_claims set status = case when approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = note where id = eid;
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  values (e.claimant, 'expense_' || case when approve then 'approved' else 'rejected' end,
          e.claim_no || case when approve then ' approved' else ' rejected' end, note, '/expenses', eid);
end $$;
grant execute on function public.decide_expense(uuid, boolean, text) to authenticated;

create or replace function public.pay_expense(eid uuid, acc int) returns void
language plpgsql security definer set search_path = public as $$
declare e public.expense_claims; who text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay claims.'; end if;
  select * into e from public.expense_claims where id = eid for update;
  if e.id is null or e.status <> 'approved' then raise exception 'Only an approved claim can be paid.'; end if;
  select full_name into who from public.profiles where id = e.claimant;
  perform public.cash_post(acc, current_date, -e.amount, 'expense', e.id, e.claim_no, who, e.category || ' · ' || e.description);
  update public.expense_claims set status = 'paid', paid_account = acc, paid_by = auth.uid(), paid_at = now() where id = eid;
  insert into public.notifications (user_id, type, title, link, ref_id) values (e.claimant, 'expense_paid', e.claim_no || ' paid', '/expenses', eid);
end $$;
grant execute on function public.pay_expense(uuid, int) to authenticated;

-- ---------- transfer between accounts ----------
create or replace function public.cash_transfer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; no text; amt numeric := (p->>'amount')::numeric; d date := coalesce(nullif(p->>'transfer_date','')::date, current_date);
  f int := (p->>'from_account')::int; t int := (p->>'to_account')::int;
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can transfer between accounts.'; end if;
  if f = t then raise exception 'Choose two different accounts.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  no := 'CFT-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.cft_seq')::text, 4, '0');
  insert into public.cash_transfers (transfer_no, transfer_date, from_account, to_account, amount, reference, notes)
  values (no, d, f, t, amt, p->>'reference', p->>'notes') returning id into tid;
  perform public.cash_post(f, d, -amt, 'transfer', tid, no, (select name from public.cash_accounts where id = t), 'Transfer to ' || (select name from public.cash_accounts where id = t));
  perform public.cash_post(t, d, amt, 'transfer', tid, no, (select name from public.cash_accounts where id = f), 'Transfer from ' || (select name from public.cash_accounts where id = f));
  return tid;
end $$;
grant execute on function public.cash_transfer(jsonb) to authenticated;

-- ---------- daily closing count (locks the day) ----------
create or replace function public.close_day(acc int, d date, counted numeric, denoms jsonb default null, note text default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare bal numeric; diff numeric; nm text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can close the day.'; end if;
  if d > current_date then raise exception 'Cannot close a future date.'; end if;
  if counted is null or counted < 0 then raise exception 'Enter the counted amount.'; end if;
  if exists (select 1 from public.day_closings where account_id = acc and close_date >= d) then
    raise exception 'This day (or a later one) is already closed for this account.'; end if;
  perform 1 from public.cash_accounts where id = acc for update;
  select coalesce(sum(amount), 0), max(name) into bal, nm from public.cash_book b join public.cash_accounts a on a.id = b.account_id
  where b.account_id = acc and b.txn_date <= d;
  if nm is null then select name into nm from public.cash_accounts where id = acc; end if;
  diff := counted - bal;
  if diff <> 0 and coalesce(trim(note),'') = '' then raise exception 'Counted cash differs from the book by Rs %. Explain the difference in the note.', to_char(diff, 'FM999,999,990'); end if;
  insert into public.day_closings (account_id, close_date, system_balance, counted, denominations, note)
  values (acc, d, bal, counted, denoms, note);
  if diff <> 0 then
    insert into public.notifications (user_id, type, title, body, link)
    select pr.id, 'cash_difference', 'Cash difference: ' || nm || ' ' || to_char(d, 'DD Mon'),
           'Book Rs ' || to_char(bal, 'FM999,999,990') || ', counted Rs ' || to_char(counted, 'FM999,999,990') || ' (difference ' || to_char(diff, 'FM999,999,990') || '). ' || note, '/cash'
    from public.profiles pr where pr.active and pr.is_master;
  end if;
  return diff;
end $$;
grant execute on function public.close_day(int, date, numeric, jsonb, text) to authenticated;

-- ---------- receivables: accepted quotations vs money received ----------
create or replace function public.receivables() returns table (
  quotation_id uuid, quote_no text, revision int, subject text, company_id uuid, company text,
  total numeric, received numeric, balance numeric, accepted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select q.id, q.quote_no, q.revision, q.subject, q.company_id, c.name, q.total,
         coalesce(sum(r.amount) filter (where r.status = 'posted'), 0),
         q.total - coalesce(sum(r.amount) filter (where r.status = 'posted'), 0), q.decided_at
  from public.quotations q
  left join public.companies c on c.id = q.company_id
  left join public.customer_receipts r on r.quotation_id = q.id
  where q.status = 'accepted' and public.access_level('accounts') >= 1
  group by q.id, c.name
  order by q.decided_at desc
$$;
grant execute on function public.receivables() to authenticated;

-- ---------- default accounts ----------
insert into public.cash_accounts (name, kind) values ('Cash in Hand (Head Office)', 'cash'), ('Petty Cash (Site)', 'cash')
on conflict (name) do nothing;
