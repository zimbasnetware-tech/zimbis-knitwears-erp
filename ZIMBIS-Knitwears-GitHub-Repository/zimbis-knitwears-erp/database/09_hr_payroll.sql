-- =====================================================================
--  ASG ERP · 09 — HR: employees (unlimited), departments, sites,
--  attendance, advances, payroll + payslips.
--  Money that leaves the company (advance paid, salary paid) posts to the
--  cash book automatically through cash_post() (from 08).
--  Access: module 'hr'      → employees, attendance, approve advances
--          module 'payroll' → generate / approve payroll
--          module 'accounts'→ pay advances and salaries (cashier)
--  Re-run safe. Writes only through functions.
-- =====================================================================

create table if not exists public.departments (
  id serial primary key, name text not null unique, active boolean not null default true
);
create table if not exists public.work_sites (
  id serial primary key, name text not null unique, address text, active boolean not null default true
);
-- departments and sites are added by the company itself (no fixed list)

create sequence if not exists public.emp_seq;
create table if not exists public.employees (
  id               uuid primary key default gen_random_uuid(),
  emp_code         text not null unique default ('EMP-' || lpad(nextval('public.emp_seq')::text, 4, '0')),
  full_name        text not null,
  father_name      text,
  cnic             text,
  phone            text,
  emergency_phone  text,
  address          text,
  department_id    int references public.departments(id),
  designation      text,
  site_id          int references public.work_sites(id),
  join_date        date not null default current_date,
  employment_type  text not null default 'permanent' check (employment_type in ('permanent','contract','probation','daily_wage')),
  salary_type      text not null default 'monthly' check (salary_type in ('monthly','daily')),
  basic_salary     numeric(12,2) not null default 0,      -- monthly staff
  house_rent       numeric(12,2) not null default 0,
  conveyance       numeric(12,2) not null default 0,
  other_allowance  numeric(12,2) not null default 0,
  daily_rate       numeric(12,2) not null default 0,      -- daily wage staff
  overtime_rate    numeric(12,2),                         -- per hour; empty = auto from salary
  bank_name        text,
  bank_account     text,
  profile_id       uuid unique references public.profiles(id) on delete set null,   -- ERP login (optional)
  status           text not null default 'active' check (status in ('active','left')),
  leave_date       date,
  notes            text,
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists employees_cnic_unique on public.employees (regexp_replace(cnic, '\D', '', 'g')) where coalesce(cnic, '') <> '';

create table if not exists public.attendance (
  id            bigserial primary key,
  employee_id   uuid not null references public.employees(id) on delete cascade,
  att_date      date not null,
  status        text not null check (status in ('present','absent','leave','half_day','holiday','off')),
  late_minutes  int not null default 0 check (late_minutes >= 0),
  ot_hours      numeric(5,2) not null default 0 check (ot_hours >= 0 and ot_hours <= 16),
  site_id       int references public.work_sites(id),
  remarks       text,
  marked_by     uuid references public.profiles(id) default auth.uid(),
  marked_at     timestamptz not null default now(),
  unique (employee_id, att_date)
);
create index if not exists attendance_date_idx on public.attendance (att_date);

create sequence if not exists public.adv_seq;
create table if not exists public.salary_advances (
  id            uuid primary key default gen_random_uuid(),
  adv_no        text not null unique,
  employee_id   uuid not null references public.employees(id),
  req_date      date not null default current_date,
  amount        numeric(12,2) not null check (amount > 0),
  installment   numeric(12,2) not null check (installment > 0),     -- deducted per payroll
  reason        text,
  status        text not null default 'requested' check (status in ('requested','approved','rejected','paid','recovered')),
  recovered     numeric(12,2) not null default 0,
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  decision_note text,
  paid_account  int references public.cash_accounts(id),
  paid_at       timestamptz,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);

create table if not exists public.payroll_runs (
  id           uuid primary key default gen_random_uuid(),
  month        date not null unique check (extract(day from month) = 1),
  status       text not null default 'draft' check (status in ('draft','approved','paid')),
  total_gross  numeric(16,2) not null default 0,
  total_net    numeric(16,2) not null default 0,
  generated_by uuid references public.profiles(id) default auth.uid(),
  generated_at timestamptz not null default now(),
  approved_by  uuid references public.profiles(id),
  approved_at  timestamptz
);

create table if not exists public.payslips (
  id                 uuid primary key default gen_random_uuid(),
  run_id             uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id        uuid not null references public.employees(id),
  salary_type        text not null,
  days_in_month      int not null,
  present            numeric(5,1) not null default 0,
  absent             numeric(5,1) not null default 0,
  leave              numeric(5,1) not null default 0,
  half_day           numeric(5,1) not null default 0,
  holiday_off        numeric(5,1) not null default 0,
  unmarked           int not null default 0,
  late_count         int not null default 0,
  ot_hours           numeric(6,2) not null default 0,
  basic              numeric(12,2) not null default 0,
  allowances         numeric(12,2) not null default 0,
  gross              numeric(12,2) not null default 0,     -- full month (or days x rate)
  absent_deduction   numeric(12,2) not null default 0,
  late_deduction     numeric(12,2) not null default 0,
  ot_amount          numeric(12,2) not null default 0,
  advance_deduction  numeric(12,2) not null default 0,
  other_deduction    numeric(12,2) not null default 0,
  other_addition     numeric(12,2) not null default 0,
  adjust_note        text,
  net                numeric(12,2) not null default 0,
  paid               boolean not null default false,
  paid_account       int references public.cash_accounts(id),
  paid_at            timestamptz,
  unique (run_id, employee_id)
);

insert into public.app_settings (key, value) values ('hr', jsonb_build_object(
  'working_days', 26, 'weekly_off', 'Sunday', 'late_grace_minutes', 15, 'lates_per_absent', 3,
  'ot_multiplier', 1, 'work_hours_per_day', 8, 'salary_day', 7,
  'deduct_absent', true, 'deduct_late', true, 'pay_overtime', true, 'half_day_factor', 0.5
)) on conflict (key) do nothing;
-- all HR rules are editable from the app (HR settings) — these are only starting values

create or replace function public.save_hr_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_master() or public.access_level('hr') >= 4) then raise exception 'Only an HR Admin or Master Admin can change HR rules.'; end if;
  if coalesce((v->>'working_days')::numeric, 0) not between 1 and 31 then raise exception 'Working days must be between 1 and 31.'; end if;
  if coalesce((v->>'work_hours_per_day')::numeric, 0) not between 1 and 24 then raise exception 'Work hours per day must be between 1 and 24.'; end if;
  if coalesce((v->>'half_day_factor')::numeric, -1) not between 0 and 1 then raise exception 'Half day deduction must be between 0 and 1.'; end if;
  if coalesce((v->>'late_grace_minutes')::int, -1) < 0 or coalesce((v->>'lates_per_absent')::int, -1) < 0 or coalesce((v->>'ot_multiplier')::numeric, -1) < 0 then
    raise exception 'Values cannot be negative.'; end if;
  insert into public.app_settings (key, value) values ('hr', v)
  on conflict (key) do update set value = excluded.value, updated_by = auth.uid(), updated_at = now();
