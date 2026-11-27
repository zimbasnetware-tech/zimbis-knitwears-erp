-- =====================================================================
--  ASG ERP · 19 — CEO dashboard + report helpers
--  ceo_dashboard(): the whole company on one screen (cash and bank, receivables, payables,
--  sales and profit trend, stock value by store, projects, complaints, warranties, tenders,
--  imports, people, pipeline, alerts). For Master Admin and 'reports' users.
--  stock_valuation(): item × store quantity at average cost.
--  Re-run safe.
-- =====================================================================

create or replace function public.stock_valuation() returns table (item_id uuid, item_code text, item text, unit text, store_id int, store text, qty numeric, avg_cost numeric, value numeric)
language sql stable security definer set search_path = public as $$
  select b.item_id, i.item_code, i.name, i.unit, b.store_id, s.name, b.qty, public.item_avg_cost(b.item_id), round(b.qty * public.item_avg_cost(b.item_id), 2)
  from public.stock_balance b join public.items i on i.id = b.item_id join public.stores s on s.id = b.store_id
  where b.qty <> 0 and (public.access_level('store') >= 3 or public.access_level('accounts') >= 1 or public.access_level('reports') >= 1)
  order by s.name, i.name
$$;
grant execute on function public.stock_valuation() to authenticated;

create or replace function public.ceo_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb := '{}'; m0 date := date_trunc('month', current_date)::date; lm0 date := (date_trunc('month', current_date) - interval '1 month')::date;
  fy0 date := make_date(extract(year from current_date)::int - case when extract(month from current_date) < 7 then 1 else 0 end, 7, 1); x jsonb;
