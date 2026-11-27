-- ASG ERP: complete database install (generated 2026-11-27 from database/01..22, 02 is already part of 01)
-- Run once on a NEW Supabase project: SQL Editor > paste all > Run.
-- Afterwards: sign up in the app, then make yourself Master Admin (see DEVELOPER_GUIDE.md, section 3.2 step 7).

-- ==================== 01_crm_schema.sql ====================
-- =====================================================================
--  ASG ERP  ·  Module 1: CRM  ·  Database schema v1
--  Supabase → SQL Editor → New query → yeh poori file paste → RUN
--  Tables: profiles (users/roles), lead_sources, pipeline_stages,
--          product_categories, companies, contacts, leads,
--          lead_activities (follow-ups), quotations, quotation_items,
--          audit_log  + dashboard views
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. USERS + ROLES
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  phone       text,
  role        text not null default 'sales'
              check (role in ('owner','management','admin','sales','tender','viewer')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('owner','management','admin'), false)
$$;

create or replace function public.can_write() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('owner','management','admin','sales','tender'), false)
$$;

-- naya user sign-up kare to us ka profile khud ban jaye (role: sales)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 2. LOOKUPS (settings — admin screen se badlenge, coding nahi)
-- ---------------------------------------------------------------------
create table public.lead_sources (
  id serial primary key, name text unique not null, active boolean not null default true
);
create table public.pipeline_stages (
  id serial primary key, name text unique not null, sort int not null,
  probability int not null default 0 check (probability between 0 and 100),
  is_won boolean not null default false, is_lost boolean not null default false
);
create table public.product_categories (
  id serial primary key, name text unique not null, active boolean not null default true
);

-- ---------------------------------------------------------------------
-- 3. COMPANIES (clients / organisations) + CONTACTS
-- ---------------------------------------------------------------------
create table public.companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  type        text,                 -- airport, hospital, mall, factory, govt, residential…
  ntn         text,
  strn        text,
  phone       text,
  email       text,
  website     text,
  house_no    text,
  street      text,
  area        text,
  city        text,
  map_url     text,                 -- Google Map pin
  is_client   boolean not null default false,   -- lead Won hote hi true
  notes       text,
  owner_id    uuid references public.profiles(id),
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.contacts (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid references public.companies(id) on delete set null,
  full_name    text not null,
  designation  text,
  mobile       text,
  -- last 10 digits: 0300-1234567 aur +92 300 1234567 dono aik hi number ginay jayenge
  mobile_norm  text generated always as
               (right(regexp_replace(coalesce(mobile, ''), '\D', '', 'g'), 10)) stored,
  whatsapp     text,
  email        text,
  house_no     text,
  street       text,
  area         text,
  city         text,
  notes        text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
-- duplicate contact (same mobile) ban hi nahi sakta
create unique index contacts_mobile_unique on public.contacts (mobile_norm) where mobile_norm <> '';

-- ---------------------------------------------------------------------
-- 4. LEADS (har inquiry / tender / opportunity)
-- ---------------------------------------------------------------------
create sequence public.lead_no_seq;

create table public.leads (
  id                uuid primary key default gen_random_uuid(),
  lead_no           text unique not null default
                    ('L-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.lead_no_seq')::text, 4, '0')),
  title             text not null,                      -- e.g. "Boom barrier — DHA Phase 6 gate"
  company_id        uuid references public.companies(id) on delete set null,
  contact_id        uuid references public.contacts(id) on delete set null,
  source_id         int references public.lead_sources(id),
  source_detail     text,                               -- campaign, page, referrer ka naam
  category_id       int references public.product_categories(id),
  requirement       text,
  city              text,
  est_value         numeric(14,2),
  stage_id          int not null default 1 references public.pipeline_stages(id),
  status            text not null default 'open' check (status in ('open','won','lost','on_hold')),
  lost_reason       text,
  priority          text not null default 'normal' check (priority in ('low','normal','high','hot')),
  assigned_to       uuid references public.profiles(id) default auth.uid(),
  next_followup_at  timestamptz,                        -- trigger khud set karta hai
  first_response_at timestamptz,                        -- speed-to-lead report ke liye
  expected_close    date,
  tender_no         text,
  tender_deadline   timestamptz,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index leads_stage_idx    on public.leads (stage_id);
create index leads_assigned_idx on public.leads (assigned_to);
create index leads_followup_idx on public.leads (next_followup_at) where status = 'open';

-- ---------------------------------------------------------------------
-- 5. ACTIVITIES (call, WhatsApp, visit, follow-up reminders)
-- ---------------------------------------------------------------------
create table public.lead_activities (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads(id) on delete cascade,
  type        text not null check (type in
              ('call','whatsapp','email','meeting','site_visit','quotation','note','stage_change','followup')),
  summary     text not null,
  outcome     text,
  due_at      timestamptz,                 -- agla follow-up kab (reminder)
  done        boolean not null default true,
  done_at     timestamptz,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index activities_lead_idx on public.lead_activities (lead_id);
create index activities_due_idx  on public.lead_activities (due_at) where not done;

-- ---------------------------------------------------------------------
-- 6. QUOTATIONS (CRM se link — PDF baad mein app banayegi)
-- ---------------------------------------------------------------------
create sequence public.quote_no_seq;

create table public.quotations (
  id           uuid primary key default gen_random_uuid(),
  quote_no     text not null default
               ('Q-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.quote_no_seq')::text, 4, '0')),
  revision     int not null default 0,
  lead_id      uuid not null references public.leads(id) on delete cascade,
  company_id   uuid references public.companies(id),
  quote_date   date not null default current_date,
  valid_until  date,
  tax_percent  numeric(5,2) not null default 0,       -- GST % settings se
  status       text not null default 'draft' check (status in ('draft','sent','accepted','rejected','expired')),
  terms        text,
  notes        text,
  file_url     text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (quote_no, revision)
);

create table public.quotation_items (
  id            uuid primary key default gen_random_uuid(),
  quotation_id  uuid not null references public.quotations(id) on delete cascade,
  sort          int not null default 0,
  description   text not null,
  qty           numeric(14,3) not null default 1,
  unit          text not null default 'pcs',
  rate          numeric(14,2) not null default 0,
  amount        numeric(16,2) generated always as (qty * rate) stored
);

-- ---------------------------------------------------------------------
-- 7. AUDIT LOG (kis ne kab kya badla)
-- ---------------------------------------------------------------------
create table public.audit_log (
  id          bigserial primary key,
  table_name  text not null,
  row_id      text,
  action      text not null,
  changed_by  uuid default auth.uid(),
  changed_at  timestamptz not null default now(),
  old_data    jsonb,
  new_data    jsonb
);

create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  r := case when TG_OP = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.audit_log (table_name, row_id, action, old_data, new_data)
  values (TG_TABLE_NAME, r->>'id', TG_OP,
          case when TG_OP <> 'INSERT' then to_jsonb(old) end,
          case when TG_OP <> 'DELETE' then to_jsonb(new) end);
  return case when TG_OP = 'DELETE' then old else new end;
end $$;

-- ---------------------------------------------------------------------
-- 8. AUTOMATION TRIGGERS
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

-- stage badle → status auto (BEFORE) + activity log (AFTER)
create or replace function public.lead_stage_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.pipeline_stages;
begin
  if new.stage_id is distinct from old.stage_id then
    select * into s from public.pipeline_stages where id = new.stage_id;
    if s.is_won then new.status := 'won';
    elsif s.is_lost then new.status := 'lost';
    elsif new.status in ('won','lost') then new.status := 'open';
    end if;
  end if;
  return new;
end $$;

create or replace function public.lead_stage_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage_id is distinct from old.stage_id then
    insert into public.lead_activities (lead_id, type, summary, created_by)
    select new.id, 'stage_change', 'Stage → ' || s.name, auth.uid()
    from public.pipeline_stages s where s.id = new.stage_id;
    -- Won / Lost: pending follow-ups band
    if new.status in ('won','lost') then
      update public.lead_activities set done = true, done_at = now(), outcome = coalesce(outcome, 'Auto band (' || new.status || ')')
      where lead_id = new.id and not done;
    end if;
    -- Won: company ab "client"
    if new.status = 'won' and new.company_id is not null then
      update public.companies set is_client = true where id = new.company_id;
    end if;
  end if;
  return null;
end $$;

-- activity add/update → lead ka next follow-up + first response khud set
create or replace function public.sync_lead_followup() returns trigger
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  if TG_OP = 'DELETE' then lid := old.lead_id;
  else
    if new.type = 'stage_change' then return null; end if;
    lid := new.lead_id;
  end if;
  update public.leads l set
    next_followup_at = (select min(a.due_at) from public.lead_activities a
                        where a.lead_id = lid and not a.done and a.due_at is not null),
    first_response_at = coalesce(l.first_response_at,
                        (select min(a.created_at) from public.lead_activities a
                         where a.lead_id = lid and a.done
                           and a.type in ('call','whatsapp','email','meeting','site_visit')))
  where l.id = lid;
  return null;
end $$;

create trigger trg_companies_touch before update on public.companies  for each row execute function public.touch_updated_at();
create trigger trg_contacts_touch  before update on public.contacts   for each row execute function public.touch_updated_at();
create trigger trg_leads_touch     before update on public.leads      for each row execute function public.touch_updated_at();
create trigger trg_quotes_touch    before update on public.quotations for each row execute function public.touch_updated_at();
create trigger trg_leads_stage     before update on public.leads      for each row execute function public.lead_stage_status();
create trigger trg_leads_stage_log after update on public.leads       for each row execute function public.lead_stage_log();
create trigger trg_act_sync        after insert or update or delete on public.lead_activities
                                   for each row execute function public.sync_lead_followup();

create trigger audit_companies  after insert or update or delete on public.companies  for each row execute function public.log_change();
create trigger audit_contacts   after insert or update or delete on public.contacts   for each row execute function public.log_change();
create trigger audit_leads      after insert or update or delete on public.leads      for each row execute function public.log_change();
create trigger audit_quotations after insert or update or delete on public.quotations for each row execute function public.log_change();

-- ---------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (kaun kya dekh / badal sakta)
--    Manager (owner/management/admin) = sab kuch
--    Sales / Tender = apni leads (jo un ko assign hon ya unhon ne banayi)
-- ---------------------------------------------------------------------
create or replace function public.can_see_lead(lid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_manager() or exists (
    select 1 from public.leads l
    where l.id = lid and (l.assigned_to = auth.uid() or l.created_by = auth.uid()))
$$;

alter table public.profiles           enable row level security;
alter table public.lead_sources       enable row level security;
alter table public.pipeline_stages    enable row level security;
alter table public.product_categories enable row level security;
alter table public.companies          enable row level security;
alter table public.contacts           enable row level security;
alter table public.leads              enable row level security;
alter table public.lead_activities    enable row level security;
alter table public.quotations         enable row level security;
alter table public.quotation_items    enable row level security;
alter table public.audit_log          enable row level security;

-- profiles: sab naam dekh sakein (assign karne ke liye); role sirf manager badle
create policy profiles_read   on public.profiles for select to authenticated using (true);
create policy profiles_manage on public.profiles for update to authenticated using (public.is_manager()) with check (public.is_manager());

-- lookups
create policy src_read  on public.lead_sources       for select to authenticated using (true);
create policy src_mng   on public.lead_sources       for all    to authenticated using (public.is_manager()) with check (public.is_manager());
create policy stg_read  on public.pipeline_stages    for select to authenticated using (true);
create policy stg_mng   on public.pipeline_stages    for all    to authenticated using (public.is_manager()) with check (public.is_manager());
create policy cat_read  on public.product_categories for select to authenticated using (true);
create policy cat_mng   on public.product_categories for all    to authenticated using (public.is_manager()) with check (public.is_manager());

-- companies + contacts: sab dekh sakein (duplicate na banein), likhne wale add karein
create policy comp_read   on public.companies for select to authenticated using (true);
create policy comp_insert on public.companies for insert to authenticated with check (public.can_write());
create policy comp_update on public.companies for update to authenticated
  using (public.is_manager() or created_by = auth.uid() or owner_id = auth.uid());
create policy comp_delete on public.companies for delete to authenticated using (public.is_manager());

create policy cont_read   on public.contacts for select to authenticated using (true);
create policy cont_insert on public.contacts for insert to authenticated with check (public.can_write());
create policy cont_update on public.contacts for update to authenticated
  using (public.is_manager() or created_by = auth.uid());
create policy cont_delete on public.contacts for delete to authenticated using (public.is_manager());

-- leads
create policy lead_read   on public.leads for select to authenticated
  using (public.is_manager() or assigned_to = auth.uid() or created_by = auth.uid());
create policy lead_insert on public.leads for insert to authenticated with check (public.can_write());
create policy lead_update on public.leads for update to authenticated
  using (public.is_manager() or assigned_to = auth.uid() or created_by = auth.uid());
create policy lead_delete on public.leads for delete to authenticated using (public.is_manager());

-- activities
create policy act_read   on public.lead_activities for select to authenticated using (public.can_see_lead(lead_id));
create policy act_insert on public.lead_activities for insert to authenticated
  with check (public.can_write() and public.can_see_lead(lead_id));
create policy act_update on public.lead_activities for update to authenticated
  using (public.is_manager() or created_by = auth.uid());
create policy act_delete on public.lead_activities for delete to authenticated using (public.is_manager());

-- quotations
create policy q_read   on public.quotations for select to authenticated using (public.can_see_lead(lead_id));
create policy q_insert on public.quotations for insert to authenticated
  with check (public.can_write() and public.can_see_lead(lead_id));
create policy q_update on public.quotations for update to authenticated
  using (public.is_manager() or created_by = auth.uid());
create policy q_delete on public.quotations for delete to authenticated using (public.is_manager());

create policy qi_all on public.quotation_items for all to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and public.can_see_lead(q.lead_id)))
  with check (exists (select 1 from public.quotations q where q.id = quotation_id and public.can_see_lead(q.lead_id)));

-- audit log sirf manager dekhe
create policy audit_read on public.audit_log for select to authenticated using (public.is_manager());

-- ---------------------------------------------------------------------
-- 10. DASHBOARD VIEWS (user ki apni access ke hisaab se)
-- ---------------------------------------------------------------------
create view public.v_pipeline with (security_invoker = on) as
  select s.sort, s.name as stage, count(l.id) as leads, coalesce(sum(l.est_value), 0) as value
  from public.pipeline_stages s
  left join public.leads l on l.stage_id = s.id
  group by s.sort, s.name order by s.sort;

create view public.v_followups_due with (security_invoker = on) as
  select l.lead_no, l.title, l.priority, l.next_followup_at, p.full_name as assigned,
         (l.next_followup_at < now()) as overdue
  from public.leads l left join public.profiles p on p.id = l.assigned_to
  where l.status = 'open' and l.next_followup_at < (current_date + 1)
  order by l.next_followup_at;

create view public.v_source_report with (security_invoker = on) as
  select coalesce(src.name, '—') as source, count(*) as leads,
         count(*) filter (where l.status = 'won') as won,
         round(100.0 * count(*) filter (where l.status = 'won') / nullif(count(*), 0), 1) as win_pct,
         coalesce(sum(l.est_value) filter (where l.status = 'won'), 0) as won_value
  from public.leads l left join public.lead_sources src on src.id = l.source_id
  group by src.name order by leads desc;

-- ---------------------------------------------------------------------
-- 11. SHURU KA DATA (baad mein settings se badal sakte hain)
-- ---------------------------------------------------------------------
insert into public.pipeline_stages (name, sort, probability, is_won, is_lost) values
  ('New Inquiry',            1,  10, false, false),
  ('Contacted',              2,  20, false, false),
  ('Requirement / Site Survey', 3, 35, false, false),
  ('Quotation Sent',         4,  50, false, false),
  ('Negotiation',            5,  70, false, false),
  ('Won',                    6, 100, true,  false),
  ('Lost',                   7,   0, false, true);

insert into public.lead_sources (name) values
  ('Website'), ('Google My Business'), ('Facebook / Instagram'), ('WhatsApp'), ('Phone Call'),
  ('Walk-in'), ('Referral'), ('Tender'), ('Existing Client'), ('Email Outreach'), ('LinkedIn'), ('Exhibition / Event');

insert into public.product_categories (name) values
  ('Baggage Handling System'), ('Parking Guidance System'), ('Boom Barrier / Access Control'),
  ('Electric Fence'), ('CCTV / Security'), ('Conveyor'), ('Maintenance / AMC'), ('Other');

-- pehle se bane users ka profile bhi bana do
insert into public.profiles (id, full_name) select id, coalesce(raw_user_meta_data->>'full_name', email) from auth.users on conflict (id) do nothing;

-- =====================================================================
-- RUN ke baad: apna account sign-up karein, phir yeh chala kar khud ko Owner banayein:
--   update public.profiles set role = 'owner' where id = (select id from auth.users where email = 'APNI-EMAIL');
-- =====================================================================

-- ==================== 03_master_admin_and_items.sql ====================
-- =====================================================================
--  ASG ERP · 03 — Master Admin + flexible access + Store items (photos)
--  01 ke baad chalayein. Dobara chalana safe hai.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. MASTER ADMIN + MODULE ACCESS
--    Master Admin: sab kuch, aur wahi decide karta hai kis ko kya access.
--    Har user ko har module pe level: view < user < manager < admin
--      view    = sab dekh sakta, badal nahi sakta
--      user    = apna kaam (CRM: apni leads)
--      manager = poore module ka data + assign
--      admin   = manager + module ki settings
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists is_master boolean not null default false;
update public.profiles set is_master = true where role = 'owner';

create table if not exists public.user_access (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  module     text not null check (module in
             ('crm','store','purchase','import','sales','hr','payroll','service','accounts','projects','reports')),
  level      text not null check (level in ('view','user','manager','admin')),
  store_ids  int[],                       -- store module: sirf yeh stores (khali = sab)
  granted_by uuid default auth.uid(),
  granted_at timestamptz not null default now(),
  primary key (user_id, module)
);

create or replace function public.is_master() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_master from public.profiles where id = auth.uid() and active), false)
$$;

-- 0 = koi access nahi, 1 view, 2 user, 3 manager, 4 admin
create or replace function public.access_level(mod text) returns int
language sql stable security definer set search_path = public as $$
  select case
    when public.is_master() then 4
    when not coalesce((select active from public.profiles where id = auth.uid()), false) then 0
    else coalesce((select case level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end
                   from public.user_access where user_id = auth.uid() and module = mod), 0)
  end
$$;

-- purane CRM functions ab naye access se chalte hain (policies khud update)
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$ select public.access_level('crm') >= 3 $$;

create or replace function public.can_write() returns boolean
language sql stable security definer set search_path = public as $$ select public.access_level('crm') >= 2 $$;

create or replace function public.can_see_lead(lid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('crm') in (1, 3, 4) or (public.access_level('crm') = 2 and exists (
    select 1 from public.leads l where l.id = lid and (l.assigned_to = auth.uid() or l.created_by = auth.uid())))
$$;

drop policy if exists lead_read on public.leads;
create policy lead_read on public.leads for select to authenticated
  using (public.access_level('crm') in (1, 3, 4)
         or (public.access_level('crm') = 2 and (assigned_to = auth.uid() or created_by = auth.uid())));

drop policy if exists comp_read on public.companies;
create policy comp_read on public.companies for select to authenticated using (public.access_level('crm') >= 1);
drop policy if exists cont_read on public.contacts;
create policy cont_read on public.contacts for select to authenticated using (public.access_level('crm') >= 1);

-- CRM settings (stages, sources, categories) sirf CRM admin
drop policy if exists src_mng on public.lead_sources;
create policy src_mng on public.lead_sources for all to authenticated using (public.access_level('crm') >= 4) with check (public.access_level('crm') >= 4);
drop policy if exists stg_mng on public.pipeline_stages;
create policy stg_mng on public.pipeline_stages for all to authenticated using (public.access_level('crm') >= 4) with check (public.access_level('crm') >= 4);
drop policy if exists cat_mng on public.product_categories;
create policy cat_mng on public.product_categories for all to authenticated using (public.access_level('crm') >= 4) with check (public.access_level('crm') >= 4);

-- users + access sirf Master Admin badle
drop policy if exists profiles_manage on public.profiles;
create policy profiles_manage on public.profiles for update to authenticated using (public.is_master()) with check (public.is_master());

alter table public.user_access enable row level security;
drop policy if exists ua_read on public.user_access;
create policy ua_read on public.user_access for select to authenticated using (user_id = auth.uid() or public.is_master());
drop policy if exists ua_write on public.user_access;
create policy ua_write on public.user_access for all to authenticated using (public.is_master()) with check (public.is_master());

drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (public.is_master());

-- Master Admin khud ko master se nahi hata sakta agar woh akela master ho
create or replace function public.keep_one_master() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_master and (not new.is_master or not new.active)
     and not exists (select 1 from public.profiles where is_master and active and id <> old.id) then
    raise exception 'Kam se kam aik active Master Admin zaroori hai';
  end if;
  return new;
end $$;
drop trigger if exists trg_keep_one_master on public.profiles;
create trigger trg_keep_one_master before update on public.profiles for each row execute function public.keep_one_master();

drop trigger if exists audit_user_access on public.user_access;
create trigger audit_user_access after insert or update or delete on public.user_access for each row execute function public.log_change();
-- user_access ka id nahi hota, audit mein user_id/module aa jata hai (new_data)

-- ---------------------------------------------------------------------
-- 2. STORES + ITEMS (saman ki list, photo ke saath)
-- ---------------------------------------------------------------------
create table if not exists public.stores (
  id serial primary key, name text unique not null, location text, active boolean not null default true
);
insert into public.stores (name, location) values
  ('Store 1 (Main)', 'Lahore'), ('Store 2', null), ('Store 3', null), ('Site Store', 'Project site')
on conflict (name) do nothing;

create table if not exists public.item_categories (
  id serial primary key, name text unique not null, active boolean not null default true
);
insert into public.item_categories (name) values
  ('BHS Parts'), ('Conveyor / Belts'), ('Motors / Gearboxes'), ('Sensors'), ('PLC / Electrical'),
  ('Boom Barrier'), ('Electric Fence'), ('CCTV / Security'), ('Parking System'), ('Cables'),
  ('Tools'), ('Consumables'), ('Other')
on conflict (name) do nothing;

create sequence if not exists public.item_code_seq;

create table if not exists public.items (
  id              uuid primary key default gen_random_uuid(),
  item_code       text unique not null default ('ITM-' || lpad(nextval('public.item_code_seq')::text, 5, '0')),
  name            text not null,
  category_id     int references public.item_categories(id),
  unit            text not null default 'pcs',
  brand           text,
  model           text,
  description     text,
  hs_code         text,
  min_level       numeric(14,3) not null default 0,
  rack            text,
  serial_tracking boolean not null default false,
  purchase_rate   numeric(14,2),
  sale_rate       numeric(14,2),
  photo_url       text,
  photos          text[] not null default '{}',
  active          boolean not null default true,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists items_name_idx on public.items (lower(name));

drop trigger if exists trg_items_touch on public.items;
create trigger trg_items_touch before update on public.items for each row execute function public.touch_updated_at();
drop trigger if exists audit_items on public.items;
create trigger audit_items after insert or update or delete on public.items for each row execute function public.log_change();

alter table public.stores          enable row level security;
alter table public.item_categories enable row level security;
alter table public.items           enable row level security;

drop policy if exists stores_read on public.stores;
create policy stores_read on public.stores for select to authenticated using (true);
drop policy if exists stores_mng on public.stores;
create policy stores_mng on public.stores for all to authenticated using (public.access_level('store') >= 4) with check (public.access_level('store') >= 4);

drop policy if exists icat_read on public.item_categories;
create policy icat_read on public.item_categories for select to authenticated using (true);
drop policy if exists icat_mng on public.item_categories;
create policy icat_mng on public.item_categories for all to authenticated using (public.access_level('store') >= 3) with check (public.access_level('store') >= 3);

-- items: store ya CRM/sales wale dekh sakein; store manager+ add/edit
drop policy if exists items_read on public.items;
create policy items_read on public.items for select to authenticated
  using (public.access_level('store') >= 1 or public.access_level('crm') >= 1 or public.access_level('sales') >= 1 or public.access_level('purchase') >= 1);
drop policy if exists items_insert on public.items;
create policy items_insert on public.items for insert to authenticated with check (public.access_level('store') >= 3);
drop policy if exists items_update on public.items;
create policy items_update on public.items for update to authenticated using (public.access_level('store') >= 3);
drop policy if exists items_delete on public.items;
create policy items_delete on public.items for delete to authenticated using (public.access_level('store') >= 4);

-- ---------------------------------------------------------------------
-- 3. PHOTO STORAGE (Supabase Storage bucket: item-photos)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('item-photos', 'item-photos', true)
on conflict (id) do nothing;

drop policy if exists item_photos_read on storage.objects;
create policy item_photos_read on storage.objects for select to authenticated using (bucket_id = 'item-photos');
drop policy if exists item_photos_write on storage.objects;
create policy item_photos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'item-photos' and public.access_level('store') >= 3);
drop policy if exists item_photos_update on storage.objects;
create policy item_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'item-photos' and public.access_level('store') >= 3);
drop policy if exists item_photos_delete on storage.objects;
create policy item_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'item-photos' and public.access_level('store') >= 3);

-- ---------------------------------------------------------------------
-- 4. Users list mein email dikhane ke liye
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists email text;
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), new.email)
  on conflict (id) do nothing;
  return new;
end $$;

-- ==================== 04_english_messages.sql ====================
-- =====================================================================
--  ASG ERP · 04 — Database messages in English (UI language = English)
--  Re-run safe.
-- =====================================================================

create or replace function public.lead_stage_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage_id is distinct from old.stage_id then
    insert into public.lead_activities (lead_id, type, summary, created_by)
    select new.id, 'stage_change', 'Stage → ' || s.name, auth.uid()
    from public.pipeline_stages s where s.id = new.stage_id;
    -- Won / Lost: close pending follow-ups
    if new.status in ('won','lost') then
      update public.lead_activities set done = true, done_at = now(), outcome = coalesce(outcome, 'Auto-closed (' || new.status || ')')
      where lead_id = new.id and not done;
    end if;
    -- Won: company becomes a client
    if new.status = 'won' and new.company_id is not null then
      update public.companies set is_client = true where id = new.company_id;
    end if;
  end if;
  return null;
end $$;

create or replace function public.keep_one_master() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_master and (not new.is_master or not new.active)
     and not exists (select 1 from public.profiles where is_master and active and id <> old.id) then
    raise exception 'At least one active Master Admin is required';
  end if;
  return new;
end $$;