end $$;
grant execute on function public.save_hr_settings(jsonb) to authenticated;

-- cash book source type for salary / advance already allowed in 08 ('salary','advance')

-- ---------- RLS ----------
alter table public.departments     enable row level security;
alter table public.work_sites      enable row level security;
alter table public.employees       enable row level security;
alter table public.attendance      enable row level security;
alter table public.salary_advances enable row level security;
alter table public.payroll_runs    enable row level security;
alter table public.payslips        enable row level security;

create or replace function public.my_employee_id() returns uuid
language sql stable security definer set search_path = public as $$ select id from public.employees where profile_id = auth.uid() $$;
create or replace function public.has_my_payslip(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payslips s where s.run_id = rid and s.employee_id = public.my_employee_id()) $$;
create or replace function public.run_released(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payroll_runs r where r.id = rid and r.status <> 'draft') $$;
create or replace function public.hr_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'hr' $$;

drop policy if exists dept_read on public.departments;
create policy dept_read on public.departments for select to authenticated using (public.is_approved());
drop policy if exists dept_write on public.departments;
create policy dept_write on public.departments for all to authenticated using (public.access_level('hr') >= 3) with check (public.access_level('hr') >= 3);
drop policy if exists site_read on public.work_sites;
create policy site_read on public.work_sites for select to authenticated using (public.is_approved());
drop policy if exists site_write on public.work_sites;
create policy site_write on public.work_sites for all to authenticated using (public.access_level('hr') >= 3) with check (public.access_level('hr') >= 3);

