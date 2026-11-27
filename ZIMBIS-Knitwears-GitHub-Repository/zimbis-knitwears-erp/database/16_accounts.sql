-- =====================================================================
--  ASG ERP · 16 — Accounts: chart of accounts + double-entry general ledger
--  Everything posts AUTOMATICALLY from the documents that already exist:
--    cash book line  → Dr/Cr cash or bank vs the right account (receipt → receivable,
--                      supplier payment → payable, salary → salaries (+ advance recovery),
--                      expense claim → expenses, import cost → goods in transit / input tax …)
--    sales invoice   → Dr receivable / Cr sales + output sales tax
--    supplier bill   → (on approval) Dr goods-received-not-billed or purchases + input tax / Cr payable
--    stock movement  → GRN (PO) Dr stock / Cr GRNI · import GRN Dr stock / Cr goods in transit ·
--                      delivery Dr cost of goods sold · site issue Dr material used · adjustment
--    client cash book (Client Management) → client cash box, staff floats, service income, field expenses
--  Cancel = automatic reversing entry. Manual journal vouchers only for adjustments (Accounts Manager),
--  never on cash / bank accounts (cash moves only through the cash book). Period lock for manual vouchers.
--  Reports: ledger, trial balance, profit & loss, balance sheet, sales tax summary, bank reconciliation.
--  Module 'accounts'. Re-run safe (backfills history once).
-- =====================================================================

insert into public.app_settings (key, value) values ('accounts', jsonb_build_object('lock_date', null, 'fy_start_month', 7))
on conflict (key) do nothing;

create table if not exists public.gl_accounts (
  id               serial primary key,
  code             text not null unique,
  name             text not null,
  type             text not null check (type in ('asset','liability','equity','income','expense')),
  grp              text not null,          -- report group, e.g. Current assets, Cost of sales
  sys_key          text unique,            -- used by automatic posting
  cash_account_id  int unique references public.cash_accounts(id),
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);

