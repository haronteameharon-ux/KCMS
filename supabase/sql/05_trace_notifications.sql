-- =====================================================================
-- 05: Trace it (Health & Campus Club) and notifications for everyone.
-- Run after 04_charity_heritage_quiz.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Notifications
-- ---------------------------------------------------------------------
-- Rows are only written by the triggers below (never by the website),
-- and each person only sees their own.
create table public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (char_length(kind) between 2 and 30),
  title       text not null check (char_length(title) between 1 and 150),
  body        text not null default '' check (char_length(body) <= 300),
  link        text not null default '' check (char_length(link) <= 300 and link !~* '^[a-z][a-z0-9+.-]*:'),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy "notifications: see own" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "notifications: mark own read" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifications: clear own" on public.notifications for delete to authenticated using (user_id = auth.uid());
revoke insert, update on public.notifications from authenticated, anon;
grant update (read_at) on public.notifications to authenticated;

-- Phone notifications: one row per device and account.
create table public.push_subscriptions (
  endpoint    text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  created_at  timestamptz not null default now(),
  primary key (endpoint, user_id)
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "push: see own" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy "push: remove own" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
revoke insert, update on public.push_subscriptions from authenticated, anon;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  select p_endpoint, auth.uid(), p_p256dh, p_auth
  where exists (select 1 from public.profiles where id = auth.uid() and not is_disabled)
  on conflict (endpoint, user_id) do update set p256dh = excluded.p256dh, auth = excluded.auth;
$$;

-- Internal: write the same notification for several people.
-- Never for the person doing the action. Old ones (60+ days) are cleared.
create or replace function public.notify_users(uids uuid[], p_kind text, p_title text, p_body text, p_link text)
returns void
language sql security definer set search_path = public
as $$
  delete from public.notifications
   where user_id = any (uids) and created_at < now() - interval '60 days';
  insert into public.notifications (user_id, kind, title, body, link)
  select distinct u, p_kind, left(p_title, 150), left(coalesce(p_body, ''), 300), coalesce(p_link, '')
    from unnest(uids) as u
    join public.profiles p on p.id = u and not p.is_disabled
   where u is distinct from auth.uid();
$$;
revoke execute on function public.notify_users(uuid[], text, text, text, text) from public, anon, authenticated;

-- Who to tell
create or replace function public.club_admin_ids(cid bigint, feature text default null)
returns uuid[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(id), '{}') from public.profiles
   where kind = 'club_admin' and club_id = cid and not is_disabled
     and (feature is null or manages = '{}' or feature = any (manages));
$$;
create or replace function public.club_member_ids(cid bigint)
returns uuid[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(user_id), '{}') from public.memberships where club_id = cid and status = 'approved';
$$;
revoke execute on function public.club_admin_ids(bigint, text) from public, anon, authenticated;
revoke execute on function public.club_member_ids(bigint) from public, anon, authenticated;

create or replace function public.club_link(cid bigint, tab text default '')
returns text
language sql stable security definer set search_path = public
as $$
  select 'club.html?c=' || slug || case when tab = '' then '' else '#' || tab end from public.clubs where id = cid;
$$;

-- ---- Triggers that send notifications -------------------------------
create or replace function public.notify_membership()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  club_name text := (select name from public.clubs where id = new.club_id);
  who text := (select coalesce(nullif(full_name, ''), username) from public.profiles where id = new.user_id);
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify_users(public.club_admin_ids(new.club_id), 'join_request', 'New join request',
      who || ' wants to join ' || club_name || '.', 'club-admin.html#requests');
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'approved' then
    perform public.notify_users(array[new.user_id], 'joined', 'You''re in ' || club_name || '!',
      'Your request to join was approved.', public.club_link(new.club_id));
  end if;
  return new;
end $$;
create trigger memberships_notify after insert or update of status on public.memberships
  for each row execute function public.notify_membership();

create or replace function public.notify_announcement()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.club_id is null then
    perform public.notify_users(
      (select coalesce(array_agg(id), '{}') from public.profiles where kind in ('student', 'club_admin') and not is_disabled),
      'announcement', new.title, left(new.body, 140), 'home.html');
  else
    perform public.notify_users(public.club_member_ids(new.club_id), 'announcement',
      (select name from public.clubs where id = new.club_id) || ': ' || new.title, left(new.body, 140),
      public.club_link(new.club_id, 'announcements'));
  end if;
  return new;
end $$;
create trigger announcements_notify after insert on public.announcements
  for each row execute function public.notify_announcement();

create or replace function public.notify_contest()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'contest', 'New contest: ' || new.title,
    'Voting is open now.', public.club_link(new.club_id, 'contests'));
  return new;
end $$;
create trigger contests_notify after insert on public.contests
  for each row execute function public.notify_contest();

create or replace function public.notify_quiz()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'quiz', 'New Guess the place',
    new.question, public.club_link(new.club_id, 'quiz'));
  return new;
end $$;
create trigger quizzes_notify after insert on public.quizzes
  for each row execute function public.notify_quiz();

create or replace function public.notify_pledge()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare n record;
begin
  if old.status = 'pledged' and new.status = 'received' then
    select title, unit, club_id into n from public.charity_needs where id = new.need_id;
    perform public.notify_users(array[new.user_id], 'pledge', 'Thank you! Your gift was received',
      coalesce(new.received_amount, new.amount) || ' ' || n.unit || ' for ' || n.title || '.',
      public.club_link(n.club_id, 'donations'));
  end if;
  return new;
end $$;
create trigger pledges_notify after update of status on public.pledges
  for each row execute function public.notify_pledge();

