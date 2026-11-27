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