create sequence if not exists public.jv_seq;
create sequence if not exists public.aj_seq;
create table if not exists public.journal (
  id           bigserial primary key,
  jv_no        text not null unique,
  jv_date      date not null,
  kind         text not null default 'auto' check (kind in ('auto','manual')),
  source       text not null,              -- cash_book, sales_invoice, supplier_bill, stock_move, cm_cash, cm_payment, manual …
  source_id    text,
  narration    text,
  status       text not null default 'posted' check (status in ('posted','cancelled')),
  reversal_of  bigint references public.journal(id),
  cancel_reason text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create unique index if not exists journal_source_uq on public.journal (source, source_id) where source_id is not null;
create index if not exists journal_date_idx on public.journal (jv_date);
create table if not exists public.journal_lines (
  id          bigserial primary key,
  journal_id  bigint not null references public.journal(id) on delete cascade,
  account_id  int not null references public.gl_accounts(id),
  debit       numeric(16,2) not null default 0 check (debit >= 0),
  credit      numeric(16,2) not null default 0 check (credit >= 0),
  party       text,
  memo        text,
  check (debit = 0 or credit = 0)
);
create index if not exists jl_acc_idx on public.journal_lines (account_id);
create index if not exists jl_j_idx on public.journal_lines (journal_id);

alter table public.cash_book add column if not exists cleared_date date;   -- bank reconciliation

alter table public.gl_accounts   enable row level security;
alter table public.journal       enable row level security;
alter table public.journal_lines enable row level security;
drop policy if exists gla_read on public.gl_accounts;
create policy gla_read on public.gl_accounts for select to authenticated using (public.access_level('accounts') >= 1 or public.access_level('reports') >= 1);
drop policy if exists jr_read on public.journal;
create policy jr_read on public.journal for select to authenticated using (public.access_level('accounts') >= 1 or public.access_level('reports') >= 1);
drop policy if exists jl_read on public.journal_lines;
create policy jl_read on public.journal_lines for select to authenticated using (public.access_level('accounts') >= 1 or public.access_level('reports') >= 1);

drop trigger if exists audit_gl_accounts on public.gl_accounts;
create trigger audit_gl_accounts after insert or update on public.gl_accounts for each row execute function public.log_change();
drop trigger if exists audit_journal on public.journal;
create trigger audit_journal after insert or update on public.journal for each row execute function public.log_change();

-- ---------- chart of accounts (system accounts; owner adds more) ----------
insert into public.gl_accounts (code, name, type, grp, sys_key) values
  ('1190', 'Cash in transit (transfers between accounts)', 'asset', 'Cash and bank', 'cash_clear'),
  ('1200', 'Accounts receivable (customers)', 'asset', 'Current assets', 'ar'),
  ('1250', 'Staff salary advances', 'asset', 'Current assets', 'staff_adv'),
  ('1260', 'Input sales tax (claimable)', 'asset', 'Current assets', 'input_tax'),
  ('1265', 'Advance income tax (paid at import)', 'asset', 'Current assets', 'wht_adv'),
  ('1300', 'Stock in store (inventory)', 'asset', 'Current assets', 'inventory'),
  ('1310', 'Goods in transit (imports)', 'asset', 'Current assets', 'git'),
  ('1350', 'Client cash box (Client Management)', 'asset', 'Cash and bank', 'cm_box'),
  ('1355', 'Staff floats (Client Management)', 'asset', 'Current assets', 'cm_float'),
  ('1360', 'Client payments received online (to match)', 'asset', 'Cash and bank', 'cm_online'),
  ('1500', 'Fixed assets (tools, machines, vehicles)', 'asset', 'Fixed assets', 'fixed_assets'),
  ('2000', 'Accounts payable (suppliers)', 'liability', 'Current liabilities', 'ap'),
  ('2050', 'Goods received, bill not received', 'liability', 'Current liabilities', 'grni'),
  ('2100', 'Output sales tax payable', 'liability', 'Current liabilities', 'output_tax'),
  ('2900', 'Suspense (to be checked)', 'liability', 'Current liabilities', 'suspense'),
  ('3000', 'Opening balances / owner capital', 'equity', 'Equity', 'opening'),
  ('3100', 'Retained earnings', 'equity', 'Equity', 'retained'),
  ('4000', 'Sales', 'income', 'Revenue', 'sales'),
  ('4100', 'Service income (Client Management)', 'income', 'Revenue', 'service_income'),
  ('4900', 'Other income', 'income', 'Other income', 'other_income'),
  ('5000', 'Cost of goods sold', 'expense', 'Cost of sales', 'cogs'),
  ('5100', 'Material used on sites / projects', 'expense', 'Cost of sales', 'material_used'),
  ('5200', 'Stock adjustments (loss / gain)', 'expense', 'Cost of sales', 'stock_adj'),
  ('6000', 'Salaries and wages', 'expense', 'Operating expenses', 'salaries'),
  ('6100', 'General expenses (expense claims)', 'expense', 'Operating expenses', 'expenses'),
  ('6150', 'Field expenses (Client Management)', 'expense', 'Operating expenses', 'cm_expenses'),
  ('6200', 'Purchases and services (non-stock bills)', 'expense', 'Operating expenses', 'purchase_exp')
on conflict (code) do nothing;

-- one ledger account per cash / bank account (kept in step automatically)
create or replace function public.gl_sync_cash_account() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.gl_accounts (code, name, type, grp, sys_key, cash_account_id)
  values ('11' || lpad(new.id::text, 2, '0'), new.name, 'asset', 'Cash and bank', 'cash:' || new.id, new.id)
  on conflict (cash_account_id) do update set name = excluded.name;
  return new;
end $$;
drop trigger if exists gl_cash_account_sync on public.cash_accounts;
create trigger gl_cash_account_sync after insert or update of name on public.cash_accounts for each row execute function public.gl_sync_cash_account();
insert into public.gl_accounts (code, name, type, grp, sys_key, cash_account_id)
select '11' || lpad(id::text, 2, '0'), name, 'asset', 'Cash and bank', 'cash:' || id, id from public.cash_accounts
on conflict do nothing;

create or replace function public.gl_acc(k text) returns int
language sql stable security definer set search_path = public as $$ select id from public.gl_accounts where sys_key = k $$;

-- ---------- core poster (internal) ----------
-- lines: [{acc: sys_key | account_id: int, dr, cr, party, memo}] — must balance, zero lines skipped
create or replace function public.gl_post(d date, src text, sid text, narr text, lines jsonb, knd text default 'auto') returns bigint
language plpgsql security definer set search_path = public as $$
declare jid bigint; l jsonb; dr numeric := 0; cr numeric := 0; aid int; n int := 0;
begin
  if sid is not null and exists (select 1 from public.journal where source = src and source_id = sid) then return null; end if;
  for l in select * from jsonb_array_elements(lines) loop
    dr := dr + round(coalesce(nullif(l->>'dr','')::numeric, 0), 2); cr := cr + round(coalesce(nullif(l->>'cr','')::numeric, 0), 2);
  end loop;
  if dr = 0 and cr = 0 then return null; end if;
  if dr <> cr then raise exception 'Journal does not balance (debit %, credit %).', dr, cr; end if;
  insert into public.journal (jv_no, jv_date, kind, source, source_id, narration)
  values (case when knd = 'manual' then 'JV-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.jv_seq')::text, 4, '0')
               else 'AJ-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.aj_seq')::text, 6, '0') end, d, knd, src, sid, narr)
  returning id into jid;
  for l in select * from jsonb_array_elements(lines) loop
    if round(coalesce(nullif(l->>'dr','')::numeric, 0), 2) = 0 and round(coalesce(nullif(l->>'cr','')::numeric, 0), 2) = 0 then continue; end if;
    aid := coalesce(nullif(l->>'account_id','')::int, public.gl_acc(l->>'acc'), public.gl_acc('suspense'));
    -- a negative amount flips side
    insert into public.journal_lines (journal_id, account_id, debit, credit, party, memo)
    values (jid, aid,
            greatest(round(coalesce(nullif(l->>'dr','')::numeric, 0), 2), 0) + greatest(-round(coalesce(nullif(l->>'cr','')::numeric, 0), 2), 0),
            greatest(round(coalesce(nullif(l->>'cr','')::numeric, 0), 2), 0) + greatest(-round(coalesce(nullif(l->>'dr','')::numeric, 0), 2), 0),
            nullif(l->>'party',''), nullif(l->>'memo',''));
    n := n + 1;
  end loop;
  return jid;