-- ---------------------------------------------------------------------
-- 2. Trace it: students tag a spot on the campus map
-- ---------------------------------------------------------------------
create table public.traces (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  author_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  tag          text not null check (tag in ('trash', 'soap', 'water', 'toilet', 'leak', 'light', 'furniture', 'insects', 'unsafe', 'other')),
  description  text not null check (char_length(btrim(description)) between 3 and 300),
  near         text not null default '' check (char_length(near) <= 60),
  x            real not null check (x between -200 and 260),
  z            real not null check (z between -480 and 450),
  status       text not null default 'open' check (status in ('open', 'fixed')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  fixed_at     timestamptz,
  fixed_by     uuid references public.profiles (id) on delete set null
);
create index traces_club_idx on public.traces (club_id, created_at desc);
create index traces_author_idx on public.traces (author_id, created_at desc);

create table public.trace_metoo (
  trace_id    bigint not null references public.traces (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (trace_id, user_id)
);

create or replace function public.trace_label(p_tag text)
returns text
language sql immutable
as $$
  select case p_tag
    when 'trash' then '🗑️ Trash here' when 'soap' then '🧼 No soap' when 'water' then '🚰 No water / broken tap'
    when 'toilet' then '🚽 Dirty toilet' when 'leak' then '💧 Leak or standing water' when 'light' then '💡 Broken light'
    when 'furniture' then '🪑 Broken desk or chair' when 'insects' then '🦟 Insects' when 'unsafe' then '⚠️ Unsafe spot'
    else '✏️ Other' end;
$$;

-- Set the safe values on insert; at most 5 tags a day per person.
create or replace function public.prepare_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.created_at := now();
    new.expires_at := now() + interval '7 days';
    new.status := 'open'; new.fixed_at := null; new.fixed_by := null;
    new.description := btrim(new.description);
    if (select count(*) from public.traces where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: you can add 5 tags a day.';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'fixed' then new.fixed_at := now(); new.fixed_by := auth.uid();
    else new.fixed_at := null; new.fixed_by := null; end if;
  end if;
  return new;
end $$;
create trigger traces_prepare before insert or update on public.traces
  for each row execute function public.prepare_trace();

create or replace function public.notify_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(public.club_admin_ids(new.club_id, 'trace'), 'trace',
      'New tag: ' || public.trace_label(new.tag), new.description, 'club-admin.html#trace-admin');
  elsif old.status = 'open' and new.status = 'fixed' then
    perform public.notify_users(array[new.author_id], 'trace_fixed', 'Fixed: ' || public.trace_label(new.tag),
      new.description, public.club_link(new.club_id, 'trace'));
  end if;
  return new;
end $$;
create trigger traces_notify after insert or update of status on public.traces
  for each row execute function public.notify_trace();

alter table public.traces enable row level security;
alter table public.trace_metoo enable row level security;

-- Direct reads: only your own tags, or all of them for the Health admin.
-- Everyone else reads through list_traces(), which hides who posted.
create policy "traces: own or health admin" on public.traces for select to authenticated
  using (author_id = auth.uid() or public.can_run(club_id, 'trace'));
create policy "traces: students and club admins add" on public.traces for insert to authenticated
  with check (author_id = auth.uid() and public.my_kind() in ('student', 'club_admin') and public.club_has(club_id, 'trace'));
create policy "traces: health admin marks fixed" on public.traces for update to authenticated
  using (public.can_run(club_id, 'trace')) with check (public.can_run(club_id, 'trace'));
create policy "traces: author or health admin deletes" on public.traces for delete to authenticated
  using (author_id = auth.uid() or public.can_run(club_id, 'trace'));
revoke update on public.traces from authenticated, anon;
grant update (status) on public.traces to authenticated;

create policy "metoo: see own" on public.trace_metoo for select to authenticated using (user_id = auth.uid());
-- (Students can't read other people's tags directly, so this check runs as the owner.)
create or replace function public.can_metoo(tid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.traces t
                  where t.id = tid and t.status = 'open' and t.expires_at > now() and t.author_id <> auth.uid());
$$;
create policy "metoo: add on open tags of others" on public.trace_metoo for insert to authenticated
  with check (user_id = auth.uid() and public.my_kind() in ('student', 'club_admin') and public.can_metoo(trace_id));
create policy "metoo: take back own" on public.trace_metoo for delete to authenticated using (user_id = auth.uid());
revoke update on public.trace_metoo from authenticated, anon;

-- The map's list of tags. Clears expired tags first. Reporter names only
-- for the club's Health admin. Fixed tags stay visible only to the admin
-- and the person who posted them.
create or replace function public.list_traces(cid bigint)
returns table (
  id bigint, tag text, description text, near text, x real, z real, status text,
  created_at timestamptz, expires_at timestamptz, me_too int, i_me_too boolean, mine boolean,
  reporter text, reporter_grade text
)
language plpgsql security definer set search_path = public
as $$
declare is_admin boolean := public.can_run(cid, 'trace');
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and not p.is_disabled) then return; end if;
  delete from public.traces t where t.club_id = cid and t.expires_at < now();
  return query
    select t.id, t.tag, t.description, t.near, t.x, t.z, t.status, t.created_at, t.expires_at,
           (select count(*) from public.trace_metoo m where m.trace_id = t.id)::int,
           exists (select 1 from public.trace_metoo m where m.trace_id = t.id and m.user_id = auth.uid()),
           t.author_id = auth.uid(),
           case when is_admin then coalesce(nullif(p.full_name, ''), p.username) end,
           case when is_admin then p.grade end
      from public.traces t
      left join public.profiles p on p.id = t.author_id
     where t.club_id = cid and (t.status = 'open' or is_admin or t.author_id = auth.uid())
     order by t.created_at desc;
end $$;

-- Health & Campus Club gets Trace it.
update public.clubs set features = array_append(features, 'trace')
 where slug = 'health-campus' and not ('trace' = any (features));
