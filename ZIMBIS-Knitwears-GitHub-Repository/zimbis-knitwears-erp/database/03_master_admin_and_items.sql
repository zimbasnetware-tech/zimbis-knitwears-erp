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