end $$;
revoke all on function public.gl_post(date, text, text, text, jsonb, text) from public;
do $$ begin revoke all on function public.gl_post(date, text, text, text, jsonb, text) from authenticated; exception when undefined_object then null; end $$;

-- reversing entry for an automatic posting (source cancelled)
create or replace function public.gl_reverse(src text, sid text, d date, why text) returns bigint
language plpgsql security definer set search_path = public as $$
declare j public.journal; jid bigint;
begin
  select * into j from public.journal where source = src and source_id = sid and status = 'posted';
  if j.id is null then return null; end if;
  if exists (select 1 from public.journal where source = src || '_rev' and source_id = sid) then return null; end if;
  insert into public.journal (jv_no, jv_date, kind, source, source_id, narration, reversal_of)
  values ('AJ-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.aj_seq')::text, 6, '0'), d, 'auto', src || '_rev', sid, 'Reversal: ' || coalesce(why, j.narration), j.id)
  returning id into jid;
  insert into public.journal_lines (journal_id, account_id, debit, credit, party, memo)
  select jid, account_id, credit, debit, party, memo from public.journal_lines where journal_id = j.id;
  return jid;
end $$;

-- weighted average cost of an item (from priced receipts)
create or replace function public.item_avg_cost(iid uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select round(sum(qty * rate) / nullif(sum(qty), 0), 2) from public.stock_ledger where item_id = iid and qty > 0 and not reversal and rate is not null),
    (select purchase_rate from public.items where id = iid), 0)
$$;

