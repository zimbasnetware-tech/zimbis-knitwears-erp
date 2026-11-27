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
