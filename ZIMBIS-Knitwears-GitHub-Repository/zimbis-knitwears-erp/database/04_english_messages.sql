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