-- ---------- 1. cash book ----------
create or replace function public.gl_from_cash(cb public.cash_book) returns bigint
language plpgsql security definer set search_path = public as $$
declare cash text := 'cash:' || cb.account_id; contra jsonb; c record; s record; orig bigint; amt numeric := abs(cb.amount); inn boolean := cb.amount > 0; adv numeric;
begin
  if cb.source_type = 'salary' then
    select advance_deduction into adv from public.payslips where id = cb.source_id;
    adv := coalesce(adv, 0);
    return public.gl_post(cb.txn_date, 'cash_book', cb.id::text, coalesce(cb.description, 'Salary') || coalesce(' · ' || cb.party, ''), jsonb_build_array(
      jsonb_build_object('acc','salaries','dr', amt + adv,'party',cb.party),
      jsonb_build_object('acc','staff_adv','cr', adv,'party',cb.party,'memo','Advance recovered'),
      jsonb_build_object('acc',cash,'cr', amt,'party',cb.party)));
  end if;
  if cb.source_type = 'reversal' then
    -- use the other side of the original posting
    select jl.account_id into orig from public.cash_book o
      join public.journal j on j.source = 'cash_book' and j.source_id = o.id::text
      join public.journal_lines jl on jl.journal_id = j.id and jl.account_id <> public.gl_acc(cash)
     where o.source_id = cb.source_id and o.source_type <> 'reversal' order by o.id, jl.id limit 1;
    contra := jsonb_build_object('account_id', coalesce(orig, public.gl_acc('suspense')));
  elsif cb.source_type = 'import_cost' then
    select head, claimable into c from public.import_costs where id = cb.source_id;
    contra := jsonb_build_object('acc', case when c.claimable and c.head = 'sales_tax' then 'input_tax' when c.claimable and c.head = 'income_tax' then 'wht_adv' else 'git' end);
  else
    contra := jsonb_build_object('acc', case cb.source_type when 'opening' then 'opening' when 'receipt' then 'ar' when 'expense' then 'expenses' when 'transfer' then 'cash_clear'
      when 'supplier_payment' then 'ap' when 'advance' then 'staff_adv' else 'suspense' end);
  end if;
  return public.gl_post(cb.txn_date, 'cash_book', cb.id::text, coalesce(cb.description, initcap(cb.source_type)) || coalesce(' · ' || cb.doc_no, ''), jsonb_build_array(
    jsonb_build_object('acc', cash, 'dr', case when inn then amt else 0 end, 'cr', case when inn then 0 else amt end, 'party', cb.party),
    contra || jsonb_build_object('dr', case when inn then 0 else amt end, 'cr', case when inn then amt else 0 end, 'party', cb.party)));
end $$;

create or replace function public.trg_gl_cash() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.gl_from_cash(new); return new; end $$;
drop trigger if exists gl_cash_book on public.cash_book;
create trigger gl_cash_book after insert on public.cash_book for each row execute function public.trg_gl_cash();

-- ---------- 2. sales invoices ----------
create or replace function public.gl_from_invoice(i public.sales_invoices) returns bigint
language plpgsql security definer set search_path = public as $$
declare pty text;
begin
  select name into pty from public.companies where id = i.company_id;
  return public.gl_post(i.inv_date, 'sales_invoice', i.id::text, 'Invoice ' || i.inv_no || ' · ' || pty, jsonb_build_array(
    jsonb_build_object('acc','ar','dr', i.total,'party',pty),
    jsonb_build_object('acc','sales','cr', i.subtotal - i.discount_amount,'party',pty),
    jsonb_build_object('acc','output_tax','cr', i.tax_amount,'party',pty)));
end $$;
create or replace function public.trg_gl_invoice() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.inv_no not like 'TMP-%' and new.status <> 'cancelled' then perform public.gl_from_invoice(new); end if;
  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then perform public.gl_reverse('sales_invoice', new.id::text, current_date, 'Invoice ' || new.inv_no || ' cancelled'); end if;
  return new;
end $$;
drop trigger if exists gl_sales_invoice on public.sales_invoices;
create trigger gl_sales_invoice after insert or update on public.sales_invoices for each row execute function public.trg_gl_invoice();

-- ---------- 3. supplier bills (on approval) ----------
create or replace function public.gl_from_bill(b public.supplier_bills) returns bigint
language plpgsql security definer set search_path = public as $$
declare pty text;
begin
  select name into pty from public.suppliers where id = b.supplier_id;
  return public.gl_post(coalesce(b.approved_at::date, b.bill_date), 'supplier_bill', b.id::text, 'Supplier bill ' || b.bill_no || ' · ' || pty, jsonb_build_array(
    jsonb_build_object('acc', case when b.po_id is not null then 'grni' else 'purchase_exp' end, 'dr', b.subtotal, 'party', pty),
    jsonb_build_object('acc','input_tax','dr', b.tax_amount,'party',pty),
    jsonb_build_object('acc','ap','cr', b.total,'party',pty)));
end $$;
create or replace function public.trg_gl_bill() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('approved','partial','paid') then perform public.gl_from_bill(new); end if;
  if tg_op = 'UPDATE' and new.status in ('cancelled','rejected') and old.status not in ('cancelled','rejected') then
    perform public.gl_reverse('supplier_bill', new.id::text, current_date, 'Bill ' || new.bill_no || ' ' || new.status); end if;
  return new;