-- ==================== 05_signup_approval_notifications.sql ====================
-- =====================================================================
--  ASG ERP · 05 — Sign-up + Master Admin approval + in-app notifications
--  Re-run safe.
--  Flow: user signs up -> profile.status = 'pending' (zero access) ->
--        every active Master Admin gets a notification -> Master approves
--        (status = 'approved') and sets module access, or rejects.
-- =====================================================================

-- 1. Approval status on profiles
alter table public.profiles add column if not exists status text not null default 'approved';
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check check (status in ('pending','approved','rejected'));
alter table public.profiles add column if not exists approved_by uuid references public.profiles(id);
alter table public.profiles add column if not exists approved_at timestamptz;
alter table public.profiles add column if not exists requested_at timestamptz;
-- Existing users stay approved. New sign-ups default to pending (set in trigger below).
alter table public.profiles alter column status set default 'pending';

-- Master is always approved
update public.profiles set status = 'approved' where is_master and status <> 'approved';

-- 2. Access only when approved (Master Admin always)
create or replace function public.access_level(mod text) returns int
language sql stable security definer set search_path = public as $$
  select case
    when public.is_master() then 4
    when not coalesce((select active and status = 'approved' from public.profiles where id = auth.uid()), false) then 0
    else coalesce((select case level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end
                   from public.user_access where user_id = auth.uid() and module = mod), 0)
  end
$$;

-- am I an approved, active user? (security definer = no policy recursion)
create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active and status = 'approved' from public.profiles where id = auth.uid()), false)
$$;

-- profiles list: approved users see approved names (for assigning); pending users only see themselves
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_master() or (status = 'approved' and public.is_approved()));

-- 3. Notifications
create table if not exists public.notifications (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,   -- recipient
  type        text not null,                                                    -- signup_request, access_changed, ...
  title       text not null,
  body        text,
  link        text,                                                             -- in-app route e.g. /users
  ref_id      uuid,                                                             -- related row (e.g. the new user's id)
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, read_at, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists notif_read on public.notifications;
create policy notif_read on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notif_mark on public.notifications;
create policy notif_mark on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notif_delete on public.notifications;
create policy notif_delete on public.notifications for delete to authenticated using (user_id = auth.uid());

-- 4. New user -> pending profile + notify all Master Admins
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text := coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), new.email);
begin
  insert into public.profiles (id, full_name, email, status, requested_at)
  values (new.id, nm, new.email, 'pending', now())
  on conflict (id) do nothing;

  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select p.id, 'signup_request', 'New account request',
         nm || ' (' || new.email || ') created an account and is waiting for approval.',
         '/users', new.id
  from public.profiles p
  where p.is_master and p.active and p.id <> new.id;
  return new;
end $$;

-- 5. Approve / reject (Master only) — also tells the user
create or replace function public.decide_user(target uuid, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Only a Master Admin can approve users'; end if;
  update public.profiles
     set status = case when approve then 'approved' else 'rejected' end,
         approved_by = auth.uid(), approved_at = now()
   where id = target;
  if not approve then delete from public.user_access where user_id = target; end if;
  insert into public.notifications (user_id, type, title, body, link)
  values (target, case when approve then 'approved' else 'rejected' end,
          case when approve then 'Your account was approved' else 'Your account request was not approved' end,
          case when approve then 'You can now use the modules the admin gave you.' else 'Please contact the admin.' end,
          '/');
  -- other masters: mark their request notification as read
  update public.notifications set read_at = now()
   where type = 'signup_request' and ref_id = target and read_at is null;
end $$;
grant execute on function public.decide_user(uuid, boolean) to authenticated;

-- 6. Master Admins can mark any signup_request notification read (handled in decide_user); nothing else needed.

-- ==================== 06_store_stock_gatepass.sql ====================
-- =====================================================================
--  ASG ERP · 06 — Store: stock in / out / transfer / adjustment,
--                 store-wise balances, gate passes (QR), returnable items
--  Re-run safe. All stock changes go through functions (no direct writes),
--  so stock can never go negative and every change is in the ledger.
-- =====================================================================

-- ---------- Store scope: user_access.store_ids (null = all stores) ----------
create or replace function public.can_use_store(sid int) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_master() or coalesce((
    select ua.store_ids is null or sid = any(ua.store_ids)
    from public.user_access ua where ua.user_id = auth.uid() and ua.module = 'store'), false)
$$;

-- ---------- Tables ----------
create sequence if not exists public.grn_seq;
create sequence if not exists public.iss_seq;
create sequence if not exists public.trf_seq;
create sequence if not exists public.adj_seq;
create sequence if not exists public.gp_seq;

create table if not exists public.stock_moves (
  id            uuid primary key default gen_random_uuid(),
  move_no       text unique not null,
  type          text not null check (type in ('in','out','transfer','adjust')),
  store_id      int  not null references public.stores(id),
  to_store_id   int  references public.stores(id),
  move_date     date not null default current_date,
  party         text,            -- supplier / customer / site / person
  reference     text,            -- PO, invoice, DC, GRN paper no.
  project       text,
  notes         text,
  status        text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason text,
  cancelled_by  uuid references public.profiles(id),
  cancelled_at  timestamptz,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists stock_moves_date_idx on public.stock_moves (move_date desc, created_at desc);

create table if not exists public.stock_move_lines (
  id       bigserial primary key,
  move_id  uuid not null references public.stock_moves(id) on delete cascade,
  item_id  uuid not null references public.items(id),
  qty      numeric(14,3) not null check (qty <> 0),
  rate     numeric(14,2),
  remarks  text
);
create index if not exists sml_move_idx on public.stock_move_lines (move_id);

create table if not exists public.stock_ledger (
  id        bigserial primary key,
  move_id   uuid not null references public.stock_moves(id),
  item_id   uuid not null references public.items(id),
  store_id  int  not null references public.stores(id),
  qty       numeric(14,3) not null,          -- + into store, - out of store
  rate      numeric(14,2),
  reversal  boolean not null default false,
  at        timestamptz not null default now()
);
create index if not exists ledger_item_store_idx on public.stock_ledger (item_id, store_id);

create or replace view public.stock_balance with (security_invoker = on) as
  select item_id, store_id, sum(qty) as qty
  from public.stock_ledger group by item_id, store_id;

create table if not exists public.gate_passes (
  id               uuid primary key default gen_random_uuid(),
  gp_no            text unique not null,
  direction        text not null default 'out' check (direction in ('out','in')),
  returnable       boolean not null default false,
  expected_return  date,
  move_id          uuid references public.stock_moves(id),
  store_id         int references public.stores(id),
  party            text,             -- to / from (customer, site, supplier)
  person           text,             -- person carrying the goods
  person_phone     text,
  vehicle_no       text,
  destination      text,
  purpose          text,
  notes            text,
  status           text not null default 'open' check (status in ('open','exited','returned','closed','cancelled')),
  exited_at        timestamptz,
  exited_by        uuid references public.profiles(id),
  returned_at      timestamptz,
  return_move_id   uuid references public.stock_moves(id),
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now()
);
create index if not exists gp_status_idx on public.gate_passes (status, expected_return);

create table if not exists public.gate_pass_lines (
  id            bigserial primary key,
  gate_pass_id  uuid not null references public.gate_passes(id) on delete cascade,
  item_id       uuid references public.items(id),
  description   text,
  qty           numeric(14,3) not null check (qty > 0),
  returned_qty  numeric(14,3) not null default 0
);

-- ---------- Security: read for store users, writes only via functions ----------
alter table public.stock_moves      enable row level security;
alter table public.stock_move_lines enable row level security;
alter table public.stock_ledger     enable row level security;
alter table public.gate_passes      enable row level security;
alter table public.gate_pass_lines  enable row level security;

drop policy if exists sm_read on public.stock_moves;
create policy sm_read on public.stock_moves for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists sml_read on public.stock_move_lines;
create policy sml_read on public.stock_move_lines for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists sl_read on public.stock_ledger;
create policy sl_read on public.stock_ledger for select to authenticated
  using (public.access_level('store') >= 1 or public.access_level('sales') >= 1 or public.access_level('crm') >= 1);
drop policy if exists gp_read on public.gate_passes;
create policy gp_read on public.gate_passes for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists gpl_read on public.gate_pass_lines;
create policy gpl_read on public.gate_pass_lines for select to authenticated using (public.access_level('store') >= 1);

drop trigger if exists audit_stock_moves on public.stock_moves;
create trigger audit_stock_moves after insert or update on public.stock_moves for each row execute function public.log_change();
drop trigger if exists audit_gate_passes on public.gate_passes;
create trigger audit_gate_passes after insert or update on public.gate_passes for each row execute function public.log_change();

-- ---------- helper: fail if any touched item/store went below zero ----------
create or replace function public.assert_no_negative(pairs jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select i.name, s.name as store, b.qty
    from (select distinct (p->>'item_id')::uuid as item_id, (p->>'store_id')::int as store_id from jsonb_array_elements(pairs) p) t
    join public.stock_balance b on b.item_id = t.item_id and b.store_id = t.store_id
    join public.items i on i.id = t.item_id
    join public.stores s on s.id = t.store_id
    where b.qty < 0
  loop
    raise exception 'Not enough stock: % in % (would become %)', r.name, r.store, r.qty;
  end loop;
end $$;

-- ---------- post a stock movement (atomic) ----------
-- p = {type, store_id, to_store_id, move_date, party, reference, project, notes,
--      lines: [{item_id, qty, rate, remarks}]}
create or replace function public.post_stock_move(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t text := p->>'type';
  sid int := (p->>'store_id')::int;
  tid int := nullif(p->>'to_store_id', '')::int;
  mid uuid;
  no text;
  l jsonb;
  q numeric;
  touched jsonb := '[]'::jsonb;
  need int;
begin
  if t not in ('in','out','transfer','adjust') then raise exception 'Unknown movement type'; end if;
  need := (case when t = 'adjust' then 3 else 2 end);
  if public.access_level('store') < need then
    raise exception 'You do not have permission for this stock movement'; end if;
  if sid is null or not exists (select 1 from public.stores where id = sid and active) then raise exception 'Please choose a store'; end if;
  if not public.can_use_store(sid) then raise exception 'You do not have access to this store'; end if;
  if t = 'transfer' then
    if tid is null or tid = sid then raise exception 'Choose a different destination store'; end if;
    if not exists (select 1 from public.stores where id = tid and active) then raise exception 'Destination store not found'; end if;
  else tid := null; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  -- lock the items so two people cannot take the same last piece
  perform 1 from public.items where id in (select (x->>'item_id')::uuid from jsonb_array_elements(p->'lines') x) for update;

  -- check availability BEFORE taking a document number (no gaps in numbering)
  if t in ('out','transfer') then
    declare r record;
    begin
      for r in
        select i.name, s.name as store, coalesce(b.qty, 0) as avail, need.q
        from (select (x->>'item_id')::uuid as item_id, sum((x->>'qty')::numeric) as q
              from jsonb_array_elements(p->'lines') x group by 1) need
        join public.items i on i.id = need.item_id
        join public.stores s on s.id = sid
        left join public.stock_balance b on b.item_id = need.item_id and b.store_id = sid
        where coalesce(b.qty, 0) < need.q
      loop
        raise exception 'Not enough stock: % in % (available %, needed %)', r.name, r.store, r.avail, r.q;
      end loop;
    end;
  end if;

  no := case t
    when 'in'       then 'GRN-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.grn_seq')::text, 4, '0')
    when 'out'      then 'ISS-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.iss_seq')::text, 4, '0')
    when 'transfer' then 'TRF-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.trf_seq')::text, 4, '0')
    else                 'ADJ-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.adj_seq')::text, 4, '0') end;

  insert into public.stock_moves (move_no, type, store_id, to_store_id, move_date, party, reference, project, notes)
  values (no, t, sid, tid, coalesce(nullif(p->>'move_date','')::date, current_date),
          nullif(p->>'party',''), nullif(p->>'reference',''), nullif(p->>'project',''), nullif(p->>'notes',''))
  returning id into mid;

  for l in select * from jsonb_array_elements(p->'lines') loop
    q := (l->>'qty')::numeric;
    if q is null or q = 0 then raise exception 'Quantity cannot be zero'; end if;
    if t <> 'adjust' and q < 0 then raise exception 'Quantity must be more than zero'; end if;
    if not exists (select 1 from public.items where id = (l->>'item_id')::uuid and active) then raise exception 'Item not found or inactive'; end if;

    insert into public.stock_move_lines (move_id, item_id, qty, rate, remarks)
    values (mid, (l->>'item_id')::uuid, q, nullif(l->>'rate','')::numeric, nullif(l->>'remarks',''));

    if t in ('in','adjust') then
      insert into public.stock_ledger (move_id, item_id, store_id, qty, rate) values (mid, (l->>'item_id')::uuid, sid, q, nullif(l->>'rate','')::numeric);
    elsif t = 'out' then
      insert into public.stock_ledger (move_id, item_id, store_id, qty) values (mid, (l->>'item_id')::uuid, sid, -q);
    else
      insert into public.stock_ledger (move_id, item_id, store_id, qty) values (mid, (l->>'item_id')::uuid, sid, -q);
      insert into public.stock_ledger (move_id, item_id, store_id, qty) values (mid, (l->>'item_id')::uuid, tid, q);
    end if;
    touched := touched || jsonb_build_object('item_id', l->>'item_id', 'store_id', sid);
    if tid is not null then touched := touched || jsonb_build_object('item_id', l->>'item_id', 'store_id', tid); end if;
  end loop;

  perform public.assert_no_negative(touched);

  -- low stock alert to store managers/admins + masters
  insert into public.notifications (user_id, type, title, body, link)
  select distinct u.id, 'low_stock', 'Low stock: ' || i.name,
         i.name || ' total stock is ' || tot.qty || ' ' || i.unit || ' (minimum ' || i.min_level || ').', '/stock'
  from (select item_id, sum(qty) qty from public.stock_ledger
        where item_id in (select (x->>'item_id')::uuid from jsonb_array_elements(p->'lines') x) group by item_id) tot
  join public.items i on i.id = tot.item_id and i.min_level > 0 and tot.qty < i.min_level
  cross join lateral (
    select pr.id from public.profiles pr
    where pr.active and pr.status = 'approved'
      and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'store' and ua.level in ('manager','admin')))
  ) u
  where t in ('out','transfer','adjust');

  return mid;
end $$;
grant execute on function public.post_stock_move(jsonb) to authenticated;

-- ---------- cancel a movement (reverses the ledger) ----------
create or replace function public.cancel_stock_move(mid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.stock_moves; touched jsonb;
begin
  if public.access_level('store') < 3 then raise exception 'Only a Store Manager or Admin can cancel'; end if;
  select * into m from public.stock_moves where id = mid for update;
  if m.id is null then raise exception 'Movement not found'; end if;
  if m.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Please give a reason'; end if;

  insert into public.stock_ledger (move_id, item_id, store_id, qty, rate, reversal)
  select move_id, item_id, store_id, -qty, rate, true from public.stock_ledger where move_id = mid and not reversal;

  select jsonb_agg(jsonb_build_object('item_id', item_id, 'store_id', store_id)) into touched
  from public.stock_ledger where move_id = mid;
  perform public.assert_no_negative(touched);

  update public.stock_moves set status = 'cancelled', cancel_reason = reason, cancelled_by = auth.uid(), cancelled_at = now() where id = mid;
end $$;
grant execute on function public.cancel_stock_move(uuid, text) to authenticated;

-- ---------- gate passes ----------
-- p = {direction, returnable, expected_return, move_id, store_id, party, person, person_phone,
--      vehicle_no, destination, purpose, notes, lines: [{item_id, description, qty}]}
create or replace function public.create_gate_pass(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid; l jsonb; sid int := nullif(p->>'store_id','')::int;
begin
  if public.access_level('store') < 2 then raise exception 'You do not have permission to create gate passes'; end if;
  if sid is not null and not public.can_use_store(sid) then raise exception 'You do not have access to this store'; end if;
  if coalesce((p->>'returnable')::boolean, false) and nullif(p->>'expected_return','') is null then
    raise exception 'Returnable gate pass needs an expected return date'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  insert into public.gate_passes (gp_no, direction, returnable, expected_return, move_id, store_id, party, person, person_phone,
                                  vehicle_no, destination, purpose, notes)
  values ('GP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.gp_seq')::text, 4, '0'),
          coalesce(nullif(p->>'direction',''), 'out'), coalesce((p->>'returnable')::boolean, false),
          nullif(p->>'expected_return','')::date, nullif(p->>'move_id','')::uuid, sid,
          nullif(p->>'party',''), nullif(p->>'person',''), nullif(p->>'person_phone',''), nullif(p->>'vehicle_no',''),
          nullif(p->>'destination',''), nullif(p->>'purpose',''), nullif(p->>'notes',''))
  returning id into gid;

  for l in select * from jsonb_array_elements(p->'lines') loop
    if nullif(l->>'item_id','') is null and coalesce(trim(l->>'description'),'') = '' then raise exception 'Each line needs an item or description'; end if;
    insert into public.gate_pass_lines (gate_pass_id, item_id, description, qty)
    values (gid, nullif(l->>'item_id','')::uuid, nullif(l->>'description',''), (l->>'qty')::numeric);
  end loop;
  return gid;
end $$;
grant execute on function public.create_gate_pass(jsonb) to authenticated;

