-- ASG ERP · CRM patch 02 — SIRF tab chalayein agar 01 pehle chala chuke hain
alter table public.companies add column if not exists is_client boolean not null default false;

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