drop policy if exists emp_read on public.employees;
create policy emp_read on public.employees for select to authenticated
  using (public.access_level('hr') >= 1 or public.access_level('payroll') >= 1 or public.access_level('accounts') >= 2 or profile_id = auth.uid());
drop policy if exists att_read on public.attendance;
create policy att_read on public.attendance for select to authenticated
  using (public.access_level('hr') >= 1 or public.access_level('payroll') >= 1 or employee_id = public.my_employee_id());
drop policy if exists adv_read on public.salary_advances;
create policy adv_read on public.salary_advances for select to authenticated
  using (public.access_level('hr') >= 1 or public.access_level('payroll') >= 1 or public.access_level('accounts') >= 2 or employee_id = public.my_employee_id());
drop policy if exists run_read on public.payroll_runs;
create policy run_read on public.payroll_runs for select to authenticated
  using (public.access_level('payroll') >= 1 or public.access_level('accounts') >= 2 or public.has_my_payslip(id));
drop policy if exists slip_read on public.payslips;
create policy slip_read on public.payslips for select to authenticated
  using (public.access_level('payroll') >= 1 or public.access_level('accounts') >= 2
         or (employee_id = public.my_employee_id() and public.run_released(run_id)));

drop trigger if exists trg_emp_touch on public.employees;
create trigger trg_emp_touch before update on public.employees for each row execute function public.touch_updated_at();
drop trigger if exists audit_employees on public.employees;
create trigger audit_employees after insert or update or delete on public.employees for each row execute function public.log_change();
drop trigger if exists audit_payslips on public.payslips;
create trigger audit_payslips after update on public.payslips for each row execute function public.log_change();
drop trigger if exists audit_advances on public.salary_advances;
create trigger audit_advances after insert or update on public.salary_advances for each row execute function public.log_change();