end $$;
drop trigger if exists gl_supplier_bill on public.supplier_bills;
create trigger gl_supplier_bill after insert or update of status on public.supplier_bills for each row execute function public.trg_gl_bill();

-- ---------- 4. stock movements (deferred: lines + links exist at commit) ----------
create or replace function public.gl_from_move(mid uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare m public.stock_moves; v numeric; dr text; cr text; narr text;
begin
  select * into m from public.stock_moves where id = mid;
  if m.id is null or m.type = 'transfer' then return null; end if;
  if m.type = 'adjust' then
    select coalesce(sum(l.qty * coalesce(l.rate, public.item_avg_cost(l.item_id))), 0) into v from public.stock_move_lines l where l.move_id = mid;
    return public.gl_post(m.move_date, 'stock_move', mid::text, 'Stock adjustment ' || m.move_no || coalesce(' · ' || m.notes, ''), jsonb_build_array(
      jsonb_build_object('acc','inventory','dr', v), jsonb_build_object('acc','stock_adj','cr', v)));
  end if;
  if m.type = 'in' then
    select coalesce(sum(l.qty * coalesce(l.rate, public.item_avg_cost(l.item_id))), 0) into v from public.stock_move_lines l where l.move_id = mid;
    if exists (select 1 from public.po_receipts where move_id = mid) then cr := 'grni'; narr := 'Goods received against PO';
    elsif to_regclass('public.import_receipts') is not null and exists (select 1 from public.import_receipts where move_id = mid) then cr := 'git'; narr := 'Import received at landed cost';
    else cr := 'opening'; narr := 'Stock received without PO'; end if;
    return public.gl_post(m.move_date, 'stock_move', mid::text, narr || ' · ' || m.move_no || coalesce(' · ' || m.party, ''), jsonb_build_array(
      jsonb_build_object('acc','inventory','dr', v,'party',m.party), jsonb_build_object('acc',cr,'cr', v,'party',m.party)));
  end if;
  -- out: at average cost
  select coalesce(sum(l.qty * public.item_avg_cost(l.item_id)), 0) into v from public.stock_move_lines l where l.move_id = mid;
  if exists (select 1 from public.delivery_challans where move_id = mid) then dr := 'cogs'; narr := 'Cost of goods delivered';
  else dr := 'material_used'; narr := 'Material issued' || coalesce(' · project ' || m.project, ''); end if;
  return public.gl_post(m.move_date, 'stock_move', mid::text, narr || ' · ' || m.move_no || coalesce(' · ' || m.party, ''), jsonb_build_array(
    jsonb_build_object('acc',dr,'dr', v,'party',m.party,'memo',m.project), jsonb_build_object('acc','inventory','cr', v,'party',m.party)));
end $$;
create or replace function public.trg_gl_move() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform public.gl_from_move(new.id);
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform public.gl_reverse('stock_move', new.id::text, current_date, 'Movement ' || new.move_no || ' cancelled'); end if;
  return null;
end $$;
drop trigger if exists gl_stock_move on public.stock_moves;
create constraint trigger gl_stock_move after insert or update on public.stock_moves deferrable initially deferred for each row execute function public.trg_gl_move();

-- ---------- 5. Client Management cash (only if module 12 is installed) ----------
create or replace function public.gl_from_cm_cash(c public.cm_cash) returns bigint
language plpgsql security definer set search_path = public as $$
declare dr text; cr text;
begin
  dr := case c.kind when 'in' then 'cm_box' when 'out' then 'cm_expenses' when 'handover' then 'cm_float' when 'staff_expense' then 'cm_expenses' when 'staff_return' then 'cm_box' when 'collection' then 'cm_float' end;
  cr := case c.kind when 'in' then case when c.payment_id is not null then 'service_income' else 'other_income' end when 'out' then 'cm_box' when 'handover' then 'cm_box'
             when 'staff_expense' then 'cm_float' when 'staff_return' then 'cm_float' when 'collection' then 'service_income' end;
  if dr is null then return null; end if;
  return public.gl_post(c.entry_date, 'cm_cash', c.id::text, 'Client cash ' || c.entry_no || ' · ' || c.description, jsonb_build_array(
    jsonb_build_object('acc',dr,'dr', c.amount,'party',c.party,'memo',c.head), jsonb_build_object('acc',cr,'cr', c.amount,'party',c.party)));
end $$;
create or replace function public.trg_gl_cm_cash() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'posted' and (tg_op = 'INSERT' or old.status <> 'posted') then perform public.gl_from_cm_cash(new); end if;
  if tg_op = 'UPDATE' and old.status = 'posted' and new.status = 'cancelled' then perform public.gl_reverse('cm_cash', new.id::text, current_date, 'Client cash ' || new.entry_no || ' cancelled'); end if;
  return new;
end $$;
create or replace function public.gl_from_cm_payment(p public.cm_payments) returns bigint
language plpgsql security definer set search_path = public as $$
begin
  if p.mode <> 'online' then return null; end if;   -- cash payments come through the client cash book
  return public.gl_post(p.pay_date, 'cm_payment', p.id::text, 'Client payment online ' || p.receipt_no || coalesce(' · ' || p.channel, ''), jsonb_build_array(
    jsonb_build_object('acc','cm_online','dr', p.amount,'memo',p.reference), jsonb_build_object('acc','service_income','cr', p.amount)));
end $$;
create or replace function public.trg_gl_cm_payment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status = 'posted' then perform public.gl_from_cm_payment(new); end if;
  if tg_op = 'UPDATE' and old.status = 'posted' and new.status = 'cancelled' then perform public.gl_reverse('cm_payment', new.id::text, current_date, 'Client payment ' || new.receipt_no || ' cancelled'); end if;
  return new;
end $$;
do $$ begin
  if to_regclass('public.cm_cash') is not null then
    execute 'drop trigger if exists gl_cm_cash on public.cm_cash';
    execute 'create trigger gl_cm_cash after insert or update of status on public.cm_cash for each row execute function public.trg_gl_cm_cash()';
    execute 'drop trigger if exists gl_cm_payment on public.cm_payments';
    execute 'create trigger gl_cm_payment after insert or update of status on public.cm_payments for each row execute function public.trg_gl_cm_payment()';
  end if;
end $$;

-- ---------- manual journal voucher (adjustments) ----------
create or replace function public.post_manual_jv(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare d date := coalesce(nullif(p->>'jv_date','')::date, current_date); lk date; l jsonb; jid bigint; ls jsonb := '[]';
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can post journal vouchers.'; end if;
  if coalesce(trim(p->>'narration'),'') = '' then raise exception 'Write the narration (why this entry is made).'; end if;
  if d > current_date then raise exception 'Date cannot be in the future.'; end if;
  select nullif(value->>'lock_date','')::date into lk from public.app_settings where key = 'accounts';
  if lk is not null and d <= lk then raise exception 'Books are locked up to %. Use a later date.', to_char(lk, 'DD Mon YYYY'); end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if coalesce(nullif(l->>'debit','')::numeric, 0) = 0 and coalesce(nullif(l->>'credit','')::numeric, 0) = 0 then continue; end if;
    if coalesce(nullif(l->>'debit','')::numeric, 0) < 0 or coalesce(nullif(l->>'credit','')::numeric, 0) < 0 then raise exception 'Amounts cannot be negative.'; end if;
    if coalesce(nullif(l->>'debit','')::numeric, 0) > 0 and coalesce(nullif(l->>'credit','')::numeric, 0) > 0 then raise exception 'A line is either debit or credit, not both.'; end if;
    if not exists (select 1 from public.gl_accounts where id = (l->>'account_id')::int and active) then raise exception 'Choose an active account on every line.'; end if;
    if exists (select 1 from public.gl_accounts where id = (l->>'account_id')::int and cash_account_id is not null) then
      raise exception 'Cash and bank accounts move only through the cash book (receipts, payments, transfers).'; end if;
    ls := ls || jsonb_build_object('account_id', l->>'account_id', 'dr', l->>'debit', 'cr', l->>'credit', 'party', l->>'party', 'memo', l->>'memo');
  end loop;
  if jsonb_array_length(ls) < 2 then raise exception 'A voucher needs at least two lines.'; end if;
  jid := public.gl_post(d, 'manual', null, trim(p->>'narration'), ls, 'manual');
  return jid;
end $$;
grant execute on function public.post_manual_jv(jsonb) to authenticated;

create or replace function public.cancel_manual_jv(jid bigint, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare j public.journal; lk date; rid bigint;
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel vouchers.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into j from public.journal where id = jid for update;
  if j.id is null or j.kind <> 'manual' then raise exception 'Only manual vouchers can be cancelled here (automatic entries follow their documents).'; end if;
  if j.status <> 'posted' then raise exception 'Voucher is already cancelled.'; end if;
  select nullif(value->>'lock_date','')::date into lk from public.app_settings where key = 'accounts';
  insert into public.journal (jv_no, jv_date, kind, source, source_id, narration, reversal_of)
  values ('JV-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.jv_seq')::text, 4, '0'), greatest(current_date, coalesce(lk + 1, current_date)), 'manual', 'manual_rev', jid::text, 'Reversal of ' || j.jv_no || ': ' || reason, jid)
  returning id into rid;
  insert into public.journal_lines (journal_id, account_id, debit, credit, party, memo) select rid, account_id, credit, debit, party, memo from public.journal_lines where journal_id = jid;
  update public.journal set status = 'cancelled', cancel_reason = reason where id = jid;
end $$;
grant execute on function public.cancel_manual_jv(bigint, text) to authenticated;

create or replace function public.save_gl_account(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare aid int := nullif(p->>'id','')::int; a public.gl_accounts;
begin
  if public.access_level('accounts') < 4 then raise exception 'Only an Accounts Admin or Master Admin can change the chart of accounts.'; end if;
  if coalesce(trim(p->>'code'),'') = '' or coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the code and name.'; end if;
  if aid is null then
    insert into public.gl_accounts (code, name, type, grp) values (trim(p->>'code'), trim(p->>'name'), p->>'type', coalesce(nullif(trim(p->>'grp'),''), initcap(p->>'type'))) returning id into aid;
  else
    select * into a from public.gl_accounts where id = aid;
    if a.sys_key is not null and (p->>'type') is distinct from a.type then raise exception 'The type of a system account cannot change.'; end if;
    if a.cash_account_id is not null then raise exception 'Rename cash and bank accounts in Office Cash & Bank.'; end if;
    if coalesce((p->>'active')::boolean, true) = false and a.sys_key is not null then raise exception 'System accounts cannot be switched off.'; end if;
    update public.gl_accounts set code = trim(p->>'code'), name = trim(p->>'name'), type = p->>'type', grp = coalesce(nullif(trim(p->>'grp'),''), grp),
      active = coalesce((p->>'active')::boolean, active) where id = aid;
  end if;
  return aid;
end $$;
grant execute on function public.save_gl_account(jsonb) to authenticated;

create or replace function public.save_accounts_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('accounts') < 4 then raise exception 'Only an Accounts Admin or Master Admin can change accounts settings.'; end if;
  insert into public.app_settings (key, value) values ('accounts', v) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
grant execute on function public.save_accounts_settings(jsonb) to authenticated;

-- ---------- reports ----------
create or replace function public.gl_balances(d_from date, d_to date) returns table (
  account_id int, code text, name text, type text, grp text, opening numeric, debit numeric, credit numeric, closing numeric)
language sql stable security definer set search_path = public as $$
  select a.id, a.code, a.name, a.type, a.grp,
    coalesce(sum(jl.debit - jl.credit) filter (where j.jv_date < d_from), 0),
    coalesce(sum(jl.debit) filter (where j.jv_date between d_from and d_to), 0),
    coalesce(sum(jl.credit) filter (where j.jv_date between d_from and d_to), 0),
    coalesce(sum(jl.debit - jl.credit) filter (where j.jv_date <= d_to), 0)
  from public.gl_accounts a
  left join public.journal_lines jl on jl.account_id = a.id
  left join public.journal j on j.id = jl.journal_id
  where public.access_level('accounts') >= 1 or public.access_level('reports') >= 1
  group by a.id order by a.code
$$;
grant execute on function public.gl_balances(date, date) to authenticated;

create or replace function public.gl_ledger(acc int, d_from date, d_to date) returns table (
  line_id bigint, jv_no text, jv_date date, source text, narration text, party text, memo text, debit numeric, credit numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with op as (select coalesce(sum(jl.debit - jl.credit), 0) o from public.journal_lines jl join public.journal j on j.id = jl.journal_id where jl.account_id = acc and j.jv_date < d_from)
  select jl.id, j.jv_no, j.jv_date, j.source, j.narration, jl.party, jl.memo, jl.debit, jl.credit,
         op.o + sum(jl.debit - jl.credit) over (order by j.jv_date, j.id, jl.id)
  from public.journal_lines jl join public.journal j on j.id = jl.journal_id cross join op
  where jl.account_id = acc and j.jv_date between d_from and d_to and (public.access_level('accounts') >= 1 or public.access_level('reports') >= 1)
  order by j.jv_date, j.id, jl.id
$$;
grant execute on function public.gl_ledger(int, date, date) to authenticated;

-- sales tax and import tax summary for the return
create or replace function public.tax_summary(d_from date, d_to date) returns table (k text, label text, amount numeric)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'sales_value', 'Sales value excluding tax (invoices)', coalesce(sum(subtotal - discount_amount), 0) from public.sales_invoices where status <> 'cancelled' and inv_no not like 'TMP-%' and inv_date between d_from and d_to
    union all select 'output_tax', 'Output sales tax charged', coalesce(sum(tax_amount), 0) from public.sales_invoices where status <> 'cancelled' and inv_no not like 'TMP-%' and inv_date between d_from and d_to
    union all select 'input_tax_local', 'Input sales tax on supplier bills', coalesce(sum(tax_amount), 0) from public.supplier_bills where status in ('approved','partial','paid') and bill_date between d_from and d_to
    union all select 'input_tax_import', 'Input sales tax paid at import', coalesce(sum(amount), 0) from public.import_costs where status = 'paid' and head = 'sales_tax' and claimable and cost_date between d_from and d_to
    union all select 'wht_import', 'Income tax paid at import (adjustable)', coalesce(sum(amount), 0) from public.import_costs where status = 'paid' and head = 'income_tax' and claimable and cost_date between d_from and d_to
  ) x where public.access_level('accounts') >= 1
$$;
grant execute on function public.tax_summary(date, date) to authenticated;

-- bank reconciliation: tick lines that appear on the bank statement
create or replace function public.bank_clear(ids bigint[], d date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only accounts can reconcile the bank.'; end if;
  update public.cash_book set cleared_date = d where id = any(ids) and account_id in (select id from public.cash_accounts where kind = 'bank');
  get diagnostics n = row_count; return n;
end $$;
grant execute on function public.bank_clear(bigint[], date) to authenticated;
create or replace function public.bank_unclear(ids bigint[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can undo a reconciliation.'; end if;
  update public.cash_book set cleared_date = null where id = any(ids); get diagnostics n = row_count; return n;
end $$;
grant execute on function public.bank_unclear(bigint[]) to authenticated;

-- ---------- backfill history once (re-run safe: postings are unique per source) ----------
do $$
declare cb public.cash_book; si public.sales_invoices; sb public.supplier_bills; m public.stock_moves;
begin
  for cb in select * from public.cash_book order by id loop perform public.gl_from_cash(cb); end loop;
  for si in select * from public.sales_invoices where inv_no not like 'TMP-%' order by created_at loop
    perform public.gl_from_invoice(si);
    if si.status = 'cancelled' then perform public.gl_reverse('sales_invoice', si.id::text, si.inv_date, 'Invoice ' || si.inv_no || ' cancelled'); end if;
  end loop;
  for sb in select * from public.supplier_bills where status in ('approved','partial','paid') order by created_at loop perform public.gl_from_bill(sb); end loop;
  for m in select * from public.stock_moves order by created_at loop
    perform public.gl_from_move(m.id);
    if m.status = 'cancelled' then perform public.gl_reverse('stock_move', m.id::text, coalesce(m.cancelled_at::date, m.move_date), 'Movement ' || m.move_no || ' cancelled'); end if;
  end loop;
end $$;

-- Client Management history (only when module 12 is installed)
do $$
begin
  if to_regclass('public.cm_cash') is not null then
    execute $q$
      do $i$
      declare c public.cm_cash; p public.cm_payments;
      begin
        for c in select * from public.cm_cash where status in ('posted','cancelled') order by id loop   -- cancelled lines were posted before
          perform public.gl_from_cm_cash(c);
          if c.status = 'cancelled' then perform public.gl_reverse('cm_cash', c.id::text, c.entry_date, 'Client cash ' || c.entry_no || ' cancelled'); end if;
        end loop;
        for p in select * from public.cm_payments order by created_at loop
          perform public.gl_from_cm_payment(p);
          if p.status = 'cancelled' then perform public.gl_reverse('cm_payment', p.id::text, p.pay_date, 'Client payment ' || p.receipt_no || ' cancelled'); end if;
        end loop;
      end $i$;
    $q$;
  end if;
end $$;