-- guard / store marks the goods as passed through the gate
create or replace function public.gate_pass_exit(gid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('store') < 1 then raise exception 'No access'; end if;
  update public.gate_passes set status = 'exited', exited_at = now(), exited_by = auth.uid()
   where id = gid and status = 'open';
  if not found then raise exception 'This gate pass is not open (already used or cancelled)'; end if;
end $$;
grant execute on function public.gate_pass_exit(uuid) to authenticated;

-- record returned quantities; stock comes back automatically if the pass came from a stock issue
-- lines = [{line_id, qty}]
create or replace function public.gate_pass_return(gid uuid, lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare g public.gate_passes; l jsonb; gl public.gate_pass_lines; back jsonb := '[]'::jsonb; rm uuid;
begin
  if public.access_level('store') < 2 then raise exception 'You do not have permission'; end if;
  select * into g from public.gate_passes where id = gid for update;
  if g.id is null then raise exception 'Gate pass not found'; end if;
  if not g.returnable then raise exception 'This gate pass is not returnable'; end if;
  if g.status not in ('open','exited') then raise exception 'This gate pass is already closed'; end if;

  for l in select * from jsonb_array_elements(lines) loop
    select * into gl from public.gate_pass_lines where id = (l->>'line_id')::bigint and gate_pass_id = gid;
    if gl.id is null or coalesce((l->>'qty')::numeric, 0) <= 0 then continue; end if;
    if gl.returned_qty + (l->>'qty')::numeric > gl.qty then raise exception 'Returned quantity is more than sent'; end if;
    update public.gate_pass_lines set returned_qty = returned_qty + (l->>'qty')::numeric where id = gl.id;
    if gl.item_id is not null then back := back || jsonb_build_object('item_id', gl.item_id, 'qty', (l->>'qty')::numeric); end if;
  end loop;

  if g.move_id is not null and g.store_id is not null and jsonb_array_length(back) > 0 then
    rm := public.post_stock_move(jsonb_build_object('type','in','store_id',g.store_id,'party',g.party,
            'reference', g.gp_no || ' (return)', 'notes', 'Returned against gate pass ' || g.gp_no, 'lines', back));
  end if;

  update public.gate_passes set
    status = case when not exists (select 1 from public.gate_pass_lines where gate_pass_id = gid and returned_qty < qty) then 'returned' else status end,
    returned_at = case when not exists (select 1 from public.gate_pass_lines where gate_pass_id = gid and returned_qty < qty) then now() else returned_at end,
    return_move_id = coalesce(rm, return_move_id)
  where id = gid;
end $$;
grant execute on function public.gate_pass_return(uuid, jsonb) to authenticated;

create or replace function public.gate_pass_cancel(gid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('store') < 3 then raise exception 'Only a Store Manager or Admin can cancel'; end if;
  update public.gate_passes set status = 'cancelled' where id = gid and status = 'open';
  if not found then raise exception 'Only an open (not yet used) gate pass can be cancelled'; end if;
end $$;
grant execute on function public.gate_pass_cancel(uuid) to authenticated;

-- ==================== 07_quotations.sql ====================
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

-- ==================== 08_cash_register.sql ====================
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

-- ==================== 09_hr_payroll.sql ====================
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

-- ==================== 10_service_warranty.sql ====================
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

-- ==================== 11_purchase.sql ====================
-- =====================================================================
--  ASG ERP · 11 — Purchase: suppliers, purchase requests, purchase orders
--  (approval above a limit), receiving against PO (posts a GRN stock-in),
--  supplier bills (3-way match: billed qty <= received qty, approved by
--  accounts manager), supplier payments (posted to cash book automatically),
--  payables + ageing.
--  Access: module 'purchase' (view 1, user 2, manager 3, admin 4)
--          store user (2) receives goods; accounts manager (3) approves bills;
--          accounts user (2) pays.
--  Re-run safe. Writes only through functions.
-- =====================================================================

insert into public.app_settings (key, value) values ('purchase', jsonb_build_object(
  'po_approval_amount', 500000, 'default_tax_percent', 18, 'default_payment_days', 30,
  'po_terms', E'1. Please quote our PO number on the invoice and delivery challan.\n2. Goods must match the specification; rejected goods will be returned at supplier cost.\n3. Payment as per agreed terms after receipt of goods and correct invoice.'
)) on conflict (key) do nothing;

create sequence if not exists public.sup_seq;
create sequence if not exists public.pr_seq;
create sequence if not exists public.po_seq;
create sequence if not exists public.sb_seq;
create sequence if not exists public.sp_seq;

-- ---------- suppliers ----------
create table if not exists public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  supplier_code   text not null unique,
  name            text not null,
  kind            text not null default 'local' check (kind in ('local','foreign')),
  contact_person  text,
  phone           text,
  email           text,
  address         text,
  city            text,
  country         text default 'Pakistan',
  ntn             text,
  strn            text,
  payment_days    int not null default 30 check (payment_days between 0 and 365),
  bank_details    text,
  categories      text,           -- what they supply
  active          boolean not null default true,
  notes           text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create unique index if not exists suppliers_name_unique on public.suppliers (lower(name));

-- ---------- purchase requests ----------
create table if not exists public.purchase_requests (
  id            uuid primary key default gen_random_uuid(),
  pr_no         text not null unique,
  req_date      date not null default current_date,
  needed_by     date,
  store_id      int references public.stores(id),
  purpose       text,              -- project / site / reason
  status        text not null default 'submitted' check (status in ('submitted','approved','rejected','ordered','cancelled')),
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  decision_note text,
  po_id         uuid,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists public.purchase_request_lines (
  id        bigserial primary key,
  pr_id     uuid not null references public.purchase_requests(id) on delete cascade,
  item_id   uuid not null references public.items(id),
  qty       numeric(14,3) not null check (qty > 0),
  remarks   text
);

-- ---------- purchase orders ----------
create table if not exists public.purchase_orders (
  id                uuid primary key default gen_random_uuid(),
  po_no             text not null unique,
  supplier_id       uuid not null references public.suppliers(id),
  po_date           date not null default current_date,
  expected_date     date,
  store_id          int not null references public.stores(id),
  pr_id             uuid references public.purchase_requests(id),
  tax_percent       numeric(5,2) not null default 0 check (tax_percent between 0 and 100),
  discount_percent  numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  subtotal          numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  discount_amount   numeric(16,2) not null default 0,
  total             numeric(16,2) not null default 0,
  terms             text,
  notes             text,
  status            text not null default 'draft' check (status in ('draft','pending_approval','approved','sent','partial','received','closed','cancelled')),
  needs_approval    boolean not null default false,
  approved_by       uuid references public.profiles(id),
  approved_at       timestamptz,
  approval_note     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
alter table public.purchase_requests drop constraint if exists purchase_requests_po_fk;
alter table public.purchase_requests add constraint purchase_requests_po_fk foreign key (po_id) references public.purchase_orders(id);

create table if not exists public.po_lines (
  id            bigserial primary key,
  po_id         uuid not null references public.purchase_orders(id) on delete cascade,
  sort          int not null default 0,
  item_id       uuid not null references public.items(id),
  description   text,
  qty           numeric(14,3) not null check (qty > 0),
  rate          numeric(14,2) not null check (rate >= 0),
  amount        numeric(16,2) generated always as (round(qty * rate, 2)) stored,
  received_qty  numeric(14,3) not null default 0 check (received_qty >= 0),
  billed_qty    numeric(14,3) not null default 0 check (billed_qty >= 0)
);

-- which GRN came from which PO
create table if not exists public.po_receipts (
  id         bigserial primary key,
  po_id      uuid not null references public.purchase_orders(id),
  move_id    uuid not null unique references public.stock_moves(id),
  lines      jsonb not null,              -- [{line_id, qty}]
  received_by uuid references public.profiles(id) default auth.uid(),
  received_at timestamptz not null default now()
);

-- ---------- supplier bills ----------
create table if not exists public.supplier_bills (
  id                uuid primary key default gen_random_uuid(),
  bill_no           text not null unique,
  supplier_id       uuid not null references public.suppliers(id),
  po_id             uuid references public.purchase_orders(id),
  supplier_invoice  text,
  bill_date         date not null default current_date,
  due_date          date not null,
  description       text,
  subtotal          numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  total             numeric(16,2) not null check (total > 0),
  status            text not null default 'pending' check (status in ('pending','approved','partial','paid','rejected','cancelled')),
  approved_by       uuid references public.profiles(id),
  approved_at       timestamptz,
  decision_note     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create unique index if not exists supplier_bills_inv_unique on public.supplier_bills (supplier_id, lower(supplier_invoice)) where coalesce(supplier_invoice,'') <> '' and status <> 'cancelled';
create table if not exists public.supplier_bill_lines (
  id          bigserial primary key,
  bill_id     uuid not null references public.supplier_bills(id) on delete cascade,
  po_line_id  bigint references public.po_lines(id),
  description text not null,
  qty         numeric(14,3) not null check (qty > 0),
  rate        numeric(14,2) not null check (rate >= 0),
  amount      numeric(16,2) generated always as (round(qty * rate, 2)) stored
);

-- ---------- supplier payments ----------
create table if not exists public.supplier_payments (
  id             uuid primary key default gen_random_uuid(),
  pay_no         text not null unique,
  supplier_id    uuid not null references public.suppliers(id),
  bill_id        uuid not null references public.supplier_bills(id),
  pay_date       date not null default current_date,
  account_id     int not null references public.cash_accounts(id),
  amount         numeric(16,2) not null check (amount > 0),
  mode           text not null default 'bank_transfer' check (mode in ('cash','cheque','bank_transfer','online')),
  instrument_no  text,
  notes          text,
  status         text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason  text,
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);

-- ---------- RLS ----------
alter table public.suppliers              enable row level security;
alter table public.purchase_requests      enable row level security;
alter table public.purchase_request_lines enable row level security;
alter table public.purchase_orders        enable row level security;
alter table public.po_lines               enable row level security;
alter table public.po_receipts            enable row level security;
alter table public.supplier_bills         enable row level security;
alter table public.supplier_bill_lines    enable row level security;
alter table public.supplier_payments      enable row level security;

create or replace function public.can_see_purchase() returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1 or public.access_level('store') >= 1
$$;
drop policy if exists sup_read on public.suppliers;
create policy sup_read on public.suppliers for select to authenticated using (public.can_see_purchase() or public.access_level('import') >= 1);
drop policy if exists pr_read on public.purchase_requests;
create policy pr_read on public.purchase_requests for select to authenticated using (public.can_see_purchase() or created_by = auth.uid());
drop policy if exists prl_read on public.purchase_request_lines;
create policy prl_read on public.purchase_request_lines for select to authenticated
  using (exists (select 1 from public.purchase_requests r where r.id = pr_id and (public.can_see_purchase() or r.created_by = auth.uid())));
drop policy if exists po_read on public.purchase_orders;
create policy po_read on public.purchase_orders for select to authenticated using (public.can_see_purchase());
drop policy if exists pol_read on public.po_lines;
create policy pol_read on public.po_lines for select to authenticated using (public.can_see_purchase());
drop policy if exists por_read on public.po_receipts;
create policy por_read on public.po_receipts for select to authenticated using (public.can_see_purchase());
drop policy if exists sb_read on public.supplier_bills;
create policy sb_read on public.supplier_bills for select to authenticated using (public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1);
drop policy if exists sbl_read on public.supplier_bill_lines;
create policy sbl_read on public.supplier_bill_lines for select to authenticated using (public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1);
drop policy if exists spay_read on public.supplier_payments;
create policy spay_read on public.supplier_payments for select to authenticated using (public.access_level('purchase') >= 1 or public.access_level('accounts') >= 1);

drop trigger if exists audit_suppliers on public.suppliers;
create trigger audit_suppliers after insert or update or delete on public.suppliers for each row execute function public.log_change();
drop trigger if exists audit_pos on public.purchase_orders;
create trigger audit_pos after insert or update or delete on public.purchase_orders for each row execute function public.log_change();
drop trigger if exists audit_sbills on public.supplier_bills;
create trigger audit_sbills after insert or update on public.supplier_bills for each row execute function public.log_change();
drop trigger if exists audit_spay on public.supplier_payments;
create trigger audit_spay after insert or update on public.supplier_payments for each row execute function public.log_change();

create or replace function public.pur_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'purchase' $$;

-- notify everyone with module >= level (plus masters)
create or replace function public.notify_module(mod text, min_level text, ntype text, ttl text, bdy text, lnk text, ref uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  select pr.id, ntype, ttl, bdy, lnk, ref from public.profiles pr
  where pr.active and pr.status = 'approved' and pr.id is distinct from auth.uid()
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = mod
         and (case ua.level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end) >=
             (case min_level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end)))
$$;

-- ---------- suppliers ----------
create or replace function public.save_supplier(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(p->>'id','')::uuid;
begin
  if public.access_level('purchase') < 2 and public.access_level('import') < 2 then raise exception 'You do not have permission to add or edit suppliers (Purchase user level needed).'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the supplier name.'; end if;
  begin
    if sid is null then
      insert into public.suppliers (supplier_code, name) values ('SUP-' || lpad(nextval('public.sup_seq')::text, 4, '0'), trim(p->>'name')) returning id into sid;
    end if;
    update public.suppliers set name = trim(p->>'name'), kind = coalesce(nullif(p->>'kind',''), kind), contact_person = p->>'contact_person', phone = p->>'phone',
      email = p->>'email', address = p->>'address', city = p->>'city', country = coalesce(nullif(p->>'country',''), country), ntn = p->>'ntn', strn = p->>'strn',
      payment_days = coalesce(nullif(p->>'payment_days','')::int, payment_days), bank_details = p->>'bank_details', categories = p->>'categories',
      active = coalesce((p->>'active')::boolean, active), notes = p->>'notes'
    where id = sid;
  exception when unique_violation then raise exception 'A supplier named "%" already exists.', trim(p->>'name');
  end;
  return sid;
end $$;
grant execute on function public.save_supplier(jsonb) to authenticated;

-- ---------- purchase requests ----------
create or replace function public.submit_pr(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; l jsonb; n int := 0; no text;
begin
  if public.access_level('store') < 2 and public.access_level('purchase') < 2 and public.access_level('projects') < 2 and public.access_level('service') < 3 then
    raise exception 'You do not have permission to request purchases.'; end if;
  no := 'PR-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.pr_seq')::text, 4, '0');
  insert into public.purchase_requests (pr_no, needed_by, store_id, purpose)
  values (no, nullif(p->>'needed_by','')::date, nullif(p->>'store_id','')::int, p->>'purpose') returning id into rid;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if nullif(l->>'item_id','') is null or coalesce((l->>'qty')::numeric, 0) <= 0 then continue; end if;
    insert into public.purchase_request_lines (pr_id, item_id, qty, remarks) values (rid, (l->>'item_id')::uuid, (l->>'qty')::numeric, l->>'remarks');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Add at least one item with quantity.'; end if;
  perform public.notify_module('purchase', 'manager', 'purchase_request', 'Purchase request ' || no, n || ' item(s)' || coalesce(' · ' || (p->>'purpose'), ''), '/purchase', rid);
  return rid;
end $$;
grant execute on function public.submit_pr(jsonb) to authenticated;

create or replace function public.decide_pr(rid uuid, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.purchase_requests;
begin
  if public.access_level('purchase') < 3 then raise exception 'Only a Purchase Manager can approve purchase requests.'; end if;
  select * into r from public.purchase_requests where id = rid for update;
  if r.id is null or r.status <> 'submitted' then raise exception 'This request is not waiting for approval.'; end if;
  if not approve and coalesce(trim(note),'') = '' then raise exception 'Give a reason for rejecting.'; end if;
  update public.purchase_requests set status = case when approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = note where id = rid;
  insert into public.notifications (user_id, type, title, body, link, ref_id)
  values (r.created_by, 'pr_' || case when approve then 'approved' else 'rejected' end, r.pr_no || case when approve then ' approved' else ' rejected' end, note, '/purchase', rid);
end $$;
grant execute on function public.decide_pr(uuid, boolean, text) to authenticated;

-- ---------- purchase orders ----------
create or replace function public.po_recalc(pid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare po public.purchase_orders; sub numeric; disc numeric; tax numeric;
begin
  select * into po from public.purchase_orders where id = pid;
  select coalesce(sum(amount), 0) into sub from public.po_lines where po_id = pid;
  disc := round(sub * po.discount_percent / 100, 2);
  tax := round((sub - disc) * po.tax_percent / 100, 2);
  update public.purchase_orders set subtotal = sub, discount_amount = disc, tax_amount = tax, total = sub - disc + tax,
         needs_approval = (sub - disc + tax) > coalesce(public.pur_setting('po_approval_amount')::numeric, 500000)
  where id = pid;
end $$;

create or replace function public.save_po(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid := nullif(p->>'id','')::uuid; po public.purchase_orders; l jsonb; n int := 0; pr public.purchase_requests;
begin
  if public.access_level('purchase') < 2 then raise exception 'You do not have permission to make purchase orders (Purchase user level needed).'; end if;
  if nullif(p->>'supplier_id','') is null then raise exception 'Choose the supplier.'; end if;
  if nullif(p->>'store_id','') is null then raise exception 'Choose the store where goods will be delivered.'; end if;
  if not exists (select 1 from public.suppliers where id = (p->>'supplier_id')::uuid and active) then raise exception 'Supplier not found or inactive.'; end if;
  if pid is null then
    if nullif(p->>'pr_id','') is not null then
      select * into pr from public.purchase_requests where id = (p->>'pr_id')::uuid for update;
      if pr.status <> 'approved' then raise exception 'Purchase request % is not approved.', pr.pr_no; end if;
    end if;
    insert into public.purchase_orders (po_no, supplier_id, po_date, expected_date, store_id, pr_id, tax_percent, discount_percent, terms, notes)
    values ('PO-' || to_char(coalesce(nullif(p->>'po_date','')::date, current_date), 'YYYY') || '-' || lpad(nextval('public.po_seq')::text, 4, '0'),
            (p->>'supplier_id')::uuid, coalesce(nullif(p->>'po_date','')::date, current_date), nullif(p->>'expected_date','')::date, (p->>'store_id')::int, pr.id,
            coalesce(nullif(p->>'tax_percent','')::numeric, public.pur_setting('default_tax_percent')::numeric, 0), coalesce(nullif(p->>'discount_percent','')::numeric, 0),
            coalesce(p->>'terms', public.pur_setting('po_terms')), p->>'notes')
    returning * into po;
    if pr.id is not null then update public.purchase_requests set status = 'ordered', po_id = po.id where id = pr.id; end if;
  else
    select * into po from public.purchase_orders where id = pid for update;
    if po.id is null then raise exception 'Purchase order not found.'; end if;
    if po.status not in ('draft','pending_approval','approved') then raise exception 'PO % is already % and cannot be edited.', po.po_no, po.status; end if;
    if not (public.access_level('purchase') >= 3 or po.created_by = auth.uid()) then raise exception 'Only the person who made this PO or a Purchase Manager can edit it.'; end if;
    update public.purchase_orders set supplier_id = (p->>'supplier_id')::uuid, po_date = coalesce(nullif(p->>'po_date','')::date, po_date),
      expected_date = nullif(p->>'expected_date','')::date, store_id = (p->>'store_id')::int,
      tax_percent = coalesce(nullif(p->>'tax_percent','')::numeric, tax_percent), discount_percent = coalesce(nullif(p->>'discount_percent','')::numeric, discount_percent),
      terms = coalesce(p->>'terms', terms), notes = coalesce(p->>'notes', notes), status = 'draft', approved_by = null, approved_at = null
    where id = pid returning * into po;
  end if;
  if p ? 'lines' then
    delete from public.po_lines where po_id = po.id;
    for l in select * from jsonb_array_elements(p->'lines') loop
      if nullif(l->>'item_id','') is null then continue; end if;
      if coalesce((l->>'qty')::numeric, 0) <= 0 then raise exception 'Quantity must be more than 0.'; end if;
      if coalesce((l->>'rate')::numeric, -1) < 0 then raise exception 'Enter the rate for every line.'; end if;
      n := n + 1;
      insert into public.po_lines (po_id, sort, item_id, description, qty, rate)
      values (po.id, n, (l->>'item_id')::uuid, nullif(l->>'description',''), (l->>'qty')::numeric, (l->>'rate')::numeric);
    end loop;
    if n = 0 then raise exception 'Add at least one item to the PO.'; end if;
  end if;
  perform public.po_recalc(po.id);
  return po.id;
end $$;
grant execute on function public.save_po(jsonb) to authenticated;

-- submit | approve | return | send | cancel | close
create or replace function public.po_action(pid uuid, action text, note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare po public.purchase_orders; mgr boolean := public.access_level('purchase') >= 3;
begin
  select * into po from public.purchase_orders where id = pid for update;
  if po.id is null then raise exception 'Purchase order not found.'; end if;
  if action = 'submit' then
    if po.status <> 'draft' then raise exception 'PO % is not a draft.', po.po_no; end if;
    if not po.needs_approval then update public.purchase_orders set status = 'approved', approved_at = now() where id = pid; return 'approved'; end if;
    update public.purchase_orders set status = 'pending_approval', approval_note = null where id = pid;
    perform public.notify_module('purchase', 'manager', 'po_approval', 'PO approval needed: ' || po.po_no,
      (select name from public.suppliers where id = po.supplier_id) || ' · Rs ' || to_char(po.total, 'FM999,999,999,990'), '/purchase/' || pid, pid);
    return 'pending_approval';
  elsif action in ('approve','return') then
    if not mgr then raise exception 'Only a Purchase Manager can approve purchase orders.'; end if;
    if po.status <> 'pending_approval' then raise exception 'PO % is not waiting for approval.', po.po_no; end if;
    if po.created_by = auth.uid() and not public.is_master() then raise exception 'You cannot approve your own purchase order.'; end if;
    if action = 'approve' then update public.purchase_orders set status = 'approved', approved_by = auth.uid(), approved_at = now(), approval_note = note where id = pid;
    else update public.purchase_orders set status = 'draft', approval_note = coalesce(note, 'Returned for changes') where id = pid; end if;
    insert into public.notifications (user_id, type, title, body, link, ref_id)
    values (po.created_by, 'po_' || action, po.po_no || case when action = 'approve' then ' approved' else ' returned for changes' end, note, '/purchase/' || pid, pid);
    return case when action = 'approve' then 'approved' else 'draft' end;
  elsif action = 'send' then
    if po.status = 'draft' and po.needs_approval then raise exception 'PO % needs approval before it can be sent.', po.po_no; end if;
    if po.status not in ('draft','approved') then raise exception 'PO % cannot be sent (status %).', po.po_no, po.status; end if;
    update public.purchase_orders set status = 'sent', approved_at = coalesce(approved_at, now()) where id = pid;
    perform public.notify_module('store', 'user', 'po_sent', 'Goods expected: ' || po.po_no,
      (select name from public.suppliers where id = po.supplier_id) || coalesce(' · by ' || to_char(po.expected_date, 'DD Mon'), ''), '/purchase/' || pid, pid);
    return 'sent';
  elsif action = 'cancel' then
    if not (mgr or po.created_by = auth.uid()) then raise exception 'Only a Purchase Manager can cancel this PO.'; end if;
    if exists (select 1 from public.po_lines where po_id = pid and received_qty > 0) then raise exception 'Goods have been received on this PO. Close it instead of cancelling.'; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Give a reason.'; end if;
    update public.purchase_orders set status = 'cancelled', approval_note = note where id = pid;
    update public.purchase_requests set status = 'approved', po_id = null where po_id = pid;
    return 'cancelled';
  elsif action = 'close' then
    if not mgr then raise exception 'Only a Purchase Manager can close a PO.'; end if;
    if po.status not in ('partial','sent','approved') then raise exception 'PO % cannot be closed (status %).', po.po_no, po.status; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Why is the rest not needed?'; end if;
    update public.purchase_orders set status = 'closed', approval_note = note where id = pid;
    return 'closed';
  end if;
  raise exception 'Unknown action %', action;
end $$;
grant execute on function public.po_action(uuid, text, text) to authenticated;

-- ---------- receive goods against PO → GRN (stock in at PO rate) ----------
create or replace function public.receive_po(pid uuid, lines jsonb, notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare po public.purchase_orders; l jsonb; pl public.po_lines; mv jsonb := '[]'; got jsonb := '[]'; mid uuid; q numeric;
begin
  if public.access_level('store') < 2 then raise exception 'Only a store user can receive goods.'; end if;
  select * into po from public.purchase_orders where id = pid for update;
  if po.id is null then raise exception 'Purchase order not found.'; end if;
  if po.status not in ('sent','approved','partial') then raise exception 'Goods can be received only on an approved or sent PO (this one is %).', po.status; end if;
  for l in select * from jsonb_array_elements(lines) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    select * into pl from public.po_lines where id = (l->>'line_id')::bigint and po_id = pid for update;
    if pl.id is null then raise exception 'Line not found on this PO.'; end if;
    if pl.received_qty + q > pl.qty then
      raise exception 'Cannot receive more than ordered for % (ordered %, already received %).', (select name from public.items where id = pl.item_id), pl.qty, pl.received_qty; end if;
    mv := mv || jsonb_build_object('item_id', pl.item_id, 'qty', q, 'rate', pl.rate);
    got := got || jsonb_build_object('line_id', pl.id, 'qty', q);
  end loop;
  if jsonb_array_length(mv) = 0 then raise exception 'Enter the quantity received.'; end if;
  mid := public.post_stock_move(jsonb_build_object('type','in','store_id',po.store_id,'party',(select name from public.suppliers where id = po.supplier_id),
           'reference', po.po_no, 'notes', coalesce(notes, 'Received against ' || po.po_no), 'lines', mv));
  for l in select * from jsonb_array_elements(got) loop
    update public.po_lines set received_qty = received_qty + (l->>'qty')::numeric where id = (l->>'line_id')::bigint;
  end loop;
  insert into public.po_receipts (po_id, move_id, lines) values (pid, mid, got);
  -- remember last purchase rate on the item
  update public.items i set purchase_rate = pl2.rate from public.po_lines pl2
  where pl2.po_id = pid and pl2.item_id = i.id and exists (select 1 from jsonb_array_elements(got) g where (g->>'line_id')::bigint = pl2.id);
  update public.purchase_orders set status = case when exists (select 1 from public.po_lines where po_id = pid and received_qty < qty) then 'partial' else 'received' end where id = pid;
  perform public.notify_module('purchase', 'user', 'po_received', 'Goods received: ' || po.po_no, (select move_no from public.stock_moves where id = mid), '/purchase/' || pid, pid);
  return mid;
end $$;
grant execute on function public.receive_po(uuid, jsonb, text) to authenticated;

-- if a GRN that came from a PO is cancelled in Store, undo the received qty (blocked if already billed)
create or replace function public.trg_po_grn_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.po_receipts; l jsonb;
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    select * into r from public.po_receipts where move_id = new.id;
    if r.id is not null then
      for l in select * from jsonb_array_elements(r.lines) loop
        if exists (select 1 from public.po_lines where id = (l->>'line_id')::bigint and received_qty - (l->>'qty')::numeric < billed_qty) then
          raise exception 'This GRN is already billed by the supplier. Cancel the supplier bill first.'; end if;
        update public.po_lines set received_qty = received_qty - (l->>'qty')::numeric where id = (l->>'line_id')::bigint;
      end loop;
      update public.purchase_orders set status = case when exists (select 1 from public.po_lines where po_id = r.po_id and received_qty > 0) then 'partial' else 'sent' end
      where id = r.po_id and status in ('partial','received');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_po_grn_cancel on public.stock_moves;
create trigger trg_po_grn_cancel after update of status on public.stock_moves for each row execute function public.trg_po_grn_cancel();

-- ---------- supplier bills ----------
-- p: {supplier_id, po_id?, supplier_invoice, bill_date, due_date?, description,
--     lines: [{po_line_id, qty}]  (from PO: qty <= received - billed, rate = PO rate)
--     or amount + tax_amount for a bill without PO (services, transport, rent)}
create or replace function public.create_supplier_bill(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare bid uuid; s public.suppliers; po public.purchase_orders; l jsonb; pl public.po_lines; q numeric; sub numeric := 0; tax numeric; n int := 0; d date;
begin
  if public.access_level('purchase') < 2 and public.access_level('accounts') < 2 then raise exception 'You do not have permission to enter supplier bills.'; end if;
  select * into s from public.suppliers where id = nullif(p->>'supplier_id','')::uuid;
  if s.id is null then raise exception 'Choose the supplier.'; end if;
  d := coalesce(nullif(p->>'bill_date','')::date, current_date);
  if d > current_date then raise exception 'Bill date cannot be in the future.'; end if;
  -- all checks first, so a rejected bill never uses up a bill number
  if coalesce(trim(p->>'supplier_invoice'),'') <> '' and exists (select 1 from public.supplier_bills where supplier_id = s.id
       and lower(supplier_invoice) = lower(trim(p->>'supplier_invoice')) and status <> 'cancelled') then
    raise exception 'Supplier invoice % is already entered for this supplier.', p->>'supplier_invoice'; end if;
  if nullif(p->>'po_id','') is not null then
    select * into po from public.purchase_orders where id = (p->>'po_id')::uuid;
    if po.id is null or po.supplier_id <> s.id then raise exception 'This PO does not belong to the supplier.'; end if;
    for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
      q := coalesce(nullif(l->>'qty','')::numeric, 0);
      if q <= 0 then continue; end if;
      select * into pl from public.po_lines where id = (l->>'po_line_id')::bigint and po_id = po.id;
      if pl.id is null then raise exception 'Line not on this PO.'; end if;
      if pl.billed_qty + q > pl.received_qty then
        raise exception 'Bill quantity for % is more than received (received %, already billed %). Receive the goods first.',
          (select name from public.items where id = pl.item_id), pl.received_qty, pl.billed_qty; end if;
      n := n + 1;
    end loop;
    if n = 0 then raise exception 'Enter the quantity being billed.'; end if;
    n := 0;
  else
    if coalesce(nullif(p->>'amount','')::numeric, 0) <= 0 then raise exception 'Enter the bill amount.'; end if;
    if coalesce(nullif(p->>'tax_amount','')::numeric, 0) < 0 then raise exception 'Tax cannot be negative.'; end if;
    if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe what this bill is for.'; end if;
  end if;
  begin
    insert into public.supplier_bills (bill_no, supplier_id, supplier_invoice, bill_date, due_date, description, total)
    values ('SB-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.sb_seq')::text, 4, '0'), s.id, nullif(trim(p->>'supplier_invoice'),''), d,
            coalesce(nullif(p->>'due_date','')::date, d + s.payment_days), p->>'description', 1)
    returning id into bid;
  exception when unique_violation then raise exception 'Supplier invoice % is already entered for this supplier.', p->>'supplier_invoice';
  end;
  if nullif(p->>'po_id','') is not null then
    select * into po from public.purchase_orders where id = (p->>'po_id')::uuid for update;
    if po.id is null or po.supplier_id <> s.id then raise exception 'This PO does not belong to the supplier.'; end if;
    for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
      q := coalesce(nullif(l->>'qty','')::numeric, 0);
      if q <= 0 then continue; end if;
      select * into pl from public.po_lines where id = (l->>'po_line_id')::bigint and po_id = po.id for update;
      if pl.id is null then raise exception 'Line not on this PO.'; end if;
      if pl.billed_qty + q > pl.received_qty then
        raise exception 'Bill quantity for % is more than received (received %, already billed %). Receive the goods first.',
          (select name from public.items where id = pl.item_id), pl.received_qty, pl.billed_qty; end if;
      insert into public.supplier_bill_lines (bill_id, po_line_id, description, qty, rate)
      values (bid, pl.id, coalesce(pl.description, (select name from public.items where id = pl.item_id)), q, pl.rate);
      update public.po_lines set billed_qty = billed_qty + q where id = pl.id;
      sub := sub + round(q * pl.rate, 2); n := n + 1;
    end loop;
    if n = 0 then raise exception 'Enter the quantity being billed.'; end if;
    sub := round(sub * (1 - po.discount_percent / 100), 2);
    tax := round(sub * po.tax_percent / 100, 2);
    update public.supplier_bills set po_id = po.id, subtotal = sub, tax_amount = tax, total = sub + tax where id = bid;
  else
    sub := coalesce(nullif(p->>'amount','')::numeric, 0); tax := coalesce(nullif(p->>'tax_amount','')::numeric, 0);
    if sub <= 0 then raise exception 'Enter the bill amount.'; end if;
    if tax < 0 then raise exception 'Tax cannot be negative.'; end if;
    if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe what this bill is for.'; end if;
    insert into public.supplier_bill_lines (bill_id, description, qty, rate) values (bid, trim(p->>'description'), 1, sub);
    update public.supplier_bills set subtotal = sub, tax_amount = tax, total = sub + tax where id = bid;
  end if;
  perform public.notify_module('accounts', 'manager', 'supplier_bill', 'Supplier bill to approve',
    s.name || ' · Rs ' || to_char((select total from public.supplier_bills where id = bid), 'FM999,999,999,990'), '/payables', bid);
  return bid;
end $$;
grant execute on function public.create_supplier_bill(jsonb) to authenticated;

create or replace function public.bill_paid(bid uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0) from public.supplier_payments where bill_id = bid and status = 'posted'
$$;

-- approve | reject | cancel
create or replace function public.bill_action(bid uuid, action text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.supplier_bills;
begin
  select * into b from public.supplier_bills where id = bid for update;
  if b.id is null then raise exception 'Bill not found.'; end if;
  if action in ('approve','reject') then
    if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can approve supplier bills.'; end if;
    if b.status <> 'pending' then raise exception 'Bill % is not waiting for approval.', b.bill_no; end if;
    if b.created_by = auth.uid() and not public.is_master() then raise exception 'You cannot approve a bill you entered.'; end if;
    if action = 'reject' and coalesce(trim(note),'') = '' then raise exception 'Give a reason for rejecting.'; end if;
    update public.supplier_bills set status = case when action = 'approve' then 'approved' else 'rejected' end, approved_by = auth.uid(), approved_at = now(), decision_note = note where id = bid;
    if action = 'reject' then
      update public.po_lines pl set billed_qty = pl.billed_qty - bl.qty from public.supplier_bill_lines bl where bl.bill_id = bid and bl.po_line_id = pl.id;
    end if;
  elsif action = 'cancel' then
    if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel a bill.'; end if;
    if public.bill_paid(bid) > 0 then raise exception 'This bill has payments. Cancel the payments first.'; end if;
    if b.status in ('cancelled','rejected') then raise exception 'Bill is already %.', b.status; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Give a reason.'; end if;
    update public.supplier_bills set status = 'cancelled', decision_note = note where id = bid;
    update public.po_lines pl set billed_qty = pl.billed_qty - bl.qty from public.supplier_bill_lines bl where bl.bill_id = bid and bl.po_line_id = pl.id;
  else raise exception 'Unknown action %', action;
  end if;
end $$;
grant execute on function public.bill_action(uuid, text, text) to authenticated;

-- ---------- pay supplier → cash book OUT ----------
create or replace function public.pay_supplier(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.supplier_bills; s public.suppliers; amt numeric := (p->>'amount')::numeric; bal numeric; pid uuid; no text; d date := coalesce(nullif(p->>'pay_date','')::date, current_date);
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay suppliers.'; end if;
  select * into b from public.supplier_bills where id = (p->>'bill_id')::uuid for update;
  if b.id is null then raise exception 'Bill not found.'; end if;
  if b.status not in ('approved','partial') then raise exception 'Bill % must be approved before payment (status %).', b.bill_no, b.status; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  bal := b.total - public.bill_paid(b.id);
  if amt > bal then raise exception 'Amount is more than the balance of % (Rs %).', b.bill_no, to_char(bal, 'FM999,999,999,990.00'); end if;
  if coalesce(p->>'mode','bank_transfer') <> 'cash' and (select kind from public.cash_accounts where id = (p->>'account_id')::int) = 'cash' then
    raise exception 'Cheque / bank / online payments must go from a bank account.'; end if;
  select * into s from public.suppliers where id = b.supplier_id;
  no := 'SP-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.sp_seq')::text, 4, '0');
  insert into public.supplier_payments (pay_no, supplier_id, bill_id, pay_date, account_id, amount, mode, instrument_no, notes)
  values (no, s.id, b.id, d, (p->>'account_id')::int, amt, coalesce(nullif(p->>'mode',''), 'bank_transfer'), p->>'instrument_no', p->>'notes')
  returning id into pid;
  perform public.cash_post((p->>'account_id')::int, d, -amt, 'supplier_payment', pid, no, s.name, 'Payment for ' || b.bill_no || coalesce(' (inv ' || b.supplier_invoice || ')', ''));
  update public.supplier_bills set status = case when public.bill_paid(b.id) >= total then 'paid' else 'partial' end where id = b.id;
  return pid;
end $$;
grant execute on function public.pay_supplier(jsonb) to authenticated;

create or replace function public.cancel_supplier_payment(pid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare sp public.supplier_payments;
begin
  if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel a payment.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into sp from public.supplier_payments where id = pid for update;
  if sp.id is null or sp.status = 'cancelled' then raise exception 'Payment not found or already cancelled.'; end if;
  perform public.cash_post(sp.account_id, current_date, sp.amount, 'reversal', sp.id, sp.pay_no, (select name from public.suppliers where id = sp.supplier_id), 'Cancelled: ' || reason);
  update public.supplier_payments set status = 'cancelled', cancel_reason = reason where id = pid;
  update public.supplier_bills set status = case when public.bill_paid(id) = 0 then 'approved' else 'partial' end where id = sp.bill_id;
end $$;
grant execute on function public.cancel_supplier_payment(uuid, text) to authenticated;

-- ---------- payables: per bill with ageing ----------
create or replace function public.payables() returns table (
  bill_id uuid, bill_no text, supplier_id uuid, supplier text, supplier_invoice text, bill_date date, due_date date,
  total numeric, paid numeric, balance numeric, status text, days_overdue int)
language sql stable security definer set search_path = public as $$
  select b.id, b.bill_no, s.id, s.name, b.supplier_invoice, b.bill_date, b.due_date, b.total, public.bill_paid(b.id),
         b.total - public.bill_paid(b.id), b.status, greatest(current_date - b.due_date, 0)
  from public.supplier_bills b join public.suppliers s on s.id = b.supplier_id
  where b.status in ('pending','approved','partial') and (public.access_level('accounts') >= 1 or public.access_level('purchase') >= 1)
  order by b.due_date
$$;
grant execute on function public.payables() to authenticated;

-- cash book: supplier_payment already allowed in 08

-- ==================== 12_client_management.sql ====================
-- =====================================================================
--  ASG ERP · 12 — Client Management (service clients: sites, systems, complaints)
--  Clients = sites (site address, contact person, contact no, WhatsApp, file no, app id)
--  with any number of systems (type, install date, warranty), complaints with an
--  auto number, technician, equipment changed + parts, invoice and payment,
--  optional monthly bills, payments (cash / online with channel + reference),
--  dues, field staff,
--  daily cash book (opening balance carried forward, expense heads,
--  staff floats: handover / staff expense / return, approval above a
--  limit, day closing lock, bill photo), month-wise reports, Excel import.
--
--  Access: module 'cms'  view 1 · user 2 (enter data) · manager 3
--          (approve, generate bills, cancel, close day) · admin 4 (settings, import)
--
--  STANDALONE: needs only 01, 03, 04, 05 (login, access, notifications).
--  It does not use stores, cash book or any other module, so the same file
--  runs in a separate "Client Manager" database and, later, in the ERP —
--  the merge is a straight copy of the cm_* tables.
--  Re-run safe. Writes only through functions.
-- =====================================================================

-- module key 'cms' in user access
alter table public.user_access drop constraint if exists user_access_module_check;
alter table public.user_access add constraint user_access_module_check check (module in
  ('crm','store','purchase','import','sales','hr','payroll','service','accounts','projects','reports','cms'));

-- Client Management level: own 'cms' access, and an Accounts Manager counts as a CMS manager (full cash book access)
create or replace function public.cm_lvl() returns int
language sql stable security definer set search_path = public as $$
  select greatest(public.access_level('cms'), case when public.access_level('accounts') >= 3 then 3 else 0 end)
$$;
grant execute on function public.cm_lvl() to authenticated;

-- settings table (also created by 07; repeated so this file runs standalone)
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

insert into public.app_settings (key, value) values ('cms', jsonb_build_object(
  'company_name', 'ASG Systems',
  'due_days', 10,
  'approval_limit', 5000,
  'heads', jsonb_build_array('Petrol / Patrol','Bike Service / Repair','Staff Lunch','Tea / Refreshment','Water','Utility Bills','Office Supplies','Medical','Guest','Repair / Maintenance','Transport','Miscellaneous'),
  'channels', jsonb_build_array('Bank Transfer','JazzCash','Easypaisa','Cheque','Other'),
  'categories', jsonb_build_array('Not Working','Remote Issue','Battery','Wiring','Motor Fault','Sensor / Photocell','Fence Voltage Low','Shifting','Billing','Other'),
  'system_types', jsonb_build_array(
    jsonb_build_object('name','Fence','warranty_months',12), jsonb_build_object('name','D5 Evo','warranty_months',12),
    jsonb_build_object('name','D10','warranty_months',12), jsonb_build_object('name','D3','warranty_months',12),
    jsonb_build_object('name','D2 Turbo','warranty_months',12), jsonb_build_object('name','Swing System','warranty_months',12),
    jsonb_build_object('name','Sliding Gate','warranty_months',12), jsonb_build_object('name','Traffic Barrier','warranty_months',12),
    jsonb_build_object('name','CCTV','warranty_months',12)),
  'areas', jsonb_build_array(),
  'wa_template', 'Dear {name}, your balance with {company} for {site} is Rs {amount}. Kindly pay at your earliest. Thank you.'
)) on conflict (key) do nothing;

create sequence if not exists public.cm_client_seq;
create sequence if not exists public.cm_bill_seq;
create sequence if not exists public.cm_rcp_seq;
create sequence if not exists public.cm_cmp_seq;
create sequence if not exists public.cm_cash_seq;

-- ---------- tables ----------
create table if not exists public.cm_staff (
  id          serial primary key,
  name        text not null,
  phone       text,
  role        text,
  profile_id  uuid references public.profiles(id),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists cm_staff_name_unique on public.cm_staff (lower(name));

create table if not exists public.cm_clients (
  id             uuid primary key default gen_random_uuid(),
  client_no      text not null unique,
  name           text not null,
  contact_person text,
  mobile         text,
  mobile_norm    text,
  alt_phone      text,
  email          text,
  address        text,
  area           text,
  city           text,
  service        text,                 -- what they get (package / plan)
  monthly_fee    numeric(14,2) not null default 0 check (monthly_fee >= 0),
  billing_start  date not null default date_trunc('month', current_date)::date,
  status         text not null default 'active' check (status in ('active','paused','closed')),
  pay_ref        text,                 -- reference the client writes on online transfers
  company_id     uuid,                 -- optional link to ERP companies after merge
  notes          text,
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
alter table public.cm_clients add column if not exists file_no text;
alter table public.cm_clients add column if not exists app_id text;
alter table public.cm_clients add column if not exists whatsapp text;
alter table public.cm_clients add column if not exists ref_by text;
create unique index if not exists cm_clients_appid on public.cm_clients (lower(app_id)) where coalesce(app_id,'') <> '';
create index if not exists cm_clients_name on public.cm_clients (lower(name));

-- systems installed at a client's site (any number)
create table if not exists public.cm_systems (
  id               serial primary key,
  client_id        uuid not null references public.cm_clients(id) on delete cascade,
  system_type      text not null,
  install_date     date,
  warranty_months  int not null default 12 check (warranty_months between 0 and 120),
  serial_no        text,
  notes            text,
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);
create index if not exists cm_systems_client on public.cm_systems (client_id);

create unique index if not exists cm_clients_payref on public.cm_clients (lower(pay_ref)) where coalesce(pay_ref,'') <> '';
create index if not exists cm_clients_mobile on public.cm_clients (mobile_norm);

create table if not exists public.cm_bills (
  id           uuid primary key default gen_random_uuid(),
  bill_no      text not null unique,
  client_id    uuid not null references public.cm_clients(id),
  period       date not null,          -- first day of the billed month
  kind         text not null default 'monthly' check (kind in ('monthly','extra','complaint')),
  description  text,
  amount       numeric(14,2) not null check (amount > 0),
  due_date     date not null,
  status       text not null default 'open' check (status in ('open','cancelled')),
  cancel_reason text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create unique index if not exists cm_bills_one_monthly on public.cm_bills (client_id, period) where kind = 'monthly' and status = 'open';
create index if not exists cm_bills_period on public.cm_bills (period);

create table if not exists public.cm_payments (
  id            uuid primary key default gen_random_uuid(),
  receipt_no    text not null unique,
  client_id     uuid not null references public.cm_clients(id),
  pay_date      date not null default current_date,
  amount        numeric(14,2) not null check (amount > 0),
  mode          text not null check (mode in ('cash','online')),
  channel       text,
  reference     text,
  staff_id      int references public.cm_staff(id),   -- who collected it
  notes         text,
  status        text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists cm_payments_date on public.cm_payments (pay_date);

create table if not exists public.cm_complaints (
  id            uuid primary key default gen_random_uuid(),
  complaint_no  text not null unique,
  client_id     uuid not null references public.cm_clients(id),
  opened_at     timestamptz not null default now(),
  category      text,
  description   text not null,
  priority      text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  staff_id      int references public.cm_staff(id),
  status        text not null default 'new' check (status in ('new','in_progress','done','cancelled')),
  resolved_at   timestamptz,
  resolution    text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists public.cm_complaint_log (
  id            bigserial primary key,
  complaint_id  uuid not null references public.cm_complaints(id) on delete cascade,
  at            timestamptz not null default now(),
  by_user       uuid references public.profiles(id) default auth.uid(),
  action        text not null,
  note          text
);

alter table public.cm_complaints add column if not exists system_id int references public.cm_systems(id);
alter table public.cm_complaints add column if not exists contact_person text;
alter table public.cm_complaints add column if not exists contact_no text;
alter table public.cm_complaints add column if not exists equipment_changed boolean not null default false;
alter table public.cm_complaints add column if not exists parts text;
alter table public.cm_complaints add column if not exists charge numeric(14,2) not null default 0 check (charge >= 0);
alter table public.cm_complaints add column if not exists bill_id uuid references public.cm_bills(id);
alter table public.cm_bills add column if not exists complaint_id uuid references public.cm_complaints(id);

-- daily cash book: 'in' + 'staff_return' add to the box; 'out' + 'handover' take from it.
-- staff float: handover gives cash to a staff member, staff_expense is what they spent from it,
-- staff_return is what they gave back. staff_expense does not touch the box.
create table if not exists public.cm_cash (
  id             bigserial primary key,
  entry_no       text not null unique,
  entry_date     date not null default current_date,
  kind           text not null,
  staff_id       int references public.cm_staff(id),
  party          text,
  description    text not null,
  head           text,
  amount         numeric(14,2) not null check (amount > 0),
  status         text not null default 'posted' check (status in ('posted','pending','rejected','cancelled')),
  approved_by    uuid references public.profiles(id),
  approved_at    timestamptz,
  decision_note  text,
  photo_path     text,
  cancel_reason  text,
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create index if not exists cm_cash_date on public.cm_cash (entry_date);
-- 'collection' = cash a staff member collected from a client (in their hand until handed in with 'staff_return')
alter table public.cm_cash drop constraint if exists cm_cash_kind_check;
alter table public.cm_cash add constraint cm_cash_kind_check check (kind in ('in','out','handover','staff_expense','staff_return','collection'));
alter table public.cm_cash add column if not exists payment_id uuid references public.cm_payments(id);
create unique index if not exists cm_cash_payment on public.cm_cash (payment_id) where payment_id is not null;

create table if not exists public.cm_day_close (
  close_date    date primary key,
  book_balance  numeric(14,2) not null,
  counted       numeric(14,2) not null,
  difference    numeric(14,2) not null,
  note          text,
  closed_by     uuid references public.profiles(id) default auth.uid(),
  closed_at     timestamptz not null default now()
);

-- ---------- RLS: anyone with Client Management access reads; writes only via functions ----------
alter table public.cm_staff         enable row level security;
alter table public.cm_clients       enable row level security;
alter table public.cm_bills         enable row level security;
alter table public.cm_payments      enable row level security;
alter table public.cm_complaints    enable row level security;
alter table public.cm_complaint_log enable row level security;
alter table public.cm_cash          enable row level security;
alter table public.cm_systems       enable row level security;
drop policy if exists cm_systems_read on public.cm_systems;
create policy cm_systems_read on public.cm_systems for select to authenticated using (public.cm_lvl() >= 1);
alter table public.cm_day_close     enable row level security;
drop policy if exists cm_staff_read on public.cm_staff;
create policy cm_staff_read on public.cm_staff for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_clients_read on public.cm_clients;
create policy cm_clients_read on public.cm_clients for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_bills_read on public.cm_bills;
create policy cm_bills_read on public.cm_bills for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_payments_read on public.cm_payments;
create policy cm_payments_read on public.cm_payments for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_complaints_read on public.cm_complaints;
create policy cm_complaints_read on public.cm_complaints for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_clog_read on public.cm_complaint_log;
create policy cm_clog_read on public.cm_complaint_log for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_cash_read on public.cm_cash;
create policy cm_cash_read on public.cm_cash for select to authenticated using (public.cm_lvl() >= 1);
drop policy if exists cm_close_read on public.cm_day_close;
create policy cm_close_read on public.cm_day_close for select to authenticated using (public.cm_lvl() >= 1);

-- private bucket for expense bill photos (opened with short-lived signed links)
insert into storage.buckets (id, name, public) values ('cm-bills', 'cm-bills', false) on conflict (id) do nothing;
drop policy if exists cm_bills_photo_read on storage.objects;
create policy cm_bills_photo_read on storage.objects for select to authenticated using (bucket_id = 'cm-bills' and public.cm_lvl() >= 1);
drop policy if exists cm_bills_photo_write on storage.objects;
create policy cm_bills_photo_write on storage.objects for insert to authenticated with check (bucket_id = 'cm-bills' and public.cm_lvl() >= 2);

-- ---------- helpers ----------
create or replace function public.cm_setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value->k from public.app_settings where key = 'cms'
$$;

create or replace function public.cm_notify(min_level int, ntype text, ttl text, bdy text, lnk text) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link)
  select pr.id, ntype, ttl, bdy, lnk from public.profiles pr
  where pr.active and pr.status = 'approved' and pr.id is distinct from auth.uid()
    and (pr.is_master or exists (select 1 from public.user_access ua where ua.user_id = pr.id and ua.module = 'cms'
         and (case ua.level when 'view' then 1 when 'user' then 2 when 'manager' then 3 when 'admin' then 4 end) >= min_level))
$$;
revoke all on function public.cm_notify(int, text, text, text, text) from public;
revoke all on function public.cm_notify(int, text, text, text, text) from authenticated;
do $$ begin execute 'revoke all on function public.cm_notify(int, text, text, text, text) from anon'; exception when undefined_object then null; end $$;

create or replace function public.cm_need(n int, what text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.cm_lvl() < n then
    raise exception 'You do not have permission to %. (Client Management % level needed)', what,
      case n when 1 then 'view' when 2 then 'user' when 3 then 'manager' else 'admin' end;
  end if;
end $$;

create or replace function public.cm_last_close() returns date
language sql stable security definer set search_path = public as $$ select max(close_date) from public.cm_day_close $$;

-- ---------- settings ----------
create or replace function public.cm_save_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.cm_need(4, 'change Client Management settings');
  if coalesce((v->>'approval_limit')::numeric, 0) < 0 or coalesce((v->>'due_days')::int, 0) < 0 then raise exception 'Limits cannot be negative.'; end if;
  insert into public.app_settings (key, value, updated_at) values ('cms', v, now())
  on conflict (key) do update set value = excluded.value, updated_by = auth.uid(), updated_at = now();
end $$;
grant execute on function public.cm_save_settings(jsonb) to authenticated;

-- ---------- staff ----------
create or replace function public.cm_save_staff(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare sid int := nullif(p->>'id','')::int;
begin
  perform public.cm_need(3, 'add or edit staff');
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the staff name.'; end if;
  begin
    if sid is null then
      insert into public.cm_staff (name, phone, role) values (trim(p->>'name'), p->>'phone', p->>'role') returning id into sid;
    else
      update public.cm_staff set name = trim(p->>'name'), phone = p->>'phone', role = p->>'role',
        active = coalesce((p->>'active')::boolean, active) where id = sid;
    end if;
  exception when unique_violation then raise exception 'A staff member named "%" already exists.', trim(p->>'name');
  end;
  return sid;
end $$;
grant execute on function public.cm_save_staff(jsonb) to authenticated;

-- ---------- clients ----------
create or replace function public.cm_save_client(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid := nullif(p->>'id','')::uuid; mn text := right(regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'), 10); dup text; no text; sy jsonb;
begin
  perform public.cm_need(2, 'add or edit clients');
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the site address.'; end if;
  if coalesce((p->>'monthly_fee')::numeric, 0) < 0 then raise exception 'Monthly fee cannot be negative.'; end if;
  if length(mn) = 10 and not coalesce((p->>'allow_duplicate')::boolean, false) then
    select coalesce(nullif(app_id,''), client_no) || ' ' || name into dup from public.cm_clients where mobile_norm = mn and status <> 'closed' and id is distinct from cid limit 1;
    if dup is not null then raise exception 'This contact number is already saved for %. Tick "same number allowed" to save anyway (one owner, two sites).', dup; end if;
  end if;
  if jsonb_typeof(p->'systems') = 'array' then
    for sy in select * from jsonb_array_elements(p->'systems') loop
      if coalesce(trim(sy->>'system_type'),'') = '' and not coalesce((sy->>'remove')::boolean, false) then raise exception 'Choose the type for every system, or remove the empty row.'; end if;
      if nullif(sy->>'install_date','')::date > current_date then raise exception 'Install date of % cannot be in the future.', sy->>'system_type'; end if;
    end loop;
  end if;
  begin
    if cid is null then
      no := 'CL-' || lpad(nextval('public.cm_client_seq')::text, 4, '0');
      insert into public.cm_clients (client_no, name, pay_ref) values (no, trim(p->>'name'), no) returning id into cid;
    end if;
    update public.cm_clients set name = trim(p->>'name'), contact_person = p->>'contact_person', mobile = p->>'mobile', mobile_norm = nullif(mn,''),
      whatsapp = p->>'whatsapp', alt_phone = p->>'alt_phone', email = p->>'email', address = coalesce(p->>'address', address), area = p->>'area', city = p->>'city',
      service = p->>'service', file_no = nullif(trim(p->>'file_no'),''), app_id = nullif(trim(p->>'app_id'),''), ref_by = p->>'ref_by',
      monthly_fee = coalesce(nullif(p->>'monthly_fee','')::numeric, monthly_fee),
      billing_start = coalesce(date_trunc('month', nullif(p->>'billing_start','')::date)::date, billing_start),
      status = coalesce(nullif(p->>'status',''), status), company_id = nullif(p->>'company_id','')::uuid, notes = p->>'notes'
    where id = cid;
  exception when unique_violation then raise exception 'App ID "%" is already used by another client.', p->>'app_id';
  end;
  if jsonb_typeof(p->'systems') = 'array' then
    for sy in select * from jsonb_array_elements(p->'systems') loop
      if coalesce((sy->>'remove')::boolean, false) then
        if nullif(sy->>'id','') is not null then
          if exists (select 1 from public.cm_complaints where system_id = (sy->>'id')::int) then
            update public.cm_systems set active = false where id = (sy->>'id')::int and client_id = cid;
          else
            delete from public.cm_systems where id = (sy->>'id')::int and client_id = cid;
          end if;
        end if;
      elsif nullif(sy->>'id','') is null then
        insert into public.cm_systems (client_id, system_type, install_date, warranty_months, serial_no, notes)
        values (cid, trim(sy->>'system_type'), nullif(sy->>'install_date','')::date,
                coalesce(nullif(sy->>'warranty_months','')::int,
                         (select (t->>'warranty_months')::int from jsonb_array_elements(coalesce(public.cm_setting('system_types'), '[]'::jsonb)) t where lower(t->>'name') = lower(trim(sy->>'system_type')) limit 1), 12),
                nullif(sy->>'serial_no',''), nullif(sy->>'notes',''));
      else
        update public.cm_systems set system_type = trim(sy->>'system_type'), install_date = nullif(sy->>'install_date','')::date,
          warranty_months = coalesce(nullif(sy->>'warranty_months','')::int, warranty_months), serial_no = nullif(sy->>'serial_no',''),
          notes = nullif(sy->>'notes',''), active = true
        where id = (sy->>'id')::int and client_id = cid;
      end if;
    end loop;
  end if;
  return cid;
end $$;
grant execute on function public.cm_save_client(jsonb) to authenticated;

-- ---------- bills ----------
create or replace function public.cm_generate_bills(month date) returns int
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', month)::date; n int := 0; c record; dd int := coalesce((public.cm_setting('due_days'))::text::int, 10);
begin
  perform public.cm_need(3, 'generate monthly bills');
  if m > date_trunc('month', current_date + 31)::date then raise exception 'You can bill at most one month ahead.'; end if;
  for c in select * from public.cm_clients where status = 'active' and monthly_fee > 0 and billing_start <= m
           and not exists (select 1 from public.cm_bills b where b.client_id = cm_clients.id and b.period = m and b.kind = 'monthly' and b.status = 'open')
           order by client_no loop
    insert into public.cm_bills (bill_no, client_id, period, kind, description, amount, due_date)
    values ('BL-' || to_char(m, 'YYYY') || '-' || lpad(nextval('public.cm_bill_seq')::text, 5, '0'), c.id, m, 'monthly',
            'Monthly charges ' || to_char(m, 'Mon YYYY'), c.monthly_fee, m + dd);
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.cm_generate_bills(date) to authenticated;

create or replace function public.cm_add_bill(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare bid uuid; m date := date_trunc('month', coalesce(nullif(p->>'period','')::date, current_date))::date; k text := coalesce(nullif(p->>'kind',''), 'extra');
begin
  perform public.cm_need(2, 'add bills');
  if not exists (select 1 from public.cm_clients where id = (p->>'client_id')::uuid) then raise exception 'Choose the client.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Amount must be more than zero.'; end if;
  if k = 'extra' and coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe what this bill is for.'; end if;
  begin
    insert into public.cm_bills (bill_no, client_id, period, kind, description, amount, due_date)
    values ('BL-' || to_char(m, 'YYYY') || '-' || lpad(nextval('public.cm_bill_seq')::text, 5, '0'), (p->>'client_id')::uuid, m, k,
            coalesce(nullif(trim(p->>'description'),''), 'Monthly charges ' || to_char(m, 'Mon YYYY')), (p->>'amount')::numeric,
            coalesce(nullif(p->>'due_date','')::date, m + coalesce((public.cm_setting('due_days'))::text::int, 10)))
    returning id into bid;
  exception when unique_violation then raise exception 'This client already has a monthly bill for %.', to_char(m, 'Mon YYYY');
  end;
  return bid;
end $$;
grant execute on function public.cm_add_bill(jsonb) to authenticated;

create or replace function public.cm_cancel_bill(bid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.cm_need(3, 'cancel bills');
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
  update public.cm_bills set status = 'cancelled', cancel_reason = reason where id = bid and status = 'open';
  if not found then raise exception 'Bill not found or already cancelled.'; end if;
end $$;
grant execute on function public.cm_cancel_bill(uuid, text) to authenticated;

-- ---------- payments ----------
create or replace function public.cm_record_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; d date := coalesce(nullif(p->>'pay_date','')::date, current_date); md text := p->>'mode'; rno text; sid int := nullif(p->>'staff_id','')::int;
        cl public.cm_clients; lc date;
begin
  perform public.cm_need(2, 'record payments');
  select * into cl from public.cm_clients where id = (p->>'client_id')::uuid;
  if cl.id is null then raise exception 'Choose the client.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Amount must be more than zero.'; end if;
  if md not in ('cash','online') then raise exception 'Choose cash or online.'; end if;
  if md = 'online' and coalesce(trim(p->>'channel'),'') = '' then raise exception 'Choose how the online payment came (bank, JazzCash, Easypaisa...).'; end if;
  if d > current_date then raise exception 'Payment date cannot be in the future.'; end if;
  if md = 'online' and coalesce(trim(p->>'reference'),'') <> '' and exists (select 1 from public.cm_payments where status = 'posted' and lower(reference) = lower(trim(p->>'reference')) and channel = p->>'channel') then
    raise exception 'A payment with reference % via % is already recorded.', trim(p->>'reference'), p->>'channel';
  end if;
  if md = 'cash' then
    lc := public.cm_last_close();
    if lc is not null and d <= lc then raise exception 'The client cash book is closed up to %. Use a later date.', to_char(lc, 'DD Mon YYYY'); end if;
    if sid is not null and not exists (select 1 from public.cm_staff where id = sid and active) then raise exception 'Choose an active staff member.'; end if;
  end if;
  rno := 'RC-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.cm_rcp_seq')::text, 5, '0');
  insert into public.cm_payments (receipt_no, client_id, pay_date, amount, mode, channel, reference, staff_id, notes)
  values (rno, cl.id, d, (p->>'amount')::numeric, md, case when md = 'online' then p->>'channel' end, nullif(trim(p->>'reference'),''), sid, p->>'notes')
  returning id into pid;
  -- cash goes into the client cash book by itself: to the box (office) or into the collecting staff member's hand
  if md = 'cash' then
    insert into public.cm_cash (entry_no, entry_date, kind, staff_id, party, description, amount, payment_id)
    values ('CB-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.cm_cash_seq')::text, 5, '0'), d, case when sid is null then 'in' else 'collection' end, sid,
            cl.name, 'Client payment ' || rno || coalesce(' · ' || nullif(p->>'notes',''), ''), (p->>'amount')::numeric, pid);
  end if;
  return pid;
end $$;
grant execute on function public.cm_record_payment(jsonb) to authenticated;

create or replace function public.cm_cancel_payment(pid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.cm_cash; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'cancel payments');
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
  if not exists (select 1 from public.cm_payments where id = pid and status = 'posted') then raise exception 'Payment not found or already cancelled.'; end if;
  select * into e from public.cm_cash where payment_id = pid and status = 'posted';
  if e.id is not null then
    if lc is not null and e.entry_date <= lc then raise exception 'This cash was counted in a closed day (%). It can no longer be cancelled.', to_char(lc, 'DD Mon YYYY'); end if;
    if e.kind = 'collection' and public.cm_staff_balance(e.staff_id) < e.amount then
      raise exception 'The staff member has already handed in this cash. Cancel the hand-in entry first.'; end if;
    update public.cm_cash set status = 'cancelled', cancel_reason = 'Payment cancelled: ' || reason where id = e.id;
  end if;
  update public.cm_payments set status = 'cancelled', cancel_reason = reason where id = pid;
end $$;
grant execute on function public.cm_cancel_payment(uuid, text) to authenticated;

-- dues per client: unpaid bills are settled oldest first
create or replace function public.cm_dues() returns table (client_id uuid, billed numeric, paid numeric, balance numeric, oldest_unpaid date, months_due int, last_payment date)
language sql stable security definer set search_path = public as $$
  with b as (
    select client_id, period, amount, sum(amount) over (partition by client_id order by period, created_at) as cum
    from public.cm_bills where status = 'open'
  ), pay as (
    select client_id, sum(amount) as paid, max(pay_date) as last_payment from public.cm_payments where status = 'posted' group by client_id
  ), t as (select client_id, sum(amount) as billed from b group by client_id)
  select c.id, coalesce(t.billed, 0), coalesce(pay.paid, 0), coalesce(t.billed, 0) - coalesce(pay.paid, 0),
         (select min(period) from b where b.client_id = c.id and b.cum > coalesce(pay.paid, 0)),
         (select count(*)::int from b where b.client_id = c.id and b.cum > coalesce(pay.paid, 0)),
         pay.last_payment
  from public.cm_clients c left join t on t.client_id = c.id left join pay on pay.client_id = c.id
  where public.cm_lvl() >= 1
$$;
grant execute on function public.cm_dues() to authenticated;

-- each open bill: how much of it is still unpaid (payments settle the oldest bills first)
create or replace function public.cm_bill_status() returns table (bill_id uuid, client_id uuid, amount numeric, due numeric)
language sql stable security definer set search_path = public as $$
  with b as (
    select id, client_id, amount, sum(amount) over (partition by client_id order by period, created_at, bill_no) as cum
    from public.cm_bills where status = 'open'
  ), pay as (select client_id, sum(amount) as paid from public.cm_payments where status = 'posted' group by client_id)
  select b.id, b.client_id, b.amount, greatest(0, least(b.amount, b.cum - coalesce(pay.paid, 0)))
  from b left join pay on pay.client_id = b.client_id
  where public.cm_lvl() >= 1
$$;
grant execute on function public.cm_bill_status() to authenticated;

-- ---------- complaints ----------
create or replace function public.cm_next_complaint_no() returns bigint
language sql stable security definer set search_path = public as $$
  select case when is_called then last_value + 1 else last_value end from public.cm_cmp_seq
$$;
grant execute on function public.cm_next_complaint_no() to authenticated;

-- invoice for a complaint (+ optional payment at the same time); called only from cm_complaint_action
create or replace function public.cm_complaint_invoice(cid uuid, amt numeric, pay jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.cm_complaints; bid uuid;
begin
  select * into c from public.cm_complaints where id = cid;
  if c.bill_id is not null then raise exception 'This complaint already has invoice %.', (select bill_no from public.cm_bills where id = c.bill_id); end if;
  if coalesce(amt, 0) <= 0 then return null; end if;
  bid := public.cm_add_bill(jsonb_build_object('client_id', c.client_id, 'period', current_date, 'kind', 'complaint', 'amount', amt,
           'description', 'Service charges, complaint #' || c.complaint_no || coalesce(' (' || nullif(c.parts,'') || ')', '')));
  update public.cm_bills set complaint_id = cid where id = bid;
  update public.cm_complaints set charge = amt, bill_id = bid where id = cid;
  if coalesce(pay->>'mode','') in ('cash','online') then
    perform public.cm_record_payment(jsonb_build_object('client_id', c.client_id, 'amount', coalesce(nullif(pay->>'amount','')::numeric, amt), 'mode', pay->>'mode',
      'channel', pay->>'channel', 'reference', pay->>'reference', 'staff_id', coalesce(nullif(pay->>'staff_id',''), c.staff_id::text), 'notes', 'Complaint #' || c.complaint_no));
  end if;
  return bid;
end $$;
revoke all on function public.cm_complaint_invoice(uuid, numeric, jsonb) from public;
revoke all on function public.cm_complaint_invoice(uuid, numeric, jsonb) from authenticated;

create or replace function public.cm_complaint_create(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; no text; cl uuid := nullif(p->>'client_id','')::uuid; sid int := nullif(p->>'system_id','')::int;
begin
  perform public.cm_need(2, 'register complaints');
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe the complaint.'; end if;
  if cl is null and jsonb_typeof(p->'new_client') = 'object' then
    cl := public.cm_save_client((p->'new_client') || jsonb_build_object('allow_duplicate', true));
  end if;
  if cl is null or not exists (select 1 from public.cm_clients where id = cl) then raise exception 'Choose the client from the list, or add them as a new client.'; end if;
  if sid is not null and not exists (select 1 from public.cm_systems where id = sid and client_id = cl) then raise exception 'That system does not belong to this client.'; end if;
  no := nextval('public.cm_cmp_seq')::text;
  insert into public.cm_complaints (complaint_no, client_id, system_id, contact_person, contact_no, opened_at, category, description, priority, staff_id, status)
  values (no, cl, sid, coalesce(nullif(trim(p->>'contact_person'),''), (select contact_person from public.cm_clients where id = cl)),
          coalesce(nullif(trim(p->>'contact_no'),''), (select mobile from public.cm_clients where id = cl)),
          coalesce(nullif(p->>'opened_at','')::timestamptz, now()), p->>'category', trim(p->>'description'),
          coalesce(nullif(p->>'priority',''), 'normal'), nullif(p->>'staff_id','')::int, case when nullif(p->>'staff_id','') is null then 'new' else 'in_progress' end)
  returning id into cid;
  insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'opened', trim(p->>'description'));
  if nullif(p->>'staff_id','') is not null then
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'assigned', (select name from public.cm_staff where id = (p->>'staff_id')::int));
  end if;
  if (p->>'priority') = 'urgent' then perform public.cm_notify(3, 'cm_complaint', 'Urgent complaint #' || no, trim(p->>'description'), '/cm-complaints'); end if;
  return cid;
end $$;
grant execute on function public.cm_complaint_create(jsonb) to authenticated;

create or replace function public.cm_complaint_action(cid uuid, action text, p jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c public.cm_complaints; nm text; amt numeric := coalesce(nullif(p->>'charge','')::numeric, 0); chg boolean := coalesce((p->>'equipment_changed')::boolean, false);
begin
  perform public.cm_need(2, 'update complaints');
  select * into c from public.cm_complaints where id = cid for update;
  if not found then raise exception 'Complaint not found.'; end if;
  if action = 'assign' then
    select name into nm from public.cm_staff where id = nullif(p->>'staff_id','')::int and active;
    if nm is null then raise exception 'Choose an active technician.'; end if;
    if c.status in ('done','cancelled') then raise exception 'This complaint is closed. Reopen it first.'; end if;
    update public.cm_complaints set staff_id = (p->>'staff_id')::int, status = 'in_progress' where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'assigned', nm);
  elsif action = 'update' then
    if c.status in ('done','cancelled') then raise exception 'This complaint is closed. Reopen it first.'; end if;
    if nullif(p->>'system_id','') is not null and not exists (select 1 from public.cm_systems where id = (p->>'system_id')::int and client_id = c.client_id) then
      raise exception 'That system does not belong to this client.'; end if;
    update public.cm_complaints set contact_person = coalesce(p->>'contact_person', contact_person), contact_no = coalesce(p->>'contact_no', contact_no),
      system_id = case when p ? 'system_id' then nullif(p->>'system_id','')::int else system_id end, category = coalesce(p->>'category', category),
      priority = coalesce(nullif(p->>'priority',''), priority), description = coalesce(nullif(trim(p->>'description'),''), description)
    where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'edited', null);
  elsif action = 'done' then
    if c.status in ('done','cancelled') then raise exception 'This complaint is already closed.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Write what was done to resolve it.'; end if;
    if c.staff_id is null and nullif(p->>'staff_id','') is null then raise exception 'Choose the technician who attended it.'; end if;
    if chg and coalesce(trim(p->>'parts'),'') = '' then raise exception 'Write which equipment or parts were changed.'; end if;
    if amt < 0 then raise exception 'Amount cannot be negative.'; end if;
    update public.cm_complaints set status = 'done', resolved_at = now(), resolution = trim(p->>'note'),
      staff_id = coalesce(nullif(p->>'staff_id','')::int, staff_id), equipment_changed = chg, parts = case when chg then nullif(trim(p->>'parts'),'') end
    where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'resolved',
      trim(p->>'note') || case when chg then ' · Changed: ' || trim(p->>'parts') else '' end || case when amt > 0 then ' · Rs ' || to_char(amt, 'FM999,999,990') else '' end);
    perform public.cm_complaint_invoice(cid, amt, p->'pay');
  elsif action = 'invoice' then
    if c.status <> 'done' then raise exception 'Close the complaint first, then make the invoice.'; end if;
    if amt <= 0 then raise exception 'Enter the amount.'; end if;
    perform public.cm_complaint_invoice(cid, amt, p->'pay');
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'invoiced', 'Rs ' || to_char(amt, 'FM999,999,990'));
  elsif action = 'cancel' then
    if c.status in ('done','cancelled') then raise exception 'This complaint is already closed.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
    update public.cm_complaints set status = 'cancelled', resolved_at = now(), resolution = trim(p->>'note') where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'cancelled', trim(p->>'note'));
  elsif action = 'reopen' then
    perform public.cm_need(3, 'reopen complaints');
    if c.status not in ('done','cancelled') then raise exception 'This complaint is still open.'; end if;
    update public.cm_complaints set status = case when staff_id is null then 'new' else 'in_progress' end, resolved_at = null where id = cid;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'reopened', p->>'note');
  elsif action = 'note' then
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Write the note.'; end if;
    insert into public.cm_complaint_log (complaint_id, action, note) values (cid, 'note', trim(p->>'note'));
  else raise exception 'Unknown action %', action;
  end if;
end $$;
grant execute on function public.cm_complaint_action(uuid, text, jsonb) to authenticated;

-- ---------- cash book ----------
create or replace function public.cm_staff_balance(sid int) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case kind when 'handover' then amount when 'collection' then amount when 'staff_expense' then -amount when 'staff_return' then -amount else 0 end), 0)
  from public.cm_cash where staff_id = sid and status = 'posted'
$$;

create or replace function public.cm_cash_entry(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare k text := p->>'kind'; d date := coalesce(nullif(p->>'entry_date','')::date, current_date); amt numeric := coalesce((p->>'amount')::numeric, 0);
        sid int := nullif(p->>'staff_id','')::int; lc date := public.cm_last_close(); st text := 'posted'; eid bigint; no text; sname text; bal numeric;
        lim numeric := coalesce((public.cm_setting('approval_limit'))::text::numeric, 0);
begin
  perform public.cm_need(2, 'make cash book entries');
  if k not in ('in','out','handover','staff_expense','staff_return') then raise exception 'Choose the entry type.'; end if;
  if amt <= 0 then raise exception 'Amount must be more than zero.'; end if;
  if d > current_date then raise exception 'Date cannot be in the future.'; end if;
  if lc is not null and d <= lc then raise exception 'The cash book is closed up to %. Enter it on a later date.', to_char(lc, 'DD Mon YYYY'); end if;
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Write a description.'; end if;
  if k in ('out','staff_expense') and coalesce(trim(p->>'head'),'') = '' then raise exception 'Choose the expense head.'; end if;
  if k in ('handover','staff_expense','staff_return') then
    select name into sname from public.cm_staff where id = sid and active;
    if sname is null then raise exception 'Choose the staff member.'; end if;
  end if;
  if k in ('staff_expense','staff_return') then
    bal := public.cm_staff_balance(sid);
    if amt > bal then raise exception '% has only Rs % in hand. Record the cash handed over first.', sname, to_char(bal, 'FM999,999,999,990.##'); end if;
  end if;
  if k in ('out','staff_expense') and lim > 0 and amt > lim and public.cm_lvl() < 3 then st := 'pending'; end if;
  no := 'CB-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.cm_cash_seq')::text, 5, '0');
  insert into public.cm_cash (entry_no, entry_date, kind, staff_id, party, description, head, amount, status, photo_path)
  values (no, d, k, sid, coalesce(nullif(trim(p->>'party'),''), sname), trim(p->>'description'),
          case when k in ('out','staff_expense') then trim(p->>'head') end, amt, st, nullif(p->>'photo_path',''))
  returning id into eid;
  if st = 'pending' then
    perform public.cm_notify(3, 'cm_approval', 'Expense needs approval: Rs ' || to_char(amt, 'FM999,999,990'), trim(p->>'description'), '/cm-cash');
  end if;
  return eid;
end $$;
grant execute on function public.cm_cash_entry(jsonb) to authenticated;

create or replace function public.cm_cash_decide(eid bigint, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e public.cm_cash; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'approve expenses');
  select * into e from public.cm_cash where id = eid for update;
  if not found or e.status <> 'pending' then raise exception 'This entry is not waiting for approval.'; end if;
  if e.created_by = auth.uid() and not public.is_master() then raise exception 'You cannot approve your own entry.'; end if;
  if lc is not null and e.entry_date <= lc then raise exception 'That day is already closed.'; end if;
  if approve and e.kind = 'staff_expense' and e.amount > public.cm_staff_balance(e.staff_id) then raise exception 'The staff member no longer has enough cash in hand for this.'; end if;
  update public.cm_cash set status = case when approve then 'posted' else 'rejected' end, approved_by = auth.uid(), approved_at = now(), decision_note = note where id = eid;
  insert into public.notifications (user_id, type, title, body, link)
  values (e.created_by, 'cm_decision', e.entry_no || case when approve then ' approved' else ' rejected' end, coalesce(note, e.description), '/cm-cash');
end $$;
grant execute on function public.cm_cash_decide(bigint, boolean, text) to authenticated;

create or replace function public.cm_cash_cancel(eid bigint, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.cm_cash; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'cancel cash entries');
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason for cancelling.'; end if;
  select * into e from public.cm_cash where id = eid for update;
  if not found or e.status not in ('posted','pending') then raise exception 'Entry not found or already cancelled.'; end if;
  if lc is not null and e.entry_date <= lc then raise exception 'That day is closed; entries can no longer be cancelled.'; end if;
  if e.payment_id is not null then raise exception 'This line comes from receipt %. Cancel the payment instead.', (select receipt_no from public.cm_payments where id = e.payment_id); end if;
  if e.kind = 'handover' and e.status = 'posted' and public.cm_staff_balance(e.staff_id) < e.amount then
    raise exception 'The staff member has already spent part of this cash. Cancel those entries first.';
  end if;
  update public.cm_cash set status = 'cancelled', cancel_reason = reason where id = eid;
end $$;
grant execute on function public.cm_cash_cancel(bigint, text) to authenticated;

-- cash in the box at the end of a day (posted entries only)
create or replace function public.cm_box_balance(upto date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case kind when 'in' then amount when 'staff_return' then amount when 'out' then -amount when 'handover' then -amount else 0 end), 0)
  from public.cm_cash where status = 'posted' and entry_date <= upto and public.cm_lvl() >= 1
$$;
grant execute on function public.cm_box_balance(date) to authenticated;

create or replace function public.cm_close_day(d date, counted numeric, note text default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare bk numeric; lc date := public.cm_last_close();
begin
  perform public.cm_need(3, 'close the cash book');
  if d > current_date then raise exception 'You cannot close a future date.'; end if;
  if lc is not null and d <= lc then raise exception 'Already closed up to %.', to_char(lc, 'DD Mon YYYY'); end if;
  if exists (select 1 from public.cm_cash where status = 'pending' and entry_date <= d) then raise exception 'Some expenses up to this date still need approval.'; end if;
  if counted is null or counted < 0 then raise exception 'Enter the cash counted.'; end if;
  bk := public.cm_box_balance(d);
  if counted <> bk and coalesce(trim(note),'') = '' then raise exception 'Counted cash differs from the book by Rs %. Write a note explaining it.', to_char(counted - bk, 'FM999,999,990.##'); end if;
  insert into public.cm_day_close (close_date, book_balance, counted, difference, note) values (d, bk, counted, counted - bk, note);
  return counted - bk;
end $$;
grant execute on function public.cm_close_day(date, numeric, text) to authenticated;

-- ---------- reports ----------
create or replace function public.cm_month_report(y int) returns table (month date, billed numeric, cash numeric, online numeric, received numeric, balance numeric,
  complaints int, done int, pending int, in_progress int, cancelled int, expenses numeric)
language sql stable security definer set search_path = public as $$
  select m::date,
    coalesce((select sum(amount) from public.cm_bills where status = 'open' and period = m), 0),
    coalesce((select sum(amount) from public.cm_payments where status = 'posted' and mode = 'cash' and date_trunc('month', pay_date) = m), 0),
    coalesce((select sum(amount) from public.cm_payments where status = 'posted' and mode = 'online' and date_trunc('month', pay_date) = m), 0),
    coalesce((select sum(amount) from public.cm_payments where status = 'posted' and date_trunc('month', pay_date) = m), 0),
    coalesce((select sum(amount) from public.cm_bills where status = 'open' and period = m), 0) - coalesce((select sum(amount) from public.cm_payments where status = 'posted' and date_trunc('month', pay_date) = m), 0),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'done'),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'new'),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'in_progress'),
    (select count(*)::int from public.cm_complaints where date_trunc('month', opened_at) = m and status = 'cancelled'),
    coalesce((select sum(amount) from public.cm_cash where status = 'posted' and kind in ('out','staff_expense') and date_trunc('month', entry_date) = m), 0)
  from generate_series(make_date(y, 1, 1), make_date(y, 12, 1), interval '1 month') m
  where public.cm_lvl() >= 1
$$;
grant execute on function public.cm_month_report(int) to authenticated;

-- ---------- Excel import (admin): one row per object; bad rows are reported, good rows saved ----------
create or replace function public.cm_import(kind text, rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; i int := 0; ok int := 0; errs jsonb := '[]'::jsonb; cid uuid; sid int; msg text;
begin
  perform public.cm_need(4, 'import data');
  if jsonb_typeof(rows) <> 'array' then raise exception 'Nothing to import.'; end if;
  if jsonb_array_length(rows) > 5000 then raise exception 'Import at most 5,000 rows at a time.'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    i := i + 1;
    begin
      if kind <> 'clients' and kind <> 'staff' then
        select id into cid from public.cm_clients where lower(client_no) = lower(trim(r->>'client')) or lower(name) = lower(trim(r->>'client'))
               or lower(coalesce(app_id,'')) = lower(trim(r->>'client')) or coalesce(file_no,'') = trim(r->>'client')
               or (length(right(regexp_replace(coalesce(r->>'client',''), '\D', '', 'g'), 10)) = 10 and mobile_norm = right(regexp_replace(r->>'client', '\D', '', 'g'), 10))
        order by status = 'active' desc limit 1;
        if kind <> 'cash' and cid is null then raise exception 'Client "%" not found', r->>'client'; end if;
      end if;
      if nullif(trim(coalesce(r->>'staff','')),'') is not null then
        select id into sid from public.cm_staff where lower(name) = lower(trim(r->>'staff'));
        if sid is null then insert into public.cm_staff (name) values (trim(r->>'staff')) returning id into sid; end if;
      else sid := null;
      end if;
      if kind = 'staff' then
        if sid is null then raise exception 'Name is empty'; end if;
      elsif kind = 'clients' then
        perform public.cm_save_client(r || jsonb_build_object('allow_duplicate', true,
          'status', case when lower(coalesce(r->>'status','')) like 'no%' then 'paused' when lower(coalesce(r->>'status','')) like 'clos%' then 'closed' else 'active' end,
          'systems', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
              select jsonb_build_object('system_type', trim(r->>'sys_type'), 'install_date', nullif(r->>'install_date','')) x where coalesce(trim(r->>'sys_type'),'') <> ''
              union all
              select jsonb_build_object('system_type', trim(r->>'sys_type2'), 'install_date', coalesce(nullif(r->>'install_date2',''), nullif(r->>'install_date',''))) where coalesce(trim(r->>'sys_type2'),'') <> '') q)));
      elsif kind = 'bills' then
        if coalesce(r->>'period','') = '' then raise exception 'Month missing or not understood'; end if;
        perform public.cm_add_bill(jsonb_build_object('client_id', cid, 'period', r->>'period', 'amount', r->>'amount',
          'kind', case when coalesce(trim(r->>'description'),'') = '' then 'monthly' else coalesce(nullif(r->>'kind',''), 'extra') end, 'description', r->>'description'));
      elsif kind = 'payments' then
        if coalesce((r->>'amount')::numeric, 0) <= 0 then raise exception 'Amount missing'; end if;
        if coalesce(r->>'pay_date','') = '' then raise exception 'Date missing or not understood'; end if;
        if (r->>'pay_date')::date > current_date then raise exception 'Date is in the future'; end if;
        insert into public.cm_payments (receipt_no, client_id, pay_date, amount, mode, channel, reference, staff_id, notes)
        values ('RC-' || to_char(coalesce(nullif(r->>'pay_date','')::date, current_date), 'YYYY') || '-' || lpad(nextval('public.cm_rcp_seq')::text, 5, '0'), cid,
                coalesce(nullif(r->>'pay_date','')::date, current_date), (r->>'amount')::numeric,
                case when lower(coalesce(r->>'mode','cash')) like 'cash%' then 'cash' else 'online' end,
                case when lower(coalesce(r->>'mode','cash')) like 'cash%' then null else coalesce(nullif(r->>'channel',''), 'Other') end,
                nullif(r->>'reference',''), sid, 'Imported');
      elsif kind = 'complaints' then
        insert into public.cm_complaints (complaint_no, client_id, opened_at, category, description, priority, staff_id, status, resolved_at, resolution)
        values (nextval('public.cm_cmp_seq')::text, cid,
                coalesce(nullif(r->>'opened_at','')::timestamptz, now()), r->>'category', coalesce(nullif(trim(r->>'description'),''), 'Imported complaint'), 'normal', sid,
                case lower(coalesce(r->>'status','')) when 'done' then 'done' when 'pending' then 'new' when 'in progress' then 'in_progress' when 'canceled' then 'cancelled' when 'cancelled' then 'cancelled' else 'new' end,
                case when lower(coalesce(r->>'status','')) in ('done','canceled','cancelled') then coalesce(nullif(r->>'opened_at','')::timestamptz, now()) end,
                case when lower(coalesce(r->>'status','')) in ('done','canceled','cancelled') then 'Imported' end);
      elsif kind = 'cash' then
        if coalesce((r->>'amount')::numeric, 0) <= 0 then raise exception 'Amount missing'; end if;
        if public.cm_last_close() is not null and coalesce(nullif(r->>'entry_date','')::date, current_date) <= public.cm_last_close() then
          raise exception 'Cash book is closed up to %', to_char(public.cm_last_close(), 'DD Mon YYYY'); end if;
        insert into public.cm_cash (entry_no, entry_date, kind, staff_id, party, description, head, amount)
        values ('CB-' || to_char(coalesce(nullif(r->>'entry_date','')::date, current_date), 'YYYY') || '-' || lpad(nextval('public.cm_cash_seq')::text, 5, '0'),
                coalesce(nullif(r->>'entry_date','')::date, current_date),
                case when r->>'kind' in ('in','out','handover','staff_expense','staff_return') then r->>'kind' else 'out' end,
                sid, coalesce(nullif(trim(r->>'party'),''), r->>'staff'), coalesce(nullif(trim(r->>'description'),''), 'Imported'),
                coalesce(nullif(trim(r->>'head'),''), case when coalesce(r->>'kind','out') in ('out','staff_expense') then 'Miscellaneous' end), (r->>'amount')::numeric);
      else raise exception 'Unknown import type %', kind;
      end if;
      ok := ok + 1;
    exception when others then
      get stacked diagnostics msg = message_text;
      errs := errs || jsonb_build_object('row', i, 'error', msg);
    end;
  end loop;
  return jsonb_build_object('imported', ok, 'failed', jsonb_array_length(errs), 'errors', errs);
end $$;
grant execute on function public.cm_import(text, jsonb) to authenticated;

-- ==================== 13_cash_clarity.sql ====================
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

-- ==================== 14_import.sql ====================
-- =====================================================================
--  ASG ERP · 14 — Import (international purchase): PI → LC / TT → Shipment →
--  Port arrival → Clearing (GD, duty) → Receive into store at LANDED COST.
--  Landed cost / unit = (invoice × exchange rate + freight + insurance + duty and
--  non-claimable taxes + LC / bank charges + port / agent charges + transport) / qty,
--  shared between lines by invoice value.
--  Every payment posts to the Office Cash & Bank book through cash_post('import_cost').
--  Module 'import': view 1, user 2 (import officer), manager 3, admin 4.
--  Re-run safe.
-- =====================================================================

insert into public.app_settings (key, value) values ('import', jsonb_build_object(
  'lc_alert_days', 15, 'lc_alert_days2', 7, 'eta_alert_days', 5, 'default_free_days', 7, 'default_currency', 'USD',
  'landing_charge_percent', 1))
on conflict (key) do nothing;

-- alerts already sent (one per key per day) — shared by later modules
create table if not exists public.alert_sent (
  key      text not null,
  sent_on  date not null default current_date,
  primary key (key, sent_on)
);
alter table public.alert_sent enable row level security;

-- ---------- registers ----------
create table if not exists public.hs_codes (
  id            serial primary key,
  code          text not null unique,
  description   text not null,
  cd            numeric(6,2) not null default 0,   -- customs duty %
  acd           numeric(6,2) not null default 0,   -- additional customs duty %
  rd            numeric(6,2) not null default 0,   -- regulatory duty %
  st            numeric(6,2) not null default 18,  -- sales tax %
  wht           numeric(6,2) not null default 6,   -- income tax (withholding) %
  note          text,                              -- exemption / SRO
  active        boolean not null default true,
  updated_at    timestamptz not null default now()
);
create table if not exists public.clearing_agents (
  id                 serial primary key,
  name               text not null unique,
  license_no         text,
  contact_person     text,
  phone              text,
  email              text,
  rate_per_gd        numeric(14,2),
  rate_per_container numeric(14,2),
  notes              text,
  active             boolean not null default true,
  created_at         timestamptz not null default now()
);
alter table public.items add column if not exists hs_code_id int references public.hs_codes(id);

create sequence if not exists public.imp_seq;

create table if not exists public.import_files (
  id              uuid primary key default gen_random_uuid(),
  imp_no          text not null unique,
  supplier_id     uuid not null references public.suppliers(id),
  po_id           uuid references public.purchase_orders(id),
  currency        text not null default 'USD',
  fx_rate         numeric(12,4) not null default 1 check (fx_rate > 0),
  incoterm        text not null default 'FOB',
  pi_no           text,
  pi_date         date,
  ready_date      date,
  pay_mode        text not null default 'tt' check (pay_mode in ('lc','tt','open')),
  lc_no           text,
  lc_bank         text,
  lc_open_date    date,
  lc_expiry       date,
  tt_date         date,
  ship_mode       text not null default 'sea' check (ship_mode in ('sea','air','road','courier')),
  vessel          text,
  bl_no           text,
  container_no    text,
  etd             date,
  eta             date,
  arrival_date    date,
  free_days       int,
  agent_id        int references public.clearing_agents(id),
  gd_no           text,
  gd_date         date,
  cleared_date    date,
  store_id        int references public.stores(id),
  status          text not null default 'pi' check (status in ('pi','payment','shipped','arrived','cleared','received','closed','cancelled')),
  notes           text,
  cancel_reason   text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create table if not exists public.import_lines (
  id            bigserial primary key,
  import_id     uuid not null references public.import_files(id) on delete cascade,
  sort          int not null default 0,
  item_id       uuid not null references public.items(id),
  description   text,
  hs_code_id    int references public.hs_codes(id),
  qty           numeric(14,3) not null check (qty > 0),
  fc_rate       numeric(14,4) not null default 0 check (fc_rate >= 0),
  received_qty  numeric(14,3) not null default 0,
  landed_rate   numeric(14,2)
);
create index if not exists import_lines_imp on public.import_lines (import_id);
create table if not exists public.import_costs (
  id           uuid primary key default gen_random_uuid(),
  import_id    uuid not null references public.import_files(id),
  head         text not null check (head in ('supplier_payment','lc_charges','bank_charges','freight','insurance','customs_duty','acd','rd',
                                             'sales_tax','income_tax','excise','port_charges','agent_fee','transport','other')),
  amount       numeric(16,2) not null check (amount > 0),
  fc_amount    numeric(16,2),
  claimable    boolean not null default false,     -- input sales tax / adjustable income tax: not part of landed cost
  paid_to      text,
  ref_no       text,                               -- PSID, challan, invoice no.
  cost_date    date not null default current_date,
  account_id   int references public.cash_accounts(id),
  status       text not null default 'unpaid' check (status in ('unpaid','paid','cancelled')),
  paid_by      uuid references public.profiles(id),
  paid_at      timestamptz,
  cancel_reason text,
  notes        text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists import_costs_imp on public.import_costs (import_id);
create table if not exists public.import_log (
  id         bigserial primary key,
  import_id  uuid not null references public.import_files(id) on delete cascade,
  action     text not null,
  note       text,
  by_user    uuid references public.profiles(id) default auth.uid(),
  at         timestamptz not null default now()
);
create table if not exists public.import_receipts (
  id          bigserial primary key,
  import_id   uuid not null references public.import_files(id),
  move_id     uuid not null references public.stock_moves(id),
  lines       jsonb not null,
  received_by uuid references public.profiles(id) default auth.uid(),
  received_at timestamptz not null default now()
);

alter table public.hs_codes        enable row level security;
alter table public.clearing_agents enable row level security;
alter table public.import_files    enable row level security;
alter table public.import_lines    enable row level security;
alter table public.import_costs    enable row level security;
alter table public.import_log      enable row level security;
alter table public.import_receipts enable row level security;

-- true only for the scheduled job that connects to the database directly (not through the app / API)
create or replace function public.is_system() returns boolean
language sql stable as $$ select auth.uid() is null and session_user not in ('authenticator', 'anon', 'authenticated') $$;

create or replace function public.can_see_import() returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('import') >= 1 or public.access_level('accounts') >= 1 or public.access_level('purchase') >= 1 or public.is_system()
$$;
drop policy if exists hs_read on public.hs_codes;
create policy hs_read on public.hs_codes for select to authenticated using (public.can_see_import() or public.access_level('store') >= 1);
drop policy if exists ca_read on public.clearing_agents;
create policy ca_read on public.clearing_agents for select to authenticated using (public.can_see_import());
drop policy if exists imp_read on public.import_files;
create policy imp_read on public.import_files for select to authenticated using (public.can_see_import() or (public.access_level('store') >= 1 and status in ('cleared','received','closed')));
drop policy if exists impl_read on public.import_lines;
create policy impl_read on public.import_lines for select to authenticated using (public.can_see_import() or public.access_level('store') >= 1);
drop policy if exists impc_read on public.import_costs;
create policy impc_read on public.import_costs for select to authenticated using (public.can_see_import());
drop policy if exists impg_read on public.import_log;
create policy impg_read on public.import_log for select to authenticated using (public.can_see_import());
drop policy if exists impr_read on public.import_receipts;
create policy impr_read on public.import_receipts for select to authenticated using (public.can_see_import() or public.access_level('store') >= 1);

drop trigger if exists audit_import_files on public.import_files;
create trigger audit_import_files after insert or update on public.import_files for each row execute function public.log_change();
drop trigger if exists audit_import_costs on public.import_costs;
create trigger audit_import_costs after insert or update on public.import_costs for each row execute function public.log_change();

create or replace function public.imp_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'import' $$;

create or replace function public.save_import_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('import') < 4 then raise exception 'Only an Import Admin or Master Admin can change import settings.'; end if;
  insert into public.app_settings (key, value) values ('import', v) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
grant execute on function public.save_import_settings(jsonb) to authenticated;

-- ---------- registers ----------
create or replace function public.save_hs_code(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare hid int := nullif(p->>'id','')::int;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can edit HS codes.'; end if;
  if coalesce(trim(p->>'code'),'') = '' or coalesce(trim(p->>'description'),'') = '' then raise exception 'Enter the HS code and description.'; end if;
  if hid is null then
    insert into public.hs_codes (code, description, cd, acd, rd, st, wht, note)
    values (trim(p->>'code'), trim(p->>'description'), coalesce(nullif(p->>'cd','')::numeric,0), coalesce(nullif(p->>'acd','')::numeric,0),
            coalesce(nullif(p->>'rd','')::numeric,0), coalesce(nullif(p->>'st','')::numeric,18), coalesce(nullif(p->>'wht','')::numeric,6), nullif(p->>'note',''))
    returning id into hid;
  else
    update public.hs_codes set code = trim(p->>'code'), description = trim(p->>'description'), cd = coalesce(nullif(p->>'cd','')::numeric,0),
      acd = coalesce(nullif(p->>'acd','')::numeric,0), rd = coalesce(nullif(p->>'rd','')::numeric,0), st = coalesce(nullif(p->>'st','')::numeric,0),
      wht = coalesce(nullif(p->>'wht','')::numeric,0), note = nullif(p->>'note',''), active = coalesce((p->>'active')::boolean, active), updated_at = now()
    where id = hid;
  end if;
  return hid;
end $$;
grant execute on function public.save_hs_code(jsonb) to authenticated;

create or replace function public.save_clearing_agent(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare aid int := nullif(p->>'id','')::int;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can edit clearing agents.'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the agent name.'; end if;
  if aid is null then
    insert into public.clearing_agents (name, license_no, contact_person, phone, email, rate_per_gd, rate_per_container, notes)
    values (trim(p->>'name'), p->>'license_no', p->>'contact_person', p->>'phone', p->>'email', nullif(p->>'rate_per_gd','')::numeric, nullif(p->>'rate_per_container','')::numeric, p->>'notes')
    returning id into aid;
  else
    update public.clearing_agents set name = trim(p->>'name'), license_no = p->>'license_no', contact_person = p->>'contact_person', phone = p->>'phone', email = p->>'email',
      rate_per_gd = nullif(p->>'rate_per_gd','')::numeric, rate_per_container = nullif(p->>'rate_per_container','')::numeric, notes = p->>'notes',
      active = coalesce((p->>'active')::boolean, active) where id = aid;
  end if;
  return aid;
end $$;
grant execute on function public.save_clearing_agent(jsonb) to authenticated;

-- ---------- import file ----------
create or replace function public.save_import(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare iid uuid := nullif(p->>'id','')::uuid; f public.import_files; s public.suppliers; po public.purchase_orders; l jsonb; k int := 0;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can create or edit import files.'; end if;
  select * into s from public.suppliers where id = (p->>'supplier_id')::uuid;
  if s.id is null then raise exception 'Choose the foreign supplier.'; end if;
  if coalesce(nullif(p->>'fx_rate','')::numeric, 0) <= 0 then raise exception 'Enter the exchange rate (PKR per 1 %).', coalesce(p->>'currency','USD'); end if;
  if nullif(p->>'po_id','') is not null then
    select * into po from public.purchase_orders where id = (p->>'po_id')::uuid;
    if po.id is null or po.supplier_id <> s.id then raise exception 'This PO does not belong to the supplier.'; end if;
    if po.status not in ('approved','sent','partial') then raise exception 'Only an approved PO can be imported (this one is %).', po.status; end if;
  end if;
  if iid is null then
    insert into public.import_files (imp_no, supplier_id, po_id, currency, fx_rate, incoterm, pi_no, pi_date, ready_date, ship_mode, store_id, agent_id, notes)
    values ('IMP-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.imp_seq')::text, 4, '0'), s.id, po.id,
            upper(coalesce(nullif(p->>'currency',''), 'USD')), (p->>'fx_rate')::numeric, coalesce(nullif(p->>'incoterm',''), 'FOB'),
            nullif(p->>'pi_no',''), nullif(p->>'pi_date','')::date, nullif(p->>'ready_date','')::date, coalesce(nullif(p->>'ship_mode',''), 'sea'),
            nullif(p->>'store_id','')::int, nullif(p->>'agent_id','')::int, nullif(p->>'notes',''))
    returning * into f;
    insert into public.import_log (import_id, action, note) values (f.id, 'created', coalesce('PI ' || f.pi_no, null));
  else
    select * into f from public.import_files where id = iid for update;
    if f.id is null then raise exception 'Import file not found.'; end if;
    if f.status in ('received','closed','cancelled') then raise exception 'Import % is % and cannot be edited.', f.imp_no, f.status; end if;
    update public.import_files set supplier_id = s.id, po_id = po.id, currency = upper(coalesce(nullif(p->>'currency',''), currency)), fx_rate = (p->>'fx_rate')::numeric,
      incoterm = coalesce(nullif(p->>'incoterm',''), incoterm), pi_no = nullif(p->>'pi_no',''), pi_date = nullif(p->>'pi_date','')::date,
      ready_date = nullif(p->>'ready_date','')::date, ship_mode = coalesce(nullif(p->>'ship_mode',''), ship_mode), store_id = nullif(p->>'store_id','')::int,
      agent_id = nullif(p->>'agent_id','')::int, notes = nullif(p->>'notes','')
    where id = f.id returning * into f;
  end if;
  -- lines: editable until the goods are shipped
  if p ? 'lines' then
    if f.status not in ('pi','payment') then raise exception 'Items are locked after shipment (status %).', f.status; end if;
    delete from public.import_lines where import_id = f.id;
    for l in select * from jsonb_array_elements(p->'lines') loop
      if coalesce(nullif(l->>'qty','')::numeric, 0) <= 0 then continue; end if;
      k := k + 1;
      insert into public.import_lines (import_id, sort, item_id, description, hs_code_id, qty, fc_rate)
      values (f.id, k, (l->>'item_id')::uuid, nullif(l->>'description',''),
              coalesce(nullif(l->>'hs_code_id','')::int, (select coalesce(i.hs_code_id, (select h.id from public.hs_codes h where h.code = i.hs_code)) from public.items i where i.id = (l->>'item_id')::uuid)),
              (l->>'qty')::numeric, coalesce(nullif(l->>'fc_rate','')::numeric, 0));
    end loop;
  elsif po.id is not null and not exists (select 1 from public.import_lines where import_id = f.id) then
    insert into public.import_lines (import_id, sort, item_id, description, hs_code_id, qty, fc_rate)
    select f.id, pl.sort, pl.item_id, pl.description, coalesce(i.hs_code_id, (select h.id from public.hs_codes h where h.code = i.hs_code)), pl.qty - pl.received_qty, round(pl.rate / f.fx_rate, 4)
    from public.po_lines pl join public.items i on i.id = pl.item_id where pl.po_id = po.id and pl.qty > pl.received_qty;
    get diagnostics k = row_count;
  else
    select count(*) into k from public.import_lines where import_id = f.id;
  end if;
  if k = 0 then raise exception 'Add at least one item with quantity.'; end if;
  return f.id;
end $$;
grant execute on function public.save_import(jsonb) to authenticated;

-- status steps: payment (LC opened / TT sent) → ship → arrive → clear → (receive) → close; cancel; note
create or replace function public.import_action(iid uuid, action text, p jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare f public.import_files; nxt text; msg text;
begin
  if public.access_level('import') < 2 then raise exception 'Only the import officer can update import files.'; end if;
  select * into f from public.import_files where id = iid for update;
  if f.id is null then raise exception 'Import file not found.'; end if;
  if action = 'note' then
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Write the note.'; end if;
    insert into public.import_log (import_id, action, note) values (iid, 'note', trim(p->>'note')); return f.status;
  elsif action = 'payment' then
    if f.status not in ('pi','payment') then raise exception 'Payment terms can be set before shipment only (status %).', f.status; end if;
    if coalesce(p->>'pay_mode','tt') = 'lc' then
      if coalesce(trim(p->>'lc_no'),'') = '' or nullif(p->>'lc_expiry','') is null then raise exception 'Enter the LC number and LC expiry date.'; end if;
    end if;
    update public.import_files set pay_mode = coalesce(nullif(p->>'pay_mode',''), 'tt'), lc_no = nullif(p->>'lc_no',''), lc_bank = nullif(p->>'lc_bank',''),
      lc_open_date = nullif(p->>'lc_open_date','')::date, lc_expiry = nullif(p->>'lc_expiry','')::date, tt_date = nullif(p->>'tt_date','')::date,
      fx_rate = coalesce(nullif(p->>'fx_rate','')::numeric, fx_rate), status = 'payment' where id = iid;
    nxt := 'payment'; msg := case when coalesce(p->>'pay_mode','tt') = 'lc' then 'LC ' || (p->>'lc_no') || ' opened, expiry ' || (p->>'lc_expiry') else upper(coalesce(p->>'pay_mode','tt')) || ' payment terms set' end;
  elsif action = 'ship' then
    if f.status not in ('pi','payment') then raise exception 'Shipment can be entered once (status %).', f.status; end if;
    if coalesce(trim(p->>'bl_no'),'') = '' or nullif(p->>'eta','') is null then raise exception 'Enter the B/L or AWB number and the ETA.'; end if;
    update public.import_files set bl_no = trim(p->>'bl_no'), vessel = nullif(p->>'vessel',''), container_no = nullif(p->>'container_no',''),
      etd = nullif(p->>'etd','')::date, eta = (p->>'eta')::date, ship_mode = coalesce(nullif(p->>'ship_mode',''), ship_mode), status = 'shipped' where id = iid;
    nxt := 'shipped'; msg := 'Shipped · ' || (p->>'bl_no') || ' · ETA ' || (p->>'eta');
  elsif action = 'arrive' then
    if f.status <> 'shipped' then raise exception 'Mark as shipped first (status %).', f.status; end if;
    update public.import_files set arrival_date = coalesce(nullif(p->>'arrival_date','')::date, current_date),
      free_days = coalesce(nullif(p->>'free_days','')::int, public.imp_setting('default_free_days')::int, 7),
      agent_id = coalesce(nullif(p->>'agent_id','')::int, agent_id), status = 'arrived' where id = iid;
    nxt := 'arrived'; msg := 'Arrived at port';
  elsif action = 'clear' then
    if f.status <> 'arrived' then raise exception 'The shipment must arrive at port first (status %).', f.status; end if;
    if coalesce(trim(p->>'gd_no'),'') = '' then raise exception 'Enter the GD number.'; end if;
    if nullif(p->>'store_id','') is null and f.store_id is null then raise exception 'Choose the store where the goods will be received.'; end if;
    update public.import_files set gd_no = trim(p->>'gd_no'), gd_date = coalesce(nullif(p->>'gd_date','')::date, current_date),
      cleared_date = coalesce(nullif(p->>'cleared_date','')::date, current_date), store_id = coalesce(nullif(p->>'store_id','')::int, store_id), status = 'cleared' where id = iid;
    nxt := 'cleared'; msg := 'Cleared from customs · GD ' || (p->>'gd_no');
    perform public.notify_module('store', 'user', 'import_cleared', 'Import cleared: ' || f.imp_no, 'Goods are on the way to the store. Receive them against ' || f.imp_no || '.', '/import/' || iid, iid);
  elsif action = 'close' then
    if public.access_level('import') < 3 then raise exception 'Only the Import Manager can close a file.'; end if;
    if f.status not in ('received','cleared') then raise exception 'Only a received file can be closed (status %).', f.status; end if;
    if exists (select 1 from public.import_costs where import_id = iid and status = 'unpaid') then raise exception 'Some costs are still unpaid. Pay or cancel them first.'; end if;
    update public.import_files set status = 'closed' where id = iid; nxt := 'closed'; msg := coalesce(nullif(p->>'note',''), 'File closed');
  elsif action = 'cancel' then
    if public.access_level('import') < 3 then raise exception 'Only the Import Manager can cancel a file.'; end if;
    if coalesce(trim(p->>'note'),'') = '' then raise exception 'Give a reason.'; end if;
    if exists (select 1 from public.import_costs where import_id = iid and status = 'paid') then raise exception 'Payments are posted on this file. Cancel them first.'; end if;
    if exists (select 1 from public.import_lines where import_id = iid and received_qty > 0) then raise exception 'Goods are already received on this file.'; end if;
    update public.import_files set status = 'cancelled', cancel_reason = p->>'note' where id = iid;
    update public.import_costs set status = 'cancelled', cancel_reason = 'File cancelled' where import_id = iid and status = 'unpaid';
    nxt := 'cancelled'; msg := p->>'note';
  else raise exception 'Unknown action %', action; end if;
  insert into public.import_log (import_id, action, note) values (iid, action, msg);
  return nxt;
end $$;
grant execute on function public.import_action(uuid, text, jsonb) to authenticated;

create or replace function public.imp_head(h text) returns text language sql immutable as $$
  select case h when 'supplier_payment' then 'Supplier payment (TT / LC)' when 'lc_charges' then 'LC charges' when 'bank_charges' then 'Bank charges'
    when 'customs_duty' then 'Customs duty' when 'acd' then 'Additional customs duty' when 'rd' then 'Regulatory duty' when 'sales_tax' then 'Sales tax (import)'
    when 'income_tax' then 'Income tax (import)' when 'port_charges' then 'Port / terminal charges' when 'agent_fee' then 'Clearing agent fee'
    else initcap(replace(h, '_', ' ')) end $$;

-- ---------- costs ----------
create or replace function public.pay_import_cost(cid uuid, acc int, d date default current_date, instrument text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c public.import_costs; f public.import_files; pty text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can pay import costs.'; end if;
  select * into c from public.import_costs where id = cid for update;
  if c.id is null or c.status <> 'unpaid' then raise exception 'Cost not found or already paid.'; end if;
  select * into f from public.import_files where id = c.import_id;
  if f.status = 'cancelled' then raise exception 'This import file is cancelled.'; end if;
  pty := coalesce(c.paid_to, case when c.head = 'supplier_payment' then (select name from public.suppliers where id = f.supplier_id)
                                  when c.head in ('customs_duty','acd','rd','sales_tax','income_tax','excise') then 'Pakistan Customs'
                                  when c.head = 'agent_fee' then (select name from public.clearing_agents where id = f.agent_id) end, 'Import cost');
  perform public.cash_post(acc, coalesce(d, current_date), -c.amount, 'import_cost', c.id, f.imp_no, pty,
          public.imp_head(c.head) || coalesce(' · ' || c.ref_no, '') || coalesce(' · ' || instrument, ''));
  update public.import_costs set status = 'paid', account_id = acc, cost_date = coalesce(d, current_date), paid_by = auth.uid(), paid_at = now(), paid_to = pty where id = cid;
  insert into public.import_log (import_id, action, note) values (f.id, 'paid', public.imp_head(c.head) || ' Rs ' || to_char(c.amount, 'FM999,999,999,990'));
end $$;
grant execute on function public.pay_import_cost(uuid, int, date, text) to authenticated;

create or replace function public.add_import_cost(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare f public.import_files; cid uuid; h text := p->>'head';
begin
  if public.access_level('import') < 2 and public.access_level('accounts') < 2 then raise exception 'You do not have permission to add import costs.'; end if;
  select * into f from public.import_files where id = (p->>'import_id')::uuid;
  if f.id is null or f.status in ('closed','cancelled') then raise exception 'Import file not found, closed or cancelled.'; end if;
  if coalesce(nullif(p->>'amount','')::numeric, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  insert into public.import_costs (import_id, head, amount, fc_amount, claimable, paid_to, ref_no, cost_date, notes)
  values (f.id, h, (p->>'amount')::numeric, nullif(p->>'fc_amount','')::numeric,
          coalesce((p->>'claimable')::boolean, h in ('sales_tax','income_tax')), nullif(p->>'paid_to',''), nullif(p->>'ref_no',''),
          coalesce(nullif(p->>'cost_date','')::date, current_date), nullif(p->>'notes',''))
  returning id into cid;
  insert into public.import_log (import_id, action, note) values (f.id, 'cost', public.imp_head(h) || ' Rs ' || to_char((p->>'amount')::numeric, 'FM999,999,999,990'));
  if nullif(p->>'account_id','') is not null then
    perform public.pay_import_cost(cid, (p->>'account_id')::int, coalesce(nullif(p->>'cost_date','')::date, current_date), p->>'instrument_no');
  elsif h in ('customs_duty','acd','rd','sales_tax','income_tax','excise') then
    perform public.notify_module('accounts', 'user', 'duty_due', 'Duty payment due: ' || f.imp_no, public.imp_head(h) || ' Rs ' || to_char((p->>'amount')::numeric, 'FM999,999,999,990') || coalesce(' · PSID ' || (p->>'ref_no'), ''), '/import/' || f.id, f.id);
  end if;
  return cid;
end $$;
grant execute on function public.add_import_cost(jsonb) to authenticated;

create or replace function public.cancel_import_cost(cid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.import_costs; f public.import_files;
begin
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into c from public.import_costs where id = cid for update;
  if c.id is null or c.status = 'cancelled' then raise exception 'Cost not found or already cancelled.'; end if;
  select * into f from public.import_files where id = c.import_id;
  if c.status = 'paid' then
    if public.access_level('accounts') < 3 then raise exception 'Only an Accounts Manager can cancel a paid cost.'; end if;
    perform public.cash_post(c.account_id, current_date, c.amount, 'reversal', c.id, f.imp_no, c.paid_to, 'Cancelled: ' || reason);
  elsif public.access_level('import') < 2 and public.access_level('accounts') < 2 then raise exception 'You do not have permission.'; end if;
  update public.import_costs set status = 'cancelled', cancel_reason = reason where id = cid;
  insert into public.import_log (import_id, action, note) values (f.id, 'cost_cancelled', public.imp_head(c.head) || ': ' || reason);
end $$;
grant execute on function public.cancel_import_cost(uuid, text) to authenticated;

-- ---------- duty estimate (from HS code rates) ----------
-- assessable value = (invoice × rate + freight + insurance) + landing charge %; CD, ACD, RD on assessable;
-- sales tax on (assessable + duties); income tax on (assessable + duties + sales tax).
create or replace function public.import_duty_estimate(iid uuid) returns table (
  line_id bigint, item text, hs_code text, assessable numeric, cd numeric, acd numeric, rd numeric, sales_tax numeric, income_tax numeric)
language sql stable security definer set search_path = public as $$
  with f as (select * from public.import_files where id = iid and public.can_see_import()),
  v as (select l.id, i.name, l.hs_code_id, l.qty * l.fc_rate * f.fx_rate as val from public.import_lines l join f on f.id = l.import_id join public.items i on i.id = l.item_id),
  tot as (select coalesce(sum(val), 0) t from v),
  fi as (select coalesce(sum(amount), 0) fi from public.import_costs c where c.import_id = iid and c.status <> 'cancelled' and c.head in ('freight','insurance')),
  a as (select v.id, v.name, h.code, h.cd, h.acd, h.rd, h.st, h.wht,
          round((v.val + case when tot.t > 0 then fi.fi * v.val / tot.t else 0 end) * (1 + coalesce(public.imp_setting('landing_charge_percent')::numeric, 1) / 100), 2) as av
        from v cross join tot cross join fi left join public.hs_codes h on h.id = v.hs_code_id)
  select id, name, code, av, round(av * coalesce(cd,0) / 100, 2), round(av * coalesce(acd,0) / 100, 2), round(av * coalesce(rd,0) / 100, 2),
         round(av * (1 + (coalesce(cd,0) + coalesce(acd,0) + coalesce(rd,0)) / 100) * coalesce(st,0) / 100, 2),
         round(av * (1 + (coalesce(cd,0) + coalesce(acd,0) + coalesce(rd,0)) / 100) * (1 + coalesce(st,0) / 100) * coalesce(wht,0) / 100, 2)
  from a order by id
$$;
grant execute on function public.import_duty_estimate(uuid) to authenticated;

-- ---------- landed cost per line ----------
create or replace function public.import_landed_cost(iid uuid) returns table (
  line_id bigint, item_id uuid, item text, qty numeric, fc_rate numeric, value_pkr numeric, cost_share numeric, landed_total numeric, landed_rate numeric)
language sql stable security definer set search_path = public as $$
  with f as (select * from public.import_files where id = iid),
  v as (select l.id, l.item_id, i.name, l.qty, l.fc_rate, round(l.qty * l.fc_rate * f.fx_rate, 2) as val from public.import_lines l join f on f.id = l.import_id join public.items i on i.id = l.item_id),
  tot as (select coalesce(sum(val), 0) t, count(*) n from v),
  c as (select coalesce(sum(amount), 0) c from public.import_costs where import_id = iid and status <> 'cancelled' and not claimable and head <> 'supplier_payment')
  select v.id, v.item_id, v.name, v.qty, v.fc_rate, v.val,
         round(case when tot.t > 0 then c.c * v.val / tot.t else c.c / greatest(tot.n, 1) end, 2),
         round(v.val + case when tot.t > 0 then c.c * v.val / tot.t else c.c / greatest(tot.n, 1) end, 2),
         round((v.val + case when tot.t > 0 then c.c * v.val / tot.t else c.c / greatest(tot.n, 1) end) / v.qty, 2)
  from v cross join tot cross join c
  where public.can_see_import() or public.access_level('store') >= 3
  order by v.id
$$;
grant execute on function public.import_landed_cost(uuid) to authenticated;

-- ---------- receive into store at landed cost ----------
create or replace function public.receive_import(iid uuid, lines jsonb, notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare f public.import_files; l jsonb; il public.import_lines; q numeric; mv jsonb := '[]'; got jsonb := '[]'; mid uuid; lr numeric;
begin
  if public.access_level('store') < 2 then raise exception 'Only a store user can receive goods.'; end if;
  select * into f from public.import_files where id = iid for update;
  if f.id is null then raise exception 'Import file not found.'; end if;
  if f.status not in ('cleared','received') then raise exception 'Goods can be received after customs clearing (status %).', f.status; end if;
  for l in select * from jsonb_array_elements(lines) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    select * into il from public.import_lines where id = (l->>'line_id')::bigint and import_id = iid for update;
    if il.id is null then raise exception 'Line not found on this import.'; end if;
    if il.received_qty + q > il.qty then
      raise exception 'Cannot receive more than imported for % (imported %, already received %).', (select name from public.items where id = il.item_id), il.qty, il.received_qty; end if;
    select x.landed_rate into lr from public.import_landed_cost(iid) x where x.line_id = il.id;
    mv := mv || jsonb_build_object('item_id', il.item_id, 'qty', q, 'rate', lr);
    got := got || jsonb_build_object('line_id', il.id, 'qty', q, 'rate', lr);
  end loop;
  if jsonb_array_length(mv) = 0 then raise exception 'Enter the quantity received.'; end if;
  mid := public.post_stock_move(jsonb_build_object('type','in','store_id', f.store_id, 'party', (select name from public.suppliers where id = f.supplier_id),
           'reference', f.imp_no || coalesce(' / GD ' || f.gd_no, ''), 'notes', coalesce(notes, 'Import received at landed cost'), 'lines', mv));
  for l in select * from jsonb_array_elements(got) loop
    update public.import_lines set received_qty = received_qty + (l->>'qty')::numeric, landed_rate = (l->>'rate')::numeric where id = (l->>'line_id')::bigint;
    update public.items set purchase_rate = (l->>'rate')::numeric where id = (select item_id from public.import_lines where id = (l->>'line_id')::bigint);
  end loop;
  insert into public.import_receipts (import_id, move_id, lines) values (iid, mid, got);
  if f.po_id is not null then   -- the PO is fulfilled by the import
    update public.po_lines pl set received_qty = least(pl.qty, pl.received_qty + g.q)
    from (select il2.item_id, sum((x->>'qty')::numeric) q from jsonb_array_elements(got) x join public.import_lines il2 on il2.id = (x->>'line_id')::bigint group by il2.item_id) g
    where pl.po_id = f.po_id and pl.item_id = g.item_id;
    update public.purchase_orders set status = case when exists (select 1 from public.po_lines where po_id = f.po_id and received_qty < qty) then 'partial' else 'received' end
    where id = f.po_id and status in ('approved','sent','partial');
  end if;
  update public.import_files set status = 'received' where id = iid and not exists (select 1 from public.import_lines where import_id = iid and received_qty < qty);
  insert into public.import_log (import_id, action, note) values (iid, 'received', (select move_no from public.stock_moves where id = mid));
  perform public.notify_module('import', 'user', 'import_received', 'Import received: ' || f.imp_no, (select move_no from public.stock_moves where id = mid), '/import/' || iid, iid);
  return mid;
end $$;
grant execute on function public.receive_import(uuid, jsonb, text) to authenticated;

-- ---------- alerts ----------
create or replace function public.import_alerts() returns table (kind text, import_id uuid, imp_no text, title text, due date, days int)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'pi_payment', f.id, f.imp_no, 'PI received, payment / LC pending', f.pi_date, current_date - f.pi_date
      from public.import_files f where f.status = 'pi' and f.pi_date is not null
    union all
    select 'lc_expiry', f.id, f.imp_no, 'LC ' || coalesce(f.lc_no,'') || ' expires', f.lc_expiry, f.lc_expiry - current_date
      from public.import_files f where f.pay_mode = 'lc' and f.lc_expiry is not null and f.status in ('payment','shipped')
       and f.lc_expiry - current_date <= coalesce(public.imp_setting('lc_alert_days')::int, 15)
    union all
    select 'ready_date', f.id, f.imp_no, 'Supplier ready date passed, follow up', f.ready_date, current_date - f.ready_date
      from public.import_files f where f.status in ('pi','payment') and f.ready_date < current_date
    union all
    select 'eta', f.id, f.imp_no, 'Shipment arriving, send documents to the agent', f.eta, f.eta - current_date
      from public.import_files f where f.status = 'shipped' and f.eta - current_date <= coalesce(public.imp_setting('eta_alert_days')::int, 5)
    union all
    select 'free_days', f.id, f.imp_no, 'Port free days left (avoid demurrage)', f.arrival_date + coalesce(f.free_days, 0), f.arrival_date + coalesce(f.free_days, 0) - current_date
      from public.import_files f where f.status = 'arrived'
    union all
    select 'duty_due', f.id, f.imp_no, 'Duty / taxes unpaid: Rs ' || to_char(sum(c.amount), 'FM999,999,999,990'), min(c.cost_date), current_date - min(c.cost_date)
      from public.import_files f join public.import_costs c on c.import_id = f.id and c.status = 'unpaid' and c.head in ('customs_duty','acd','rd','sales_tax','income_tax','excise')
      where f.status not in ('cancelled','closed') group by f.id, f.imp_no
  ) x where public.can_see_import()
$$;
grant execute on function public.import_alerts() to authenticated;

-- send each alert once a day to import users (+ accounts for duty)  — called by the app on open / daily job
create or replace function public.notify_import_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare a record; n int := 0; b text;
begin
  for a in select * from public.import_alerts() loop
    insert into public.alert_sent (key) values ('imp:' || a.kind || ':' || a.import_id) on conflict do nothing;
    if found then
      b := case when a.kind in ('lc_expiry','eta','free_days') then a.days || ' day(s) left · ' || to_char(a.due, 'DD Mon YYYY') else to_char(a.due, 'DD Mon YYYY') end;
      perform public.notify_module(case when a.kind = 'duty_due' then 'accounts' else 'import' end, 'user', 'import_alert', a.imp_no || ': ' || a.title, b, '/import/' || a.import_id, a.import_id);
      insert into public.notifications (user_id, type, title, body, link, ref_id)   -- notify_module skips the caller
      select auth.uid(), 'import_alert', a.imp_no || ': ' || a.title, b, '/import/' || a.import_id, a.import_id where auth.uid() is not null;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
grant execute on function public.notify_import_alerts() to authenticated;

-- demo-free starting register: common HS codes for ASG goods (rates are examples — owner edits in Import > Setup)
insert into public.hs_codes (code, description, cd, acd, rd, st, wht, note) values
  ('8501.52', 'Electric motors, AC multi-phase 750 W to 75 kW', 20, 2, 0, 18, 6, 'Check current tariff'),
  ('8428.33', 'Belt type conveyors', 11, 2, 0, 18, 6, 'Check current tariff'),
  ('8536.50', 'Switches, relays, contactors', 20, 6, 0, 18, 6, 'Check current tariff'),
  ('8537.10', 'Control panels / PLC boards', 20, 6, 0, 18, 6, 'Check current tariff'),
  ('9031.80', 'Sensors / measuring instruments', 3, 2, 0, 18, 6, 'Check current tariff'),
  ('4010.12', 'Conveyor belts of rubber', 20, 6, 0, 18, 6, 'Check current tariff'),
  ('8525.89', 'CCTV cameras', 20, 6, 0, 18, 6, 'Check current tariff')
on conflict (code) do nothing;

-- ==================== 15_sales.sql ====================
-- =====================================================================
--  ASG ERP · 15 — Sales: Sales Order → Delivery Challan (stock out) → Tax Invoice → Payment
--  * A sales order is made from an ACCEPTED quotation (or entered directly).
--  * Delivery challan posts a Stock Out (no negative stock) for item lines.
--  * Invoice: item lines only up to what is delivered; service lines up to the ordered qty.
--    Direct invoices (no order, e.g. project milestone) are allowed.
--  * Payments post to the Office Cash & Bank book (customer_receipts + cash_post).
--    An advance received on the quotation can be applied to an invoice later.
--  Module 'sales' (view 1, user 2, manager 3, admin 4); CRM users ≥2 can also make orders.
--  Re-run safe.
-- =====================================================================

insert into public.app_settings (key, value) values ('sales', jsonb_build_object(
  'tax_percent', 18, 'due_days', 30,
  'invoice_terms', E'1. Please pay within the due date by cheque / bank transfer in the name of ASG Systems.\n2. Goods once delivered and accepted will not be taken back.\n3. Warranty as per quotation.'))
on conflict (key) do nothing;

create sequence if not exists public.so_seq;
create sequence if not exists public.dc_seq;
create sequence if not exists public.si_seq;

create table if not exists public.sales_orders (
  id                uuid primary key default gen_random_uuid(),
  so_no             text not null unique,
  company_id        uuid not null references public.companies(id),
  contact_id        uuid references public.contacts(id),
  quotation_id      uuid references public.quotations(id),
  so_date           date not null default current_date,
  customer_po       text,
  delivery_date     date,
  store_id          int references public.stores(id),
  site_address      text,
  tax_percent       numeric(5,2) not null default 18,
  discount_percent  numeric(5,2) not null default 0,
  subtotal          numeric(16,2) not null default 0,
  discount_amount   numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  total             numeric(16,2) not null default 0,
  status            text not null default 'open' check (status in ('open','partial','delivered','closed','cancelled')),
  notes             text,
  cancel_reason     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create unique index if not exists so_one_per_quote on public.sales_orders (quotation_id) where quotation_id is not null and status <> 'cancelled';
create table if not exists public.so_lines (
  id             bigserial primary key,
  so_id          uuid not null references public.sales_orders(id) on delete cascade,
  sort           int not null default 0,
  item_id        uuid references public.items(id),
  description    text not null,
  unit           text not null default 'pcs',
  qty            numeric(14,3) not null check (qty > 0),
  rate           numeric(14,2) not null default 0 check (rate >= 0),
  delivered_qty  numeric(14,3) not null default 0,
  invoiced_qty   numeric(14,3) not null default 0
);
create index if not exists so_lines_so on public.so_lines (so_id);

create table if not exists public.delivery_challans (
  id            uuid primary key default gen_random_uuid(),
  dc_no         text not null unique,
  so_id         uuid not null references public.sales_orders(id),
  store_id      int not null references public.stores(id),
  dc_date       date not null default current_date,
  vehicle_no    text,
  driver        text,
  received_by   text,
  move_id       uuid references public.stock_moves(id),
  status        text not null default 'posted' check (status in ('posted','cancelled')),
  notes         text,
  cancel_reason text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists public.dc_lines (
  id          bigserial primary key,
  dc_id       uuid not null references public.delivery_challans(id) on delete cascade,
  so_line_id  bigint not null references public.so_lines(id),
  qty         numeric(14,3) not null check (qty > 0)
);

create table if not exists public.sales_invoices (
  id                uuid primary key default gen_random_uuid(),
  inv_no            text not null unique,
  so_id             uuid references public.sales_orders(id),
  company_id        uuid not null references public.companies(id),
  inv_date          date not null default current_date,
  due_date          date not null,
  tax_percent       numeric(5,2) not null default 18,
  discount_percent  numeric(5,2) not null default 0,
  subtotal          numeric(16,2) not null default 0,
  discount_amount   numeric(16,2) not null default 0,
  tax_amount        numeric(16,2) not null default 0,
  total             numeric(16,2) not null default 0 check (total >= 0),
  status            text not null default 'unpaid' check (status in ('unpaid','partial','paid','cancelled')),
  notes             text,
  cancel_reason     text,
  created_by        uuid references public.profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create table if not exists public.si_lines (
  id          bigserial primary key,
  invoice_id  uuid not null references public.sales_invoices(id) on delete cascade,
  sort        int not null default 0,
  so_line_id  bigint references public.so_lines(id),
  item_id     uuid references public.items(id),
  description text not null,
  unit        text not null default 'pcs',
  qty         numeric(14,3) not null check (qty > 0),
  rate        numeric(14,2) not null default 0,
  amount      numeric(16,2) generated always as (round(qty * rate, 2)) stored
);
create index if not exists si_lines_inv on public.si_lines (invoice_id);

alter table public.customer_receipts add column if not exists invoice_id uuid references public.sales_invoices(id);
create index if not exists receipts_invoice_idx on public.customer_receipts (invoice_id);

alter table public.sales_orders      enable row level security;
alter table public.so_lines          enable row level security;
alter table public.delivery_challans enable row level security;
alter table public.dc_lines          enable row level security;
alter table public.sales_invoices    enable row level security;
alter table public.si_lines          enable row level security;

create or replace function public.can_see_sales() returns boolean
language sql stable security definer set search_path = public as $$
  select public.access_level('sales') >= 1 or public.access_level('crm') >= 3 or public.access_level('accounts') >= 1 or public.access_level('store') >= 1
$$;
drop policy if exists so_read on public.sales_orders;
create policy so_read on public.sales_orders for select to authenticated using (public.can_see_sales() or (public.access_level('crm') >= 2 and created_by = auth.uid()));
drop policy if exists sol_read on public.so_lines;
create policy sol_read on public.so_lines for select to authenticated using (exists (select 1 from public.sales_orders o where o.id = so_id));
drop policy if exists dc_read on public.delivery_challans;
create policy dc_read on public.delivery_challans for select to authenticated using (public.can_see_sales());
drop policy if exists dcl_read on public.dc_lines;
create policy dcl_read on public.dc_lines for select to authenticated using (public.can_see_sales());
drop policy if exists si_read on public.sales_invoices;
create policy si_read on public.sales_invoices for select to authenticated using (public.access_level('sales') >= 1 or public.access_level('crm') >= 3 or public.access_level('accounts') >= 1);
drop policy if exists sil_read on public.si_lines;
create policy sil_read on public.si_lines for select to authenticated using (exists (select 1 from public.sales_invoices i where i.id = invoice_id));

drop trigger if exists audit_so on public.sales_orders;
create trigger audit_so after insert or update on public.sales_orders for each row execute function public.log_change();
drop trigger if exists audit_dc on public.delivery_challans;
create trigger audit_dc after insert or update on public.delivery_challans for each row execute function public.log_change();
drop trigger if exists audit_si on public.sales_invoices;
create trigger audit_si after insert or update on public.sales_invoices for each row execute function public.log_change();

create or replace function public.sales_setting(k text) returns text
language sql stable security definer set search_path = public as $$ select value->>k from public.app_settings where key = 'sales' $$;

create or replace function public.save_sales_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.access_level('sales') < 4 and public.access_level('accounts') < 4 then raise exception 'Only a Sales / Accounts Admin or Master Admin can change sales settings.'; end if;
  insert into public.app_settings (key, value) values ('sales', v) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
grant execute on function public.save_sales_settings(jsonb) to authenticated;

create or replace function public.can_sell() returns boolean
language sql stable security definer set search_path = public as $$ select public.access_level('sales') >= 2 or public.access_level('crm') >= 2 $$;

create or replace function public.so_recalc(sid uuid) returns void
language sql security definer set search_path = public as $$
  update public.sales_orders o set subtotal = x.sub, discount_amount = round(x.sub * o.discount_percent / 100, 2),
    tax_amount = round((x.sub - round(x.sub * o.discount_percent / 100, 2)) * o.tax_percent / 100, 2),
    total = x.sub - round(x.sub * o.discount_percent / 100, 2) + round((x.sub - round(x.sub * o.discount_percent / 100, 2)) * o.tax_percent / 100, 2)
  from (select coalesce(sum(round(qty * rate, 2)), 0) sub from public.so_lines where so_id = sid) x where o.id = sid
$$;

create or replace function public.so_refresh(sid uuid) returns void
language sql security definer set search_path = public as $$
  update public.sales_orders set status = case
      when status in ('cancelled','closed') then status
      when not exists (select 1 from public.so_lines where so_id = sid and item_id is not null and delivered_qty < qty)
           and exists (select 1 from public.so_lines where so_id = sid and item_id is not null) then 'delivered'
      when exists (select 1 from public.so_lines where so_id = sid and (delivered_qty > 0 or invoiced_qty > 0)) then 'partial'
      else 'open' end
  where id = sid
$$;

-- ---------- sales order ----------
create or replace function public.save_so(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(p->>'id','')::uuid; o public.sales_orders; l jsonb; k int := 0; it public.items;
begin
  if not public.can_sell() then raise exception 'You do not have permission to make sales orders.'; end if;
  if nullif(p->>'company_id','') is null then raise exception 'Choose the customer.'; end if;
  if sid is null then
    insert into public.sales_orders (so_no, company_id, contact_id, quotation_id, so_date, customer_po, delivery_date, store_id, site_address, tax_percent, discount_percent, notes)
    values ('SO-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.so_seq')::text, 4, '0'), (p->>'company_id')::uuid, nullif(p->>'contact_id','')::uuid,
            nullif(p->>'quotation_id','')::uuid, coalesce(nullif(p->>'so_date','')::date, current_date), nullif(p->>'customer_po',''), nullif(p->>'delivery_date','')::date,
            nullif(p->>'store_id','')::int, nullif(p->>'site_address',''), coalesce(nullif(p->>'tax_percent','')::numeric, public.sales_setting('tax_percent')::numeric, 18),
            coalesce(nullif(p->>'discount_percent','')::numeric, 0), nullif(p->>'notes',''))
    returning * into o;
  else
    select * into o from public.sales_orders where id = sid for update;
    if o.id is null then raise exception 'Sales order not found.'; end if;
    if o.status in ('closed','cancelled') then raise exception 'Order % is % and cannot be edited.', o.so_no, o.status; end if;
    update public.sales_orders set company_id = (p->>'company_id')::uuid, contact_id = nullif(p->>'contact_id','')::uuid, so_date = coalesce(nullif(p->>'so_date','')::date, so_date),
      customer_po = nullif(p->>'customer_po',''), delivery_date = nullif(p->>'delivery_date','')::date, store_id = nullif(p->>'store_id','')::int, site_address = nullif(p->>'site_address',''),
      notes = nullif(p->>'notes','') where id = sid returning * into o;
  end if;
  if p ? 'lines' then
    if exists (select 1 from public.so_lines where so_id = o.id and (delivered_qty > 0 or invoiced_qty > 0)) then
      raise exception 'Items are locked: something is already delivered or invoiced on %.', o.so_no; end if;
    update public.sales_orders set tax_percent = coalesce(nullif(p->>'tax_percent','')::numeric, tax_percent), discount_percent = coalesce(nullif(p->>'discount_percent','')::numeric, discount_percent) where id = o.id;
    delete from public.so_lines where so_id = o.id;
    for l in select * from jsonb_array_elements(p->'lines') loop
      if coalesce(nullif(l->>'qty','')::numeric, 0) <= 0 then continue; end if;
      it := null;
      if nullif(l->>'item_id','') is not null then select * into it from public.items where id = (l->>'item_id')::uuid; end if;
      if coalesce(nullif(trim(l->>'description'),''), it.name) is null then raise exception 'Every line needs an item or a description.'; end if;
      k := k + 1;
      insert into public.so_lines (so_id, sort, item_id, description, unit, qty, rate)
      values (o.id, k, it.id, coalesce(nullif(trim(l->>'description'),''), it.name), coalesce(nullif(l->>'unit',''), it.unit, 'pcs'), (l->>'qty')::numeric, coalesce(nullif(l->>'rate','')::numeric, 0));
    end loop;
    if k = 0 then raise exception 'Add at least one line.'; end if;
  end if;
  perform public.so_recalc(o.id);
  return o.id;
end $$;
grant execute on function public.save_so(jsonb) to authenticated;

create or replace function public.so_from_quote(qid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare q public.quotations; sid uuid;
begin
  if not public.can_sell() then raise exception 'You do not have permission to make sales orders.'; end if;
  select * into q from public.quotations where id = qid;
  if q.id is null then raise exception 'Quotation not found.'; end if;
  if q.status <> 'accepted' then raise exception 'Only an accepted quotation can become a sales order.'; end if;
  if q.company_id is null then raise exception 'The quotation has no customer company. Link a company first.'; end if;
  select id into sid from public.sales_orders where quotation_id = qid and status <> 'cancelled';
  if sid is not null then return sid; end if;
  insert into public.sales_orders (so_no, company_id, contact_id, quotation_id, tax_percent, discount_percent, notes)
  values ('SO-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.so_seq')::text, 4, '0'), q.company_id, q.contact_id, q.id, q.tax_percent, q.discount_percent,
          'From ' || q.quote_no || case when q.revision > 0 then ' Rev ' || q.revision else '' end)
  returning id into sid;
  insert into public.so_lines (so_id, sort, item_id, description, unit, qty, rate)
  select sid, row_number() over (order by sort), item_id, description, unit, qty, rate from public.quotation_items where quotation_id = qid and qty > 0;
  perform public.so_recalc(sid);
  return sid;
end $$;
grant execute on function public.so_from_quote(uuid) to authenticated;

create or replace function public.so_action(sid uuid, action text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o public.sales_orders;
begin
  select * into o from public.sales_orders where id = sid for update;
  if o.id is null then raise exception 'Sales order not found.'; end if;
  if action = 'cancel' then
    if not public.can_sell() then raise exception 'You do not have permission.'; end if;
    if coalesce(trim(note),'') = '' then raise exception 'Give a reason.'; end if;
    if exists (select 1 from public.so_lines where so_id = sid and (delivered_qty > 0 or invoiced_qty > 0)) then raise exception 'Something is already delivered or invoiced. Cancel those first.'; end if;
    update public.sales_orders set status = 'cancelled', cancel_reason = note where id = sid;
  elsif action = 'close' then
    if public.access_level('sales') < 3 and public.access_level('crm') < 3 then raise exception 'Only a Sales Manager can close an order.'; end if;
    update public.sales_orders set status = 'closed', notes = coalesce(notes || E'\n', '') || 'Closed: ' || coalesce(note, '') where id = sid;
  elsif action = 'reopen' then
    if public.access_level('sales') < 3 and public.access_level('crm') < 3 then raise exception 'Only a Sales Manager can reopen an order.'; end if;
    if o.status <> 'closed' then raise exception 'Only a closed order can be reopened.'; end if;
    update public.sales_orders set status = 'open' where id = sid; perform public.so_refresh(sid);
  else raise exception 'Unknown action %', action; end if;
end $$;
grant execute on function public.so_action(uuid, text, text) to authenticated;

-- ---------- delivery challan (stock out) ----------
create or replace function public.create_dc(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.sales_orders; l jsonb; sl public.so_lines; q numeric; mv jsonb := '[]'; got jsonb := '[]'; mid uuid; did uuid; no text; st int;
begin
  if public.access_level('store') < 2 then raise exception 'Only a store user can make a delivery challan.'; end if;
  select * into o from public.sales_orders where id = (p->>'so_id')::uuid for update;
  if o.id is null then raise exception 'Sales order not found.'; end if;
  if o.status in ('closed','cancelled') then raise exception 'Order % is %.', o.so_no, o.status; end if;
  st := coalesce(nullif(p->>'store_id','')::int, o.store_id);
  if st is null then raise exception 'Choose the store to deliver from.'; end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    select * into sl from public.so_lines where id = (l->>'line_id')::bigint and so_id = o.id for update;
    if sl.id is null then raise exception 'Line not found on this order.'; end if;
    if sl.delivered_qty + q > sl.qty then raise exception 'Cannot deliver more than ordered for % (ordered %, delivered %).', sl.description, sl.qty, sl.delivered_qty; end if;
    if sl.item_id is not null then mv := mv || jsonb_build_object('item_id', sl.item_id, 'qty', q); end if;
    got := got || jsonb_build_object('line_id', sl.id, 'qty', q);
  end loop;
  if jsonb_array_length(got) = 0 then raise exception 'Enter the quantity to deliver.'; end if;
  if jsonb_array_length(mv) > 0 then   -- stock is checked first, the DC number is taken after (no gaps)
    mid := public.post_stock_move(jsonb_build_object('type','out','store_id', st, 'party', (select name from public.companies where id = o.company_id),
             'reference', o.so_no, 'project', p->>'project', 'notes', 'Delivery against ' || o.so_no, 'move_date', coalesce(nullif(p->>'dc_date',''), current_date::text), 'lines', mv));
  end if;
  no := 'DC-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.dc_seq')::text, 4, '0');
  if mid is not null then update public.stock_moves set reference = no || ' / ' || o.so_no where id = mid; end if;
  insert into public.delivery_challans (dc_no, so_id, store_id, dc_date, vehicle_no, driver, received_by, move_id, notes)
  values (no, o.id, st, coalesce(nullif(p->>'dc_date','')::date, current_date), nullif(p->>'vehicle_no',''), nullif(p->>'driver',''), nullif(p->>'received_by',''), mid, nullif(p->>'notes',''))
  returning id into did;
  for l in select * from jsonb_array_elements(got) loop
    insert into public.dc_lines (dc_id, so_line_id, qty) values (did, (l->>'line_id')::bigint, (l->>'qty')::numeric);
    update public.so_lines set delivered_qty = delivered_qty + (l->>'qty')::numeric where id = (l->>'line_id')::bigint;
  end loop;
  perform public.so_refresh(o.id);
  perform public.notify_module('sales', 'user', 'delivered', 'Delivered: ' || o.so_no, no || ' · ready to invoice', '/sales/' || o.id, o.id);
  return did;
end $$;
grant execute on function public.create_dc(jsonb) to authenticated;

create or replace function public.cancel_dc(did uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.delivery_challans; r record;
begin
  if public.access_level('store') < 3 then raise exception 'Only a Store Manager can cancel a delivery challan.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into d from public.delivery_challans where id = did for update;
  if d.id is null or d.status = 'cancelled' then raise exception 'Challan not found or already cancelled.'; end if;
  for r in select sl.*, dl.qty dq from public.dc_lines dl join public.so_lines sl on sl.id = dl.so_line_id where dl.dc_id = did loop
    if r.item_id is not null and r.delivered_qty - r.dq < r.invoiced_qty then raise exception '% is already invoiced. Cancel the invoice first.', r.description; end if;
  end loop;
  if d.move_id is not null then perform public.cancel_stock_move(d.move_id, 'DC cancelled: ' || reason); end if;
  update public.so_lines sl set delivered_qty = sl.delivered_qty - dl.qty from public.dc_lines dl where dl.dc_id = did and dl.so_line_id = sl.id;
  update public.delivery_challans set status = 'cancelled', cancel_reason = reason where id = did;
  perform public.so_refresh(d.so_id);
end $$;
grant execute on function public.cancel_dc(uuid, text) to authenticated;

-- ---------- invoice ----------
create or replace function public.si_refresh(iid uuid) returns void
language sql security definer set search_path = public as $$
  update public.sales_invoices i set status = case when i.status = 'cancelled' then 'cancelled'
      when coalesce(x.paid, 0) >= i.total then 'paid' when coalesce(x.paid, 0) > 0 then 'partial' else 'unpaid' end
  from (select coalesce(sum(amount), 0) paid from public.customer_receipts where invoice_id = iid and status = 'posted') x where i.id = iid
$$;

create or replace function public.create_invoice(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.sales_orders; iid uuid; l jsonb; sl public.so_lines; q numeric; k int := 0; d date := coalesce(nullif(p->>'inv_date','')::date, current_date);
  comp uuid; tx numeric; dp numeric; sub numeric; da numeric; ta numeric; it public.items;
begin
  if public.access_level('sales') < 2 and public.access_level('accounts') < 2 and public.access_level('crm') < 3 then raise exception 'You do not have permission to make invoices.'; end if;
  if d > current_date then raise exception 'Invoice date cannot be in the future.'; end if;
  if nullif(p->>'so_id','') is not null then
    select * into o from public.sales_orders where id = (p->>'so_id')::uuid for update;
    if o.id is null or o.status = 'cancelled' then raise exception 'Sales order not found or cancelled.'; end if;
    comp := o.company_id; tx := o.tax_percent; dp := o.discount_percent;
  else
    comp := nullif(p->>'company_id','')::uuid;
    if comp is null then raise exception 'Choose the customer.'; end if;
    tx := coalesce(nullif(p->>'tax_percent','')::numeric, public.sales_setting('tax_percent')::numeric, 18); dp := coalesce(nullif(p->>'discount_percent','')::numeric, 0);
  end if;
  insert into public.sales_invoices (inv_no, so_id, company_id, inv_date, due_date, tax_percent, discount_percent, notes)
  values ('TMP-' || gen_random_uuid(), o.id, comp, d,
          coalesce(nullif(p->>'due_date','')::date, d + coalesce(public.sales_setting('due_days')::int, 30)), tx, dp, nullif(p->>'notes',''))
  returning id into iid;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if q <= 0 then continue; end if;
    if o.id is not null then
      select * into sl from public.so_lines where id = (l->>'line_id')::bigint and so_id = o.id for update;
      if sl.id is null then raise exception 'Line not found on this order.'; end if;
      if sl.item_id is not null and sl.invoiced_qty + q > sl.delivered_qty then
        raise exception 'Cannot invoice more than delivered for % (delivered %, invoiced %).', sl.description, sl.delivered_qty, sl.invoiced_qty; end if;
      if sl.item_id is null and sl.invoiced_qty + q > sl.qty then
        raise exception 'Cannot invoice more than ordered for % (ordered %, invoiced %).', sl.description, sl.qty, sl.invoiced_qty; end if;
      k := k + 1;
      insert into public.si_lines (invoice_id, sort, so_line_id, item_id, description, unit, qty, rate) values (iid, k, sl.id, sl.item_id, sl.description, sl.unit, q, sl.rate);
      update public.so_lines set invoiced_qty = invoiced_qty + q where id = sl.id;
    else
      it := null;
      if nullif(l->>'item_id','') is not null then select * into it from public.items where id = (l->>'item_id')::uuid; end if;
      if coalesce(nullif(trim(l->>'description'),''), it.name) is null then raise exception 'Every line needs a description.'; end if;
      k := k + 1;
      insert into public.si_lines (invoice_id, sort, item_id, description, unit, qty, rate)
      values (iid, k, it.id, coalesce(nullif(trim(l->>'description'),''), it.name), coalesce(nullif(l->>'unit',''), it.unit, 'job'), q, coalesce(nullif(l->>'rate','')::numeric, 0));
    end if;
  end loop;
  if k = 0 then raise exception 'Enter the quantity to invoice.'; end if;
  select coalesce(sum(amount), 0) into sub from public.si_lines where invoice_id = iid;
  da := round(sub * dp / 100, 2); ta := round((sub - da) * tx / 100, 2);
  update public.sales_invoices set subtotal = sub, discount_amount = da, tax_amount = ta, total = sub - da + ta,
    inv_no = 'SI-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.si_seq')::text, 4, '0') where id = iid;   -- number only when valid (no gaps)
  if o.id is not null then perform public.so_refresh(o.id); end if;
  perform public.notify_module('accounts', 'user', 'invoice', 'Invoice made: ' || (select inv_no from public.sales_invoices where id = iid),
          (select name from public.companies where id = comp) || ' · Rs ' || to_char(sub - da + ta, 'FM999,999,999,990'), '/invoices/' || iid, iid);
  return iid;
end $$;
grant execute on function public.create_invoice(jsonb) to authenticated;

create or replace function public.cancel_invoice(iid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare i public.sales_invoices;
begin
  if public.access_level('accounts') < 3 and public.access_level('sales') < 3 then raise exception 'Only an Accounts or Sales Manager can cancel an invoice.'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Give a reason.'; end if;
  select * into i from public.sales_invoices where id = iid for update;
  if i.id is null or i.status = 'cancelled' then raise exception 'Invoice not found or already cancelled.'; end if;
  if exists (select 1 from public.customer_receipts where invoice_id = iid and status = 'posted') then raise exception 'Payments are received on this invoice. Cancel or move them first.'; end if;
  update public.so_lines sl set invoiced_qty = sl.invoiced_qty - x.qty from public.si_lines x where x.invoice_id = iid and x.so_line_id = sl.id;
  update public.sales_invoices set status = 'cancelled', cancel_reason = reason where id = iid;
  if i.so_id is not null then perform public.so_refresh(i.so_id); end if;
end $$;
grant execute on function public.cancel_invoice(uuid, text) to authenticated;

-- ---------- payment against an invoice → cash book ----------
create or replace function public.receive_invoice_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare i public.sales_invoices; amt numeric := (p->>'amount')::numeric; bal numeric; rid uuid; no text; d date := coalesce(nullif(p->>'receipt_date','')::date, current_date); pty text;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only the cashier / accounts can receive payments.'; end if;
  select * into i from public.sales_invoices where id = (p->>'invoice_id')::uuid for update;
  if i.id is null or i.status = 'cancelled' then raise exception 'Invoice not found or cancelled.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Amount must be more than 0.'; end if;
  bal := i.total - coalesce((select sum(amount) from public.customer_receipts where invoice_id = i.id and status = 'posted'), 0);
  if amt > bal then raise exception 'Amount is more than the balance of % (Rs %).', i.inv_no, to_char(bal, 'FM999,999,999,990.00'); end if;
  if coalesce(p->>'mode','cash') in ('cheque','bank_transfer','online') and (select kind from public.cash_accounts where id = (p->>'account_id')::int) = 'cash' then
    raise exception 'Cheque / bank / online payments must go to a bank account.'; end if;
  select name into pty from public.companies where id = i.company_id;
  no := 'RCV-' || to_char(d, 'YYYY') || '-' || lpad(nextval('public.rcv_seq')::text, 4, '0');
  insert into public.customer_receipts (receipt_no, receipt_date, account_id, company_id, invoice_id, received_from, amount, mode, instrument_no, purpose, notes)
  values (no, d, (p->>'account_id')::int, i.company_id, i.id, pty, amt, coalesce(nullif(p->>'mode',''),'cash'), p->>'instrument_no', 'Invoice payment', p->>'notes')
  returning id into rid;
  perform public.cash_post((p->>'account_id')::int, d, amt, 'receipt', rid, no, pty, 'Payment for ' || i.inv_no);
  perform public.si_refresh(i.id);
  return rid;
end $$;
grant execute on function public.receive_invoice_payment(jsonb) to authenticated;

-- an advance already received (on the quotation, no invoice) is applied to an invoice
create or replace function public.apply_receipt(rid uuid, iid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.customer_receipts; i public.sales_invoices; bal numeric;
begin
  if public.access_level('accounts') < 2 then raise exception 'Only accounts can apply advances.'; end if;
  select * into r from public.customer_receipts where id = rid for update;
  select * into i from public.sales_invoices where id = iid for update;
  if r.id is null or r.status <> 'posted' then raise exception 'Receipt not found or cancelled.'; end if;
  if r.invoice_id is not null then raise exception 'Receipt % is already applied to an invoice.', r.receipt_no; end if;
  if i.id is null or i.status = 'cancelled' then raise exception 'Invoice not found or cancelled.'; end if;
  if r.company_id is distinct from i.company_id then raise exception 'The receipt and the invoice are for different customers.'; end if;
  bal := i.total - coalesce((select sum(amount) from public.customer_receipts where invoice_id = i.id and status = 'posted'), 0);
  if r.amount > bal then raise exception 'The advance (Rs %) is more than the invoice balance (Rs %).', to_char(r.amount, 'FM999,999,990'), to_char(bal, 'FM999,999,990'); end if;
  update public.customer_receipts set invoice_id = iid where id = rid;
  perform public.si_refresh(iid);
end $$;
grant execute on function public.apply_receipt(uuid, uuid) to authenticated;

-- a cancelled receipt re-opens the invoice
create or replace function public.trg_receipt_invoice() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.invoice_id is not null then perform public.si_refresh(new.invoice_id); end if;
  return new;
end $$;
drop trigger if exists receipt_invoice_refresh on public.customer_receipts;
create trigger receipt_invoice_refresh after update of status on public.customer_receipts for each row execute function public.trg_receipt_invoice();

-- ---------- receivables (per invoice, ageing) + unapplied advances ----------
create or replace function public.sales_receivables() returns table (
  invoice_id uuid, inv_no text, company_id uuid, company text, inv_date date, due_date date, total numeric, paid numeric, balance numeric, days_overdue int, status text)
language sql stable security definer set search_path = public as $$
  select i.id, i.inv_no, i.company_id, c.name, i.inv_date, i.due_date, i.total,
         coalesce(sum(r.amount) filter (where r.status = 'posted'), 0), i.total - coalesce(sum(r.amount) filter (where r.status = 'posted'), 0),
         greatest(current_date - i.due_date, 0), i.status
  from public.sales_invoices i join public.companies c on c.id = i.company_id
  left join public.customer_receipts r on r.invoice_id = i.id
  where i.status in ('unpaid','partial') and (public.access_level('accounts') >= 1 or public.access_level('sales') >= 1 or public.access_level('crm') >= 3)
  group by i.id, c.name order by i.due_date
$$;
grant execute on function public.sales_receivables() to authenticated;

create or replace function public.unapplied_receipts() returns table (receipt_id uuid, receipt_no text, receipt_date date, company_id uuid, company text, amount numeric, purpose text)
language sql stable security definer set search_path = public as $$
  select r.id, r.receipt_no, r.receipt_date, r.company_id, coalesce(c.name, r.received_from), r.amount, r.purpose
  from public.customer_receipts r left join public.companies c on c.id = r.company_id
  where r.status = 'posted' and r.invoice_id is null and r.ticket_id is null and r.company_id is not null and public.access_level('accounts') >= 1
  order by r.receipt_date
$$;
grant execute on function public.unapplied_receipts() to authenticated;

-- ==================== 16_accounts.sql ====================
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

-- ==================== 17_projects.sql ====================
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

-- ==================== 18_tenders_assets_documents.sql ====================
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

-- ==================== 19_reports.sql ====================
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

-- ==================== 20_activity_notifications_hr_documents.sql ====================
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

-- ==================== 21_cm_photo_cash_hold.sql ====================
-- =====================================================================
--  ASG ERP · 21 — Client Management: optional photo when closing a complaint,
--  and an alert when a technician / staff member holds cash for more than 24 hours.
--  * cm_complaints.photos  (text[] of paths in the private bucket 'cm-bills'), added by cm_complaint_photo()
--  * cm_cash_holding()     every staff member with cash in hand and since when (FIFO from the last time
--                          the balance was zero); settings 'cms'.cash_hold_hours (default 24)
--  * The alert goes to Client Management managers, Master Admins and the staff member himself (if linked
--    to a login) — once a day while the cash is not handed in. It also shows on the dashboards.
--  Re-run safe.  Needs 12 and 20.
-- =====================================================================

alter table public.cm_complaints add column if not exists photos text[] not null default '{}';
update public.app_settings set value = value || jsonb_build_object('cash_hold_hours', 24) where key = 'cms' and not (value ? 'cash_hold_hours');

create or replace function public.cm_complaint_photo(cid uuid, path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.cm_need(2, 'add photos');
  if coalesce(trim(path),'') = '' then raise exception 'No photo.'; end if;
  update public.cm_complaints set photos = array_append(photos, path) where id = cid;
  if not found then raise exception 'Complaint not found.'; end if;
end $$;
grant execute on function public.cm_complaint_photo(uuid, text) to authenticated;

-- cash in each staff member's hand and the time the oldest unreturned rupee came to him
create or replace function public.cm_cash_holding() returns table (staff_id int, staff text, profile_id uuid, balance numeric, since timestamptz, hours numeric)
language sql stable security definer set search_path = public as $$
  with e as (
    select c.staff_id, c.created_at,
           case c.kind when 'handover' then c.amount when 'collection' then c.amount when 'staff_expense' then -c.amount when 'staff_return' then -c.amount else 0 end v
    from public.cm_cash c where c.staff_id is not null and c.status = 'posted'),
  r as (select staff_id, created_at, v, sum(v) over (partition by staff_id order by created_at, v desc rows unbounded preceding) bal from e),
  z as (select staff_id, max(created_at) filter (where bal <= 0) last_zero, sum(v) balance from r group by staff_id),
  s as (select z.staff_id, z.balance, (select min(r.created_at) from r where r.staff_id = z.staff_id and r.v > 0 and (z.last_zero is null or r.created_at > z.last_zero)) since from z where z.balance > 0)
  select s.staff_id, st.name, st.profile_id, s.balance, s.since, round(extract(epoch from now() - s.since) / 3600, 1)
  from s join public.cm_staff st on st.id = s.staff_id
  where public.cm_lvl() >= 1 or st.profile_id = auth.uid() or public.is_system()
  order by s.since
$$;
grant execute on function public.cm_cash_holding() to authenticated;

create or replace function public.extra_alerts(horizon int) returns table (kind text, title text, detail text, due date, days int, link text, ref uuid)
language sql stable security definer set search_path = public as $$
  select 'cash_hold', 'Cash with ' || h.staff || ' for ' || floor(h.hours)::int || ' hours: Rs ' || to_char(h.balance, 'FM999,999,990'), 'Client Cash Book · hand it in',
         h.since::date, (h.since::date - current_date), '/cm-cash', null::uuid
  from public.cm_cash_holding() h
  where h.hours > coalesce((select (value->>'cash_hold_hours')::numeric from public.app_settings where key = 'cms'), 24)
$$;

create or replace function public.run_extra_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare h record; n int := 0; lim numeric := coalesce((select (value->>'cash_hold_hours')::numeric from public.app_settings where key = 'cms'), 24); t text; b text;
begin
  for h in select * from public.cm_cash_holding() where hours > lim loop
    insert into public.alert_sent (key) values ('cashhold:' || h.staff_id) on conflict do nothing;   -- once a day per person
    if found then
      t := 'Cash not handed in: ' || h.staff || ' · Rs ' || to_char(h.balance, 'FM999,999,990');
      b := 'In hand for ' || floor(h.hours)::int || ' hours (since ' || to_char(h.since at time zone 'Asia/Karachi', 'DD Mon HH24:MI') || ').';
      perform public.notify_module_all('cms', 'manager', 'cash_hold', t, b, '/cm-cash', null);
      insert into public.notifications (user_id, type, title, body, link)
      select ua.user_id, 'cash_hold', t, b, '/cm-cash' from public.user_access ua join public.profiles p on p.id = ua.user_id
      where ua.module = 'accounts' and ua.level in ('manager','admin') and p.active
        and not exists (select 1 from public.user_access x where x.user_id = ua.user_id and x.module = 'cms' and x.level in ('manager','admin')) and not p.is_master;
      if h.profile_id is not null then
        insert into public.notifications (user_id, type, title, body, link)
        values (h.profile_id, 'cash_hold', 'Please hand in Rs ' || to_char(h.balance, 'FM999,999,990'), b || ' Give it to the office today.', '/cm-cash');
      end if;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ==================== 22_day_book_accounts.sql ====================
-- 22: Day Book (renamed Client Cash Book) + account heads
--  * settings 'cms'.accounts = [{label, type bank|jazzcash|easypaisa|other, name, title, last4, active}]
--    label is what payments store in cm_payments.channel (e.g. "Meezan Bank ••••1234"); only the last 4 digits are kept
--  * cm_add_account / cm_set_account (Client Management manager, or accounts manager via cm_lvl)
--  * cm_save_settings keeps accounts and channels (managed from the Day Book), so an old Setup screen cannot wipe them
--  * alert text says Day Book
-- Re-run safe.

create or replace function public.cm_add_account(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  st jsonb := coalesce((select value from public.app_settings where key = 'cms'), '{}'::jsonb);
  typ text := case when p->>'type' in ('bank','jazzcash','easypaisa','other') then p->>'type' else 'other' end;
  nm text := trim(coalesce(p->>'name',''));
  l4 text := trim(coalesce(p->>'last4',''));
  lbl text;
  accs jsonb := case when jsonb_typeof(st->'accounts') = 'array' then st->'accounts' else '[]'::jsonb end;
  chans jsonb := case when jsonb_typeof(st->'channels') = 'array' then st->'channels' else '[]'::jsonb end;
begin
  perform public.cm_need(3, 'add account heads');
  if nm = '' then raise exception '%', case when typ = 'bank' then 'Enter the bank name.' else 'Enter the account name.' end; end if;
  if typ = 'bank' and l4 !~ '^[0-9]{4}$' then raise exception 'Enter the last 4 digits of the bank account number.'; end if;
  if l4 <> '' and l4 !~ '^[0-9]{4}$' then raise exception 'Last 4 digits must be exactly 4 numbers.'; end if;
  lbl := nm || case when l4 <> '' then ' ••••' || l4 else '' end;
  if exists (select 1 from jsonb_array_elements_text(chans) x where lower(x) = lower(lbl))
     or exists (select 1 from jsonb_array_elements(accs) a where lower(a->>'label') = lower(lbl)) then
    raise exception '"%" is already in the list.', lbl;
  end if;
  accs := accs || jsonb_build_array(jsonb_build_object('label', lbl, 'type', typ, 'name', nm, 'title', nullif(trim(coalesce(p->>'title','')),''),
                                                       'last4', nullif(l4,''), 'active', true, 'added_at', now()));
  chans := chans || to_jsonb(lbl);
  insert into public.app_settings (key, value, updated_at) values ('cms', st || jsonb_build_object('accounts', accs, 'channels', chans), now())
  on conflict (key) do update set value = excluded.value, updated_by = auth.uid(), updated_at = now();
  return lbl;
end $$;
grant execute on function public.cm_add_account(jsonb) to authenticated;

-- hide an account from payment forms (history keeps it) or show it again
create or replace function public.cm_set_account(lbl text, active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  st jsonb := coalesce((select value from public.app_settings where key = 'cms'), '{}'::jsonb);
  accs jsonb := case when jsonb_typeof(st->'accounts') = 'array' then st->'accounts' else '[]'::jsonb end;
  chans jsonb := case when jsonb_typeof(st->'channels') = 'array' then st->'channels' else '[]'::jsonb end;
begin
  perform public.cm_need(3, 'change account heads');
  if not exists (select 1 from jsonb_array_elements(accs) a where a->>'label' = lbl) then
    if not exists (select 1 from jsonb_array_elements_text(chans) x where x = lbl) then raise exception 'Account not found.'; end if;
    accs := accs || jsonb_build_array(jsonb_build_object('label', lbl, 'type', 'other', 'name', lbl, 'active', true));
  end if;
  select coalesce(jsonb_agg(case when a->>'label' = lbl then a || jsonb_build_object('active', active) else a end), '[]'::jsonb) into accs from jsonb_array_elements(accs) a;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into chans from jsonb_array_elements_text(chans) x where x <> lbl;
  if active then chans := chans || to_jsonb(lbl); end if;
  update public.app_settings set value = st || jsonb_build_object('accounts', accs, 'channels', chans), updated_by = auth.uid(), updated_at = now() where key = 'cms';
end $$;
grant execute on function public.cm_set_account(text, boolean) to authenticated;

-- settings save keeps the account heads
create or replace function public.cm_save_settings(v jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare old jsonb := coalesce((select value from public.app_settings where key = 'cms'), '{}'::jsonb);
begin
  perform public.cm_need(4, 'change Client Management settings');
  if coalesce((v->>'approval_limit')::numeric, 0) < 0 or coalesce((v->>'due_days')::int, 0) < 0 then raise exception 'Limits cannot be negative.'; end if;
  if old ? 'accounts' then v := v || jsonb_build_object('accounts', old->'accounts'); end if;
  if old ? 'channels' then v := v || jsonb_build_object('channels', old->'channels'); end if;
  insert into public.app_settings (key, value, updated_at) values ('cms', v, now())
  on conflict (key) do update set value = excluded.value, updated_by = auth.uid(), updated_at = now();
end $$;
grant execute on function public.cm_save_settings(jsonb) to authenticated;

create or replace function public.extra_alerts(horizon int) returns table (kind text, title text, detail text, due date, days int, link text, ref uuid)
language sql stable security definer set search_path = public as $$
  select 'cash_hold', 'Cash with ' || h.staff || ' for ' || floor(h.hours)::int || ' hours: Rs ' || to_char(h.balance, 'FM999,999,990'), 'Day Book · hand it in',
         h.since::date, (h.since::date - current_date), '/cm-cash', null::uuid
  from public.cm_cash_holding() h
  where h.hours > coalesce((select (value->>'cash_hold_hours')::numeric from public.app_settings where key = 'cms'), 24)
$$;
-- ZIMBIS Knitwears: knitted fabric, dyeing and export-customer processing job work.
-- Apply after migration 22. Safe to re-run.
create sequence if not exists public.textile_job_no_seq;

create table if not exists public.textile_job_cards (
  id uuid primary key default gen_random_uuid(),
  job_no text not null unique default ('ZK-JOB-' || lpad(nextval('public.textile_job_no_seq')::text, 5, '0')),
  customer text not null,
  customer_po text,
  service_type text not null default 'Knitting + dyeing' check (service_type in ('Knitting only','Dyeing only','Knitting + dyeing','Dyeing + finishing','Processing only')),
  fabric_type text not null,
  yarn_count text,
  gsm numeric(8,2),
  colour text,
  quantity_kg numeric(14,3) not null check (quantity_kg > 0),
  rate_per_kg numeric(14,2) not null default 0 check (rate_per_kg >= 0),
  received_date date not null default current_date,
  due_date date,
  stage text not null default 'Received' check (stage in ('Received','Knitting','Grey Inspection','Dyeing','Finishing','Final QC','Ready','Dispatched','Closed')),
  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.textile_dye_batches (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.textile_job_cards(id) on delete restrict,
  batch_no text not null unique,
  machine text,
  recipe text,
  shade text,
  input_kg numeric(14,3) not null check (input_kg > 0),
  start_date date not null default current_date,
  status text not null default 'planned' check (status in ('planned','running','completed','hold')),
  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.textile_qc_inspections (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.textile_job_cards(id) on delete restrict,
  batch_id uuid references public.textile_dye_batches(id) on delete restrict,
  inspection_date date not null default current_date,
  inspected_kg numeric(14,3) not null check (inspected_kg > 0),
  passed_kg numeric(14,3) not null default 0 check (passed_kg >= 0),
  rejected_kg numeric(14,3) not null default 0 check (rejected_kg >= 0),
  defect_notes text,
  result text not null default 'pass' check (result in ('pass','fail','conditional')),
  inspected_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint textile_qc_qty_check check (passed_kg + rejected_kg <= inspected_kg)
);

create index if not exists textile_job_customer_idx on public.textile_job_cards (lower(customer));
create index if not exists textile_job_stage_idx on public.textile_job_cards (stage, due_date);
create index if not exists textile_batch_job_idx on public.textile_dye_batches (job_id, start_date);
create index if not exists textile_qc_job_idx on public.textile_qc_inspections (job_id, inspection_date);

alter table public.textile_job_cards enable row level security;
alter table public.textile_dye_batches enable row level security;
alter table public.textile_qc_inspections enable row level security;

drop policy if exists textile_jobs_read on public.textile_job_cards;
create policy textile_jobs_read on public.textile_job_cards for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists textile_jobs_insert on public.textile_job_cards;
create policy textile_jobs_insert on public.textile_job_cards for insert to authenticated with check (public.access_level('store') >= 2);
drop policy if exists textile_jobs_update on public.textile_job_cards;
create policy textile_jobs_update on public.textile_job_cards for update to authenticated using (public.access_level('store') >= 2) with check (public.access_level('store') >= 2);

drop policy if exists textile_batches_read on public.textile_dye_batches;
create policy textile_batches_read on public.textile_dye_batches for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists textile_batches_insert on public.textile_dye_batches;
create policy textile_batches_insert on public.textile_dye_batches for insert to authenticated with check (public.access_level('store') >= 2);
drop policy if exists textile_batches_update on public.textile_dye_batches;
create policy textile_batches_update on public.textile_dye_batches for update to authenticated using (public.access_level('store') >= 2) with check (public.access_level('store') >= 2);

drop policy if exists textile_qc_read on public.textile_qc_inspections;
create policy textile_qc_read on public.textile_qc_inspections for select to authenticated using (public.access_level('store') >= 1);
drop policy if exists textile_qc_insert on public.textile_qc_inspections;
create policy textile_qc_insert on public.textile_qc_inspections for insert to authenticated with check (public.access_level('store') >= 2);
drop policy if exists textile_qc_update on public.textile_qc_inspections;
create policy textile_qc_update on public.textile_qc_inspections for update to authenticated using (public.access_level('store') >= 2) with check (public.access_level('store') >= 2);

-- Keep an audit trail using the platform's existing audit trigger where available.
drop trigger if exists audit_textile_job_cards on public.textile_job_cards;
create trigger audit_textile_job_cards after insert or update or delete on public.textile_job_cards for each row execute function public.log_change();
drop trigger if exists audit_textile_dye_batches on public.textile_dye_batches;
create trigger audit_textile_dye_batches after insert or update or delete on public.textile_dye_batches for each row execute function public.log_change();
drop trigger if exists audit_textile_qc_inspections on public.textile_qc_inspections;
create trigger audit_textile_qc_inspections after insert or update or delete on public.textile_qc_inspections for each row execute function public.log_change();