-- ---------- employees ----------
create or replace function public.save_employee(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid := nullif(p->>'id','')::uuid; sal_ok boolean := public.access_level('payroll') >= 3 or public.access_level('hr') >= 4;
  e public.employees; is_new boolean := false;
begin
  if public.access_level('hr') < 2 then raise exception 'You do not have permission to add or edit employees (HR user level needed).'; end if;
  if coalesce(trim(p->>'full_name'),'') = '' then raise exception 'Enter the employee name.'; end if;
  if eid is null then
    insert into public.employees (full_name) values (trim(p->>'full_name')) returning * into e;
    eid := e.id; is_new := true;
  else
    select * into e from public.employees where id = eid for update;
    if e.id is null then raise exception 'Employee not found.'; end if;
  end if;
  begin
  update public.employees set
    full_name = trim(p->>'full_name'), father_name = p->>'father_name', cnic = nullif(trim(p->>'cnic'),''), phone = p->>'phone',
    emergency_phone = p->>'emergency_phone', address = p->>'address', department_id = nullif(p->>'department_id','')::int,
    designation = p->>'designation', site_id = nullif(p->>'site_id','')::int,
    join_date = coalesce(nullif(p->>'join_date','')::date, join_date),
    employment_type = coalesce(nullif(p->>'employment_type',''), employment_type),
    bank_name = p->>'bank_name', bank_account = p->>'bank_account', notes = p->>'notes',
    status = coalesce(nullif(p->>'status',''), status),
    leave_date = case when coalesce(nullif(p->>'status',''), status) = 'left' then coalesce(nullif(p->>'leave_date','')::date, leave_date, current_date) else null end,
    profile_id = case when public.access_level('hr') >= 3 then nullif(p->>'profile_id','')::uuid else profile_id end
  where id = eid;
  exception when unique_violation then
    if sqlerrm like '%cnic%' then raise exception 'An employee with this CNIC already exists.'; end if;
    if sqlerrm like '%profile%' then raise exception 'This ERP login is already linked to another employee.'; end if;
    raise;
  end;
  -- salary fields: only payroll manager / HR admin (or on create by HR user, so a new employee can be set up in one go)
  if sal_ok or is_new then
    update public.employees set
      salary_type = coalesce(nullif(p->>'salary_type',''), salary_type),
      basic_salary = coalesce(nullif(p->>'basic_salary','')::numeric, basic_salary),
      house_rent = coalesce(nullif(p->>'house_rent','')::numeric, house_rent),
      conveyance = coalesce(nullif(p->>'conveyance','')::numeric, conveyance),
      other_allowance = coalesce(nullif(p->>'other_allowance','')::numeric, other_allowance),
      daily_rate = coalesce(nullif(p->>'daily_rate','')::numeric, daily_rate),
      overtime_rate = nullif(p->>'overtime_rate','')::numeric
    where id = eid;
  end if;
  if exists (select 1 from public.employees where id = eid and (basic_salary < 0 or daily_rate < 0 or house_rent < 0 or conveyance < 0 or other_allowance < 0)) then
    raise exception 'Salary amounts cannot be negative.'; end if;
  return eid;
end $$;
grant execute on function public.save_employee(jsonb) to authenticated;

-- ---------- attendance (bulk for one day) ----------
-- rows: [{employee_id, status, late_minutes, ot_hours, site_id, remarks}]
create or replace function public.mark_attendance(d date, rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0;
begin
  if public.access_level('hr') < 2 then raise exception 'You do not have permission to mark attendance (HR user level needed).'; end if;
  if d > current_date then raise exception 'Cannot mark attendance for a future date.'; end if;
  if exists (select 1 from public.payroll_runs where month = date_trunc('month', d)::date and status <> 'draft') then
    raise exception 'Payroll for % is already approved. Attendance for that month is locked.', to_char(d, 'Mon YYYY'); end if;
  for r in select * from jsonb_array_elements(rows) loop
    if coalesce(r->>'status','') = '' then
      delete from public.attendance where employee_id = (r->>'employee_id')::uuid and att_date = d;
      continue;
    end if;
    insert into public.attendance (employee_id, att_date, status, late_minutes, ot_hours, site_id, remarks)
    values ((r->>'employee_id')::uuid, d, r->>'status', coalesce(nullif(r->>'late_minutes','')::int, 0), coalesce(nullif(r->>'ot_hours','')::numeric, 0),
            nullif(r->>'site_id','')::int, nullif(r->>'remarks',''))
    on conflict (employee_id, att_date) do update set status = excluded.status, late_minutes = excluded.late_minutes, ot_hours = excluded.ot_hours,
      site_id = excluded.site_id, remarks = excluded.remarks, marked_by = auth.uid(), marked_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.mark_attendance(date, jsonb) to authenticated;

-- ---------- advances ----------
create or replace function public.request_advance(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare aid uuid; emp uuid := coalesce(nullif(p->>'employee_id','')::uuid, public.my_employee_id());
begin
  if emp is null then raise exception 'Choose the employee.'; end if;
  if emp is distinct from public.my_employee_id() and public.access_level('hr') < 2 then raise exception 'You can request an advance only for yourself.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  if coalesce(nullif(p->>'installment','')::numeric, (p->>'amount')::numeric) > (p->>'amount')::numeric then raise exception 'Monthly installment cannot be more than the advance.'; end if;
  if exists (select 1 from public.salary_advances where employee_id = emp and status in ('requested','approved')) then
    raise exception 'This employee already has an advance waiting for approval or payment.'; end if;
  insert into public.salary_advances (adv_no, employee_id, amount, installment, reason)
  values ('ADV-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.adv_seq')::text, 4, '0'), emp, (p->>'amount')::numeric,
          coalesce(nullif(p->>'installment','')::numeric, (p->>'amount')::numeric), p->>'reason')
  returning id into aid;
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, 'advance_request', 'Advance request: ' || (select full_name from public.employees where id = emp), 'Rs ' || to_char((p->>'amount')::numeric, 'FM999,999,990') || coalesce(' · ' || (p->>'reason'), ''), '/advances', aid
  from public.profiles pr where pr.active and pr.status = 'approved' and pr.id is distinct from auth.uid()
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'hr' and ua.level in ('manager','admin')));
  return aid;
