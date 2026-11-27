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