begin
  if public.access_level('reports') < 1 then raise exception 'The CEO dashboard needs Reports access.'; end if;
  -- money
  select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'kind', a.kind, 'balance', coalesce(b.bal, 0)) order by a.id), '[]') into x
    from public.cash_accounts a left join (select account_id, sum(amount) bal from public.cash_book group by 1) b on b.account_id = a.id where a.active;
  r := r || jsonb_build_object('cash', x, 'cash_total', (select coalesce(sum((e->>'balance')::numeric), 0) from jsonb_array_elements(x) e));
  r := r || jsonb_build_object('client_box', coalesce((select sum(case when kind in ('in','staff_return') then amount when kind in ('out','handover') then -amount else 0 end) from public.cm_cash where status = 'posted'), 0),
    'staff_floats', coalesce((select sum(case when kind in ('handover','collection') then amount when kind in ('staff_expense','staff_return') then -amount else 0 end) from public.cm_cash where status = 'posted'), 0));
  select jsonb_build_object('receivable', coalesce(sum(balance), 0), 'receivable_overdue', coalesce(sum(balance) filter (where days_overdue > 0), 0), 'receivable_overdue_count', count(*) filter (where days_overdue > 0))
    into x from public.sales_receivables();
  r := r || x || jsonb_build_object('cm_dues', coalesce((select sum(greatest(balance, 0)) from public.cm_dues()), 0),
    'advances_unapplied', coalesce((select sum(amount) from public.unapplied_receipts()), 0));
  select jsonb_build_object('payable', coalesce(sum(balance), 0), 'payable_overdue', coalesce(sum(balance) filter (where days_overdue > 0), 0)) into x from public.payables();
  r := r || x;
  -- sales / purchases trend (12 months, excluding tax)
  select coalesce(jsonb_agg(jsonb_build_object('month', to_char(mo, 'YYYY-MM'), 'sales', s, 'purchases', p, 'cm', c) order by mo), '[]') into x from (
    select g.mo,
      coalesce((select sum(subtotal - discount_amount) from public.sales_invoices where status <> 'cancelled' and inv_no not like 'TMP-%' and date_trunc('month', inv_date) = g.mo), 0) s,
      coalesce((select sum(subtotal) from public.supplier_bills where status in ('approved','partial','paid') and date_trunc('month', bill_date) = g.mo), 0)
        + coalesce((select sum(amount) from public.import_costs where status = 'paid' and not claimable and date_trunc('month', cost_date) = g.mo), 0) p,
      coalesce((select sum(amount) from public.cm_payments where status = 'posted' and date_trunc('month', pay_date) = g.mo), 0) c
    from generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month') g(mo)) t;
  r := r || jsonb_build_object('trend', x,
    'sales_month', coalesce((select sum(subtotal - discount_amount) from public.sales_invoices where status <> 'cancelled' and inv_no not like 'TMP-%' and inv_date >= m0), 0),
    'sales_last_month', coalesce((select sum(subtotal - discount_amount) from public.sales_invoices where status <> 'cancelled' and inv_no not like 'TMP-%' and inv_date >= lm0 and inv_date < m0), 0),
    'cm_collected_month', coalesce((select sum(amount) from public.cm_payments where status = 'posted' and pay_date >= m0), 0));
  -- profit from the general ledger
  r := r || jsonb_build_object(
    'profit_month', coalesce((select -sum(closing - opening) from public.gl_balances(m0, current_date) where type in ('income','expense')), 0),
    'profit_fy', coalesce((select -sum(closing - opening) from public.gl_balances(fy0, current_date) where type in ('income','expense')), 0),
    'revenue_fy', coalesce((select sum(credit - debit) from public.gl_balances(fy0, current_date) where type = 'income'), 0), 'fy_start', fy0);
  -- stock by store at average cost
  select coalesce(jsonb_agg(jsonb_build_object('store', store, 'value', round(v, 2)) order by v desc), '[]') into x
    from (select s.name store, sum(b.qty * public.item_avg_cost(b.item_id)) v from public.stock_balance b join public.stores s on s.id = b.store_id where b.qty > 0 group by s.name) t;
  r := r || jsonb_build_object('stock', x, 'stock_value', (select coalesce(sum((e->>'value')::numeric), 0) from jsonb_array_elements(x) e),
    'low_stock', (select count(*) from public.items i where i.active and i.min_level > 0 and coalesce((select sum(qty) from public.stock_balance where item_id = i.id), 0) < i.min_level),
    'gate_pass_overdue', (select count(*) from public.gate_passes where returnable and status = 'exited' and expected_return < current_date));
  -- projects
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'status', p.status, 'end_date', p.end_date, 'value', p.value,
           'progress', (public.project_summary(p.id)->>'progress')::numeric, 'cost', (public.project_summary(p.id)->>'cost')::numeric,
           'profit_expected', (public.project_summary(p.id)->>'profit_expected')::numeric) order by p.end_date nulls last), '[]') into x
    from public.projects p where p.status in ('planning','active','on_hold');
  r := r || jsonb_build_object('projects', x);
  -- service / clients
  r := r || jsonb_build_object(
    'open_complaints', (select count(*) from public.cm_complaints where status in ('new','in_progress')) + (select count(*) from public.service_tickets where status in ('open','assigned','in_progress','on_hold')),
    'complaints_today', (select count(*) from public.cm_complaints where created_at::date = current_date),
    'warranty_expiring', (select count(*) from public.cm_systems where active and install_date is not null
                            and (install_date + make_interval(months => warranty_months))::date between current_date and current_date + 30),
    'clients_in_service', (select count(*) from public.cm_clients where status = 'active'));
  -- tenders, imports, people, pipeline
  r := r || jsonb_build_object(
    'tenders_due', (select count(*) from public.tenders where status in ('identified','preparing') and deadline::date - current_date between 0 and 7),
    'tenders_open', (select count(*) from public.tenders where status in ('identified','preparing','submitted')),
    'tender_win_rate', (select case when count(*) > 0 then round(100.0 * count(*) filter (where status = 'won') / count(*)) end from public.tenders where status in ('won','lost')),
    'imports_transit', (select count(*) from public.import_files where status = 'shipped'),
    'imports_port', (select count(*) from public.import_files where status = 'arrived'),
    'employees', (select count(*) from public.employees where status = 'active'),
    'present_today', (select count(*) from public.attendance where att_date = current_date and status in ('present','half_day')),
    'payroll_last', coalesce((select total_net from public.payroll_runs where status in ('approved','paid') order by month desc limit 1), 0),
    'leads_open', (select count(*) from public.leads where status = 'open'),
    'pipeline_value', coalesce((select sum(est_value) from public.leads where status = 'open'), 0),
    'hot_leads', (select count(*) from public.leads where status = 'open' and priority in ('hot','high')),
    'quotes_pending', (select count(*) from public.quotations where status = 'sent'),
    'claims_to_pay', coalesce((select sum(amount) from public.expense_claims where status = 'approved'), 0));
  select coalesce(jsonb_agg(to_jsonb(a) order by a.due), '[]') into x from (select * from public.upcoming_alerts(14) limit 12) a;
  r := r || jsonb_build_object('alerts', x, 'as_of', now());
  return r;
end $$;
grant execute on function public.ceo_dashboard() to authenticated;