end $$;
grant execute on function public.request_advance(jsonb) to authenticated;

create or replace function public.decide_advance(aid uuid, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a public.salary_advances;
begin
  if public.access_level('hr') < 3 then raise exception 'Only an HR Manager can approve advances.'; end if;
  select * into a from public.salary_advances where id = aid for update;
  if a.id is null or a.status <> 'requested' then raise exception 'This advance is not waiting for approval.'; end if;
  if a.employee_id = public.my_employee_id() and not public.is_master() then raise exception 'You cannot approve your own advance.'; end if;
  if not approve and coalesce(trim(note),'') = '' then raise exception 'Give a reason for rejecting.'; end if;
  update public.salary_advances set status = case when approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = note where id = aid;
end $$;
grant execute on function public.decide_advance(uuid, boolean, text) to authenticated;

create or replace function public.pay_advance(aid uuid, acc int) returns void
language plpgsql security definer set search_path = public as $$
declare a public.salary_advances; nm text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay advances.'; end if;
  select * into a from public.salary_advances where id = aid for update;
  if a.id is null or a.status <> 'approved' then raise exception 'Only an approved advance can be paid.'; end if;
  select full_name into nm from public.employees where id = a.employee_id;
  perform public.cash_post(acc, current_date, -a.amount, 'advance', a.id, a.adv_no, nm, 'Salary advance · ' || coalesce(a.reason, ''));
  update public.salary_advances set status = 'paid', paid_account = acc, paid_at = now() where id = aid;
end $$;
grant execute on function public.pay_advance(uuid, int) to authenticated;

-- ---------- payroll ----------
create or replace function public.generate_payroll(m date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  mon date := date_trunc('month', m)::date; mend date := (date_trunc('month', m) + interval '1 month - 1 day')::date;
  run public.payroll_runs; e public.employees; dim int; wd numeric := coalesce(public.hr_setting('working_days')::numeric, 26);
  grace int := coalesce(public.hr_setting('late_grace_minutes')::int, 15); lpa int := coalesce(public.hr_setting('lates_per_absent')::int, 3);
  hdf numeric := coalesce(public.hr_setting('half_day_factor')::numeric, 0.5);
  d_abs boolean := coalesce(public.hr_setting('deduct_absent')::boolean, true);
  d_late boolean := coalesce(public.hr_setting('deduct_late')::boolean, true);
  p_ot boolean := coalesce(public.hr_setting('pay_overtime')::boolean, true);
  otm numeric := coalesce(public.hr_setting('ot_multiplier')::numeric, 1); whd numeric := coalesce(public.hr_setting('work_hours_per_day')::numeric, 8);
  pr numeric; ab numeric; lv numeric; hd numeric; ho numeric; marked int; lates int; ot numeric;
  allow numeric; gross numeric; perday numeric; absded numeric; lateded numeric; otamt numeric; adv numeric; adv_left numeric; net numeric;
  s_from date; s_to date; span int;
begin
  if public.access_level('payroll') < 3 then raise exception 'Only a Payroll Manager can generate payroll.'; end if;
  if mon > date_trunc('month', current_date)::date then raise exception 'Cannot generate payroll for a future month.'; end if;
  select * into run from public.payroll_runs where month = mon for update;
  if run.id is not null and run.status <> 'draft' then raise exception 'Payroll for % is already %.', to_char(mon, 'Mon YYYY'), run.status; end if;
  if run.id is null then insert into public.payroll_runs (month) values (mon) returning * into run;
  else delete from public.payslips where run_id = run.id; update public.payroll_runs set generated_by = auth.uid(), generated_at = now() where id = run.id; end if;
  dim := extract(day from mend)::int;

  for e in select * from public.employees
           where join_date <= mend and (status = 'active' or (status = 'left' and leave_date >= mon)) order by emp_code loop
    s_from := greatest(mon, e.join_date); s_to := least(mend, coalesce(case when e.status = 'left' then e.leave_date end, mend));
    span := (s_to - s_from) + 1;
    select coalesce(sum(case when status = 'present' then 1 end), 0), coalesce(sum(case when status = 'absent' then 1 end), 0),
           coalesce(sum(case when status = 'leave' then 1 end), 0), coalesce(sum(case when status = 'half_day' then 1 end), 0),
           coalesce(sum(case when status in ('holiday','off') then 1 end), 0), count(*),
           coalesce(sum(case when late_minutes > grace and status in ('present','half_day') then 1 end), 0), coalesce(sum(ot_hours), 0)
      into pr, ab, lv, hd, ho, marked, lates, ot
      from public.attendance where employee_id = e.id and att_date between s_from and s_to;

    allow := e.house_rent + e.conveyance + e.other_allowance;
    if e.salary_type = 'daily' then
      gross := round(e.daily_rate * (pr + hd * (1 - hdf)), 2);     -- daily wage: paid only for days worked
      perday := e.daily_rate;
      absded := 0;
      lateded := case when d_late and lpa > 0 then round(perday * floor(lates / lpa::numeric), 2) else 0 end;
      otamt := case when p_ot then round(ot * coalesce(e.overtime_rate, perday / whd * otm), 2) else 0 end;
    else
      gross := e.basic_salary + allow;
      perday := gross / wd;
      -- joined / left mid-month: pay only the days in employment
      if span < dim then gross := round(gross * span / dim, 2); end if;
      absded := case when d_abs then round(perday * (ab + hd * hdf), 2) else 0 end;
      lateded := case when d_late and lpa > 0 then round(perday * floor(lates / lpa::numeric), 2) else 0 end;
      otamt := case when p_ot then round(ot * coalesce(e.overtime_rate, perday / whd * otm), 2) else 0 end;
    end if;
    -- advance installments (paid advances, still to recover)
    adv := 0;
    for adv_left in select least(a.installment, a.amount - a.recovered) from public.salary_advances a
                    where a.employee_id = e.id and a.status = 'paid' and a.paid_at::date <= mend loop
      adv := adv + adv_left;
    end loop;
    net := gross - absded - lateded + otamt;
    adv := least(adv, greatest(net, 0));
    net := net - adv;
    insert into public.payslips (run_id, employee_id, salary_type, days_in_month, present, absent, leave, half_day, holiday_off, unmarked, late_count, ot_hours,
                                 basic, allowances, gross, absent_deduction, late_deduction, ot_amount, advance_deduction, net)
    values (run.id, e.id, e.salary_type, dim, pr, ab, lv, hd, ho, greatest((least(s_to, current_date) - s_from + 1) - marked, 0), lates, ot,
            case when e.salary_type = 'daily' then e.daily_rate else e.basic_salary end, allow, gross, absded, lateded, otamt, adv, greatest(net, 0));
  end loop;
  update public.payroll_runs set total_gross = (select coalesce(sum(ps.gross + ps.ot_amount + ps.other_addition), 0) from public.payslips ps where ps.run_id = run.id),
         total_net = (select coalesce(sum(ps.net), 0) from public.payslips ps where ps.run_id = run.id) where id = run.id;
  return run.id;
end $$;
grant execute on function public.generate_payroll(date) to authenticated;

-- manual adjustment on a draft payslip (bonus / other deduction) with note
create or replace function public.adjust_payslip(sid uuid, addition numeric, deduction numeric, note text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.payslips; r public.payroll_runs;
begin
  if public.access_level('payroll') < 3 then raise exception 'Only a Payroll Manager can adjust payslips.'; end if;
  select * into s from public.payslips where id = sid for update;
  select * into r from public.payroll_runs where id = s.run_id;
  if r.status <> 'draft' then raise exception 'Payroll is already approved. Adjustments are locked.'; end if;
  if coalesce(addition,0) < 0 or coalesce(deduction,0) < 0 then raise exception 'Amounts cannot be negative.'; end if;
  if (coalesce(addition,0) > 0 or coalesce(deduction,0) > 0) and coalesce(trim(note),'') = '' then raise exception 'Write the reason for the adjustment.'; end if;
  update public.payslips set other_addition = coalesce(addition,0), other_deduction = coalesce(deduction,0), adjust_note = note,
         net = greatest(gross - absent_deduction - late_deduction + ot_amount + coalesce(addition,0) - coalesce(deduction,0) - advance_deduction, 0)
  where id = sid;
  update public.payroll_runs set total_gross = (select coalesce(sum(ps.gross + ps.ot_amount + ps.other_addition), 0) from public.payslips ps where ps.run_id = r.id),
         total_net = (select coalesce(sum(ps.net), 0) from public.payslips ps where ps.run_id = r.id) where id = r.id;
end $$;
grant execute on function public.adjust_payslip(uuid, numeric, numeric, text) to authenticated;

create or replace function public.approve_payroll(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.payroll_runs;
begin
  if public.access_level('payroll') < 4 then raise exception 'Only a Payroll Admin or Master Admin can approve payroll.'; end if;
  select * into r from public.payroll_runs where id = rid for update;
  if r.id is null or r.status <> 'draft' then raise exception 'Only a draft payroll can be approved.'; end if;
  if r.generated_by = auth.uid() and not public.is_master() then raise exception 'The person who generated payroll cannot approve it.'; end if;
  if (r.month + interval '1 month - 1 day')::date > current_date then
    raise exception '% is not over yet. Payroll can be approved from %.', to_char(r.month, 'FMMonth YYYY'), to_char((r.month + interval '1 month - 1 day')::date, 'DD Mon YYYY'); end if;
  update public.payroll_runs set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = rid;
  insert into public.notifications (user_id, type, title, link, ref_id)
  select e.profile_id, 'payslip', 'Your payslip for ' || to_char(r.month, 'Mon YYYY') || ' is ready', '/my-hr', s.id
  from public.payslips s join public.employees e on e.id = s.employee_id where s.run_id = rid and e.profile_id is not null;
end $$;
grant execute on function public.approve_payroll(uuid) to authenticated;

-- pay salaries: one cash-book line per employee; recovers advances
create or replace function public.pay_salaries(rid uuid, acc int, slip_ids uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare r public.payroll_runs; s record; n int := 0; left_amt numeric; a record; take numeric;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay salaries.'; end if;
  select * into r from public.payroll_runs where id = rid for update;
  if r.id is null or r.status = 'draft' then raise exception 'Payroll must be approved before salaries are paid.'; end if;
  for s in select ps.*, e.full_name, e.emp_code from public.payslips ps join public.employees e on e.id = ps.employee_id
           where ps.run_id = rid and not ps.paid and (slip_ids is null or ps.id = any(slip_ids)) order by e.emp_code loop
    if s.net > 0 then
      perform public.cash_post(acc, current_date, -s.net, 'salary', s.id, 'SAL-' || to_char(r.month, 'YYYY-MM') || '-' || s.emp_code, s.full_name,
                               'Salary ' || to_char(r.month, 'Mon YYYY'));
    end if;
    -- recover advances oldest first
    left_amt := s.advance_deduction;
    for a in select * from public.salary_advances where employee_id = s.employee_id and status = 'paid' order by paid_at for update loop
      exit when left_amt <= 0;
      take := least(left_amt, a.amount - a.recovered);
      update public.salary_advances set recovered = recovered + take,
             status = case when recovered + take >= amount then 'recovered' else 'paid' end where id = a.id;
      left_amt := left_amt - take;
    end loop;
    update public.payslips set paid = true, paid_account = acc, paid_at = now() where id = s.id;
    n := n + 1;
  end loop;
  if not exists (select 1 from public.payslips where run_id = rid and not paid) then
    update public.payroll_runs set status = 'paid' where id = rid;
  end if;
  return n;
end $$;
grant execute on function public.pay_salaries(uuid, int, uuid[]) to authenticated;
