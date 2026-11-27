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
