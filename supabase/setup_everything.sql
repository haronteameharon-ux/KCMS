-- KCMS: the whole database in one file, for a NEW Supabase project only.
-- Made by scripts/build_sql.sh from supabase/sql/. Don't edit it here.

-- >>> sql/01_base.sql
-- =====================================================================
-- KCMS - Kallamino Club Management System
-- Database schema for Supabase (PostgreSQL)
--
-- Run once on a new Supabase project:
--   Dashboard -> SQL Editor -> New query -> paste this file -> Run
--
-- Who can do what
--   student       logs in, sees clubs, asks to join, reads announcements
--                 of school + clubs they belong to.
--   club_admin    one login per club. Approves join requests, manages
--                 members, posts club announcements, edits the club's
--                 welcome text. Sees only its own club.
--   school_admin  creates clubs and accounts, posts school news.
--                 Can SEE club descriptions and announcements but cannot
--                 change club admins' work, and cannot see who joined
--                 which club (only counts).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. NOTHING IS FOR PEOPLE WHO AREN'T LOGGED IN
-- The website's public key ("anon") can only log people in. Database
-- functions made from here on can't be called with it; logged-in users
-- and the server still can. (Tables are closed to it by the rules below.)
-- ---------------------------------------------------------------------
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from public, anon;

-- New Supabase projects (and since 30 October 2026 all of them) keep new
-- tables closed until they are opened. These lines open the tables made
-- below to logged-in people and to the server; the rules (RLS) of each table
-- then decide who may see or change which row.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;


-- ---------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------

create table public.clubs (
  id            bigint generated always as identity primary key,
  slug          text not null unique check (slug ~ '^[a-z0-9-]{2,50}$'),
  name          text not null check (char_length(name) between 2 and 80),
  tagline       text not null default '' check (char_length(tagline) <= 140),
  description   text not null default '' check (char_length(description) <= 3000),
  meeting_time  text not null default '' check (char_length(meeting_time) <= 120),
  color         text not null default '#b3142a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);

-- One row per login. Created automatically when an account is made.
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text not null unique,
  full_name    text not null default '',
  grade        text not null default '',
  kind         text not null default 'student'
               check (kind in ('student', 'club_admin', 'school_admin')),
  club_id      bigint references public.clubs (id) on delete cascade,
  is_disabled  boolean not null default false,
  created_at   timestamptz not null default now(),
  -- a club admin always belongs to exactly one club, nobody else does
  check ((kind = 'club_admin') = (club_id is not null))
);

create index profiles_club_idx on public.profiles (club_id);

-- Join requests and members.
create table public.memberships (
  club_id       bigint not null references public.clubs (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'pending'
                check (status in ('pending', 'approved')),
  requested_at  timestamptz not null default now(),
  decided_at    timestamptz,
  primary key (club_id, user_id)
);

create index memberships_user_idx on public.memberships (user_id);

-- club_id = null is a school-wide announcement from the school admin.
create table public.announcements (
  id          bigint generated always as identity primary key,
  club_id     bigint references public.clubs (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null,
  title       text not null check (char_length(title) between 1 and 150),
  body        text not null check (char_length(body) between 1 and 5000),
  created_at  timestamptz not null default now()
);

create index announcements_club_idx on public.announcements (club_id, created_at desc);


-- ---------------------------------------------------------------------
-- 2. HELPER FUNCTIONS (used by the security rules)
-- ---------------------------------------------------------------------

-- The logged-in account's kind, or null if logged out or disabled.
create or replace function public.my_kind()
returns text
language sql stable security definer set search_path = public
as $$
  select kind from public.profiles
  where id = auth.uid() and not is_disabled;
$$;

-- The club a club admin manages, or null for everyone else.
create or replace function public.my_club()
returns bigint
language sql stable security definer set search_path = public
as $$
  select club_id from public.profiles
  where id = auth.uid() and kind = 'club_admin' and not is_disabled;
$$;

create or replace function public.is_school_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.my_kind() = 'school_admin', false);
$$;

create or replace function public.is_member(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.memberships
    where club_id = cid and user_id = auth.uid() and status = 'approved'
  ) and public.my_kind() = 'student';
$$;

-- Member and request counts per club. Only numbers, no names, so it is
-- safe for every logged-in account.
create or replace function public.club_counts()
returns table (club_id bigint, members bigint, pending bigint)
language sql stable security definer set search_path = public
as $$
  select c.id,
         count(m.*) filter (where m.status = 'approved'),
         count(m.*) filter (where m.status = 'pending')
  from public.clubs c
  left join public.memberships m on m.club_id = c.id
  where auth.uid() is not null
  group by c.id;
$$;


-- ---------------------------------------------------------------------
-- 3. AUTOMATIC ACTIONS (triggers)
-- ---------------------------------------------------------------------

-- Make a profile for every new account. The kind and club come from
-- app metadata, which only the server function / import script can set.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username, full_name, grade, kind, club_id)
  values (
    new.id,
    lower(coalesce(new.raw_user_meta_data ->> 'username',
                   split_part(new.email, '@', 1))),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'grade', ''),
    coalesce(new.raw_app_meta_data ->> 'kind', 'student'),
    nullif(new.raw_app_meta_data ->> 'club_id', '')::bigint
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep the school admin and club admins out of each other's fields.
--   school admin: name, web address, colour, active, order
--   club admin:   tagline, description, meeting time
create or replace function public.guard_club_update()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;  -- server / SQL editor: no limits
  end if;

  if public.is_school_admin() then
    if new.tagline is distinct from old.tagline
       or new.description is distinct from old.description
       or new.meeting_time is distinct from old.meeting_time then
      raise exception 'Only the club admin can change the club''s welcome text';
    end if;
  elsif public.my_club() = old.id then
    if new.name is distinct from old.name
       or new.slug is distinct from old.slug
       or new.color is distinct from old.color
       or new.is_active is distinct from old.is_active
       or new.sort_order is distinct from old.sort_order then
      raise exception 'Only the school admin can change the club''s name, address or colour';
    end if;
  end if;
  return new;
end;
$$;

create trigger clubs_guard_update
  before update on public.clubs
  for each row execute function public.guard_club_update();

-- Record when a request was approved.
create or replace function public.stamp_membership_decision()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.decided_at := now();
  end if;
  return new;
end;
$$;

create trigger memberships_stamp_decision
  before update on public.memberships
  for each row execute function public.stamp_membership_decision();


-- ---------------------------------------------------------------------
-- 4. SECURITY RULES (Row Level Security)
-- Logged-out visitors can read nothing.
-- ---------------------------------------------------------------------

alter table public.clubs         enable row level security;
alter table public.profiles      enable row level security;
alter table public.memberships   enable row level security;
alter table public.announcements enable row level security;

-- CLUBS ----------------------------------------------------------------
create policy "clubs: read"
  on public.clubs for select to authenticated
  using (is_active or public.is_school_admin() or id = public.my_club());

create policy "clubs: school admin adds"
  on public.clubs for insert to authenticated
  with check (public.is_school_admin());

create policy "clubs: school admin or own club admin edits"
  on public.clubs for update to authenticated
  using (public.is_school_admin() or id = public.my_club())
  with check (public.is_school_admin() or id = public.my_club());

create policy "clubs: school admin deletes"
  on public.clubs for delete to authenticated
  using (public.is_school_admin());

-- PROFILES -------------------------------------------------------------
-- You see yourself. The school admin sees basic details of everyone.
-- A club admin sees people who joined or asked to join their club.
create policy "profiles: read"
  on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or public.is_school_admin()
    or exists (
      select 1 from public.memberships m
      where m.user_id = profiles.id and m.club_id = public.my_club()
    )
  );

-- Only the school admin edits profiles, and only the name and grade.
-- Kind, club, username and disabled are changed by the server function.
create policy "profiles: school admin edits"
  on public.profiles for update to authenticated
  using (public.is_school_admin())
  with check (public.is_school_admin());

revoke update on public.profiles from authenticated, anon;
grant update (full_name, grade) on public.profiles to authenticated;

-- MEMBERSHIPS ----------------------------------------------------------
-- The school admin is deliberately left out: it sees counts only.
create policy "memberships: read own or own club"
  on public.memberships for select to authenticated
  using (user_id = auth.uid() or club_id = public.my_club());

create policy "memberships: students ask to join"
  on public.memberships for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and public.my_kind() = 'student'
    and exists (select 1 from public.clubs c where c.id = club_id and c.is_active)
  );

create policy "memberships: club admin approves"
  on public.memberships for update to authenticated
  using (club_id = public.my_club())
  with check (club_id = public.my_club());

create policy "memberships: leave, cancel or remove"
  on public.memberships for delete to authenticated
  using (user_id = auth.uid() or club_id = public.my_club());

revoke update on public.memberships from authenticated, anon;
grant update (status) on public.memberships to authenticated;

-- ANNOUNCEMENTS --------------------------------------------------------
-- School news: everyone. Club news: that club's members, its club admin,
-- and the school admin (read only).
create policy "announcements: read"
  on public.announcements for select to authenticated
  using (
    club_id is null
    or public.is_member(club_id)
    or club_id = public.my_club()
    or public.is_school_admin()
  );

create policy "announcements: post"
  on public.announcements for insert to authenticated
  with check (
    author_id = auth.uid()
    and (
      (club_id is null and public.is_school_admin())
      or (club_id is not null and club_id = public.my_club())
    )
  );

-- Each admin deletes only its own kind of announcement.
create policy "announcements: delete"
  on public.announcements for delete to authenticated
  using (
    (club_id is null and public.is_school_admin())
    or (club_id is not null and club_id = public.my_club())
  );

-- >>> sql/02_showcase_contests.sql
-- =====================================================================
-- KCMS feature pack 2: Showcase, Contests and the Awards Collection
-- Run after 01_base.sql (Supabase -> SQL Editor -> paste -> Run).
--
-- Features are switched on per club by the school admin, so any club
-- can use them later without new code:
--   'showcase'  posts made by the club admin: photos, styled text, video links
--   'contests'  votes like "Artwork of the Month"; winners go to the
--               club's permanent Collection
--
-- Space saving
--   * photos are shrunk in the browser before upload
--   * text pieces (poems, literature) are stored as text + a style,
--     no image file at all
--   * videos are Telegram links only
--   * contests and their votes are deleted 1 day after voting ends;
--     only the small award record is kept
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Feature switches and storage limit on clubs (school admin only)
-- ---------------------------------------------------------------------

alter table public.clubs
  add column features text[] not null default '{}',
  add column storage_limit_mb int not null default 200
    check (storage_limit_mb between 0 and 100000);

-- The school admin also controls features and storage limits.
create or replace function public.guard_club_update()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;  -- server / SQL editor: no limits
  end if;

  if public.is_school_admin() then
    if new.tagline is distinct from old.tagline
       or new.description is distinct from old.description
       or new.meeting_time is distinct from old.meeting_time then
      raise exception 'Only the club admin can change the club''s welcome text';
    end if;
  elsif public.my_club() = old.id then
    if new.name is distinct from old.name
       or new.slug is distinct from old.slug
       or new.color is distinct from old.color
       or new.is_active is distinct from old.is_active
       or new.sort_order is distinct from old.sort_order
       or new.features is distinct from old.features
       or new.storage_limit_mb is distinct from old.storage_limit_mb then
      raise exception 'Only the school admin can change the club''s name, address, colour, features or storage';
    end if;
  end if;
  return new;
end;
$$;

-- Is this feature switched on for a club the caller is allowed to see?
create or replace function public.club_has(cid bigint, feature text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.clubs
    where id = cid and feature = any (features)
      and (is_active or public.is_school_admin() or id = public.my_club())
  ) and auth.uid() is not null;
$$;


-- ---------------------------------------------------------------------
-- 2. Showcase
-- ---------------------------------------------------------------------

create table public.showcase_posts (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null,
  kind        text not null check (kind in ('photo', 'text', 'video')),
  title       text not null check (char_length(title) between 1 and 120),
  artist      text not null default '' check (char_length(artist) <= 80),
  category    text not null default '' check (char_length(category) <= 40),
  caption     text not null default '' check (char_length(caption) <= 1000),
  body        text check (char_length(body) between 1 and 5000),        -- text pieces
  style       jsonb not null default '{}'::jsonb,                        -- text look
  video_url   text check (video_url ~ '^https://(t\.me|telegram\.me)/[A-Za-z0-9_+/-]+'),
  created_at  timestamptz not null default now(),
  check ((kind = 'text') = (body is not null)),
  check ((kind = 'video') = (video_url is not null)),
  check (pg_column_size(style) < 600)
);
create index showcase_posts_club_idx on public.showcase_posts (club_id, created_at desc);

-- Photo files of a post. Two sizes: a high-quality "full" one (shown in
-- the viewer and downloaded) and a small "thumb" one for the grid.
create table public.showcase_media (
  id          bigint generated always as identity primary key,
  post_id     bigint not null references public.showcase_posts (id) on delete cascade,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  position    int not null default 0,
  full_path   text not null,
  thumb_path  text not null,
  width       int,
  height      int,
  bytes       bigint not null default 0 check (bytes >= 0),
  created_at  timestamptz not null default now()
);
create index showcase_media_post_idx on public.showcase_media (post_id, position);
create index showcase_media_club_idx on public.showcase_media (club_id);

create table public.showcase_likes (
  post_id     bigint not null references public.showcase_posts (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Stop uploads once a club reaches its storage limit.
create or replace function public.check_club_storage()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  used bigint;
  lim  bigint;
begin
  select coalesce(sum(bytes), 0) into used from public.showcase_media where club_id = new.club_id;
  select storage_limit_mb::bigint * 1024 * 1024 into lim from public.clubs where id = new.club_id;
  if used + new.bytes > lim then
    raise exception 'Storage full: this club can use % MB. Delete old photos or ask the school admin for more space.',
      lim / 1024 / 1024;
  end if;
  return new;
end;
$$;

create trigger showcase_media_storage_limit
  before insert on public.showcase_media
  for each row execute function public.check_club_storage();

-- Like counts (numbers only).
create or replace function public.post_like_counts(cid bigint)
returns table (post_id bigint, likes bigint)
language sql stable security definer set search_path = public
as $$
  select l.post_id, count(*)
  from public.showcase_likes l
  join public.showcase_posts p on p.id = l.post_id
  where p.club_id = cid
    and (public.club_has(cid, 'showcase') or cid = public.my_club() or public.is_school_admin())
  group by l.post_id;
$$;

-- Storage used per club (numbers only): school admin sees all clubs,
-- a club admin sees their own.
create or replace function public.club_storage_usage()
returns table (club_id bigint, bytes bigint, limit_mb int)
language sql stable security definer set search_path = public
as $$
  select c.id, coalesce(sum(m.bytes), 0)::bigint, c.storage_limit_mb
  from public.clubs c
  left join public.showcase_media m on m.club_id = c.id
  where public.is_school_admin() or c.id = public.my_club()
  group by c.id;
$$;


-- ---------------------------------------------------------------------
-- 3. Contests and the permanent Collection
-- ---------------------------------------------------------------------

create table public.contests (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  title        text not null check (char_length(title) between 2 and 80),
  description  text not null default '' check (char_length(description) <= 500),
  ends_at      timestamptz not null,
  finalized    boolean not null default false,
  created_at   timestamptz not null default now(),
  check (ends_at > created_at)
);
create index contests_club_idx on public.contests (club_id, ends_at desc);

create table public.contest_entries (
  contest_id  bigint not null references public.contests (id) on delete cascade,
  post_id     bigint not null references public.showcase_posts (id) on delete cascade,
  primary key (contest_id, post_id)
);

create table public.contest_votes (
  contest_id  bigint not null references public.contests (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  post_id     bigint not null,
  created_at  timestamptz not null default now(),
  primary key (contest_id, user_id),               -- one vote per student per contest
  foreign key (contest_id, post_id)
    references public.contest_entries (contest_id, post_id) on delete cascade
);

-- Awards never disappear. They keep a copy of what won, so they stay
-- even after the contest is cleaned up or the post is deleted.
create table public.awards (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  post_id      bigint references public.showcase_posts (id) on delete set null,
  title        text not null,                       -- e.g. "Artwork of the Month"
  kind         text not null,
  post_title   text not null,
  artist       text not null default '',
  thumb_path   text,
  body         text,
  style        jsonb not null default '{}'::jsonb,
  video_url    text,
  votes        int not null default 0,
  awarded_at   timestamptz not null default now()
);
create index awards_club_idx on public.awards (club_id, awarded_at desc);
create index awards_post_idx on public.awards (post_id);

-- Close finished contests, hand out awards (ties all win), and delete
-- contests that ended more than 1 day ago. Safe to call any time; the
-- website calls it when a club page opens.
create or replace function public.finalize_contests()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  c   record;
  top bigint;
begin
  for c in
    select * from public.contests
    where not finalized and ends_at <= now()
    for update skip locked
  loop
    select max(n) into top
    from (select count(*) n from public.contest_votes where contest_id = c.id group by post_id) t;

    if coalesce(top, 0) > 0 then
      insert into public.awards
        (club_id, post_id, title, kind, post_title, artist, thumb_path, body, style, video_url, votes, awarded_at)
      select c.club_id, p.id, c.title, p.kind, p.title, p.artist,
             (select m.thumb_path from public.showcase_media m
              where m.post_id = p.id order by m.position limit 1),
             p.body, p.style, p.video_url, v.n, c.ends_at
      from (select post_id, count(*) n from public.contest_votes
            where contest_id = c.id group by post_id) v
      join public.showcase_posts p on p.id = v.post_id
      where v.n = top;
    end if;

    update public.contests set finalized = true where id = c.id;
  end loop;

  delete from public.contests where ends_at < now() - interval '1 day';
end;
$$;

-- Vote counts. Students see them only after voting ends; the club's
-- admin sees them live.
create or replace function public.contest_results(cid bigint)
returns table (post_id bigint, votes bigint)
language sql stable security definer set search_path = public
as $$
  select e.post_id, count(v.user_id)
  from public.contest_entries e
  join public.contests c on c.id = e.contest_id
  left join public.contest_votes v on v.contest_id = e.contest_id and v.post_id = e.post_id
  where e.contest_id = cid
    and (c.ends_at <= now() or c.club_id = public.my_club())
    and public.club_has(c.club_id, 'contests')
  group by e.post_id;
$$;

create or replace function public.contest_voter_count(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select count(*) from public.contest_votes v
  join public.contests c on c.id = v.contest_id
  where v.contest_id = cid and public.club_has(c.club_id, 'contests');
$$;


-- ---------------------------------------------------------------------
-- 4. Security rules
-- ---------------------------------------------------------------------

alter table public.showcase_posts  enable row level security;
alter table public.showcase_media  enable row level security;
alter table public.showcase_likes  enable row level security;
alter table public.contests        enable row level security;
alter table public.contest_entries enable row level security;
alter table public.contest_votes   enable row level security;
alter table public.awards          enable row level security;

-- Showcase: everyone logged in can look (members or not). Only the
-- club's own admin posts, edits and deletes.
create policy "posts: read" on public.showcase_posts for select to authenticated
  using (public.club_has(club_id, 'showcase') or club_id = public.my_club() or public.is_school_admin());
create policy "posts: club admin adds" on public.showcase_posts for insert to authenticated
  with check (club_id = public.my_club() and author_id = auth.uid() and public.club_has(club_id, 'showcase'));
create policy "posts: club admin edits" on public.showcase_posts for update to authenticated
  using (club_id = public.my_club()) with check (club_id = public.my_club());
create policy "posts: club admin deletes" on public.showcase_posts for delete to authenticated
  using (club_id = public.my_club());

create policy "media: read" on public.showcase_media for select to authenticated
  using (public.club_has(club_id, 'showcase') or club_id = public.my_club() or public.is_school_admin());
create policy "media: club admin adds" on public.showcase_media for insert to authenticated
  with check (club_id = public.my_club()
    and exists (select 1 from public.showcase_posts p where p.id = post_id and p.club_id = public.my_club()));
create policy "media: club admin deletes" on public.showcase_media for delete to authenticated
  using (club_id = public.my_club());

-- Likes: students like/unlike. You only see your own likes; counts
-- come from post_like_counts().
create policy "likes: read own" on public.showcase_likes for select to authenticated
  using (user_id = auth.uid());
create policy "likes: students like" on public.showcase_likes for insert to authenticated
  with check (user_id = auth.uid() and public.my_kind() = 'student'
    and exists (select 1 from public.showcase_posts p
                where p.id = post_id and public.club_has(p.club_id, 'showcase')));
create policy "likes: unlike" on public.showcase_likes for delete to authenticated
  using (user_id = auth.uid());

-- Contests: everyone logged in can see them; the club admin runs them.
create policy "contests: read" on public.contests for select to authenticated
  using (public.club_has(club_id, 'contests') or club_id = public.my_club());
create policy "contests: club admin adds" on public.contests for insert to authenticated
  with check (club_id = public.my_club() and public.club_has(club_id, 'contests'));
create policy "contests: club admin edits" on public.contests for update to authenticated
  using (club_id = public.my_club()) with check (club_id = public.my_club());
create policy "contests: club admin deletes" on public.contests for delete to authenticated
  using (club_id = public.my_club());
revoke update on public.contests from authenticated, anon;
grant update (title, description, ends_at) on public.contests to authenticated;

create policy "entries: read" on public.contest_entries for select to authenticated
  using (exists (select 1 from public.contests c where c.id = contest_id
                 and (public.club_has(c.club_id, 'contests') or c.club_id = public.my_club())));
create policy "entries: club admin adds" on public.contest_entries for insert to authenticated
  with check (
    exists (select 1 from public.contests c where c.id = contest_id and c.club_id = public.my_club())
    and exists (select 1 from public.showcase_posts p where p.id = post_id and p.club_id = public.my_club()));
create policy "entries: club admin removes" on public.contest_entries for delete to authenticated
  using (exists (select 1 from public.contests c where c.id = contest_id and c.club_id = public.my_club()));

-- Votes: one per student per contest, changeable until voting ends.
create policy "votes: read own" on public.contest_votes for select to authenticated
  using (user_id = auth.uid());
create policy "votes: students vote while open" on public.contest_votes for insert to authenticated
  with check (user_id = auth.uid() and public.my_kind() = 'student'
    and exists (select 1 from public.contests c where c.id = contest_id
                and c.ends_at > now() and public.club_has(c.club_id, 'contests')));
create policy "votes: change while open" on public.contest_votes for update to authenticated
  using (user_id = auth.uid()
    and exists (select 1 from public.contests c where c.id = contest_id and c.ends_at > now()))
  with check (user_id = auth.uid()
    and exists (select 1 from public.contests c where c.id = contest_id and c.ends_at > now()));
create policy "votes: take back while open" on public.contest_votes for delete to authenticated
  using (user_id = auth.uid()
    and exists (select 1 from public.contests c where c.id = contest_id and c.ends_at > now()));
revoke update on public.contest_votes from authenticated, anon;
grant update (post_id) on public.contest_votes to authenticated;

-- Awards: everyone can see the Collection. Nobody can edit or delete
-- awards from the website; only finalize_contests() creates them.
create policy "awards: read" on public.awards for select to authenticated
  using (true);
revoke insert, update, delete on public.awards from authenticated, anon;


-- ---------------------------------------------------------------------
-- 5. Photo storage (Supabase Storage bucket "media")
-- Files live at club/<club id>/<post>/<n>-full.webp and -thumb.webp.
-- File names are random, files never change, so browsers can cache
-- them for a year. Only a club's admin can add or delete its files.
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 4194304, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "media files: club admin uploads to own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'media'
    and (storage.foldername(name))[1] = 'club'
    and (storage.foldername(name))[2] = public.my_club()::text);

create policy "media files: club admin sees own folder"
  on storage.objects for select to authenticated
  using (bucket_id = 'media'
    and (storage.foldername(name))[1] = 'club'
    and (storage.foldername(name))[2] = public.my_club()::text);

create policy "media files: club admin deletes own files"
  on storage.objects for delete to authenticated
  using (bucket_id = 'media'
    and (storage.foldername(name))[1] = 'club'
    and (storage.foldername(name))[2] = public.my_club()::text);

-- >>> sql/03_news_admins_limits.sql
-- =====================================================================
-- KCMS feature pack 3: Kallamino News, split club admins, weekly
-- photo limit, contest entry types.
-- Run after 02_showcase_contests.sql.
--
--   * One club can have several admin logins, each managing chosen
--     features (e.g. one runs News, another runs Showcase + Contests).
--     An admin with no list manages every feature of the club.
--     All admins of a club share members, requests, announcements
--     and the welcome page.
--   * Each admin login can upload a limited number of images per week
--     (default 10, News cover photos included). Writing is unlimited.
--     The week starts on Monday in the school's time zone.
--   * 'news' feature: articles the whole school can read.
--   * Contests can be Images only, Writing only, or Mixed.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. School-wide settings (one row). Change values in the Table Editor.
-- ---------------------------------------------------------------------

create table public.app_settings (
  id                  boolean primary key default true check (id),
  timezone            text not null default 'Africa/Addis_Ababa',
  weekly_image_limit  int  not null default 10 check (weekly_image_limit between 0 and 1000)
);
insert into public.app_settings default values;

alter table public.app_settings enable row level security;
create policy "settings: read" on public.app_settings for select to authenticated using (true);
create policy "settings: school admin edits" on public.app_settings for update to authenticated
  using (public.is_school_admin()) with check (public.is_school_admin());

-- Monday 00:00 of the current week, in the school's time zone.
create or replace function public.week_start()
returns timestamptz
language sql stable security definer set search_path = public
as $$
  select date_trunc('week', now() at time zone s.timezone) at time zone s.timezone
  from public.app_settings s;
$$;


-- ---------------------------------------------------------------------
-- 2. Which features each club admin login manages
-- ---------------------------------------------------------------------

alter table public.profiles add column manages text[] not null default '{}';

-- New accounts: read "manages" from app metadata (set by the server
-- function or import script only).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username, full_name, grade, kind, club_id, manages)
  values (
    new.id,
    lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1))),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'grade', ''),
    coalesce(new.raw_app_meta_data ->> 'kind', 'student'),
    nullif(new.raw_app_meta_data ->> 'club_id', '')::bigint,
    coalesce(array(select jsonb_array_elements_text(
      case when jsonb_typeof(new.raw_app_meta_data -> 'manages') = 'array'
           then new.raw_app_meta_data -> 'manages' else '[]'::jsonb end)), '{}')
  );
  return new;
end;
$$;

-- Does the logged-in club admin manage this feature?
create or replace function public.my_manages(feature text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and kind = 'club_admin' and not is_disabled
      and (manages = '{}' or feature = any (manages))
  );
$$;

-- Can the logged-in admin run this feature for this club?
create or replace function public.can_run(cid bigint, feature text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select cid = public.my_club() and public.my_manages(feature) and public.club_has(cid, feature);
$$;

-- Showcase and Contests: only the admin(s) managing them.
drop policy "posts: club admin adds" on public.showcase_posts;
drop policy "posts: club admin edits" on public.showcase_posts;
drop policy "posts: club admin deletes" on public.showcase_posts;
create policy "posts: showcase admin adds" on public.showcase_posts for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, 'showcase'));
create policy "posts: showcase admin edits" on public.showcase_posts for update to authenticated
  using (public.can_run(club_id, 'showcase')) with check (public.can_run(club_id, 'showcase'));
create policy "posts: showcase admin deletes" on public.showcase_posts for delete to authenticated
  using (public.can_run(club_id, 'showcase'));

drop policy "media: club admin adds" on public.showcase_media;
drop policy "media: club admin deletes" on public.showcase_media;
create policy "media: showcase admin adds" on public.showcase_media for insert to authenticated
  with check (public.can_run(club_id, 'showcase')
    and exists (select 1 from public.showcase_posts p
                where p.id = showcase_media.post_id and p.club_id = showcase_media.club_id));
create policy "media: showcase admin deletes" on public.showcase_media for delete to authenticated
  using (public.can_run(club_id, 'showcase'));

drop policy "contests: club admin adds" on public.contests;
drop policy "contests: club admin edits" on public.contests;
drop policy "contests: club admin deletes" on public.contests;
create policy "contests: contest admin adds" on public.contests for insert to authenticated
  with check (public.can_run(club_id, 'contests'));
create policy "contests: contest admin edits" on public.contests for update to authenticated
  using (public.can_run(club_id, 'contests')) with check (public.can_run(club_id, 'contests'));
create policy "contests: contest admin deletes" on public.contests for delete to authenticated
  using (public.can_run(club_id, 'contests'));

drop policy "entries: club admin adds" on public.contest_entries;
drop policy "entries: club admin removes" on public.contest_entries;
create policy "entries: contest admin adds" on public.contest_entries for insert to authenticated
  with check (
    exists (select 1 from public.contests c where c.id = contest_id and public.can_run(c.club_id, 'contests'))
    and exists (select 1 from public.showcase_posts p where p.id = post_id and p.club_id = public.my_club()));
create policy "entries: contest admin removes" on public.contest_entries for delete to authenticated
  using (exists (select 1 from public.contests c where c.id = contest_id and public.can_run(c.club_id, 'contests')));


-- ---------------------------------------------------------------------
-- 3. Contest entry types
-- ---------------------------------------------------------------------

alter table public.contests
  add column entry_kind text not null default 'any' check (entry_kind in ('any', 'photo', 'text'));

create or replace function public.check_entry_kind()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  wanted text;
  got    text;
begin
  select entry_kind into wanted from public.contests where id = new.contest_id;
  select kind into got from public.showcase_posts where id = new.post_id;
  if wanted <> 'any' and wanted <> got then
    raise exception 'This contest only accepts % entries.', case wanted when 'photo' then 'image' else 'writing' end;
  end if;
  return new;
end;
$$;

create trigger contest_entries_kind
  before insert on public.contest_entries
  for each row execute function public.check_entry_kind();


-- ---------------------------------------------------------------------
-- 4. Kallamino News
-- ---------------------------------------------------------------------

create table public.news_articles (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null,
  section           text not null default 'School' check (char_length(section) between 1 and 30),
  headline          text not null check (char_length(headline) between 4 and 140),
  summary           text not null default '' check (char_length(summary) <= 300),
  body              text not null check (char_length(body) between 1 and 20000),
  byline            text not null default '' check (char_length(byline) <= 80),
  cover_path        text,
  cover_thumb_path  text,
  cover_caption     text not null default '' check (char_length(cover_caption) <= 200),
  cover_width       int,
  cover_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  featured          boolean not null default false,
  published_at      timestamptz not null default now(),
  updated_at        timestamptz,
  created_at        timestamptz not null default now(),
  check ((cover_path is null) = (cover_thumb_path is null))
);
create index news_club_idx on public.news_articles (club_id, published_at desc);
create index news_published_idx on public.news_articles (published_at desc);

alter table public.news_articles enable row level security;

-- The whole school reads the news.
create policy "news: read" on public.news_articles for select to authenticated
  using (public.club_has(club_id, 'news') or club_id = public.my_club() or public.is_school_admin());
create policy "news: news admin writes" on public.news_articles for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, 'news'));
create policy "news: news admin edits" on public.news_articles for update to authenticated
  using (public.can_run(club_id, 'news')) with check (public.can_run(club_id, 'news'));
create policy "news: news admin deletes" on public.news_articles for delete to authenticated
  using (public.can_run(club_id, 'news'));

create or replace function public.touch_news()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger news_touch before update on public.news_articles
  for each row execute function public.touch_news();


-- ---------------------------------------------------------------------
-- 5. Weekly image limit (per admin login) and storage incl. news
-- ---------------------------------------------------------------------

create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select (
    (select count(*) from public.showcase_media m
       join public.showcase_posts p on p.id = m.post_id
      where p.author_id = uid and m.created_at >= public.week_start())
    +
    (select count(*) from public.news_articles n
      where n.author_id = uid and n.cover_path is not null and n.created_at >= public.week_start())
  )::int;
$$;

-- What the logged-in admin has left this week.
create or replace function public.my_image_quota()
returns table (used int, weekly_limit int, resets_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select public.images_used_this_week(auth.uid()),
         s.weekly_image_limit,
         public.week_start() + interval '7 days'
  from public.app_settings s
  where auth.uid() is not null;
$$;

create or replace function public.enforce_weekly_images()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid;
  lim int;
begin
  if tg_table_name = 'showcase_media' then
    select author_id into uid from public.showcase_posts where id = new.post_id;
  else
    if new.cover_path is null then return new; end if;
    if tg_op = 'UPDATE' and new.cover_path is not distinct from old.cover_path then return new; end if;
    uid := new.author_id;
  end if;
  select weekly_image_limit into lim from public.app_settings;
  if uid is not null and public.images_used_this_week(uid) >= lim then
    raise exception 'Weekly photo limit reached: % images per week. It resets on Monday.', lim;
  end if;
  return new;
end;
$$;

create trigger showcase_media_weekly_limit
  before insert on public.showcase_media
  for each row execute function public.enforce_weekly_images();
create trigger news_weekly_limit
  before insert or update of cover_path on public.news_articles
  for each row execute function public.enforce_weekly_images();

-- Club storage now counts showcase photos + news covers.
create or replace function public.club_bytes_used(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(bytes) from public.showcase_media where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.news_articles where club_id = cid), 0);
$$;

create or replace function public.check_club_storage()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  lim bigint;
  extra bigint := new.bytes;
begin
  if tg_op = 'UPDATE' then extra := new.bytes - coalesce(old.bytes, 0); end if;
  if extra <= 0 then return new; end if;
  select storage_limit_mb::bigint * 1024 * 1024 into lim from public.clubs where id = new.club_id;
  if public.club_bytes_used(new.club_id) + extra > lim then
    raise exception 'Storage full: this club can use % MB. Delete old photos or ask the school admin for more space.',
      lim / 1024 / 1024;
  end if;
  return new;
end;
$$;

create trigger news_storage_limit
  before insert or update of bytes on public.news_articles
  for each row execute function public.check_club_storage();

create or replace function public.club_storage_usage()
returns table (club_id bigint, bytes bigint, limit_mb int)
language sql stable security definer set search_path = public
as $$
  select c.id, public.club_bytes_used(c.id), c.storage_limit_mb
  from public.clubs c
  where public.is_school_admin() or c.id = public.my_club();
$$;

-- >>> sql/04_charity_heritage_quiz.sql
-- =====================================================================
-- KCMS feature pack 4: Donations, Heritage stories, Guess-the-place quiz
-- Run after 03_news_admins_limits.sql.
--
--   'donations'  donation drives + item board (students promise, the
--                admin confirms when it's handed in) and the
--                organizations the school helps. Donor names are
--                private: only the club's donations admin sees them.
--   'heritage'   local history and culture stories. Uses the same
--                article system as Kallamino News ("channel").
--   'quiz'       "Guess the place": a photo and 4 choices, one guess
--                per student, answer revealed when it closes, monthly
--                leaderboard.
-- New photos count toward the weekly image limit and club storage.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Heritage stories share the article system with News
-- ---------------------------------------------------------------------

alter table public.news_articles
  add column channel text not null default 'news' check (channel in ('news', 'heritage'));
create index news_channel_idx on public.news_articles (club_id, channel, published_at desc);

drop policy "news: read" on public.news_articles;
drop policy "news: news admin writes" on public.news_articles;
drop policy "news: news admin edits" on public.news_articles;
drop policy "news: news admin deletes" on public.news_articles;

create policy "articles: read" on public.news_articles for select to authenticated
  using (public.club_has(club_id, channel) or club_id = public.my_club() or public.is_school_admin());
create policy "articles: channel admin writes" on public.news_articles for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, channel));
create policy "articles: channel admin edits" on public.news_articles for update to authenticated
  using (public.can_run(club_id, channel)) with check (public.can_run(club_id, channel));
create policy "articles: channel admin deletes" on public.news_articles for delete to authenticated
  using (public.can_run(club_id, channel));


-- ---------------------------------------------------------------------
-- 2. Donations: organizations, needs (drives + board items), pledges
-- ---------------------------------------------------------------------

create table public.organizations (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null,
  name              text not null check (char_length(name) between 2 and 100),
  story             text not null default '' check (char_length(story) <= 3000),
  location          text not null default '' check (char_length(location) <= 100),
  contact           text not null default '' check (char_length(contact) <= 120),
  photo_path        text,
  photo_thumb_path  text,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now(),
  check ((photo_path is null) = (photo_thumb_path is null))
);
create index organizations_club_idx on public.organizations (club_id);

-- kind 'drive' = a campaign with a story and a big progress bar
-- kind 'item'  = one line on the item board (e.g. "Pens, 100")
create table public.charity_needs (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null,
  org_id            bigint references public.organizations (id) on delete set null,
  kind              text not null check (kind in ('drive', 'item')),
  title             text not null check (char_length(title) between 2 and 120),
  description       text not null default '' check (char_length(description) <= 2000),
  unit              text not null default 'items' check (char_length(unit) between 1 and 30),
  goal              int  not null check (goal between 1 and 10000000),
  deadline          date,
  closed            boolean not null default false,
  cover_path        text,
  cover_thumb_path  text,
  cover_width       int,
  cover_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now(),
  check ((cover_path is null) = (cover_thumb_path is null))
);
create index charity_needs_club_idx on public.charity_needs (club_id, created_at desc);

create table public.pledges (
  id               bigint generated always as identity primary key,
  need_id          bigint not null references public.charity_needs (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  amount           int  not null check (amount between 1 and 10000000),
  note             text not null default '' check (char_length(note) <= 200),
  status           text not null default 'pledged' check (status in ('pledged', 'received')),
  received_amount  int check (received_amount between 0 and 10000000),
  created_at       timestamptz not null default now(),
  received_at      timestamptz
);
create index pledges_need_idx on public.pledges (need_id);
create index pledges_user_idx on public.pledges (user_id);

-- Is a need still open for new promises?
create or replace function public.need_is_open(nid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.charity_needs n
    join public.app_settings s on true
    where n.id = nid and not n.closed
      and (n.deadline is null or n.deadline >= (now() at time zone s.timezone)::date)
      and public.club_has(n.club_id, 'donations')
  );
$$;

create or replace function public.need_club(nid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.charity_needs where id = nid; $$;

-- Totals only (no names), for everyone who can see the club's donations.
create or replace function public.need_totals(cid bigint)
returns table (need_id bigint, pledged bigint, received bigint, donors bigint)
language sql stable security definer set search_path = public
as $$
  select n.id,
         coalesce(sum(p.amount) filter (where p.status = 'pledged'), 0),
         coalesce(sum(coalesce(p.received_amount, p.amount)) filter (where p.status = 'received'), 0),
         count(distinct p.user_id)
  from public.charity_needs n
  left join public.pledges p on p.need_id = n.id
  where n.club_id = cid
    and (public.club_has(cid, 'donations') or cid = public.my_club() or public.is_school_admin())
  group by n.id;
$$;

-- Stamp the date when a promise is marked as handed in.
create or replace function public.stamp_pledge()
returns trigger language plpgsql as $$
begin
  if new.status = 'received' and old.status is distinct from 'received' then
    new.received_at := now();
    if new.received_amount is null then new.received_amount := new.amount; end if;
  elsif new.status = 'pledged' then
    new.received_at := null;
    new.received_amount := null;
  end if;
  return new;
end;
$$;
create trigger pledges_stamp before update on public.pledges
  for each row execute function public.stamp_pledge();

alter table public.organizations enable row level security;
alter table public.charity_needs enable row level security;
alter table public.pledges enable row level security;

create policy "orgs: read" on public.organizations for select to authenticated
  using (public.club_has(club_id, 'donations') or club_id = public.my_club() or public.is_school_admin());
create policy "orgs: admin adds" on public.organizations for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, 'donations'));
create policy "orgs: admin edits" on public.organizations for update to authenticated
  using (public.can_run(club_id, 'donations')) with check (public.can_run(club_id, 'donations'));
create policy "orgs: admin deletes" on public.organizations for delete to authenticated
  using (public.can_run(club_id, 'donations'));

create policy "needs: read" on public.charity_needs for select to authenticated
  using (public.club_has(club_id, 'donations') or club_id = public.my_club() or public.is_school_admin());
create policy "needs: admin adds" on public.charity_needs for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, 'donations')
    and (org_id is null or exists (select 1 from public.organizations o where o.id = org_id and o.club_id = charity_needs.club_id)));
create policy "needs: admin edits" on public.charity_needs for update to authenticated
  using (public.can_run(club_id, 'donations'))
  with check (public.can_run(club_id, 'donations')
    and (org_id is null or exists (select 1 from public.organizations o where o.id = org_id and o.club_id = charity_needs.club_id)));
create policy "needs: admin deletes" on public.charity_needs for delete to authenticated
  using (public.can_run(club_id, 'donations'));

-- Pledges: you see your own; the donations admin sees all of their club's.
create policy "pledges: read own or admin" on public.pledges for select to authenticated
  using (user_id = auth.uid() or public.can_run(public.need_club(need_id), 'donations'));
create policy "pledges: students promise" on public.pledges for insert to authenticated
  with check (user_id = auth.uid() and public.my_kind() = 'student'
    and status = 'pledged' and received_amount is null and public.need_is_open(need_id));
create policy "pledges: admin confirms" on public.pledges for update to authenticated
  using (public.can_run(public.need_club(need_id), 'donations'))
  with check (public.can_run(public.need_club(need_id), 'donations'));
create policy "pledges: cancel own promise or admin removes" on public.pledges for delete to authenticated
  using ((user_id = auth.uid() and status = 'pledged') or public.can_run(public.need_club(need_id), 'donations'));
revoke update on public.pledges from authenticated, anon;
grant update (status, received_amount) on public.pledges to authenticated;


-- ---------------------------------------------------------------------
-- 3. Guess the place
-- ---------------------------------------------------------------------

create table public.quizzes (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null,
  question          text not null default 'Where is this place?' check (char_length(question) between 3 and 200),
  options           text[] not null check (cardinality(options) = 4 and array_position(options, '') is null),
  photo_path        text not null,
  photo_thumb_path  text not null,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  closes_at         timestamptz not null,
  created_at        timestamptz not null default now(),
  check (closes_at > created_at)
);
create index quizzes_club_idx on public.quizzes (club_id, closes_at desc);

-- The answer lives in its own table so students can't read it early.
create table public.quiz_answers (
  quiz_id  bigint primary key references public.quizzes (id) on delete cascade,
  correct  smallint not null check (correct between 0 and 3),
  reveal   text not null default '' check (char_length(reveal) <= 2000)
);

create table public.quiz_guesses (
  quiz_id     bigint not null references public.quizzes (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  choice      smallint not null check (choice between 0 and 3),
  created_at  timestamptz not null default now(),
  primary key (quiz_id, user_id)          -- one guess each, no changing
);

create or replace function public.quiz_club(qid bigint)
returns bigint language sql stable security definer set search_path = public
as $$ select club_id from public.quizzes where id = qid; $$;

create or replace function public.quiz_closed(qid bigint)
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce((select closes_at <= now() from public.quizzes where id = qid), false); $$;

-- How many picked each choice (after it closes, or for the quiz admin).
create or replace function public.quiz_stats(qid bigint)
returns table (choice smallint, guesses bigint)
language sql stable security definer set search_path = public
as $$
  select g.choice, count(*)
  from public.quiz_guesses g
  where g.quiz_id = qid
    and public.club_has(public.quiz_club(qid), 'quiz')
    and (public.quiz_closed(qid) or public.can_run(public.quiz_club(qid), 'quiz'))
  group by g.choice;
$$;

create or replace function public.quiz_guess_count(qid bigint)
returns bigint language sql stable security definer set search_path = public
as $$
  select count(*) from public.quiz_guesses
  where quiz_id = qid and public.club_has(public.quiz_club(qid), 'quiz');
$$;

-- Top 10 for closed quizzes since a date (the website asks for this month).
create or replace function public.quiz_leaderboard(cid bigint, since timestamptz)
returns table (full_name text, grade text, correct bigint, played bigint)
language sql stable security definer set search_path = public
as $$
  select p.full_name, p.grade,
         count(*) filter (where g.choice = a.correct),
         count(*)
  from public.quiz_guesses g
  join public.quizzes q on q.id = g.quiz_id
  join public.quiz_answers a on a.quiz_id = q.id
  join public.profiles p on p.id = g.user_id
  where q.club_id = cid and q.closes_at <= now() and q.closes_at >= since
    and public.club_has(cid, 'quiz')
  group by p.id, p.full_name, p.grade
  having count(*) filter (where g.choice = a.correct) > 0
  order by 3 desc, 4 asc, 1
  limit 10;
$$;

alter table public.quizzes enable row level security;
alter table public.quiz_answers enable row level security;
alter table public.quiz_guesses enable row level security;

create policy "quizzes: read" on public.quizzes for select to authenticated
  using (public.club_has(club_id, 'quiz') or club_id = public.my_club());
create policy "quizzes: admin adds" on public.quizzes for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, 'quiz'));
create policy "quizzes: admin edits" on public.quizzes for update to authenticated
  using (public.can_run(club_id, 'quiz')) with check (public.can_run(club_id, 'quiz'));
create policy "quizzes: admin deletes" on public.quizzes for delete to authenticated
  using (public.can_run(club_id, 'quiz'));
revoke update on public.quizzes from authenticated, anon;
grant update (closes_at) on public.quizzes to authenticated;

create policy "answers: after close or admin" on public.quiz_answers for select to authenticated
  using ((public.quiz_closed(quiz_id) and public.club_has(public.quiz_club(quiz_id), 'quiz'))
         or public.can_run(public.quiz_club(quiz_id), 'quiz'));
create policy "answers: admin writes" on public.quiz_answers for insert to authenticated
  with check (public.can_run(public.quiz_club(quiz_id), 'quiz'));
create policy "answers: admin edits" on public.quiz_answers for update to authenticated
  using (public.can_run(public.quiz_club(quiz_id), 'quiz')) with check (public.can_run(public.quiz_club(quiz_id), 'quiz'));

create policy "guesses: read own" on public.quiz_guesses for select to authenticated
  using (user_id = auth.uid());
create policy "guesses: one guess while open" on public.quiz_guesses for insert to authenticated
  with check (user_id = auth.uid() and public.my_kind() = 'student'
    and not public.quiz_closed(quiz_id) and public.club_has(public.quiz_club(quiz_id), 'quiz'));


-- ---------------------------------------------------------------------
-- 4. Weekly image limit + storage now include these photos
-- ---------------------------------------------------------------------

create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select (
      (select count(*) from public.showcase_media m join public.showcase_posts p on p.id = m.post_id
        where p.author_id = uid and m.created_at >= public.week_start())
    + (select count(*) from public.news_articles where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.organizations where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.charity_needs where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.quizzes where author_id = uid and created_at >= public.week_start())
  )::int;
$$;

create or replace function public.enforce_weekly_images()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid;
  lim int;
  new_path text;
  old_path text;
begin
  if tg_table_name = 'showcase_media' then
    select author_id into uid from public.showcase_posts where id = new.post_id;
  else
    new_path := coalesce(to_jsonb(new) ->> 'cover_path', to_jsonb(new) ->> 'photo_path');
    if new_path is null then return new; end if;
    if tg_op = 'UPDATE' then
      old_path := coalesce(to_jsonb(old) ->> 'cover_path', to_jsonb(old) ->> 'photo_path');
      if new_path is not distinct from old_path then return new; end if;
    end if;
    uid := new.author_id;
  end if;
  select weekly_image_limit into lim from public.app_settings;
  if uid is not null and public.images_used_this_week(uid) >= lim then
    raise exception 'Weekly photo limit reached: % images per week. It resets on Monday.', lim;
  end if;
  return new;
end;
$$;

create trigger organizations_weekly_limit before insert or update of photo_path on public.organizations
  for each row execute function public.enforce_weekly_images();
create trigger needs_weekly_limit before insert or update of cover_path on public.charity_needs
  for each row execute function public.enforce_weekly_images();
create trigger quizzes_weekly_limit before insert on public.quizzes
  for each row execute function public.enforce_weekly_images();

create trigger organizations_storage_limit before insert or update of bytes on public.organizations
  for each row execute function public.check_club_storage();
create trigger needs_storage_limit before insert or update of bytes on public.charity_needs
  for each row execute function public.check_club_storage();
create trigger quizzes_storage_limit before insert on public.quizzes
  for each row execute function public.check_club_storage();

create or replace function public.club_bytes_used(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(bytes) from public.showcase_media where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.news_articles where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.organizations where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.charity_needs where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.quizzes where club_id = cid), 0);
$$;


-- ---------------------------------------------------------------------
-- 5. The donations admin needs donors' names (club members or not)
-- ---------------------------------------------------------------------
create policy "profiles: donations admin sees donors" on public.profiles for select to authenticated
  using (exists (
    select 1 from public.pledges p
    join public.charity_needs n on n.id = p.need_id
    where p.user_id = profiles.id and public.can_run(n.club_id, 'donations')
  ));

-- >>> sql/05_trace_notifications.sql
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

-- >>> sql/06_health_campus.sql
-- =====================================================================
-- 06: Health & Campus Club: Fix-it board, clean areas, campaigns,
--     Ask the health club, tip of the week.
-- Run after 05_trace_notifications.sql.
-- =====================================================================

-- A logged-in, active student or club admin (not the school admin).
create or replace function public.is_active_member_kind()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.profiles
                  where id = auth.uid() and not is_disabled and kind in ('student', 'club_admin'));
$$;

-- The current week's Monday, as a date, in the school's time zone.
create or replace function public.week_start_date()
returns date
language sql stable security definer set search_path = public
as $$
  select (date_trunc('week', now() at time zone s.timezone))::date from public.app_settings s;
$$;

-- ---------------------------------------------------------------------
-- 1. Fix-it board
-- ---------------------------------------------------------------------
create table public.fixit_reports (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  author_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  place        text not null check (char_length(btrim(place)) between 2 and 60),
  description  text not null check (char_length(btrim(description)) between 3 and 300),
  status       text not null default 'new' check (status in ('new', 'seen', 'fixing', 'fixed')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  fixed_at     timestamptz,
  updated_by   uuid references public.profiles (id) on delete set null
);
create index fixit_club_idx on public.fixit_reports (club_id, created_at desc);

create table public.fixit_metoo (
  report_id   bigint not null references public.fixit_reports (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (report_id, user_id)
);

-- Before / after photos, added by the admin. They count toward the weekly photo limit.
create table public.fixit_photos (
  id                bigint generated always as identity primary key,
  report_id         bigint not null references public.fixit_reports (id) on delete cascade,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  kind              text not null check (kind in ('before', 'after')),
  photo_path        text not null,
  photo_thumb_path  text not null,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now()
);
create index fixit_photos_report_idx on public.fixit_photos (report_id);

create or replace function public.fixit_club(rid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.fixit_reports where id = rid; $$;

create or replace function public.prepare_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.status := 'new'; new.created_at := now(); new.updated_at := now();
    new.fixed_at := null; new.updated_by := null;
    new.place := btrim(new.place); new.description := btrim(new.description);
    if (select count(*) from public.fixit_reports where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: you can send 5 reports a day.';
    end if;
  elsif new.status is distinct from old.status then
    new.updated_at := now(); new.updated_by := auth.uid();
    new.fixed_at := case when new.status = 'fixed' then now() else null end;
  end if;
  return new;
end $$;
create trigger fixit_prepare before insert or update on public.fixit_reports
  for each row execute function public.prepare_fixit();

create or replace function public.notify_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(public.club_admin_ids(new.club_id, 'fixit'), 'fixit', 'New Fix-it report: ' || new.place,
      new.description, 'club-admin.html#fixit-admin');
  elsif new.status is distinct from old.status then
    if new.status = 'fixed' then
      perform public.notify_users(
        array[new.author_id] || coalesce((select array_agg(user_id) from public.fixit_metoo where report_id = new.id), '{}'),
        'fixit', 'Fixed: ' || new.place, new.description, public.club_link(new.club_id, 'fixit'));
    elsif new.status in ('seen', 'fixing') then
      perform public.notify_users(array[new.author_id], 'fixit',
        case new.status when 'seen' then 'Your report was seen: ' else 'Being fixed: ' end || new.place,
        new.description, public.club_link(new.club_id, 'fixit'));
    end if;
  end if;
  return new;
end $$;
create trigger fixit_notify after insert or update of status on public.fixit_reports
  for each row execute function public.notify_fixit();

alter table public.fixit_reports enable row level security;
alter table public.fixit_metoo enable row level security;
alter table public.fixit_photos enable row level security;

create policy "fixit: own or admin" on public.fixit_reports for select to authenticated
  using (author_id = auth.uid() or public.can_run(club_id, 'fixit'));
create policy "fixit: students and club admins report" on public.fixit_reports for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.club_has(club_id, 'fixit'));
create policy "fixit: admin moves status" on public.fixit_reports for update to authenticated
  using (public.can_run(club_id, 'fixit')) with check (public.can_run(club_id, 'fixit'));
create policy "fixit: author withdraws new report or admin deletes" on public.fixit_reports for delete to authenticated
  using ((author_id = auth.uid() and status = 'new') or public.can_run(club_id, 'fixit'));
revoke update on public.fixit_reports from authenticated, anon;
grant update (status) on public.fixit_reports to authenticated;

create or replace function public.can_fixit_metoo(rid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.fixit_reports r where r.id = rid and r.status <> 'fixed' and r.author_id <> auth.uid());
$$;
create policy "fixit metoo: see own" on public.fixit_metoo for select to authenticated using (user_id = auth.uid());
create policy "fixit metoo: add" on public.fixit_metoo for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind() and public.can_fixit_metoo(report_id));
create policy "fixit metoo: take back" on public.fixit_metoo for delete to authenticated using (user_id = auth.uid());
revoke update on public.fixit_metoo from authenticated, anon;

create policy "fixit photos: admin" on public.fixit_photos for select to authenticated using (public.can_run(club_id, 'fixit'));
create policy "fixit photos: admin adds" on public.fixit_photos for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, 'fixit') and public.fixit_club(report_id) = club_id);
create policy "fixit photos: admin deletes" on public.fixit_photos for delete to authenticated using (public.can_run(club_id, 'fixit'));
revoke update on public.fixit_photos from authenticated, anon;

-- The board. Reporter names only for the admin. Fixed reports show for 30 days.
create or replace function public.list_fixit(cid bigint)
returns table (
  id bigint, place text, description text, status text, created_at timestamptz, updated_at timestamptz,
  fixed_at timestamptz, me_too int, i_me_too boolean, mine boolean, reporter text, reporter_grade text, photos jsonb
)
language plpgsql stable security definer set search_path = public
as $$
declare is_admin boolean := public.can_run(cid, 'fixit');
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and not p.is_disabled) then return; end if;
  return query
    select r.id, r.place, r.description, r.status, r.created_at, r.updated_at, r.fixed_at,
           (select count(*) from public.fixit_metoo m where m.report_id = r.id)::int,
           exists (select 1 from public.fixit_metoo m where m.report_id = r.id and m.user_id = auth.uid()),
           r.author_id = auth.uid(),
           case when is_admin then coalesce(nullif(p.full_name, ''), p.username) end,
           case when is_admin then p.grade end,
           coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'path', f.photo_path, 'thumb', f.photo_thumb_path,
                                                         'w', f.photo_width, 'h', f.photo_height) order by f.created_at)
                       from public.fixit_photos f where f.report_id = r.id), '[]'::jsonb)
      from public.fixit_reports r
      left join public.profiles p on p.id = r.author_id
     where r.club_id = cid and (r.status <> 'fixed' or r.fixed_at > now() - interval '30 days')
     order by r.created_at desc;
end $$;

-- Old fixed reports: the admin's page removes their photo files, then the rows.
create or replace function public.fixit_expired(cid bigint)
returns table (report_id bigint, paths text[])
language sql stable security definer set search_path = public
as $$
  select r.id, coalesce(array_agg(f.photo_path) filter (where f.id is not null), '{}')
              || coalesce(array_agg(f.photo_thumb_path) filter (where f.id is not null), '{}')
    from public.fixit_reports r
    left join public.fixit_photos f on f.report_id = r.id
   where r.club_id = cid and public.can_run(cid, 'fixit') and r.status = 'fixed' and r.fixed_at <= now() - interval '30 days'
   group by r.id;
$$;

-- ---------------------------------------------------------------------
-- 2. Clean areas: each class has its own cleaning area, scored 1-10 every week
-- ---------------------------------------------------------------------
create table public.clean_classes (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 20),
  area_name   text not null check (char_length(btrim(area_name)) between 2 and 60),
  created_at  timestamptz not null default now(),
  unique (club_id, name)
);

create table public.clean_scores (
  class_id    bigint not null references public.clean_classes (id) on delete cascade,
  week_start  date not null check (extract(isodow from week_start) = 1),
  score       int not null check (score between 1 and 10),
  note        text not null default '' check (char_length(note) <= 200),
  scored_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  scored_at   timestamptz not null default now(),
  primary key (class_id, week_start)
);

create table public.clean_winners (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  class_name  text not null,
  area_name   text not null,
  average     numeric(4, 2) not null,
  weeks       int not null,
  awarded_at  timestamptz not null default now(),
  unique (club_id, month, class_name)
);

create or replace function public.clean_class_club(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.clean_classes where id = cid; $$;

create or replace function public.check_clean_score()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.week_start > public.week_start_date() then raise exception 'You can''t score a week that hasn''t started.'; end if;
  new.scored_by := auth.uid(); new.scored_at := now();
  return new;
end $$;
create trigger clean_scores_check before insert or update on public.clean_scores
  for each row execute function public.check_clean_score();

alter table public.clean_classes enable row level security;
alter table public.clean_scores enable row level security;
alter table public.clean_winners enable row level security;
create policy "clean classes: everyone reads" on public.clean_classes for select to authenticated using (true);
create policy "clean classes: admin adds" on public.clean_classes for insert to authenticated with check (public.can_run(club_id, 'clean'));
create policy "clean classes: admin edits" on public.clean_classes for update to authenticated
  using (public.can_run(club_id, 'clean')) with check (public.can_run(club_id, 'clean'));
create policy "clean classes: admin deletes" on public.clean_classes for delete to authenticated using (public.can_run(club_id, 'clean'));
create policy "clean scores: everyone reads" on public.clean_scores for select to authenticated using (true);
create policy "clean scores: admin scores" on public.clean_scores for insert to authenticated
  with check (public.can_run(public.clean_class_club(class_id), 'clean'));
create policy "clean scores: admin changes" on public.clean_scores for update to authenticated
  using (public.can_run(public.clean_class_club(class_id), 'clean')) with check (public.can_run(public.clean_class_club(class_id), 'clean'));
create policy "clean scores: admin deletes" on public.clean_scores for delete to authenticated
  using (public.can_run(public.clean_class_club(class_id), 'clean'));
create policy "clean winners: everyone reads" on public.clean_winners for select to authenticated using (true);
revoke insert, update, delete on public.clean_winners from authenticated, anon;

-- Record the winners of every finished month that has scores (ties: all top classes win).
-- Called when the Clean areas or Collection tab opens. Winners are kept forever.
create or replace function public.clean_finalize(cid bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare this_month date := (select date_trunc('month', now() at time zone timezone)::date from public.app_settings);
begin
  insert into public.clean_winners (club_id, month, class_name, area_name, average, weeks)
  select cid, m.month, m.name, m.area_name, m.avg, m.weeks
    from (
      select g.*, rank() over (partition by g.month order by g.avg desc) as rk
        from (
          select date_trunc('month', s.week_start)::date as month, c.name, c.area_name,
                 round(avg(s.score), 2) as avg, count(*)::int as weeks
            from public.clean_scores s join public.clean_classes c on c.id = s.class_id
           where c.club_id = cid and s.week_start < this_month
           group by date_trunc('month', s.week_start), c.name, c.area_name
        ) g
    ) m
   where m.rk = 1
     and not exists (select 1 from public.clean_winners w where w.club_id = cid and w.month = m.month)
  on conflict do nothing;
end $$;

-- ---------------------------------------------------------------------
-- 3. Campaigns and volunteer sign-up
-- ---------------------------------------------------------------------
create table public.campaigns (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  author_id    uuid references public.profiles (id) on delete set null default auth.uid(),
  kind         text not null default 'cleanup' check (kind in ('cleanup', 'planting', 'other')),
  title        text not null check (char_length(btrim(title)) between 3 and 80),
  description  text not null default '' check (char_length(description) <= 600),
  place        text not null check (char_length(btrim(place)) between 2 and 80),
  starts_at    timestamptz not null,
  spots        int not null check (spots between 1 and 500),
  closed       boolean not null default false,
  created_at   timestamptz not null default now()
);
create index campaigns_club_idx on public.campaigns (club_id, starts_at desc);

create table public.campaign_signups (
  campaign_id  bigint not null references public.campaigns (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  attended     boolean not null default false,
  created_at   timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
create index campaign_signups_user_idx on public.campaign_signups (user_id);

create or replace function public.campaign_club(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.campaigns where id = cid; $$;

create or replace function public.campaign_has_room(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.campaigns c
                  where c.id = cid and not c.closed and c.starts_at > now()
                    and (select count(*) from public.campaign_signups s where s.campaign_id = c.id) < c.spots);
$$;
create or replace function public.campaign_not_started(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.campaigns where id = cid and starts_at > now()); $$;

create or replace function public.prepare_signup()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then new.attended := false; new.created_at := now(); end if;
  return new;
end $$;
create trigger signups_prepare before insert on public.campaign_signups
  for each row execute function public.prepare_signup();

create or replace function public.notify_campaign()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_table_name = 'campaigns' then
    perform public.notify_users(public.club_member_ids(new.club_id), 'campaign',
      case new.kind when 'planting' then 'Tree planting: ' when 'cleanup' then 'Cleanup day: ' else 'New campaign: ' end || new.title,
      new.place || ', ' || to_char(new.starts_at at time zone (select timezone from public.app_settings), 'Dy DD Mon, HH24:MI') || '. Sign up on the club page.',
      public.club_link(new.club_id, 'campaigns'));
  elsif new.attended and not old.attended then
    perform public.notify_users(array[new.user_id], 'campaign', 'Thank you for helping!',
      (select title from public.campaigns where id = new.campaign_id), public.club_link(public.campaign_club(new.campaign_id), 'campaigns'));
  end if;
  return new;
end $$;
create trigger campaigns_notify after insert on public.campaigns for each row execute function public.notify_campaign();
create trigger signups_notify after update of attended on public.campaign_signups for each row execute function public.notify_campaign();

alter table public.campaigns enable row level security;
alter table public.campaign_signups enable row level security;
create policy "campaigns: everyone reads" on public.campaigns for select to authenticated using (true);
create policy "campaigns: admin adds" on public.campaigns for insert to authenticated with check (public.can_run(club_id, 'campaigns'));
create policy "campaigns: admin edits" on public.campaigns for update to authenticated
  using (public.can_run(club_id, 'campaigns')) with check (public.can_run(club_id, 'campaigns'));
create policy "campaigns: admin deletes" on public.campaigns for delete to authenticated using (public.can_run(club_id, 'campaigns'));
create policy "signups: own or admin" on public.campaign_signups for select to authenticated
  using (user_id = auth.uid() or public.can_run(public.campaign_club(campaign_id), 'campaigns'));
create policy "signups: students sign up while there is room" on public.campaign_signups for insert to authenticated
  with check (user_id = auth.uid() and public.my_kind() = 'student' and public.campaign_has_room(campaign_id));
create policy "signups: cancel before it starts, or admin removes" on public.campaign_signups for delete to authenticated
  using ((user_id = auth.uid() and not attended and public.campaign_not_started(campaign_id))
         or public.can_run(public.campaign_club(campaign_id), 'campaigns'));
create policy "signups: admin marks who came" on public.campaign_signups for update to authenticated
  using (public.can_run(public.campaign_club(campaign_id), 'campaigns'))
  with check (public.can_run(public.campaign_club(campaign_id), 'campaigns'));
revoke update on public.campaign_signups from authenticated, anon;
grant update (attended) on public.campaign_signups to authenticated;

-- The campaigns admin needs helpers' names (club members or not).
create policy "profiles: campaign admin sees helpers" on public.profiles for select to authenticated
  using (exists (select 1 from public.campaign_signups s join public.campaigns c on c.id = s.campaign_id
                  where s.user_id = profiles.id and public.can_run(c.club_id, 'campaigns')));

create or replace function public.campaign_counts(cid bigint)
returns table (campaign_id bigint, taken int, came int)
language sql stable security definer set search_path = public
as $$
  select c.id, count(s.user_id)::int, count(s.user_id) filter (where s.attended)::int
    from public.campaigns c left join public.campaign_signups s on s.campaign_id = c.id
   where c.club_id = cid group by c.id;
$$;

-- Top 10 helpers (campaigns they actually came to) since a date.
create or replace function public.top_helpers(cid bigint, since timestamptz default '-infinity')
returns table (full_name text, grade text, helped int)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(p.full_name, ''), p.username), p.grade, count(*)::int
    from public.campaign_signups s
    join public.campaigns c on c.id = s.campaign_id
    join public.profiles p on p.id = s.user_id and not p.is_disabled
   where c.club_id = cid and s.attended and c.starts_at >= since
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   group by p.id, p.full_name, p.username, p.grade
   order by 3 desc, 1
   limit 10;
$$;

-- ---------------------------------------------------------------------
-- 4. Ask the health club (anonymous, even to the admin)
-- ---------------------------------------------------------------------
create table public.health_questions (
  id               bigint generated always as identity primary key,
  club_id          bigint not null references public.clubs (id) on delete cascade,
  author_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  question         text not null check (char_length(btrim(question)) between 5 and 500),
  public_question  text check (char_length(public_question) <= 500),
  answer           text check (char_length(answer) <= 2000),
  is_public        boolean not null default false,
  private_reply    text check (char_length(private_reply) <= 1000),
  created_at       timestamptz not null default now(),
  answered_at      timestamptz
);
create index health_questions_club_idx on public.health_questions (club_id, created_at desc);

create or replace function public.prepare_question()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid();
  new.created_at := now();
  new.question := btrim(new.question);
  new.public_question := null; new.answer := null; new.is_public := false; new.private_reply := null; new.answered_at := null;
  if (select count(*) from public.health_questions where author_id = new.author_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: you can ask 3 questions a day.';
  end if;
  return new;
end $$;
create trigger questions_prepare before insert on public.health_questions
  for each row execute function public.prepare_question();

create or replace function public.notify_question()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_admin_ids(new.club_id, 'ask'), 'ask', 'New question for the health club',
    left(new.question, 140), 'club-admin.html#ask-admin');
  return new;
end $$;
create trigger questions_notify after insert on public.health_questions
  for each row execute function public.notify_question();

-- Nobody reads this table directly: only through the functions below,
-- which never return who asked.
alter table public.health_questions enable row level security;
create policy "questions: students and club admins ask" on public.health_questions for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.club_has(club_id, 'ask'));
revoke select, update, delete on public.health_questions from authenticated, anon;

create or replace function public.ask_faq(cid bigint)
returns table (id bigint, question text, answer text, answered_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select q.id, coalesce(nullif(q.public_question, ''), q.question), q.answer, q.answered_at
    from public.health_questions q
   where q.club_id = cid and q.is_public and q.answer is not null
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   order by q.answered_at desc;
$$;

create or replace function public.my_questions(cid bigint)
returns table (id bigint, question text, answer text, is_public boolean, private_reply text, created_at timestamptz, answered_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select q.id, q.question, q.answer, q.is_public, q.private_reply, q.created_at, q.answered_at
    from public.health_questions q
   where q.club_id = cid and q.author_id = auth.uid()
   order by q.created_at desc;
$$;

create or replace function public.ask_inbox(cid bigint)
returns table (id bigint, question text, public_question text, answer text, is_public boolean, private_reply text,
               created_at timestamptz, answered_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_run(cid, 'ask') then return; end if;
  delete from public.health_questions q
   where q.club_id = cid and q.answer is null and q.private_reply is null and q.created_at < now() - interval '30 days';
  return query
    select q.id, q.question, q.public_question, q.answer, q.is_public, q.private_reply, q.created_at, q.answered_at
      from public.health_questions q where q.club_id = cid
     order by (q.answer is null and q.private_reply is null) desc, q.created_at desc;
end $$;

-- Answer publicly (optionally with a reworded question) and/or reply privately.
create or replace function public.ask_reply(qid bigint, p_public_question text, p_answer text, p_public boolean, p_private_reply text)
returns void
language plpgsql security definer set search_path = public
as $$
declare q public.health_questions;
begin
  select * into q from public.health_questions where id = qid;
  if q.id is null or not public.can_run(q.club_id, 'ask') then raise exception 'Not allowed'; end if;
  if char_length(coalesce(p_answer, '')) > 2000 or char_length(coalesce(p_private_reply, '')) > 1000
     or char_length(coalesce(p_public_question, '')) > 500 then raise exception 'Too long'; end if;
  if p_public and char_length(btrim(coalesce(p_answer, ''))) < 3 then raise exception 'Write an answer before making it public.'; end if;
  update public.health_questions set
    public_question = nullif(btrim(coalesce(p_public_question, '')), ''),
    answer = nullif(btrim(coalesce(p_answer, '')), ''),
    is_public = coalesce(p_public, false),
    private_reply = nullif(btrim(coalesce(p_private_reply, '')), ''),
    answered_at = now()
   where id = qid;
  -- Tell the person who asked, without anyone learning who that is.
  if nullif(btrim(coalesce(p_private_reply, '')), '') is distinct from q.private_reply and nullif(btrim(coalesce(p_private_reply, '')), '') is not null then
    perform public.notify_users(array[q.author_id], 'ask', 'The health club replied to your question', '', public.club_link(q.club_id, 'ask'));
  elsif coalesce(p_public, false) and not q.is_public then
    perform public.notify_users(array[q.author_id], 'ask', 'Your question was answered', '', public.club_link(q.club_id, 'ask'));
  end if;
end $$;

create or replace function public.ask_delete(qid bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.health_questions q
   where q.id = qid and (q.author_id = auth.uid() or public.can_run(q.club_id, 'ask'));
$$;

-- ---------------------------------------------------------------------
-- 5. Health tip of the week (text cards, no photos)
-- ---------------------------------------------------------------------
create table public.health_tips (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null default auth.uid(),
  body        text not null check (char_length(btrim(body)) between 3 and 280),
  style       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index health_tips_club_idx on public.health_tips (club_id, created_at desc);
alter table public.health_tips enable row level security;
create policy "tips: everyone reads" on public.health_tips for select to authenticated using (true);
create policy "tips: admin adds" on public.health_tips for insert to authenticated with check (public.can_run(club_id, 'tips'));
create policy "tips: admin edits" on public.health_tips for update to authenticated
  using (public.can_run(club_id, 'tips')) with check (public.can_run(club_id, 'tips'));
create policy "tips: admin deletes" on public.health_tips for delete to authenticated using (public.can_run(club_id, 'tips'));

create or replace function public.notify_tip()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'tip', 'Health tip of the week', left(new.body, 140),
    public.club_link(new.club_id, 'tips'));
  return new;
end $$;
create trigger tips_notify after insert on public.health_tips for each row execute function public.notify_tip();

-- ---------------------------------------------------------------------
-- 6. Photo limit and storage include the Fix-it photos
-- ---------------------------------------------------------------------
create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select (
      (select count(*) from public.showcase_media m join public.showcase_posts p on p.id = m.post_id
        where p.author_id = uid and m.created_at >= public.week_start())
    + (select count(*) from public.news_articles where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.organizations where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.charity_needs where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.quizzes where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.fixit_photos where author_id = uid and created_at >= public.week_start())
  )::int;
$$;
create trigger fixit_photos_weekly_limit before insert on public.fixit_photos
  for each row execute function public.enforce_weekly_images();

create or replace function public.club_bytes_used(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(bytes) from public.showcase_media where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.news_articles where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.organizations where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.charity_needs where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.quizzes where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.fixit_photos where club_id = cid), 0);
$$;
create trigger fixit_photos_storage_limit before insert on public.fixit_photos
  for each row execute function public.check_club_storage();

-- Health & Campus Club gets all five (existing databases; the seed does it for new ones).
update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['fixit', 'clean', 'campaigns', 'ask', 'tips']) as f)
 where slug = 'health-campus';

-- ---------------------------------------------------------------------
-- 7. Safety net: no database function can be called without logging in
-- (01 already does this for new installs; this also covers older ones).
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;

-- >>> sql/07_girls.sql
-- =====================================================================
-- 07: Girls Club: Role models, Scholarships, Safety & support.
-- Run after 06_health_campus.sql.
--
-- Who sees what
--   Role models and scholarships: every logged-in account.
--   Safety & support info and stories: Girls Club members and the
--     club's own admins. Help contacts: everyone.
--   Stories are anonymous, even to the admin (like Ask the health club).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Role models (one photo + an interview)
-- ---------------------------------------------------------------------
create table public.role_models (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  name              text not null check (char_length(btrim(name)) between 2 and 80),
  kind              text not null check (kind in ('teacher', 'student', 'alumna', 'professional')),
  role              text not null check (char_length(btrim(role)) between 2 and 100),
  field             text not null default '' check (char_length(field) <= 40),
  quote             text not null default '' check (char_length(quote) <= 200),
  qa                jsonb not null default '[]'::jsonb,
  photo_path        text not null,
  photo_thumb_path  text not null,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now()
);
create index role_models_club_idx on public.role_models (club_id, created_at desc);

-- The interview: 1 to 8 questions, each { "q": "...", "a": "..." }.
create or replace function public.check_role_model()
returns trigger
language plpgsql set search_path = public
as $$
declare item jsonb;
begin
  if jsonb_typeof(new.qa) <> 'array' or jsonb_array_length(new.qa) not between 1 and 8 then
    raise exception 'Add 1 to 8 interview questions.';
  end if;
  for item in select * from jsonb_array_elements(new.qa) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'q') <> 'string' or jsonb_typeof(item -> 'a') <> 'string'
       or char_length(btrim(item ->> 'q')) not between 2 and 200 or char_length(btrim(item ->> 'a')) not between 1 and 1500 then
      raise exception 'Each question needs a question (up to 200 letters) and an answer (up to 1500).';
    end if;
  end loop;
  new.name := btrim(new.name); new.role := btrim(new.role); new.field := btrim(new.field); new.quote := btrim(new.quote);
  if tg_op = 'INSERT' then new.author_id := auth.uid(); new.created_at := now(); end if;
  return new;
end $$;
create trigger role_models_check before insert or update on public.role_models
  for each row execute function public.check_role_model();

create table public.role_model_inspired (
  model_id    bigint not null references public.role_models (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (model_id, user_id)
);

alter table public.role_models enable row level security;
alter table public.role_model_inspired enable row level security;
create policy "role models: everyone reads" on public.role_models for select to authenticated using (true);
create policy "role models: admin adds" on public.role_models for insert to authenticated
  with check (public.can_run(club_id, 'rolemodels'));
create policy "role models: admin edits" on public.role_models for update to authenticated
  using (public.can_run(club_id, 'rolemodels')) with check (public.can_run(club_id, 'rolemodels'));
create policy "role models: admin deletes" on public.role_models for delete to authenticated
  using (public.can_run(club_id, 'rolemodels'));
revoke update on public.role_models from authenticated, anon;
grant update (name, kind, role, field, quote, qa, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.role_models to authenticated;

create policy "inspired: see own" on public.role_model_inspired for select to authenticated using (user_id = auth.uid());
create policy "inspired: students add" on public.role_model_inspired for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind());
create policy "inspired: take back" on public.role_model_inspired for delete to authenticated using (user_id = auth.uid());
revoke update on public.role_model_inspired from authenticated, anon;

create or replace function public.role_model_counts(cid bigint)
returns table (model_id bigint, inspired bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select m.id, count(i.user_id), coalesce(bool_or(i.user_id = auth.uid()), false)
    from public.role_models m left join public.role_model_inspired i on i.model_id = m.id
   where m.club_id = cid and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   group by m.id;
$$;

create or replace function public.notify_role_model()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'rolemodel', 'New role model: ' || left(new.name, 80),
    left(new.role, 140), public.club_link(new.club_id, 'rolemodels'));
  return new;
end $$;
create trigger role_models_notify after insert on public.role_models for each row execute function public.notify_role_model();

-- Students suggest someone to interview. The admin sees the suggestion, not who sent it.
create table public.role_model_suggestions (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  reason      text not null default '' check (char_length(reason) <= 300),
  created_at  timestamptz not null default now()
);
create or replace function public.prepare_suggestion()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid(); new.created_at := now();
  new.name := btrim(new.name); new.reason := btrim(new.reason);
  if (select count(*) from public.role_model_suggestions where author_id = new.author_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: you can suggest 3 people a day.';
  end if;
  return new;
end $$;
create trigger suggestions_prepare before insert on public.role_model_suggestions
  for each row execute function public.prepare_suggestion();
create or replace function public.notify_suggestion()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_admin_ids(new.club_id, 'rolemodels'), 'rolemodel', 'Role model suggestion: ' || left(new.name, 80),
    left(new.reason, 140), 'club-admin.html#rolemodels-admin');
  return new;
end $$;
create trigger suggestions_notify after insert on public.role_model_suggestions
  for each row execute function public.notify_suggestion();

alter table public.role_model_suggestions enable row level security;
create policy "suggestions: students send" on public.role_model_suggestions for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.club_has(club_id, 'rolemodels'));
revoke select, update, delete on public.role_model_suggestions from authenticated, anon;

create or replace function public.rm_suggestions(cid bigint)
returns table (id bigint, name text, reason text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select s.id, s.name, s.reason, s.created_at from public.role_model_suggestions s
   where s.club_id = cid and public.can_run(cid, 'rolemodels') order by s.created_at desc;
$$;
create or replace function public.rm_suggestion_delete(sid bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.role_model_suggestions s where s.id = sid and public.can_run(s.club_id, 'rolemodels');
$$;

-- ---------------------------------------------------------------------
-- 2. Scholarships (one poster + the details)
-- ---------------------------------------------------------------------
create table public.scholarships (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  title             text not null check (char_length(btrim(title)) between 2 and 120),
  provider          text not null default '' check (char_length(provider) <= 120),
  benefit           text not null default '' check (char_length(benefit) <= 150),
  who_for           text not null default '' check (char_length(who_for) <= 400),
  grades            text not null default '' check (char_length(grades) <= 40),
  deadline          date,
  how_to_apply      text not null default '' check (char_length(how_to_apply) <= 2000),
  documents         text not null default '' check (char_length(documents) <= 1000),
  link              text not null default '' check (char_length(link) <= 500 and (link = '' or link ~* '^https?://[^\s]+$')),
  contact           text not null default '' check (char_length(contact) <= 150),
  photo_path        text not null,
  photo_thumb_path  text not null,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now()
);
create index scholarships_club_idx on public.scholarships (club_id, deadline);

create or replace function public.prepare_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.title := btrim(new.title);
  if tg_op = 'INSERT' then new.author_id := auth.uid(); new.created_at := now(); end if;
  return new;
end $$;
create trigger scholarships_prepare before insert or update on public.scholarships
  for each row execute function public.prepare_scholarship();

create table public.scholarship_saves (
  scholarship_id  bigint not null references public.scholarships (id) on delete cascade,
  user_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reminded        text[] not null default '{}',
  created_at      timestamptz not null default now(),
  primary key (scholarship_id, user_id)
);

alter table public.scholarships enable row level security;
alter table public.scholarship_saves enable row level security;
create policy "scholarships: everyone reads" on public.scholarships for select to authenticated using (true);
create policy "scholarships: admin adds" on public.scholarships for insert to authenticated
  with check (public.can_run(club_id, 'scholarships'));
create policy "scholarships: admin edits" on public.scholarships for update to authenticated
  using (public.can_run(club_id, 'scholarships')) with check (public.can_run(club_id, 'scholarships'));
create policy "scholarships: admin deletes" on public.scholarships for delete to authenticated
  using (public.can_run(club_id, 'scholarships'));
revoke update on public.scholarships from authenticated, anon;
grant update (title, provider, benefit, who_for, grades, deadline, how_to_apply, documents, link, contact,
  photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.scholarships to authenticated;

create policy "saves: see own" on public.scholarship_saves for select to authenticated using (user_id = auth.uid());
create policy "saves: students save" on public.scholarship_saves for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind() and reminded = '{}');
create policy "saves: unsave" on public.scholarship_saves for delete to authenticated using (user_id = auth.uid());
revoke update on public.scholarship_saves from authenticated, anon;

create or replace function public.scholarship_save_counts(cid bigint)
returns table (scholarship_id bigint, saves bigint)
language sql stable security definer set search_path = public
as $$
  select s.id, count(v.user_id) from public.scholarships s left join public.scholarship_saves v on v.scholarship_id = s.id
   where s.club_id = cid and public.can_run(cid, 'scholarships') group by s.id;
$$;

create or replace function public.notify_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'scholarship', 'New scholarship: ' || left(new.title, 100),
    case when new.deadline is null then left(new.benefit, 140) else 'Apply by ' || to_char(new.deadline, 'FMDD Mon YYYY') end,
    public.club_link(new.club_id, 'scholarships'));
  return new;
end $$;
create trigger scholarships_notify after insert on public.scholarships for each row execute function public.notify_scholarship();

-- Deadline reminders for saved scholarships: 7 days and 1 day before.
-- Runs every morning (pg_cron, below) and whenever someone opens the
-- Scholarships tab, so it works even without pg_cron. Each reminder is sent once.
create or replace function public.scholarship_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; today date; sent int := 0;
begin
  select (now() at time zone s.timezone)::date into today from public.app_settings s;
  for r in
    select v.scholarship_id, v.user_id, s.title, s.club_id, s.deadline - today as days_left,
           case when s.deadline - today <= 1 then '1' else '7' end as stage
      from public.scholarship_saves v join public.scholarships s on s.id = v.scholarship_id
     where s.deadline is not null and s.deadline - today between 0 and 7
       and not ((case when s.deadline - today <= 1 then '1' else '7' end) = any (v.reminded))
  loop
    -- Written directly (not notify_users), so the student who opens the tab gets her own reminder too.
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'scholarship',
      case when r.days_left = 0 then 'Last day to apply: ' when r.days_left = 1 then 'Tomorrow is the last day: '
           else r.days_left || ' days left to apply: ' end || left(r.title, 90),
      'You saved this scholarship.', public.club_link(r.club_id, 'scholarships')
      from public.profiles p where p.id = r.user_id and not p.is_disabled;
    update public.scholarship_saves set reminded = reminded || r.stage::text || case when r.stage = '1' then array['7'] else '{}'::text[] end
     where scholarship_id = r.scholarship_id and user_id = r.user_id;
    sent := sent + 1;
  end loop;
  return sent;
end $$;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('kcms-scholarship-reminders', '0 4 * * *', 'select public.scholarship_reminders()');
exception when others then
  raise notice 'pg_cron is not available: scholarship reminders will be sent when students open the Scholarships tab.';
end $$;

-- ---------------------------------------------------------------------
-- 3. Safety & support (text only, no photos)
-- ---------------------------------------------------------------------
-- Who may see the support pages of a club.
create or replace function public.can_see_support(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.club_has(cid, 'support')
     and (public.is_member(cid) or cid = public.my_club())
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled);
$$;

-- 3a. Info cards written by the admin: rights, body and health, staying safe, feeling well.
create table public.support_posts (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null default auth.uid(),
  topic       text not null check (topic in ('rights', 'body', 'safety', 'wellbeing')),
  title       text not null check (char_length(btrim(title)) between 3 and 100),
  body        text not null check (char_length(btrim(body)) between 10 and 3000),
  pinned      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index support_posts_club_idx on public.support_posts (club_id, created_at desc);
alter table public.support_posts enable row level security;
create policy "support posts: members read" on public.support_posts for select to authenticated using (public.can_see_support(club_id));
create policy "support posts: admin adds" on public.support_posts for insert to authenticated with check (public.can_run(club_id, 'support'));
create policy "support posts: admin edits" on public.support_posts for update to authenticated
  using (public.can_run(club_id, 'support')) with check (public.can_run(club_id, 'support'));
create policy "support posts: admin deletes" on public.support_posts for delete to authenticated using (public.can_run(club_id, 'support'));
revoke update on public.support_posts from authenticated, anon;
grant update (topic, title, body, pinned) on public.support_posts to authenticated;

create or replace function public.notify_support_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'support', 'New in Safety & support: ' || left(new.title, 100), '',
    public.club_link(new.club_id, 'support'));
  return new;
end $$;
create trigger support_posts_notify after insert on public.support_posts for each row execute function public.notify_support_post();

-- 3b. Help contacts: who to talk to. Everyone can read them.
create table public.support_contacts (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  detail      text not null default '' check (char_length(detail) <= 80),
  note        text not null default '' check (char_length(note) <= 150),
  urgent      boolean not null default false,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.support_contacts enable row level security;
create policy "contacts: everyone reads" on public.support_contacts for select to authenticated using (true);
create policy "contacts: admin adds" on public.support_contacts for insert to authenticated with check (public.can_run(club_id, 'support'));
create policy "contacts: admin edits" on public.support_contacts for update to authenticated
  using (public.can_run(club_id, 'support')) with check (public.can_run(club_id, 'support'));
create policy "contacts: admin deletes" on public.support_contacts for delete to authenticated using (public.can_run(club_id, 'support'));
revoke update on public.support_contacts from authenticated, anon;
grant update (name, detail, note, urgent, position) on public.support_contacts to authenticated;

-- Starting contacts (the admin should put real names in). Used by 99 and by
-- existing databases.
create or replace function public.seed_support_contacts(cid bigint)
returns void
language sql security definer set search_path = public
as $$
  insert into public.support_contacts (club_id, name, detail, note, urgent, position)
  select cid, v.name, v.detail, v.note, v.urgent, v.position
    from (values
      ('A female teacher you trust', 'At school, any day', 'You can bring a friend with you.', false, 1),
      ('School director''s office', 'Main school building', 'For anything that needs the school to act.', false, 2),
      ('EWLA free help line', '7711', 'Free call. Legal help and advice for women and girls, in Tigrigna, Amharic and Afan Oromo.', false, 3),
      ('Police', '991', 'If you are in danger right now.', true, 4)
    ) as v (name, detail, note, urgent, position)
   where not exists (select 1 from public.support_contacts c where c.club_id = cid);
$$;
revoke execute on function public.seed_support_contacts(bigint) from public, anon, authenticated;

-- 3c. Stories and private messages, anonymous even to the admin.
--   good    = something good that happened (can be shared)
--   faced   = something I faced (can be shared, names removed)
--   talk    = just for the trusted adult; never shared
create table public.support_stories (
  id              bigint generated always as identity primary key,
  club_id         bigint not null references public.clubs (id) on delete cascade,
  author_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('good', 'faced', 'talk')),
  body            text not null check (char_length(btrim(body)) between 10 and 2000),
  shared_body     text check (char_length(shared_body) <= 2000),
  shared_at       timestamptz,
  private_reply   text check (char_length(private_reply) <= 1500),
  replied_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index support_stories_club_idx on public.support_stories (club_id, created_at desc);

create or replace function public.prepare_story()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid(); new.created_at := now(); new.body := btrim(new.body);
  new.shared_body := null; new.shared_at := null; new.private_reply := null; new.replied_at := null;
  if (select count(*) from public.support_stories where author_id = new.author_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: you can send 3 messages a day.';
  end if;
  return new;
end $$;
create trigger stories_prepare before insert on public.support_stories
  for each row execute function public.prepare_story();

-- The admin is told something arrived, never what it says (it may show on a lock screen).
create or replace function public.notify_story()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_admin_ids(new.club_id, 'support'), 'support',
    case new.kind when 'talk' then 'Someone wants to talk' else 'New story for Safety & support' end,
    'Open the inbox to read it.', 'club-admin.html#support-admin');
  return new;
end $$;
create trigger stories_notify after insert on public.support_stories
  for each row execute function public.notify_story();

alter table public.support_stories enable row level security;
create policy "stories: members send" on public.support_stories for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.is_member(club_id) and public.club_has(club_id, 'support'));
revoke select, update, delete on public.support_stories from authenticated, anon;

create table public.story_hearts (
  story_id    bigint not null references public.support_stories (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  primary key (story_id, user_id)
);
create or replace function public.can_heart(sid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.support_stories s where s.id = sid and s.shared_at is not null and public.can_see_support(s.club_id));
$$;
alter table public.story_hearts enable row level security;
create policy "hearts: see own" on public.story_hearts for select to authenticated using (user_id = auth.uid());
create policy "hearts: add" on public.story_hearts for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind() and public.can_heart(story_id));
create policy "hearts: take back" on public.story_hearts for delete to authenticated using (user_id = auth.uid());
revoke update on public.story_hearts from authenticated, anon;

-- Shared stories, for members. Never says who wrote it.
create or replace function public.support_feed(cid bigint)
returns table (id bigint, kind text, body text, shared_at timestamptz, hearts bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select s.id, s.kind, s.shared_body, s.shared_at,
         (select count(*) from public.story_hearts h where h.story_id = s.id),
         exists (select 1 from public.story_hearts h where h.story_id = s.id and h.user_id = auth.uid())
    from public.support_stories s
   where s.club_id = cid and s.shared_at is not null and public.can_see_support(cid)
   order by s.shared_at desc;
$$;

create or replace function public.my_support_stories(cid bigint)
returns table (id bigint, kind text, body text, shared boolean, private_reply text, created_at timestamptz, replied_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select s.id, s.kind, s.body, s.shared_at is not null, s.private_reply, s.created_at, s.replied_at
    from public.support_stories s where s.club_id = cid and s.author_id = auth.uid()
   order by s.created_at desc;
$$;

-- The admin's inbox: what was written, never who wrote it.
-- Messages nobody acted on are cleared after 60 days.
create or replace function public.support_inbox(cid bigint)
returns table (id bigint, kind text, body text, shared_body text, shared_at timestamptz, private_reply text,
               created_at timestamptz, replied_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_run(cid, 'support') then return; end if;
  delete from public.support_stories s
   where s.club_id = cid and s.shared_at is null and s.private_reply is null and s.created_at < now() - interval '60 days';
  return query
    select s.id, s.kind, s.body, s.shared_body, s.shared_at, s.private_reply, s.created_at, s.replied_at
      from public.support_stories s where s.club_id = cid
     order by (s.shared_at is null and s.private_reply is null) desc, (s.kind = 'talk') desc, s.created_at desc;
end $$;

-- Share a story (with names taken out) and/or reply privately to the writer.
create or replace function public.support_review(sid bigint, p_shared_body text, p_share boolean, p_private_reply text)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.support_stories; reply text := nullif(btrim(coalesce(p_private_reply, '')), ''); shared text := nullif(btrim(coalesce(p_shared_body, '')), '');
begin
  select * into s from public.support_stories where id = sid;
  if s.id is null or not public.can_run(s.club_id, 'support') then raise exception 'Not allowed'; end if;
  if char_length(coalesce(shared, '')) > 2000 or char_length(coalesce(reply, '')) > 1500 then raise exception 'Too long'; end if;
  if coalesce(p_share, false) and s.kind = 'talk' then raise exception 'Private messages are never shared.'; end if;
  if coalesce(p_share, false) and char_length(coalesce(shared, '')) < 10 then raise exception 'Write the story as it should be shared.'; end if;
  update public.support_stories set
    shared_body = case when coalesce(p_share, false) then shared else null end,
    shared_at = case when coalesce(p_share, false) then coalesce(s.shared_at, now()) else null end,
    private_reply = reply,
    replied_at = case when reply is distinct from s.private_reply then now() else s.replied_at end
   where id = sid;
  if reply is not null and reply is distinct from s.private_reply then
    perform public.notify_users(array[s.author_id], 'support', 'The Girls Club replied to you', '', public.club_link(s.club_id, 'support'));
  elsif coalesce(p_share, false) and s.shared_at is null then
    perform public.notify_users(array[s.author_id], 'support', 'Your story was shared', 'Thank you for helping other girls.', public.club_link(s.club_id, 'support'));
  end if;
end $$;

create or replace function public.support_delete(sid bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.support_stories s where s.id = sid and (s.author_id = auth.uid() or public.can_run(s.club_id, 'support'));
$$;

-- ---------------------------------------------------------------------
-- 4. Photo limit and storage include role model photos and scholarship posters
-- ---------------------------------------------------------------------
create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select (
      (select count(*) from public.showcase_media m join public.showcase_posts p on p.id = m.post_id
        where p.author_id = uid and m.created_at >= public.week_start())
    + (select count(*) from public.news_articles where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.organizations where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.charity_needs where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.quizzes where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.fixit_photos where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.role_models where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.scholarships where author_id = uid and created_at >= public.week_start())
  )::int;
$$;
create trigger role_models_weekly_limit before insert or update of photo_path on public.role_models
  for each row execute function public.enforce_weekly_images();
create trigger scholarships_weekly_limit before insert or update of photo_path on public.scholarships
  for each row execute function public.enforce_weekly_images();

create or replace function public.club_bytes_used(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(bytes) from public.showcase_media where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.news_articles where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.organizations where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.charity_needs where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.quizzes where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.fixit_photos where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.role_models where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.scholarships where club_id = cid), 0);
$$;
create trigger role_models_storage_limit before insert or update of bytes on public.role_models
  for each row execute function public.check_club_storage();
create trigger scholarships_storage_limit before insert or update of bytes on public.scholarships
  for each row execute function public.check_club_storage();

-- Girls Club gets all three (existing databases; the seed does it for new ones).
update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['rolemodels', 'scholarships', 'support']) as f)
 where slug = 'girls';
select public.seed_support_contacts(id) from public.clubs where slug = 'girls';

-- ---------------------------------------------------------------------
-- 5. Safety net: no database function can be called without logging in.
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;

-- >>> sql/08_sport.sql
-- =====================================================================
-- 08: Sport Club: football (teams, players, competitions, matches,
--     line-ups, match events, ratings) and field & equipment requests.
-- Run after 07_girls.sql.
--
-- Everything about football is readable by every logged-in account and
-- written only by a login that runs "football". The admin has full
-- control: any score, status, line-up, rating or man of the match.
-- Requests: students ask; the "facilities" login approves.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Teams and players (added by the admin)
-- ---------------------------------------------------------------------
create table public.sport_teams (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 60),
  short_name  text not null check (char_length(btrim(short_name)) between 1 and 5),
  gender      text not null default 'boys' check (gender in ('boys', 'girls', 'mixed')),
  color       text not null default '#2f5bea' check (color ~ '^#[0-9a-fA-F]{6}$'),
  color2      text not null default '#ffffff' check (color2 ~ '^#[0-9a-fA-F]{6}$'),
  note        text not null default '' check (char_length(note) <= 200),
  created_at  timestamptz not null default now()
);
create index sport_teams_club_idx on public.sport_teams (club_id);

create table public.sport_players (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  team_id      bigint not null references public.sport_teams (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 2 and 60),
  number       int check (number between 0 and 99),
  position     text not null default 'MF' check (position in ('GK', 'DF', 'MF', 'FW')),
  detail       text not null default '' check (char_length(detail) <= 4),
  role         text not null default 'player' check (role in ('captain', 'vice', 'player')),
  status       text not null default 'available' check (status in ('available', 'doubtful', 'injured', 'suspended', 'unavailable')),
  status_note  text not null default '' check (char_length(status_note) <= 120),
  grade        text not null default '' check (char_length(grade) <= 10),
  created_at   timestamptz not null default now()
);
create index sport_players_team_idx on public.sport_players (team_id);
create unique index sport_players_number_idx on public.sport_players (team_id, number) where number is not null;

-- A player belongs to a team of the same club.
create or replace function public.check_sport_player()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.sport_teams t where t.id = new.team_id and t.club_id = new.club_id) then
    raise exception 'That team is not in this club.';
  end if;
  new.name := btrim(new.name); new.detail := upper(btrim(new.detail));
  return new;
end $$;
create trigger sport_players_check before insert or update on public.sport_players
  for each row execute function public.check_sport_player();

-- ---------------------------------------------------------------------
-- 2. Competitions (league, knockout, or groups then knockout)
-- ---------------------------------------------------------------------
create table public.sport_competitions (
  id              bigint generated always as identity primary key,
  club_id         bigint not null references public.clubs (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 2 and 80),
  season          text not null default '' check (char_length(season) <= 20),
  gender          text not null default 'boys' check (gender in ('boys', 'girls', 'mixed')),
  format          text not null default 'knockout' check (format in ('league', 'knockout', 'groups')),
  points_win      int not null default 3 check (points_win between 0 and 10),
  points_draw     int not null default 1 check (points_draw between 0 and 10),
  points_loss     int not null default 0 check (points_loss between 0 and 10),
  tiebreak        text not null default 'goal_difference' check (tiebreak in ('goal_difference', 'head_to_head')),
  status          text not null default 'upcoming' check (status in ('upcoming', 'running', 'finished')),
  winner_team_id  bigint references public.sport_teams (id) on delete set null,
  description     text not null default '' check (char_length(description) <= 500),
  created_at      timestamptz not null default now()
);
create index sport_competitions_club_idx on public.sport_competitions (club_id, created_at desc);

create table public.sport_competition_teams (
  competition_id  bigint not null references public.sport_competitions (id) on delete cascade,
  team_id         bigint not null references public.sport_teams (id) on delete cascade,
  group_name      text not null default '' check (char_length(group_name) <= 20),
  adjust_points   int not null default 0 check (adjust_points between -99 and 99),
  primary key (competition_id, team_id)
);

-- ---------------------------------------------------------------------
-- 3. Matches, line-ups and events
-- ---------------------------------------------------------------------
create table public.sport_matches (
  id              bigint generated always as identity primary key,
  club_id         bigint not null references public.clubs (id) on delete cascade,
  competition_id  bigint references public.sport_competitions (id) on delete cascade,
  stage           text not null default '' check (char_length(stage) <= 40),
  stage_kind      text not null default 'league' check (stage_kind in ('league', 'group', 'knockout', 'friendly')),
  round_no        int not null default 1 check (round_no between 1 and 99),
  slot            int check (slot between 0 and 255),
  home_team_id    bigint references public.sport_teams (id) on delete set null,
  away_team_id    bigint references public.sport_teams (id) on delete set null,
  home_label      text not null default '' check (char_length(home_label) <= 40),
  away_label      text not null default '' check (char_length(away_label) <= 40),
  kickoff         timestamptz,
  venue           text not null default '' check (char_length(venue) <= 80),
  status          text not null default 'scheduled' check (status in ('scheduled', 'live', 'half_time', 'finished', 'postponed', 'cancelled')),
  minute          int check (minute between 0 and 150),
  home_score      int not null default 0 check (home_score between 0 and 99),
  away_score      int not null default 0 check (away_score between 0 and 99),
  auto_score      boolean not null default true,
  home_pens       int check (home_pens between 0 and 50),
  away_pens       int check (away_pens between 0 and 50),
  decided         text not null default 'normal' check (decided in ('normal', 'extra_time', 'penalties', 'walkover')),
  winner_team_id  bigint references public.sport_teams (id) on delete set null,
  home_formation  text not null default '4-4-2' check (char_length(home_formation) <= 12),
  away_formation  text not null default '4-4-2' check (char_length(away_formation) <= 12),
  motm_player_id  bigint references public.sport_players (id) on delete set null,
  referee         text not null default '' check (char_length(referee) <= 60),
  notes           text not null default '' check (char_length(notes) <= 1000),
  updated_at      timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  check (home_team_id is null or away_team_id is null or home_team_id <> away_team_id)
);
create index sport_matches_club_idx on public.sport_matches (club_id, kickoff);
create index sport_matches_comp_idx on public.sport_matches (competition_id, round_no, slot);

create table public.sport_lineups (
  match_id   bigint not null references public.sport_matches (id) on delete cascade,
  player_id  bigint not null references public.sport_players (id) on delete cascade,
  team_id    bigint not null references public.sport_teams (id) on delete cascade,
  starter    boolean not null default true,
  x          numeric(5, 2) check (x between 0 and 100),
  y          numeric(5, 2) check (y between 0 and 100),
  shirt      int check (shirt between 0 and 99),
  captain    boolean not null default false,
  rating     numeric(3, 1) check (rating between 1 and 10),
  minutes    int check (minutes between 0 and 150),
  primary key (match_id, player_id)
);
create index sport_lineups_player_idx on public.sport_lineups (player_id);

create table public.sport_events (
  id          bigint generated always as identity primary key,
  match_id    bigint not null references public.sport_matches (id) on delete cascade,
  team_id     bigint not null references public.sport_teams (id) on delete cascade,
  kind        text not null check (kind in ('goal', 'pen_goal', 'own_goal', 'pen_miss', 'yellow', 'second_yellow', 'red', 'sub', 'injury', 'note')),
  minute      int not null default 0 check (minute between 0 and 150),
  added       int not null default 0 check (added between 0 and 30),
  player_id   bigint references public.sport_players (id) on delete set null,   -- scorer / booked / coming on
  player2_id  bigint references public.sport_players (id) on delete set null,   -- assist / going off
  note        text not null default '' check (char_length(note) <= 140),
  created_at  timestamptz not null default now()
);
create index sport_events_match_idx on public.sport_events (match_id, minute);

create or replace function public.sport_match_club(mid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.sport_matches where id = mid; $$;

-- Matches: teams and competition belong to the club; keep updated_at;
-- with auto_score on, the score is counted from the goal events.
create or replace function public.prepare_sport_match()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.competition_id is not null and not exists (select 1 from public.sport_competitions c where c.id = new.competition_id and c.club_id = new.club_id) then
    raise exception 'That competition is not in this club.';
  end if;
  if exists (select 1 from public.sport_teams t where t.id in (new.home_team_id, new.away_team_id) and t.club_id <> new.club_id) then
    raise exception 'That team is not in this club.';
  end if;
  if new.motm_player_id is not null and not exists (
       select 1 from public.sport_players p where p.id = new.motm_player_id and p.team_id in (new.home_team_id, new.away_team_id)) then
    raise exception 'Man of the match must play for one of the two teams.';
  end if;
  if new.auto_score and tg_op = 'UPDATE' then
    select coalesce(sum(case when (e.kind in ('goal', 'pen_goal') and e.team_id = new.home_team_id) or (e.kind = 'own_goal' and e.team_id = new.away_team_id) then 1 else 0 end), 0),
           coalesce(sum(case when (e.kind in ('goal', 'pen_goal') and e.team_id = new.away_team_id) or (e.kind = 'own_goal' and e.team_id = new.home_team_id) then 1 else 0 end), 0)
      into new.home_score, new.away_score
      from public.sport_events e where e.match_id = new.id;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger sport_matches_prepare before insert or update on public.sport_matches
  for each row execute function public.prepare_sport_match();

-- Line-ups and events: the player plays for that team, and the team is in the match.
create or replace function public.check_sport_match_row()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare m public.sport_matches;
begin
  select * into m from public.sport_matches where id = new.match_id;
  if new.team_id is distinct from m.home_team_id and new.team_id is distinct from m.away_team_id then
    raise exception 'That team is not playing in this match.';
  end if;
  if tg_table_name = 'sport_lineups' then
    if not exists (select 1 from public.sport_players p where p.id = new.player_id and p.team_id = new.team_id) then
      raise exception 'That player is not in this team.';
    end if;
  else
    if new.player_id is not null and not exists (select 1 from public.sport_players p where p.id = new.player_id and p.team_id = new.team_id) then
      raise exception 'That player is not in this team.';
    end if;
    if new.player2_id is not null and not exists (select 1 from public.sport_players p where p.id = new.player2_id and p.team_id = new.team_id) then
      raise exception 'That player is not in this team.';
    end if;
  end if;
  return new;
end $$;
create trigger sport_lineups_check before insert or update on public.sport_lineups
  for each row execute function public.check_sport_match_row();
create trigger sport_events_check before insert or update on public.sport_events
  for each row execute function public.check_sport_match_row();

-- When goal events change, recount the score (only if auto_score is on).
create or replace function public.sport_events_rescore()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare mid bigint := coalesce(new.match_id, old.match_id);
begin
  update public.sport_matches set auto_score = auto_score where id = mid and auto_score;
  return null;
end $$;
create trigger sport_events_rescore after insert or update or delete on public.sport_events
  for each row execute function public.sport_events_rescore();

-- Knockout: when a match finishes, its winner goes into the next round
-- (round_no + 1, slot / 2; even slots play at home). The admin can still
-- change any match by hand.
create or replace function public.sport_match_winner(m public.sport_matches)
returns bigint
language sql immutable
as $$
  select case
    when m.winner_team_id is not null then m.winner_team_id
    when m.home_score > m.away_score then m.home_team_id
    when m.away_score > m.home_score then m.away_team_id
    when coalesce(m.home_pens, 0) > coalesce(m.away_pens, 0) then m.home_team_id
    when coalesce(m.away_pens, 0) > coalesce(m.home_pens, 0) then m.away_team_id
    else null end;
$$;

create or replace function public.sport_advance_winner()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare w bigint;
begin
  if new.stage_kind <> 'knockout' or new.slot is null or new.competition_id is null or new.status <> 'finished' then return null; end if;
  w := public.sport_match_winner(new);
  if w is null then return null; end if;
  update public.sport_matches n set
      home_team_id = case when new.slot % 2 = 0 then w else n.home_team_id end,
      away_team_id = case when new.slot % 2 = 1 then w else n.away_team_id end
   where n.competition_id = new.competition_id and n.stage_kind = 'knockout'
     and n.round_no = new.round_no + 1 and n.slot = new.slot / 2 and n.status not in ('finished', 'live', 'half_time')
     and (case when new.slot % 2 = 0 then n.home_team_id else n.away_team_id end) is distinct from w
     and (case when new.slot % 2 = 0 then n.away_team_id else n.home_team_id end) is distinct from w;
  return null;
end $$;
create trigger sport_matches_advance after insert or update on public.sport_matches
  for each row execute function public.sport_advance_winner();

-- Full time: tell the Sport Club members once.
create or replace function public.notify_sport_result()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare h text; a text;
begin
  if new.status = 'finished' and old.status is distinct from 'finished' then
    select short_name into h from public.sport_teams where id = new.home_team_id;
    select short_name into a from public.sport_teams where id = new.away_team_id;
    perform public.notify_users(public.club_member_ids(new.club_id), 'sport',
      'Full time: ' || coalesce(h, '?') || ' ' || new.home_score || '–' || new.away_score || ' ' || coalesce(a, '?')
        || case when new.home_pens is not null and new.away_pens is not null then ' (' || new.home_pens || '–' || new.away_pens || ' pens)' else '' end,
      left(new.stage, 140), 'club.html?c=' || (select slug from public.clubs where id = new.club_id) || '&m=' || new.id || '#matches');
  end if;
  return null;
end $$;
create trigger sport_matches_notify after update of status on public.sport_matches
  for each row execute function public.notify_sport_result();

-- ---------------------------------------------------------------------
-- 4. Security: everyone reads football; the football login writes it
-- ---------------------------------------------------------------------
alter table public.sport_teams enable row level security;
alter table public.sport_players enable row level security;
alter table public.sport_competitions enable row level security;
alter table public.sport_competition_teams enable row level security;
alter table public.sport_matches enable row level security;
alter table public.sport_lineups enable row level security;
alter table public.sport_events enable row level security;

create or replace function public.sport_comp_club(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.sport_competitions where id = cid; $$;

create policy "teams: everyone reads" on public.sport_teams for select to authenticated using (true);
create policy "teams: admin writes" on public.sport_teams for all to authenticated
  using (public.can_run(club_id, 'football')) with check (public.can_run(club_id, 'football'));
create policy "players: everyone reads" on public.sport_players for select to authenticated using (true);
create policy "players: admin writes" on public.sport_players for all to authenticated
  using (public.can_run(club_id, 'football')) with check (public.can_run(club_id, 'football'));
create policy "competitions: everyone reads" on public.sport_competitions for select to authenticated using (true);
create policy "competitions: admin writes" on public.sport_competitions for all to authenticated
  using (public.can_run(club_id, 'football')) with check (public.can_run(club_id, 'football'));
create policy "competition teams: everyone reads" on public.sport_competition_teams for select to authenticated using (true);
create policy "competition teams: admin writes" on public.sport_competition_teams for all to authenticated
  using (public.can_run(public.sport_comp_club(competition_id), 'football'))
  with check (public.can_run(public.sport_comp_club(competition_id), 'football')
    and exists (select 1 from public.sport_teams t where t.id = team_id and t.club_id = public.sport_comp_club(competition_id)));
create policy "matches: everyone reads" on public.sport_matches for select to authenticated using (true);
create policy "matches: admin writes" on public.sport_matches for all to authenticated
  using (public.can_run(club_id, 'football')) with check (public.can_run(club_id, 'football'));
create policy "lineups: everyone reads" on public.sport_lineups for select to authenticated using (true);
create policy "lineups: admin writes" on public.sport_lineups for all to authenticated
  using (public.can_run(public.sport_match_club(match_id), 'football')) with check (public.can_run(public.sport_match_club(match_id), 'football'));
create policy "events: everyone reads" on public.sport_events for select to authenticated using (true);
create policy "events: admin writes" on public.sport_events for all to authenticated
  using (public.can_run(public.sport_match_club(match_id), 'football')) with check (public.can_run(public.sport_match_club(match_id), 'football'));

-- Nobody moves rows to another club.
revoke update on public.sport_teams, public.sport_players, public.sport_competitions, public.sport_matches from authenticated, anon;
grant update (name, short_name, gender, color, color2, note) on public.sport_teams to authenticated;
grant update (team_id, name, number, position, detail, role, status, status_note, grade) on public.sport_players to authenticated;
grant update (name, season, gender, format, points_win, points_draw, points_loss, tiebreak, status, winner_team_id, description) on public.sport_competitions to authenticated;
grant update (competition_id, stage, stage_kind, round_no, slot, home_team_id, away_team_id, home_label, away_label, kickoff, venue, status, minute,
              home_score, away_score, auto_score, home_pens, away_pens, decided, winner_team_id, home_formation, away_formation, motm_player_id, referee, notes)
  on public.sport_matches to authenticated;

-- ---------------------------------------------------------------------
-- 5. Field and equipment requests
-- ---------------------------------------------------------------------
create table public.sport_equipment (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 60),
  total       int not null default 1 check (total between 0 and 999),
  note        text not null default '' check (char_length(note) <= 120),
  created_at  timestamptz not null default now()
);
alter table public.sport_equipment enable row level security;
create policy "equipment: everyone reads" on public.sport_equipment for select to authenticated using (true);
create policy "equipment: admin writes" on public.sport_equipment for all to authenticated
  using (public.can_run(club_id, 'facilities')) with check (public.can_run(club_id, 'facilities'));

create table public.sport_requests (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('field', 'equipment')),
  purpose     text not null check (char_length(btrim(purpose)) between 3 and 200),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  items       jsonb not null default '[]'::jsonb,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled', 'returned')),
  admin_note  text not null default '' check (char_length(admin_note) <= 300),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours')
);
create index sport_requests_club_idx on public.sport_requests (club_id, starts_at);

create or replace function public.prepare_sport_request()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare item jsonb;
begin
  new.author_id := auth.uid(); new.created_at := now(); new.status := 'pending'; new.admin_note := ''; new.decided_at := null;
  new.purpose := btrim(new.purpose);
  if new.starts_at < now() - interval '1 hour' then raise exception 'That time has already passed.'; end if;
  if new.starts_at > now() + interval '60 days' then raise exception 'Requests can be up to 60 days ahead.'; end if;
  if new.kind = 'field' then new.items := '[]'::jsonb;
  else
    if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) not between 1 and 20 then raise exception 'Choose what you need.'; end if;
    for item in select * from jsonb_array_elements(new.items) loop
      if not exists (select 1 from public.sport_equipment e where e.id = (item ->> 'id')::bigint and e.club_id = new.club_id)
         or coalesce((item ->> 'qty')::int, 0) not between 1 and 99 then
        raise exception 'Choose what you need.';
      end if;
    end loop;
  end if;
  if (select count(*) from public.sport_requests where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Daily limit: you can send 5 requests a day.';
  end if;
  return new;
end $$;
create trigger sport_requests_prepare before insert on public.sport_requests
  for each row execute function public.prepare_sport_request();

create or replace function public.notify_sport_request()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_admin_ids(new.club_id, 'facilities'), 'request',
    case new.kind when 'field' then 'Field request' else 'Equipment request' end || ': ' || left(new.purpose, 90),
    to_char(new.starts_at at time zone (select timezone from public.app_settings), 'Dy DD Mon, HH24:MI'), 'club-admin.html#facilities-admin');
  return new;
end $$;
create trigger sport_requests_notify after insert on public.sport_requests
  for each row execute function public.notify_sport_request();

alter table public.sport_requests enable row level security;
create policy "requests: own or admin" on public.sport_requests for select to authenticated
  using (author_id = auth.uid() or public.can_run(club_id, 'facilities'));
create policy "requests: students and club admins ask" on public.sport_requests for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.club_has(club_id, 'facilities'));
revoke update, delete on public.sport_requests from authenticated, anon;

-- How many of each item are free in a time window (approved, not yet returned).
create or replace function public.equipment_free(cid bigint, p_from timestamptz, p_to timestamptz, skip_request bigint default null)
returns table (id bigint, name text, total int, free int, note text)
language sql stable security definer set search_path = public
as $$
  select e.id, e.name, e.total,
         greatest(0, e.total - coalesce((
           select sum((i ->> 'qty')::int) from public.sport_requests r, jsonb_array_elements(r.items) i
            where r.club_id = cid and r.kind = 'equipment' and r.status = 'approved' and r.id is distinct from skip_request
              and (i ->> 'id')::bigint = e.id and r.starts_at < p_to and r.ends_at > p_from), 0))::int,
         e.note
    from public.sport_equipment e
   where e.club_id = cid and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   order by e.name;
$$;

-- Approved field times, for everyone's calendar (no names).
create or replace function public.field_bookings(cid bigint, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz, purpose text)
language sql stable security definer set search_path = public
as $$
  select r.starts_at, r.ends_at, r.purpose from public.sport_requests r
   where r.club_id = cid and r.kind = 'field' and r.status = 'approved' and r.starts_at < p_to and r.ends_at > p_from
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   order by r.starts_at;
$$;

-- The admin's list, with who asked.
create or replace function public.sport_requests_admin(cid bigint)
returns table (id bigint, kind text, purpose text, starts_at timestamptz, ends_at timestamptz, items jsonb, status text, admin_note text,
               created_at timestamptz, decided_at timestamptz, full_name text, grade text, username text)
language sql stable security definer set search_path = public
as $$
  select r.id, r.kind, r.purpose, r.starts_at, r.ends_at, r.items, r.status, r.admin_note, r.created_at, r.decided_at, p.full_name, p.grade, p.username
    from public.sport_requests r join public.profiles p on p.id = r.author_id
   where r.club_id = cid and public.can_run(cid, 'facilities')
   order by (r.status = 'pending') desc, r.starts_at desc;
$$;

-- Approve / decline / mark returned. Approving checks the field is free
-- and there is enough equipment.
create or replace function public.sport_request_decide(rid bigint, p_status text, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare r public.sport_requests; item jsonb; free int;
begin
  select * into r from public.sport_requests where id = rid;
  if r.id is null or not public.can_run(r.club_id, 'facilities') then raise exception 'Not allowed'; end if;
  if p_status not in ('approved', 'declined', 'returned', 'pending') then raise exception 'Unknown status'; end if;
  if char_length(coalesce(p_note, '')) > 300 then raise exception 'Too long'; end if;
  if p_status = 'returned' and (r.kind <> 'equipment' or r.status <> 'approved') then raise exception 'Only approved equipment can be returned.'; end if;
  if p_status = 'approved' then
    if r.kind = 'field' and exists (select 1 from public.sport_requests o where o.club_id = r.club_id and o.kind = 'field' and o.status = 'approved'
                                      and o.id <> r.id and o.starts_at < r.ends_at and o.ends_at > r.starts_at) then
      raise exception 'The field is already booked at that time.';
    end if;
    if r.kind = 'equipment' then
      for item in select * from jsonb_array_elements(r.items) loop
        select f.free into free from public.equipment_free(r.club_id, r.starts_at, r.ends_at, r.id) f where f.id = (item ->> 'id')::bigint;
        if coalesce(free, 0) < (item ->> 'qty')::int then
          raise exception 'Not enough % free at that time (% left).', (select name from public.sport_equipment where id = (item ->> 'id')::bigint), coalesce(free, 0);
        end if;
      end loop;
    end if;
  end if;
  update public.sport_requests set status = p_status, admin_note = btrim(coalesce(p_note, '')),
         decided_at = case when p_status = 'pending' then null else now() end
   where id = rid;
  if p_status in ('approved', 'declined') and p_status is distinct from r.status then
    perform public.notify_users(array[r.author_id], 'request',
      case p_status when 'approved' then 'Approved: ' else 'Not approved: ' end || left(r.purpose, 100),
      left(coalesce(nullif(btrim(p_note), ''), to_char(r.starts_at at time zone (select timezone from public.app_settings), 'Dy DD Mon, HH24:MI')), 140),
      public.club_link(r.club_id, 'requests'));
  end if;
end $$;

-- The student cancels her or his own request before it starts.
create or replace function public.sport_request_cancel(rid bigint)
returns void
language sql security definer set search_path = public
as $$
  update public.sport_requests set status = 'cancelled', decided_at = now()
   where id = rid and author_id = auth.uid() and status in ('pending', 'approved') and starts_at > now();
$$;

-- Sport Club gets both (existing databases; the seed does it for new ones).
update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['football', 'facilities']) as f)
 where slug = 'sport';

-- ---------------------------------------------------------------------
-- 6. Safety net: no database function can be called without logging in.
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;

-- >>> sql/09_tournament.sql
-- =====================================================================
-- 09: Tournaments: two-leg knockout ties, third-place match, the draw,
--     predictions game, fans' man of the match vote, end-of-tournament
--     awards. Run after 08_sport.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Competition and match settings
-- ---------------------------------------------------------------------
alter table public.sport_competitions
  add column third_place boolean not null default false,
  add column ko_legs int not null default 1 check (ko_legs between 1 and 2),
  add column settings jsonb not null default '{}'::jsonb,
  add column draw jsonb not null default '[]'::jsonb,
  add column draw_at timestamptz,
  add column finished_at timestamptz;
grant update (third_place, ko_legs, settings, draw, draw_at, finished_at) on public.sport_competitions to authenticated;

alter table public.sport_matches add column leg int not null default 1 check (leg between 1 and 2);
grant update (leg) on public.sport_matches to authenticated;

-- ---------------------------------------------------------------------
-- 2. Knockout advancing, now with two legs and a third-place match
--    Two legs: the tie is decided on aggregate after leg 2 (penalties of
--    leg 2 if level). The winner goes to round + 1, slot / 2 (both legs of
--    the next tie when it has two). In a round of two ties (semi-finals)
--    the losers go to round + 1, slot 1: the third-place match.
-- ---------------------------------------------------------------------
create or replace function public.sport_advance_winner()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  w bigint; l bigint; first public.sport_matches; th boolean;
  ah int; aa int;
begin
  if new.stage_kind <> 'knockout' or new.slot is null or new.competition_id is null or new.status <> 'finished' then return null; end if;
  if new.leg = 1 and exists (select 1 from public.sport_matches s where s.competition_id = new.competition_id and s.stage_kind = 'knockout'
                              and s.round_no = new.round_no and s.slot = new.slot and s.leg = 2) then
    return null;                                    -- wait for the second leg
  end if;
  if new.leg = 2 then
    select * into first from public.sport_matches s where s.competition_id = new.competition_id and s.stage_kind = 'knockout'
       and s.round_no = new.round_no and s.slot = new.slot and s.leg = 1;
    if first.id is null or first.status <> 'finished' then return null; end if;
    ah := first.home_score + new.away_score;        -- leg 1 home team's total
    aa := first.away_score + new.home_score;
    w := coalesce(new.winner_team_id,
           case when ah > aa then first.home_team_id when aa > ah then first.away_team_id
                when coalesce(new.home_pens, 0) > coalesce(new.away_pens, 0) then new.home_team_id
                when coalesce(new.away_pens, 0) > coalesce(new.home_pens, 0) then new.away_team_id end);
    l := case when w = first.home_team_id then first.away_team_id when w = first.away_team_id then first.home_team_id end;
  else
    w := public.sport_match_winner(new);
    l := case when w = new.home_team_id then new.away_team_id when w = new.away_team_id then new.home_team_id end;
  end if;
  if w is null then return null; end if;

  update public.sport_matches n set
      home_team_id = case when (new.slot % 2 = 0) = (n.leg = 1) then w else n.home_team_id end,
      away_team_id = case when (new.slot % 2 = 0) <> (n.leg = 1) then w else n.away_team_id end
   where n.competition_id = new.competition_id and n.stage_kind = 'knockout' and n.round_no = new.round_no + 1
     and n.slot = new.slot / 2 and n.status not in ('finished', 'live', 'half_time');

  select third_place into th from public.sport_competitions where id = new.competition_id;
  if th and l is not null and (select count(distinct s.slot) from public.sport_matches s where s.competition_id = new.competition_id
                                and s.stage_kind = 'knockout' and s.round_no = new.round_no) = 2
     and exists (select 1 from public.sport_matches s where s.competition_id = new.competition_id and s.stage_kind = 'knockout'
                  and s.round_no = new.round_no + 1 and s.slot = 0) then
    update public.sport_matches n set
        home_team_id = case when new.slot % 2 = 0 then l else n.home_team_id end,
        away_team_id = case when new.slot % 2 = 1 then l else n.away_team_id end
     where n.competition_id = new.competition_id and n.stage_kind = 'knockout' and n.round_no = new.round_no + 1
       and n.slot = 1 and n.status not in ('finished', 'live', 'half_time');
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------
-- 3. Notifications: the draw is out, and the tournament is over
-- ---------------------------------------------------------------------
create or replace function public.notify_competition()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare link text := 'club.html?c=' || (select slug from public.clubs where id = new.club_id) || '#tables';
begin
  if new.draw_at is not null and new.draw_at is distinct from (case when tg_op = 'UPDATE' then old.draw_at end) then
    perform public.notify_users(public.club_member_ids(new.club_id), 'sport', 'The draw for ' || left(new.name, 80) || ' is out!',
      'See who plays who.', link);
  end if;
  if tg_op = 'UPDATE' and new.status = 'finished' and old.status is distinct from 'finished' then
    perform public.notify_users(public.club_member_ids(new.club_id), 'sport',
      coalesce('🏆 ' || (select name from public.sport_teams where id = new.winner_team_id) || ' win the ' || left(new.name, 80) || '!',
               left(new.name, 100) || ' has finished'),
      'See the awards: Golden Boot, Golden Glove, best player and more.', link);
  end if;
  return null;
end $$;
create trigger sport_competitions_notify after insert or update of draw_at, status on public.sport_competitions
  for each row execute function public.notify_competition();

-- ---------------------------------------------------------------------
-- 4. Predictions game: guess the score before kick-off.
--    Exact score 3 points, right result (win/draw/loss) 1 point.
-- ---------------------------------------------------------------------
create table public.sport_predictions (
  match_id    bigint not null references public.sport_matches (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  home        int not null check (home between 0 and 30),
  away        int not null check (away between 0 and 30),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (match_id, user_id)
);
create index sport_predictions_user_idx on public.sport_predictions (user_id);

create or replace function public.can_predict(mid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.sport_matches m where m.id = mid and m.status = 'scheduled'
                   and m.home_team_id is not null and m.away_team_id is not null and (m.kickoff is null or m.kickoff > now()));
$$;

create or replace function public.prepare_prediction()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_predict(new.match_id) then raise exception 'Predictions are closed for this match.'; end if;
  new.user_id := coalesce(old.user_id, auth.uid());
  new.match_id := coalesce(old.match_id, new.match_id);
  new.updated_at := now();
  if tg_op = 'INSERT' then new.created_at := now(); end if;
  return new;
end $$;
create trigger sport_predictions_prepare before insert or update on public.sport_predictions
  for each row execute function public.prepare_prediction();

alter table public.sport_predictions enable row level security;
create policy "predictions: see own" on public.sport_predictions for select to authenticated using (user_id = auth.uid());
create policy "predictions: students predict" on public.sport_predictions for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind());
create policy "predictions: change before kick-off" on public.sport_predictions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "predictions: remove before kick-off" on public.sport_predictions for delete to authenticated
  using (user_id = auth.uid() and public.can_predict(match_id));
revoke update on public.sport_predictions from authenticated, anon;
grant update (home, away) on public.sport_predictions to authenticated;

-- What everyone predicted, as totals only.
create or replace function public.prediction_counts(mid bigint)
returns table (home_win bigint, draw bigint, away_win bigint, total bigint)
language sql stable security definer set search_path = public
as $$
  select count(*) filter (where home > away), count(*) filter (where home = away), count(*) filter (where away > home), count(*)
    from public.sport_predictions where match_id = mid
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled);
$$;

create or replace function public.prediction_points(ph int, pa int, mh int, ma int)
returns int
language sql immutable
as $$ select case when ph = mh and pa = ma then 3 when sign(ph - pa) = sign(mh - ma) then 1 else 0 end; $$;

-- Leaderboard for a club (optionally one competition), finished matches only.
create or replace function public.prediction_leaderboard(cid bigint, comp bigint default null)
returns table (user_id uuid, full_name text, grade text, points bigint, exact bigint, correct bigint, played bigint)
language sql stable security definer set search_path = public
as $$
  select p.user_id, pr.full_name, pr.grade,
         sum(public.prediction_points(p.home, p.away, m.home_score, m.away_score)),
         count(*) filter (where p.home = m.home_score and p.away = m.away_score),
         count(*) filter (where sign(p.home - p.away) = sign(m.home_score - m.away_score)),
         count(*)
    from public.sport_predictions p
    join public.sport_matches m on m.id = p.match_id
    join public.profiles pr on pr.id = p.user_id
   where m.club_id = cid and m.status = 'finished' and (comp is null or m.competition_id = comp)
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   group by p.user_id, pr.full_name, pr.grade
   order by 4 desc, 5 desc, 7 asc, pr.full_name
   limit 50;
$$;

-- ---------------------------------------------------------------------
-- 5. Fans' man of the match: open from kick-off until 3 days after.
-- ---------------------------------------------------------------------
create table public.sport_fan_votes (
  match_id    bigint not null references public.sport_matches (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  player_id   bigint not null references public.sport_players (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (match_id, user_id)
);

create or replace function public.can_fan_vote(mid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.sport_matches m where m.id = mid and m.status in ('live', 'half_time', 'finished')
                   and coalesce(m.kickoff, m.created_at) > now() - interval '3 days');
$$;

create or replace function public.prepare_fan_vote()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare m public.sport_matches;
begin
  if not public.can_fan_vote(new.match_id) then raise exception 'Voting is closed for this match.'; end if;
  select * into m from public.sport_matches where id = new.match_id;
  if not exists (select 1 from public.sport_players p where p.id = new.player_id and p.team_id in (m.home_team_id, m.away_team_id)) then
    raise exception 'Vote for a player in this match.';
  end if;
  new.user_id := coalesce(old.user_id, auth.uid());
  new.match_id := coalesce(old.match_id, new.match_id);
  new.created_at := now();
  return new;
end $$;
create trigger sport_fan_votes_prepare before insert or update on public.sport_fan_votes
  for each row execute function public.prepare_fan_vote();

alter table public.sport_fan_votes enable row level security;
create policy "fan votes: see own" on public.sport_fan_votes for select to authenticated using (user_id = auth.uid());
create policy "fan votes: students vote" on public.sport_fan_votes for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind());
create policy "fan votes: change vote" on public.sport_fan_votes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.sport_fan_votes from authenticated, anon;
grant update (player_id) on public.sport_fan_votes to authenticated;
revoke delete on public.sport_fan_votes from authenticated, anon;

create or replace function public.fan_vote_results(mid bigint)
returns table (player_id bigint, votes bigint)
language sql stable security definer set search_path = public
as $$
  select v.player_id, count(*) from public.sport_fan_votes v where v.match_id = mid
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   group by v.player_id order by 2 desc;
$$;

-- ---------------------------------------------------------------------
-- 6. Awards, given when a tournament ends (the admin page works them
--    out from the results the moment the last match finishes).
-- ---------------------------------------------------------------------
create table public.sport_awards (
  id              bigint generated always as identity primary key,
  competition_id  bigint not null references public.sport_competitions (id) on delete cascade,
  award           text not null check (award in ('champion', 'runner_up', 'third', 'golden_boot', 'golden_glove', 'best_player',
                                                 'playmaker', 'fair_play', 'top_predictor', 'fans_favourite', 'best_xi')),
  position        int not null default 0 check (position between 0 and 20),
  team_id         bigint references public.sport_teams (id) on delete set null,
  player_id       bigint references public.sport_players (id) on delete set null,
  value           text not null default '' check (char_length(value) <= 80),
  extra           jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  unique (competition_id, award, position)
);
alter table public.sport_awards enable row level security;
create policy "awards: everyone reads" on public.sport_awards for select to authenticated using (true);
create policy "awards: football admin writes" on public.sport_awards for all to authenticated
  using (public.can_run(public.sport_comp_club(competition_id), 'football'))
  with check (public.can_run(public.sport_comp_club(competition_id), 'football'));

-- ---------------------------------------------------------------------
-- 7. Safety net: no database function can be called without logging in.
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;

-- >>> sql/10_heritage_colors.sql
-- =====================================================================
-- 10 · Crimson Heritage colours
-- Run once on a database set up before December 2026. It moves the
-- clubs that still use an old starter colour to its heritage tone.
-- Colours a school admin picked by hand are left alone.
-- =====================================================================

alter table public.clubs alter column color set default '#a6192e';

update public.clubs set color = '#a6192e' where lower(color) = '#f26a55';
update public.clubs set color = '#681d2d' where lower(color) = '#6c6cf2';
update public.clubs set color = '#c9d8d6' where lower(color) = '#b8ecf4';
update public.clubs set color = '#d4ad62' where lower(color) = '#f6c945';
update public.clubs set color = '#cbd5bc' where lower(color) = '#9fd9a8';
update public.clubs set color = '#ead5d8' where lower(color) = '#f2a6c6';
update public.clubs set color = '#dcc7a1' where lower(color) = '#d9c6a5';
update public.clubs set color = '#2f5d62' where lower(color) = '#5fc4b0';
update public.clubs set color = '#5b2a4e' where lower(color) = '#b48cf2';
update public.clubs set color = '#2e3a5c' where lower(color) = '#6fa8f2';

revoke execute on all functions in schema public from public, anon;

-- >>> sql/11_boards_polls.sql
-- =====================================================================
-- 11: Shared boards for the last four clubs.
-- Run after 10_heritage_colors.sql.
--
-- One set of tables runs every "students write, the admin checks, then
-- the school sees it" page:
--   kind        feature (tab)   used for
--   idea        ideas           ideas and suggestions, with votes and comments
--   discovery   discoveries     a photo and what was found (Young Explorer)
--   ethics      ethics          ethical experiences (Civics & Ethics)
--   mistake     mistakes        funny English mistakes
--   library     library         books, texts, quotes, own writing
--   sentence    words           a sentence with the word of the day
--   proof       explore         photo proof for an exploration challenge
--
-- Nothing a student posts is public until the club admin approves it.
-- "Hide my name" hides it from everyone, the admin included.
-- Also here: polls, comments with a report button, student photo uploads.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_active_student()
returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.my_kind() = 'student', false); $$;

create or replace function public.post_feature(p_kind text)
returns text
language sql immutable set search_path = public
as $$
  select case p_kind when 'idea' then 'ideas' when 'discovery' then 'discoveries' when 'ethics' then 'ethics'
    when 'mistake' then 'mistakes' when 'library' then 'library' when 'sentence' then 'words' when 'proof' then 'explore' end;
$$;

-- "Today" in the school's time zone (words of the day, deadlines).
create or replace function public.school_today()
returns date
language sql stable security definer set search_path = public
as $$ select (now() at time zone s.timezone)::date from public.app_settings s; $$;

-- Two tables that posts can answer to (their rules are in file 14).
create table public.words (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  word        text not null check (char_length(btrim(word)) between 1 and 40),
  say         text not null default '' check (char_length(say) <= 60),
  part        text not null default '' check (char_length(part) <= 20),
  meaning     text not null check (char_length(btrim(meaning)) between 2 and 300),
  example     text not null default '' check (char_length(example) <= 300),
  tigrigna    text not null default '' check (char_length(tigrigna) <= 60),
  show_on     date not null,
  created_at  timestamptz not null default now(),
  unique (club_id, show_on)
);
create table public.explore_challenges (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 3 and 100),
  clue         text not null check (char_length(btrim(clue)) between 5 and 1000),
  points       int not null default 1 check (points between 1 and 10),
  needs_photo  boolean not null default true,
  closes_at    timestamptz not null,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Posts
-- ---------------------------------------------------------------------
create table public.club_posts (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind              text not null check (kind in ('idea', 'discovery', 'ethics', 'mistake', 'library', 'sentence', 'proof')),
  ref_id            bigint,           -- sentence: the word; proof: the challenge
  title             text not null default '' check (char_length(title) <= 120),
  body              text not null default '' check (char_length(body) <= 4000),
  extra             jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object' and length(extra::text) <= 1500),
  anonymous         boolean not null default false,
  photo_path        text check (char_length(photo_path) <= 300),
  photo_thumb_path  text check (char_length(photo_thumb_path) <= 300),
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  stage             text not null default '' check (stage in ('', 'planned', 'doing', 'done')),
  admin_note        text not null default '' check (char_length(admin_note) <= 300),   -- private, to the writer
  reply             text not null default '' check (char_length(reply) <= 1000),       -- public answer
  featured          boolean not null default false,
  created_at        timestamptz not null default now(),
  decided_at        timestamptz,
  check ((photo_path is null) = (photo_thumb_path is null))
);
create index club_posts_idx on public.club_posts (club_id, kind, status, created_at desc);
create index club_posts_author_idx on public.club_posts (author_id, created_at desc);
create index club_posts_ref_idx on public.club_posts (kind, ref_id);

create or replace function public.prepare_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare is_admin boolean; folder text;
begin
  new.author_id := auth.uid(); new.created_at := now(); new.decided_at := null;
  new.stage := ''; new.admin_note := ''; new.reply := ''; new.featured := false;
  new.title := btrim(new.title); new.body := btrim(new.body);
  is_admin := coalesce(public.can_run(new.club_id, public.post_feature(new.kind)), false);
  new.status := case when is_admin then 'approved' else 'pending' end;
  if is_admin then new.decided_at := now(); new.anonymous := false; end if;
  if new.kind not in ('idea', 'ethics', 'mistake') then new.anonymous := false; end if;

  -- Photos must sit in the writer's own folder (students) or the club's (admin).
  if new.photo_path is not null then
    folder := 'club/' || new.club_id || '/' || case when is_admin then '' else 'u-' || new.author_id || '/' end;
    if new.kind not in ('discovery', 'proof', 'library') or not starts_with(new.photo_path, folder) or not starts_with(new.photo_thumb_path, folder) then
      raise exception 'This photo can''t be used here.';
    end if;
  else new.bytes := 0; end if;

  case new.kind
    when 'idea' then
      if char_length(new.title) < 4 then raise exception 'Give your idea a short title.'; end if;
    when 'discovery' then
      if char_length(new.title) < 3 or char_length(new.body) < 10 then raise exception 'Add a title and say what you found.'; end if;
      if new.photo_path is null then raise exception 'Add a photo of what you found.'; end if;
    when 'ethics' then
      if char_length(new.title) < 3 or char_length(new.body) < 20 then raise exception 'Add a title and tell what happened.'; end if;
    when 'mistake' then
      if char_length(btrim(coalesce(new.extra ->> 'said', ''))) not between 2 and 300 or char_length(btrim(coalesce(new.extra ->> 'meant', ''))) not between 2 and 300 then
        raise exception 'Write what was said and what was meant.';
      end if;
    when 'library' then
      if coalesce(new.extra ->> 'type', '') not in ('book', 'text', 'quote', 'own') then raise exception 'Choose what you are sharing.'; end if;
      if char_length(new.title) < 2 or char_length(new.body) < 5 then raise exception 'Add a title and some text.'; end if;
    when 'sentence' then
      if char_length(new.body) not between 5 and 300 then raise exception 'Write one sentence.'; end if;
      if not exists (select 1 from public.words w where w.id = new.ref_id and w.club_id = new.club_id and w.show_on <= public.school_today()) then
        raise exception 'This word is not open.'; end if;
      if exists (select 1 from public.club_posts p where p.kind = 'sentence' and p.ref_id = new.ref_id and p.author_id = new.author_id and p.status <> 'rejected') then
        raise exception 'You already sent a sentence for this word.'; end if;
    when 'proof' then
      if not exists (select 1 from public.explore_challenges c where c.id = new.ref_id and c.club_id = new.club_id and c.closes_at > now()) then
        raise exception 'This challenge is closed.'; end if;
      if new.photo_path is null and exists (select 1 from public.explore_challenges c where c.id = new.ref_id and c.needs_photo) then
        raise exception 'Add a photo as proof.'; end if;
      if char_length(new.body) < 3 then raise exception 'Say where and how you found it.'; end if;
      if exists (select 1 from public.club_posts p where p.kind = 'proof' and p.ref_id = new.ref_id and p.author_id = new.author_id and p.status <> 'rejected') then
        raise exception 'You already sent an answer for this challenge.'; end if;
  end case;
  if new.kind not in ('sentence', 'proof') then new.ref_id := null; end if;

  if not is_admin and (select count(*) from public.club_posts where author_id = new.author_id and kind = new.kind and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Daily limit: you can send 5 a day.';
  end if;
  return new;
end $$;
create trigger club_posts_prepare before insert on public.club_posts
  for each row execute function public.prepare_club_post();

create or replace function public.post_word(p_kind text)
returns text language sql immutable set search_path = public
as $$
  select case p_kind when 'idea' then 'idea' when 'discovery' then 'discovery' when 'ethics' then 'story' when 'mistake' then 'mistake'
    when 'library' then 'library post' when 'sentence' then 'sentence' else 'challenge answer' end;
$$;

create or replace function public.notify_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.status = 'pending' then
    perform public.notify_users(public.club_admin_ids(new.club_id, public.post_feature(new.kind)), 'post',
      'New ' || public.post_word(new.kind) || ' to check', left(coalesce(nullif(new.title, ''), new.extra ->> 'said', new.body), 140),
      'club-admin.html#posts-admin');
  end if;
  return new;
end $$;
create trigger club_posts_notify after insert on public.club_posts for each row execute function public.notify_club_post();

-- The table itself can't be read: everything goes through the functions
-- below, so a hidden name can't leak.
alter table public.club_posts enable row level security;
revoke all on public.club_posts from authenticated, anon;
grant insert (club_id, kind, ref_id, title, body, extra, anonymous, photo_path, photo_thumb_path, photo_width, photo_height, bytes)
  on public.club_posts to authenticated;
create policy "posts: students and the admin send" on public.club_posts for insert to authenticated
  with check (author_id = auth.uid() and public.club_has(club_id, public.post_feature(kind))
    and (public.is_active_student() or public.can_run(club_id, public.post_feature(kind))));

create table public.club_post_hearts (
  post_id     bigint not null references public.club_posts (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
create or replace function public.post_is_public(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.club_posts p where p.id = pid and p.status = 'approved' and public.club_has(p.club_id, public.post_feature(p.kind))
    and (p.kind <> 'proof' or exists (select 1 from public.explore_challenges c where c.id = p.ref_id and c.closes_at <= now())));
$$;
alter table public.club_post_hearts enable row level security;
create policy "post hearts: see own" on public.club_post_hearts for select to authenticated using (user_id = auth.uid());
create policy "post hearts: add" on public.club_post_hearts for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_student() and public.post_is_public(post_id));
create policy "post hearts: take back" on public.club_post_hearts for delete to authenticated using (user_id = auth.uid());
revoke update on public.club_post_hearts from authenticated, anon;

-- ---------------------------------------------------------------------
-- 3. Comments (ideas and discoveries). Names are shown.
--    Three reports hide a comment until the admin looks at it.
-- ---------------------------------------------------------------------
create table public.club_post_comments (
  id          bigint generated always as identity primary key,
  post_id     bigint not null references public.club_posts (id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index club_post_comments_idx on public.club_post_comments (post_id, created_at);
create or replace function public.prepare_comment()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid(); new.created_at := now(); new.body := btrim(new.body);
  if (select count(*) from public.club_post_comments where author_id = new.author_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Daily limit: you can write 30 comments a day.';
  end if;
  return new;
end $$;
create trigger comments_prepare before insert on public.club_post_comments for each row execute function public.prepare_comment();
create or replace function public.notify_comment()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare p public.club_posts;
begin
  select * into p from public.club_posts where id = new.post_id;
  -- One notification per post until it is read, so a busy idea doesn't flood the phone.
  if not exists (select 1 from public.notifications n where n.user_id = p.author_id and n.kind = 'comment' and n.read_at is null
                  and n.title = left('New comment on "' || p.title, 140) || '"') then
    perform public.notify_users(array[p.author_id], 'comment', left('New comment on "' || p.title, 140) || '"', left(new.body, 140),
      public.club_link(p.club_id, public.post_feature(p.kind)));
  end if;
  return new;
end $$;
create trigger comments_notify after insert on public.club_post_comments for each row execute function public.notify_comment();
alter table public.club_post_comments enable row level security;
revoke all on public.club_post_comments from authenticated, anon;
grant insert (post_id, body) on public.club_post_comments to authenticated;
create or replace function public.can_comment(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.post_is_public(pid) and exists (select 1 from public.club_posts p where p.id = pid and p.kind in ('idea', 'discovery')
    and (public.is_active_student() or public.can_run(p.club_id, public.post_feature(p.kind))));
$$;
create policy "comments: write" on public.club_post_comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_comment(post_id));

-- Reports for anything that is public without a check first:
-- comments, chain-story lines and guessing-game clues.
create table public.content_reports (
  kind        text not null check (kind in ('comment', 'line', 'game')),
  item_id     bigint not null,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (kind, item_id, user_id)
);
alter table public.content_reports enable row level security;
revoke all on public.content_reports from authenticated, anon;
create or replace function public.report_count(p_kind text, p_item bigint)
returns int
language sql stable security definer set search_path = public
as $$ select count(*)::int from public.content_reports r where r.kind = p_kind and r.item_id = p_item; $$;
revoke execute on function public.report_count(text, bigint) from public, anon, authenticated;

create or replace function public.post_comments(pid bigint)
returns table (id bigint, body text, author text, grade text, created_at timestamptz, mine boolean, reports int, hidden boolean)
language sql stable security definer set search_path = public
as $$
  select c.id, c.body, coalesce(nullif(u.full_name, ''), u.username), u.grade, c.created_at, c.author_id = auth.uid(),
         case when adm.yes then public.report_count('comment', c.id) end, public.report_count('comment', c.id) >= 3
    from public.club_post_comments c
    join public.club_posts p on p.id = c.post_id
    join public.profiles u on u.id = c.author_id
    cross join lateral (select coalesce(public.can_run(p.club_id, public.post_feature(p.kind)), false) as yes) adm
   where c.post_id = pid and public.my_kind() is not null and (public.post_is_public(pid) or adm.yes)
     and (adm.yes or c.author_id = auth.uid() or public.report_count('comment', c.id) < 3)
   order by c.created_at;
$$;
create or replace function public.comment_delete(comment_id bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.club_post_comments c using public.club_posts p
   where c.id = comment_id and p.id = c.post_id and (c.author_id = auth.uid() or public.can_run(p.club_id, public.post_feature(p.kind)));
$$;

-- ---------------------------------------------------------------------
-- 4. Reading and checking posts
-- ---------------------------------------------------------------------
create or replace function public.posts_feed(cid bigint, p_kind text, p_ref bigint default null)
returns table (id bigint, kind text, ref_id bigint, title text, body text, extra jsonb, anonymous boolean, author text, grade text,
               photo_path text, photo_thumb_path text, photo_width int, photo_height int, stage text, reply text, featured boolean,
               created_at timestamptz, hearts bigint, hearted boolean, comments bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select p.id, p.kind, p.ref_id, p.title, p.body, p.extra, p.anonymous,
         case when p.anonymous then null else coalesce(nullif(u.full_name, ''), u.username) end,
         case when p.anonymous then null else u.grade end,
         p.photo_path, p.photo_thumb_path, p.photo_width, p.photo_height, p.stage, p.reply, p.featured, p.created_at,
         (select count(*) from public.club_post_hearts h where h.post_id = p.id),
         exists (select 1 from public.club_post_hearts h where h.post_id = p.id and h.user_id = auth.uid()),
         (select count(*) from public.club_post_comments c where c.post_id = p.id and public.report_count('comment', c.id) < 3),
         p.author_id = auth.uid()
    from public.club_posts p join public.profiles u on u.id = p.author_id
   where p.club_id = cid and p.kind = p_kind and (p_ref is null or p.ref_id = p_ref)
     and public.my_kind() is not null and public.post_is_public(p.id)
   order by p.featured desc, p.created_at desc limit 200;
$$;

create or replace function public.my_posts(cid bigint, p_kind text)
returns table (id bigint, ref_id bigint, title text, body text, extra jsonb, anonymous boolean, status text, admin_note text,
               photo_path text, photo_thumb_path text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.ref_id, p.title, p.body, p.extra, p.anonymous, p.status, p.admin_note, p.photo_path, p.photo_thumb_path, p.created_at
    from public.club_posts p where p.club_id = cid and p.kind = p_kind and p.author_id = auth.uid() and public.my_kind() is not null
   order by p.created_at desc limit 50;
$$;

create or replace function public.posts_admin(cid bigint)
returns table (id bigint, kind text, ref_id bigint, title text, body text, extra jsonb, anonymous boolean, author text, grade text,
               photo_path text, photo_thumb_path text, status text, stage text, reply text, admin_note text, featured boolean,
               created_at timestamptz, hearts bigint, comments bigint, reported bigint, about text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.kind, p.ref_id, p.title, p.body, p.extra, p.anonymous,
         case when p.anonymous then null else coalesce(nullif(u.full_name, ''), u.username) end,
         case when p.anonymous then null else u.grade end,
         p.photo_path, p.photo_thumb_path, p.status, p.stage, p.reply, p.admin_note, p.featured, p.created_at,
         (select count(*) from public.club_post_hearts h where h.post_id = p.id),
         (select count(*) from public.club_post_comments c where c.post_id = p.id),
         (select count(*) from public.club_post_comments c where c.post_id = p.id and public.report_count('comment', c.id) > 0),
         case p.kind when 'proof' then (select e.title from public.explore_challenges e where e.id = p.ref_id)
                     when 'sentence' then (select w.word from public.words w where w.id = p.ref_id) end
    from public.club_posts p join public.profiles u on u.id = p.author_id
   where p.club_id = cid and public.can_run(cid, public.post_feature(p.kind))
   order by (p.status = 'pending') desc, p.created_at desc limit 400;
$$;

-- Approve, turn down, answer, or move an idea along.
create or replace function public.post_decide(pid bigint, p_status text, p_note text default '', p_stage text default '', p_reply text default '', p_featured boolean default false)
returns void
language plpgsql security definer set search_path = public
as $$
declare p public.club_posts; tab text;
begin
  select * into p from public.club_posts where id = pid for update;
  if p.id is null or not public.can_run(p.club_id, public.post_feature(p.kind)) then raise exception 'Not allowed'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'Choose approve or turn down.'; end if;
  update public.club_posts set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    stage = case when p.kind = 'idea' then coalesce(p_stage, '') else '' end,
    reply = btrim(coalesce(p_reply, '')), featured = coalesce(p_featured, false) and p_status = 'approved', decided_at = coalesce(p.decided_at, now())
   where id = pid;
  tab := public.club_link(p.club_id, public.post_feature(p.kind));
  if p_status = 'approved' and p.status <> 'approved' then
    perform public.notify_users(array[p.author_id], 'post', 'Your ' || public.post_word(p.kind) || ' was approved', left(p.title, 140), tab);
  elsif p_status = 'rejected' and p.status <> 'rejected' then
    perform public.notify_users(array[p.author_id], 'post', 'Your ' || public.post_word(p.kind) || ' was not approved', left(coalesce(p_note, ''), 200), tab);
  elsif p_status = 'approved' and (coalesce(p_stage, '') is distinct from p.stage or btrim(coalesce(p_reply, '')) is distinct from p.reply) then
    perform public.notify_users(array[p.author_id] || coalesce((select array_agg(h.user_id) from public.club_post_hearts h where h.post_id = pid), '{}'),
      'post', left(case coalesce(p_stage, '') when 'planned' then 'Planned: ' when 'doing' then 'Being done now: ' when 'done' then 'Done: ' else 'The club answered: ' end || p.title, 140),
      left(coalesce(p_reply, ''), 200), tab);
  end if;
end $$;

-- Delete a post (its writer or the admin). Returns the photo files to remove.
create or replace function public.post_delete(pid bigint)
returns text[]
language plpgsql security definer set search_path = public
as $$
declare p public.club_posts;
begin
  select * into p from public.club_posts where id = pid;
  if p.id is null then return '{}'; end if;
  if public.my_kind() is null or (p.author_id <> auth.uid() and not public.can_run(p.club_id, public.post_feature(p.kind))) then raise exception 'Not allowed'; end if;
  delete from public.club_posts where id = pid;
  return array_remove(array[p.photo_path, p.photo_thumb_path], null);
end $$;

-- ---------------------------------------------------------------------
-- 5. Polls (part of Ideas). Results show after you vote, or when it closes.
-- ---------------------------------------------------------------------
create table public.club_polls (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  question    text not null check (char_length(btrim(question)) between 5 and 200),
  options     text[] not null check (cardinality(options) between 2 and 8 and array_position(options, null) is null and length(array_to_string(options, '')) <= 800),
  closes_at   timestamptz not null,
  created_at  timestamptz not null default now()
);
create index club_polls_idx on public.club_polls (club_id, closes_at desc);
create table public.club_poll_votes (
  poll_id     bigint not null references public.club_polls (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  choice      int not null check (choice >= 0),
  primary key (poll_id, user_id)
);
alter table public.club_polls enable row level security;
alter table public.club_poll_votes enable row level security;
create policy "polls: everyone reads" on public.club_polls for select to authenticated using (public.my_kind() is not null);
create policy "polls: admin adds" on public.club_polls for insert to authenticated with check (public.can_run(club_id, 'ideas') and closes_at > now());
create policy "polls: admin deletes" on public.club_polls for delete to authenticated using (public.can_run(club_id, 'ideas'));
revoke update on public.club_polls from authenticated, anon;
revoke all on public.club_poll_votes from authenticated, anon;

create or replace function public.poll_vote(pid bigint, p_choice int)
returns void
language plpgsql security definer set search_path = public
as $$
declare p public.club_polls;
begin
  select * into p from public.club_polls where id = pid;
  if p.id is null or not public.is_active_student() or not public.club_has(p.club_id, 'ideas') then raise exception 'Not allowed'; end if;
  if p.closes_at <= now() then raise exception 'This poll is closed.'; end if;
  if p_choice is null or p_choice < 0 or p_choice >= cardinality(p.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.club_poll_votes (poll_id, user_id, choice) values (pid, auth.uid(), p_choice)
    on conflict (poll_id, user_id) do update set choice = excluded.choice;
end $$;
create or replace function public.polls_feed(cid bigint)
returns table (id bigint, question text, options text[], closes_at timestamptz, created_at timestamptz, my_choice int, total bigint, counts bigint[])
language sql stable security definer set search_path = public
as $$
  select p.id, p.question, p.options, p.closes_at, p.created_at, v.choice,
         (select count(*) from public.club_poll_votes x where x.poll_id = p.id),
         case when v.choice is not null or p.closes_at <= now() or public.can_run(p.club_id, 'ideas') then
           (select array_agg((select count(*) from public.club_poll_votes x where x.poll_id = p.id and x.choice = i) order by i)
              from generate_series(0, cardinality(p.options) - 1) i) end
    from public.club_polls p left join public.club_poll_votes v on v.poll_id = p.id and v.user_id = auth.uid()
   where p.club_id = cid and public.my_kind() is not null
   order by (p.closes_at > now()) desc, p.closes_at desc limit 40;
$$;
create or replace function public.notify_poll()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'poll', 'New poll: ' || left(new.question, 120), '', public.club_link(new.club_id, 'ideas'));
  return new;
end $$;
create trigger polls_notify after insert on public.club_polls for each row execute function public.notify_poll();

-- ---------------------------------------------------------------------
-- 6. Student photo uploads: only into their own folder of a club that
--    takes student photos, and at most 12 files (6 photos) a day.
-- ---------------------------------------------------------------------
create or replace function public.student_may_upload(p_name text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare parts text[] := string_to_array(p_name, '/'); cid bigint;
begin
  if coalesce(array_length(parts, 1), 0) <> 5 or parts[1] <> 'club' or parts[2] !~ '^\d{1,15}$' or parts[3] <> 'u-' || auth.uid() then return false; end if;
  cid := parts[2]::bigint;
  if not public.is_active_student() then return false; end if;
  if not exists (select 1 from public.clubs c where c.id = cid and c.is_active and c.features && array['discoveries', 'explore', 'library', 'projects']) then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'media' and starts_with(o.name, 'club/' || cid || '/u-' || auth.uid() || '/')
            and o.created_at > now() - interval '1 day') < 12;
end $$;
create policy "media files: students add to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.student_may_upload(name));
create policy "media files: students see own files" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'club' and (storage.foldername(name))[3] = 'u-' || auth.uid() and public.is_active_student());
create policy "media files: students delete own files" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'club' and (storage.foldername(name))[3] = 'u-' || auth.uid() and public.is_active_student());

create trigger club_posts_weekly_limit before insert on public.club_posts
  for each row execute function public.enforce_weekly_images();
create trigger club_posts_storage_limit before insert on public.club_posts
  for each row execute function public.check_club_storage();

revoke execute on all functions in schema public from public, anon;

-- >>> sql/12_science.sql
-- =====================================================================
-- 12: Science & Innovation Club: projects, classes & competitions,
--     weekly challenges, the lab (equipment and "what can we build?").
-- Run after 11_boards_polls.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Projects: a member registers one, the admin approves it, the team
--    ticks steps and writes progress notes until it is done.
-- ---------------------------------------------------------------------
create table public.projects (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  owner_id          uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title             text not null check (char_length(btrim(title)) between 3 and 100),
  category          text not null check (category in ('robotics', 'software', 'electronics', 'biology', 'chemistry', 'physics', 'maths', 'environment', 'other')),
  team              text not null check (char_length(btrim(team)) between 2 and 300),
  description       text not null check (char_length(btrim(description)) between 10 and 1500),
  stage             text not null default 'idea' check (stage in ('idea', 'building', 'done')),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note        text not null default '' check (char_length(admin_note) <= 300),
  photo_path        text check (char_length(photo_path) <= 300),
  photo_thumb_path  text check (char_length(photo_thumb_path) <= 300),
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  author_id         uuid references public.profiles (id) on delete set null,   -- who added the photo (weekly limit)
  photo_at          timestamptz,
  created_at        timestamptz not null default now(),
  done_at           timestamptz,
  check ((photo_path is null) = (photo_thumb_path is null))
);
create index projects_club_idx on public.projects (club_id, status, created_at desc);

create or replace function public.prepare_project()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare is_admin boolean := coalesce(public.can_run(new.club_id, 'projects'), false);
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid(); new.created_at := now(); new.done_at := null; new.stage := 'idea'; new.admin_note := '';
    new.status := case when is_admin then 'approved' else 'pending' end;
    if not is_admin and (select count(*) from public.projects where owner_id = auth.uid() and status <> 'rejected' and stage <> 'done') >= 3 then
      raise exception 'You can run 3 projects at a time. Finish one first.';
    end if;
  else
    if not is_admin then
      new.admin_note := old.admin_note;
      new.status := case when old.status = 'rejected' then 'pending' else old.status end;   -- fixing it sends it back to be checked
      if new.stage is distinct from old.stage and old.status <> 'approved' then raise exception 'Wait until the project is approved.'; end if;
    end if;
    if new.stage = 'done' and old.stage <> 'done' then new.done_at := now(); elsif new.stage <> 'done' then new.done_at := null; end if;
  end if;
  if new.photo_path is not null and (tg_op = 'INSERT' or new.photo_path is distinct from old.photo_path) then
    if not starts_with(new.photo_path, 'club/' || new.club_id || '/') or not starts_with(new.photo_thumb_path, 'club/' || new.club_id || '/')
       or (not is_admin and not starts_with(new.photo_path, 'club/' || new.club_id || '/u-' || auth.uid() || '/')) then
      raise exception 'This photo can''t be used here.';
    end if;
    new.author_id := auth.uid(); new.photo_at := now();
  end if;
  return new;
end $$;
create trigger projects_prepare before insert or update on public.projects for each row execute function public.prepare_project();

create or replace function public.notify_project()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare link text := public.club_link(new.club_id, 'projects');
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status <> 'pending') then
    perform public.notify_users(public.club_admin_ids(new.club_id, 'projects'), 'project', 'Project to check: ' || left(new.title, 100), left(new.team, 140), 'club-admin.html#projects-admin');
  elsif tg_op = 'UPDATE' and new.status <> old.status then
    perform public.notify_users(array[new.owner_id], 'project',
      case new.status when 'approved' then 'Project approved: ' else 'Project not approved: ' end || left(new.title, 100), left(new.admin_note, 200), link);
  end if;
  if tg_op = 'UPDATE' and new.stage = 'done' and old.stage <> 'done' then
    perform public.notify_users(public.club_member_ids(new.club_id), 'project', 'Finished project: ' || left(new.title, 100), 'By ' || left(new.team, 120), link);
  end if;
  return new;
end $$;
create trigger projects_notify after insert or update on public.projects for each row execute function public.notify_project();

create or replace function public.project_open_to_me(pid bigint)
returns boolean   -- may I change this project's steps and notes?
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.projects p where p.id = pid
    and ((p.owner_id = auth.uid() and p.status = 'approved' and public.is_active_student()) or public.can_run(p.club_id, 'projects')));
$$;
create or replace function public.project_visible(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.projects p where p.id = pid and public.my_kind() is not null
    and (p.status = 'approved' or p.owner_id = auth.uid() or public.can_run(p.club_id, 'projects')));
$$;

alter table public.projects enable row level security;
create policy "projects: read" on public.projects for select to authenticated
  using (public.my_kind() is not null and (status = 'approved' or owner_id = auth.uid() or public.can_run(club_id, 'projects')));
create policy "projects: members register" on public.projects for insert to authenticated
  with check (owner_id = auth.uid() and public.club_has(club_id, 'projects') and (public.is_member(club_id) or public.can_run(club_id, 'projects')));
create policy "projects: team or admin edits" on public.projects for update to authenticated
  using ((owner_id = auth.uid() and public.is_active_student()) or public.can_run(club_id, 'projects'))
  with check ((owner_id = auth.uid() and public.is_active_student()) or public.can_run(club_id, 'projects'));
create policy "projects: team or admin deletes" on public.projects for delete to authenticated
  using ((owner_id = auth.uid() and public.is_active_student()) or public.can_run(club_id, 'projects'));
revoke insert, update on public.projects from authenticated, anon;
grant insert (club_id, title, category, team, description, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.projects to authenticated;
grant update (title, category, team, description, stage, status, admin_note, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.projects to authenticated;

create table public.project_steps (
  id          bigint generated always as identity primary key,
  project_id  bigint not null references public.projects (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 2 and 120),
  done        boolean not null default false,
  position    int not null default 0
);
create index project_steps_idx on public.project_steps (project_id, position);
create table public.project_updates (
  id          bigint generated always as identity primary key,
  project_id  bigint not null references public.projects (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 3 and 600),
  created_at  timestamptz not null default now()
);
create index project_updates_idx on public.project_updates (project_id, created_at desc);
create or replace function public.limit_project_rows()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_table_name = 'project_steps' then
    if (select count(*) from public.project_steps where project_id = new.project_id) >= 20 then raise exception 'A project can have 20 steps.'; end if;
  else
    new.created_at := now();
    if (select count(*) from public.project_updates where project_id = new.project_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: 5 progress notes a day.'; end if;
  end if;
  return new;
end $$;
create trigger project_steps_limit before insert on public.project_steps for each row execute function public.limit_project_rows();
create trigger project_updates_limit before insert on public.project_updates for each row execute function public.limit_project_rows();
alter table public.project_steps enable row level security;
alter table public.project_updates enable row level security;
create policy "steps: read" on public.project_steps for select to authenticated using (public.project_visible(project_id));
create policy "steps: add" on public.project_steps for insert to authenticated with check (public.project_open_to_me(project_id));
create policy "steps: tick" on public.project_steps for update to authenticated using (public.project_open_to_me(project_id)) with check (public.project_open_to_me(project_id));
create policy "steps: remove" on public.project_steps for delete to authenticated using (public.project_open_to_me(project_id));
revoke update on public.project_steps from authenticated, anon;
grant update (title, done, position) on public.project_steps to authenticated;
create policy "updates: read" on public.project_updates for select to authenticated using (public.project_visible(project_id));
create policy "updates: add" on public.project_updates for insert to authenticated with check (public.project_open_to_me(project_id));
create policy "updates: remove" on public.project_updates for delete to authenticated using (public.project_open_to_me(project_id));
revoke update on public.project_updates from authenticated, anon;

-- ---------------------------------------------------------------------
-- 2. Classes & competitions: the same system as Scholarships (poster,
--    Apply link, Save, reminders), under its own tab.
-- ---------------------------------------------------------------------
alter table public.scholarships add column kind text not null default 'scholarship'
  check (kind in ('scholarship', 'class', 'competition'));
create or replace function public.opp_feature(p_kind text)
returns text language sql immutable set search_path = public
as $$ select case when p_kind = 'scholarship' then 'scholarships' else 'opportunities' end; $$;
drop policy "scholarships: admin adds" on public.scholarships;
drop policy "scholarships: admin edits" on public.scholarships;
drop policy "scholarships: admin deletes" on public.scholarships;
create policy "scholarships: admin adds" on public.scholarships for insert to authenticated
  with check (public.can_run(club_id, public.opp_feature(kind)));
create policy "scholarships: admin edits" on public.scholarships for update to authenticated
  using (public.can_run(club_id, public.opp_feature(kind))) with check (public.can_run(club_id, public.opp_feature(kind)));
create policy "scholarships: admin deletes" on public.scholarships for delete to authenticated
  using (public.can_run(club_id, public.opp_feature(kind)));
grant update (kind) on public.scholarships to authenticated;

create or replace function public.scholarship_save_counts(cid bigint)
returns table (scholarship_id bigint, saves bigint)
language sql stable security definer set search_path = public
as $$
  select s.id, count(v.user_id) from public.scholarships s left join public.scholarship_saves v on v.scholarship_id = s.id
   where s.club_id = cid and public.can_run(cid, public.opp_feature(s.kind)) group by s.id;
$$;
create or replace function public.notify_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'scholarship', 'New ' || new.kind || ': ' || left(new.title, 100),
    case when new.deadline is null then left(new.benefit, 140) else 'Apply by ' || to_char(new.deadline, 'FMDD Mon YYYY') end,
    public.club_link(new.club_id, public.opp_feature(new.kind)));
  return new;
end $$;
create or replace function public.scholarship_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; today date := public.school_today(); sent int := 0;
begin
  for r in
    select v.scholarship_id, v.user_id, s.title, s.club_id, s.kind, s.deadline - today as days_left,
           case when s.deadline - today <= 1 then '1' else '7' end as stage
      from public.scholarship_saves v join public.scholarships s on s.id = v.scholarship_id
     where s.deadline is not null and s.deadline - today between 0 and 7
       and not ((case when s.deadline - today <= 1 then '1' else '7' end) = any (v.reminded))
  loop
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'scholarship',
      case when r.days_left = 0 then 'Last day to apply: ' when r.days_left = 1 then 'Tomorrow is the last day: '
           else r.days_left || ' days left to apply: ' end || left(r.title, 90),
      'You saved this ' || r.kind || '.', public.club_link(r.club_id, public.opp_feature(r.kind))
      from public.profiles p where p.id = r.user_id and not p.is_disabled;
    update public.scholarship_saves set reminded = reminded || r.stage::text || case when r.stage = '1' then array['7'] else '{}'::text[] end
     where scholarship_id = r.scholarship_id and user_id = r.user_id;
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- ---------------------------------------------------------------------
-- 3. Weekly challenges: multiple choice or a short answer, marked by the
--    system. The answer lives in its own table and stays locked until
--    the challenge closes.
-- ---------------------------------------------------------------------
create table public.challenges (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  subject     text not null check (subject in ('maths', 'physics', 'chemistry', 'biology', 'ict', 'general')),
  title       text not null check (char_length(btrim(title)) between 3 and 100),
  question    text not null check (char_length(btrim(question)) between 5 and 1500),
  options     text[] not null default '{}' check (cardinality(options) in (0, 2, 3, 4, 5) and length(array_to_string(options, '')) <= 800),
  points      int not null default 1 check (points between 1 and 5),
  closes_at   timestamptz not null,
  created_at  timestamptz not null default now()
);
create index challenges_idx on public.challenges (club_id, closes_at desc);
create table public.challenge_keys (
  challenge_id  bigint primary key references public.challenges (id) on delete cascade,
  correct       int,
  accepted      text[] not null default '{}',
  solution      text not null default '' check (char_length(solution) <= 2000)
);
create table public.challenge_tries (
  challenge_id  bigint not null references public.challenges (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  choice        int,
  answer        text check (char_length(answer) <= 100),
  is_right      boolean not null,
  created_at    timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
alter table public.challenges enable row level security;
alter table public.challenge_keys enable row level security;
alter table public.challenge_tries enable row level security;
revoke all on public.challenges, public.challenge_keys, public.challenge_tries from authenticated, anon;

-- "12 cm", "12CM" and "12.0 cm" are the same answer.
create or replace function public.norm_answer(t text)
returns text language plpgsql immutable set search_path = public
as $$
declare s text := lower(regexp_replace(coalesce(t, ''), '[\s"''’]+', '', 'g'));
begin
  s := regexp_replace(s, '(\d),(\d{3})(?!\d)', '\1\2', 'g');
  s := regexp_replace(s, '(\.\d*?)0+(?!\d)', '\1', 'g');
  s := regexp_replace(s, '\.(?!\d)', '', 'g');
  return s;
end $$;

create or replace function public.challenge_save(cid bigint, chid bigint, p_subject text, p_title text, p_question text, p_options text[], p_points int,
  p_closes timestamptz, p_correct int, p_accepted text[], p_solution text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare the_id bigint := chid; acc text[]; opts text[] := coalesce(p_options, '{}');
begin
  if not public.can_run(cid, 'challenges') then raise exception 'Not allowed'; end if;
  acc := coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}');
  if cardinality(opts) = 0 and cardinality(acc) = 0 then raise exception 'Write the right answer.'; end if;
  if cardinality(opts) > 0 and (p_correct is null or p_correct < 0 or p_correct >= cardinality(opts)) then raise exception 'Mark the right answer.'; end if;
  if p_closes <= now() then raise exception 'The closing time must be in the future.'; end if;
  if the_id is null then
    insert into public.challenges (club_id, subject, title, question, options, points, closes_at)
      values (cid, p_subject, btrim(p_title), btrim(p_question), opts, p_points, p_closes) returning id into the_id;
    perform public.notify_users(public.club_member_ids(cid), 'challenge', 'New challenge: ' || left(btrim(p_title), 100), 'Can you solve it?', public.club_link(cid, 'challenges'));
  else
    if exists (select 1 from public.challenge_tries where challenge_id = the_id) then raise exception 'Students already answered this one. Delete it and make a new one instead.'; end if;
    update public.challenges set subject = p_subject, title = btrim(p_title), question = btrim(p_question), options = opts, points = p_points, closes_at = p_closes
      where id = the_id and club_id = cid;
    if not found then raise exception 'Not allowed'; end if;
  end if;
  insert into public.challenge_keys (challenge_id, correct, accepted, solution)
    values (the_id, case when cardinality(opts) > 0 then p_correct end, case when cardinality(opts) = 0 then acc else '{}' end, btrim(coalesce(p_solution, '')))
    on conflict (challenge_id) do update set correct = excluded.correct, accepted = excluded.accepted, solution = excluded.solution;
  return the_id;
end $$;
create or replace function public.challenge_delete(chid bigint)
returns void language sql security definer set search_path = public
as $$ delete from public.challenges c where c.id = chid and public.can_run(c.club_id, 'challenges'); $$;

create or replace function public.challenge_answer(chid bigint, p_choice int, p_answer text)
returns void
language plpgsql security definer set search_path = public
as $$
declare c public.challenges; k public.challenge_keys; ok boolean;
begin
  select * into c from public.challenges where id = chid;
  if c.id is null or not public.is_active_student() or not public.club_has(c.club_id, 'challenges') then raise exception 'Not allowed'; end if;
  if c.closes_at <= now() then raise exception 'This challenge is closed.'; end if;
  select * into k from public.challenge_keys where challenge_id = chid;
  if cardinality(c.options) > 0 then
    if p_choice is null or p_choice < 0 or p_choice >= cardinality(c.options) then raise exception 'Choose an answer.'; end if;
    ok := p_choice = k.correct;
  else
    if char_length(btrim(coalesce(p_answer, ''))) not between 1 and 100 then raise exception 'Write your answer.'; end if;
    ok := public.norm_answer(p_answer) in (select public.norm_answer(a) from unnest(k.accepted) a);
  end if;
  insert into public.challenge_tries (challenge_id, user_id, choice, answer, is_right)
    values (chid, auth.uid(), case when cardinality(c.options) > 0 then p_choice end, case when cardinality(c.options) = 0 then btrim(p_answer) end, ok);
exception when unique_violation then raise exception 'You already answered this one.';
end $$;

create or replace function public.challenges_feed(cid bigint)
returns table (id bigint, subject text, title text, question text, options text[], points int, closes_at timestamptz, created_at timestamptz, tries bigint,
               my_choice int, my_answer text, answered boolean, my_right boolean, correct int, accepted text[], solution text, right_count bigint)
language sql stable security definer set search_path = public
as $$
  select c.id, c.subject, c.title, c.question, c.options, c.points, c.closes_at, c.created_at,
         (select count(*) from public.challenge_tries t where t.challenge_id = c.id),
         m.choice, m.answer, m.user_id is not null,
         case when o.yes then m.is_right end, case when o.yes then k.correct end, case when o.yes then k.accepted end, case when o.yes then k.solution end,
         case when o.yes then (select count(*) from public.challenge_tries t where t.challenge_id = c.id and t.is_right) end
    from public.challenges c
    join public.challenge_keys k on k.challenge_id = c.id
    left join public.challenge_tries m on m.challenge_id = c.id and m.user_id = auth.uid()
    cross join lateral (select c.closes_at <= now() or coalesce(public.can_run(c.club_id, 'challenges'), false) as yes) o
   where c.club_id = cid and public.my_kind() is not null
   order by (c.closes_at > now()) desc, c.closes_at desc limit 60;
$$;
create or replace function public.challenge_leaderboard(cid bigint, since timestamptz default '-infinity')
returns table (full_name text, grade text, points bigint, solved bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.grade, sum(c.points), count(*), u.id = auth.uid()
    from public.challenge_tries t join public.challenges c on c.id = t.challenge_id join public.profiles u on u.id = t.user_id
   where c.club_id = cid and t.is_right and c.closes_at <= now() and c.closes_at >= since and not u.is_disabled and public.my_kind() is not null
   group by u.id order by 3 desc, 4 desc, min(t.created_at) limit 10;
$$;

-- ---------------------------------------------------------------------
-- 4. The lab: equipment, builds ("what can we make with what we have?")
--    and requests to borrow.
-- ---------------------------------------------------------------------
create table public.lab_items (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  category    text not null default '' check (char_length(category) <= 40),
  total       int not null check (total between 0 and 10000),
  note        text not null default '' check (char_length(note) <= 200),
  created_at  timestamptz not null default now()
);
create unique index lab_items_name_idx on public.lab_items (club_id, lower(btrim(name)));
create table public.lab_requests (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  item_id      bigint not null references public.lab_items (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  qty          int not null check (qty between 1 and 10000),
  need_on      date not null,
  back_on      date not null check (back_on >= need_on),
  reason       text not null check (char_length(btrim(reason)) between 3 and 300),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'returned', 'cancelled')),
  admin_note   text not null default '' check (char_length(admin_note) <= 300),
  created_at   timestamptz not null default now()
);
create index lab_requests_idx on public.lab_requests (club_id, status, need_on);
create table public.lab_builds (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  author_id    uuid references public.profiles (id) on delete set null,
  title        text not null check (char_length(btrim(title)) between 3 and 100),
  description  text not null default '' check (char_length(description) <= 1000),
  status       text not null default 'pending' check (status in ('pending', 'approved')),
  created_at   timestamptz not null default now()
);
create table public.lab_build_parts (
  id         bigint generated always as identity primary key,
  build_id   bigint not null references public.lab_builds (id) on delete cascade,
  item_id    bigint references public.lab_items (id) on delete set null,
  name       text not null check (char_length(btrim(name)) between 2 and 80),
  qty        int not null check (qty between 1 and 1000)
);
create index lab_parts_idx on public.lab_build_parts (build_id);
alter table public.lab_items enable row level security;
alter table public.lab_requests enable row level security;
alter table public.lab_builds enable row level security;
alter table public.lab_build_parts enable row level security;
create policy "lab items: everyone reads" on public.lab_items for select to authenticated using (public.my_kind() is not null);
create policy "lab items: admin adds" on public.lab_items for insert to authenticated with check (public.can_run(club_id, 'lab'));
create policy "lab items: admin edits" on public.lab_items for update to authenticated using (public.can_run(club_id, 'lab')) with check (public.can_run(club_id, 'lab'));
create policy "lab items: admin deletes" on public.lab_items for delete to authenticated using (public.can_run(club_id, 'lab'));
revoke update on public.lab_items from authenticated, anon;
grant update (name, category, total, note) on public.lab_items to authenticated;
revoke all on public.lab_requests, public.lab_builds, public.lab_build_parts from authenticated, anon;

-- The most of an item that is out on any one day between two dates.
create or replace function public.lab_out(iid bigint, p_from date, p_to date, skip_request bigint default null)
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce(max(d.n), 0)::int from (
    select (select coalesce(sum(r.qty), 0) from public.lab_requests r
             where r.item_id = iid and r.status = 'approved' and r.id is distinct from skip_request
               -- something not given back yet is still out, even after its return date
               and day >= r.need_on and (day <= r.back_on or r.back_on < public.school_today())) as n
      from generate_series(p_from, least(p_to, p_from + 60), interval '1 day') g(ts), lateral (select g.ts::date as day) x
  ) d;
$$;
revoke execute on function public.lab_out(bigint, date, date, bigint) from public, anon, authenticated;

create or replace function public.lab_stock(cid bigint)
returns table (id bigint, name text, category text, total int, free int, note text)
language sql stable security definer set search_path = public
as $$
  select i.id, i.name, i.category, i.total, greatest(0, i.total - public.lab_out(i.id, public.school_today(), public.school_today())), i.note
    from public.lab_items i where i.club_id = cid and public.my_kind() is not null order by i.category, i.name;
$$;

create or replace function public.lab_request(iid bigint, p_qty int, p_from date, p_to date, p_reason text)
returns void
language plpgsql security definer set search_path = public
as $$
declare i public.lab_items; today date := public.school_today();
begin
  select * into i from public.lab_items where id = iid;
  if i.id is null or not public.club_has(i.club_id, 'lab') or not public.is_member(i.club_id) then raise exception 'Only members of this club can borrow equipment.'; end if;
  if p_from < today or p_from > today + 60 or p_to < p_from or p_to > p_from + 30 then raise exception 'Choose dates in the next 60 days, for 30 days at most.'; end if;
  if p_qty < 1 or p_qty > i.total then raise exception 'The lab has % of these.', i.total; end if;
  if (select count(*) from public.lab_requests where user_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then raise exception 'Daily limit: 5 requests a day.'; end if;
  insert into public.lab_requests (club_id, item_id, user_id, qty, need_on, back_on, reason) values (i.club_id, iid, auth.uid(), p_qty, p_from, p_to, btrim(p_reason));
  perform public.notify_users(public.club_admin_ids(i.club_id, 'lab'), 'lab', 'Equipment request: ' || p_qty || ' × ' || i.name, left(btrim(p_reason), 140), 'club-admin.html#lab-admin');
end $$;
create or replace function public.my_lab_requests(cid bigint)
returns table (id bigint, item text, qty int, need_on date, back_on date, reason text, status text, admin_note text)
language sql stable security definer set search_path = public
as $$
  select r.id, i.name, r.qty, r.need_on, r.back_on, r.reason, r.status, r.admin_note
    from public.lab_requests r join public.lab_items i on i.id = r.item_id
   where r.club_id = cid and r.user_id = auth.uid() order by r.created_at desc limit 20;
$$;
create or replace function public.lab_requests_admin(cid bigint)
returns table (id bigint, item text, qty int, need_on date, back_on date, reason text, status text, admin_note text, who text, grade text, created_at timestamptz, free int, late boolean)
language sql stable security definer set search_path = public
as $$
  select r.id, i.name, r.qty, r.need_on, r.back_on, r.reason, r.status, r.admin_note, coalesce(nullif(u.full_name, ''), u.username), u.grade, r.created_at,
         greatest(0, i.total - public.lab_out(i.id, r.need_on, r.back_on, r.id)), r.status = 'approved' and r.back_on < public.school_today()
    from public.lab_requests r join public.lab_items i on i.id = r.item_id join public.profiles u on u.id = r.user_id
   where r.club_id = cid and public.can_run(cid, 'lab')
   order by (r.status = 'pending') desc, (r.status = 'approved') desc, r.need_on limit 200;
$$;
create or replace function public.lab_decide(rid bigint, p_status text, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare r public.lab_requests; i public.lab_items;
begin
  select * into r from public.lab_requests where id = rid;
  if r.id is null or not public.can_run(r.club_id, 'lab') then raise exception 'Not allowed'; end if;
  select * into i from public.lab_items where id = r.item_id for update;   -- one decision at a time per item
  select * into r from public.lab_requests where id = rid;
  if not ((r.status = 'pending' and p_status in ('approved', 'declined')) or (r.status = 'approved' and p_status = 'returned')) then
    raise exception 'This request was already handled.'; end if;
  if p_status = 'approved' and i.total - public.lab_out(i.id, r.need_on, r.back_on, r.id) < r.qty then
    raise exception 'Not enough free on those days.'; end if;
  update public.lab_requests set status = p_status, admin_note = btrim(coalesce(p_note, '')) where id = rid;
  if p_status <> 'returned' then
    perform public.notify_users(array[r.user_id], 'lab', case p_status when 'approved' then 'You can borrow: ' else 'Request declined: ' end || r.qty || ' × ' || i.name,
      left(coalesce(p_note, ''), 200), public.club_link(r.club_id, 'lab'));
  end if;
end $$;
create or replace function public.lab_cancel(rid bigint)
returns void language sql security definer set search_path = public
as $$ update public.lab_requests set status = 'cancelled' where id = rid and user_id = auth.uid() and status = 'pending'; $$;

-- Builds. Parts come as [{ "item_id": 3, "qty": 2 }, { "name": "Propeller", "qty": 4 }].
create or replace function public.lab_build_save(cid bigint, p_title text, p_description text, p_parts jsonb)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare bid bigint; part jsonb; is_admin boolean := coalesce(public.can_run(cid, 'lab'), false); it public.lab_items;
begin
  if not public.club_has(cid, 'lab') or not (is_admin or public.is_member(cid)) then raise exception 'Only members of this club can suggest a build.'; end if;
  if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) not between 1 and 25 then raise exception 'Add 1 to 25 parts.'; end if;
  if not is_admin and (select count(*) from public.lab_builds where author_id = auth.uid() and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: 3 builds a day.'; end if;
  insert into public.lab_builds (club_id, author_id, title, description, status)
    values (cid, auth.uid(), btrim(p_title), btrim(coalesce(p_description, '')), case when is_admin then 'approved' else 'pending' end) returning id into bid;
  for part in select * from jsonb_array_elements(p_parts) loop
    it := null;
    if part ->> 'item_id' is not null then
      select * into it from public.lab_items where id = (part ->> 'item_id')::bigint and club_id = cid;
      if it.id is null then raise exception 'That part is not in the lab list.'; end if;
    end if;
    insert into public.lab_build_parts (build_id, item_id, name, qty) values (bid, it.id, coalesce(it.name, btrim(part ->> 'name')), coalesce((part ->> 'qty')::int, 1));
  end loop;
  if not is_admin then
    perform public.notify_users(public.club_admin_ids(cid, 'lab'), 'lab', 'Build idea to check: ' || left(btrim(p_title), 100), '', 'club-admin.html#lab-admin');
  end if;
  return bid;
end $$;
create or replace function public.lab_builds_feed(cid bigint)
returns table (id bigint, title text, description text, status text, author text, mine boolean, parts jsonb)
language sql stable security definer set search_path = public
as $$
  select b.id, b.title, b.description, b.status, coalesce(nullif(u.full_name, ''), u.username), b.author_id is not distinct from auth.uid(),
         (select jsonb_agg(jsonb_build_object('name', coalesce(i.name, p.name), 'qty', p.qty, 'have',
                   case when i.id is null then 0 else least(p.qty, greatest(0, i.total - public.lab_out(i.id, public.school_today(), public.school_today()))) end) order by p.id)
            from public.lab_build_parts p left join public.lab_items i on i.id = p.item_id where p.build_id = b.id)
    from public.lab_builds b left join public.profiles u on u.id = b.author_id
   where b.club_id = cid and public.my_kind() is not null and (b.status = 'approved' or b.author_id = auth.uid() or public.can_run(cid, 'lab'))
   order by (b.status = 'pending') desc, b.created_at desc;
$$;
create or replace function public.lab_build_decide(bid bigint, p_ok boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare b public.lab_builds;
begin
  select * into b from public.lab_builds where id = bid;
  if b.id is null or not (public.can_run(b.club_id, 'lab') or (b.author_id = auth.uid() and not p_ok and public.my_kind() is not null)) then raise exception 'Not allowed'; end if;
  if p_ok then
    update public.lab_builds set status = 'approved' where id = bid;
    if b.status = 'pending' then
      perform public.notify_users(public.club_member_ids(b.club_id), 'lab', 'New build idea: ' || left(b.title, 100), 'See which parts we have and which are missing.', public.club_link(b.club_id, 'lab'));
    end if;
  else delete from public.lab_builds where id = bid; end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. Photo limit and storage now include student posts and projects
-- ---------------------------------------------------------------------
create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select (
      (select count(*) from public.showcase_media m join public.showcase_posts p on p.id = m.post_id
        where p.author_id = uid and m.created_at >= public.week_start())
    + (select count(*) from public.news_articles where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.organizations where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.charity_needs where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.quizzes where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.fixit_photos where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.role_models where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.scholarships where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.club_posts where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.projects where author_id = uid and photo_path is not null and photo_at >= public.week_start())
  )::int;
$$;
create or replace function public.club_bytes_used(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(bytes) from public.showcase_media where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.news_articles where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.organizations where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.charity_needs where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.quizzes where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.fixit_photos where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.role_models where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.scholarships where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.club_posts where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.projects where club_id = cid), 0);
$$;
-- (Trigger names sort after projects_prepare, which fills in author_id first.)
create trigger projects_weekly_limit before insert or update of photo_path on public.projects
  for each row execute function public.enforce_weekly_images();
create trigger projects_storage_limit before insert or update of bytes on public.projects
  for each row execute function public.check_club_storage();

update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['projects', 'ideas', 'opportunities', 'challenges', 'lab']) as f)
 where slug = 'science-innovation';

revoke execute on all functions in schema public from public, anon;

-- >>> sql/13_civics.sql
-- =====================================================================
-- 13: Civics & Ethics Club: debates, secret-ballot elections,
--     quotes & rights. (Suggestions, polls and ethical experiences use
--     the shared boards in file 11.)
-- Run after 12_science.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Debates. The audience votes before and after; the side that moved
--    more minds wins (the "Oxford" way of judging a debate).
-- ---------------------------------------------------------------------
create table public.debates (
  id            bigint generated always as identity primary key,
  club_id       bigint not null references public.clubs (id) on delete cascade,
  motion        text not null check (char_length(btrim(motion)) between 8 and 200),
  background    text not null default '' check (char_length(background) <= 1500),
  place         text not null default '' check (char_length(place) <= 80),
  starts_at     timestamptz not null,
  seats         int not null default 3 check (seats between 1 and 10),   -- speakers on each side
  phase         text not null default 'signup' check (phase in ('signup', 'after', 'done')),
  best_speaker  text not null default '' check (char_length(best_speaker) <= 80),
  created_at    timestamptz not null default now()
);
create index debates_idx on public.debates (club_id, starts_at desc);
create table public.debate_people (
  debate_id   bigint not null references public.debates (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        text not null check (role in ('for', 'against', 'judge', 'timekeeper')),
  created_at  timestamptz not null default now(),
  primary key (debate_id, user_id)
);
create table public.debate_votes (
  debate_id   bigint not null references public.debates (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  before      text check (before in ('for', 'against', 'unsure')),
  after       text check (after in ('for', 'against', 'unsure')),
  primary key (debate_id, user_id)
);
alter table public.debates enable row level security;
alter table public.debate_people enable row level security;
alter table public.debate_votes enable row level security;
create policy "debates: everyone reads" on public.debates for select to authenticated using (public.my_kind() is not null);
create policy "debates: admin adds" on public.debates for insert to authenticated with check (public.can_run(club_id, 'debates') and phase = 'signup');
create policy "debates: admin edits" on public.debates for update to authenticated using (public.can_run(club_id, 'debates')) with check (public.can_run(club_id, 'debates'));
create policy "debates: admin deletes" on public.debates for delete to authenticated using (public.can_run(club_id, 'debates'));
revoke update on public.debates from authenticated, anon;
grant update (motion, background, place, starts_at, seats, phase, best_speaker) on public.debates to authenticated;
revoke all on public.debate_people, public.debate_votes from authenticated, anon;

create or replace function public.debate_signup(did bigint, p_role text)
returns void
language plpgsql security definer set search_path = public
as $$
declare d public.debates; cap int;
begin
  select * into d from public.debates where id = did for update;
  if d.id is null or not public.is_active_student() or not public.club_has(d.club_id, 'debates') then raise exception 'Not allowed'; end if;
  if d.phase <> 'signup' or d.starts_at <= now() then raise exception 'Sign-up is closed.'; end if;
  if p_role is null then delete from public.debate_people where debate_id = did and user_id = auth.uid(); return; end if;
  if p_role not in ('for', 'against', 'judge', 'timekeeper') then raise exception 'Choose a role.'; end if;
  cap := case p_role when 'judge' then 3 when 'timekeeper' then 1 else d.seats end;
  if (select count(*) from public.debate_people where debate_id = did and role = p_role and user_id <> auth.uid()) >= cap then raise exception 'That role is full.'; end if;
  insert into public.debate_people (debate_id, user_id, role) values (did, auth.uid(), p_role)
    on conflict (debate_id, user_id) do update set role = excluded.role, created_at = now();
end $$;
create or replace function public.debate_remove(did bigint, p_user uuid)
returns void language sql security definer set search_path = public
as $$
  delete from public.debate_people x using public.debates d
   where d.id = did and x.debate_id = did and x.user_id = p_user and public.can_run(d.club_id, 'debates');
$$;
-- "before" is open until the admin says the speeches are over; "after" from then until the result.
create or replace function public.debate_vote(did bigint, p_side text)
returns void
language plpgsql security definer set search_path = public
as $$
declare d public.debates;
begin
  select * into d from public.debates where id = did;
  if d.id is null or not public.is_active_student() or not public.club_has(d.club_id, 'debates') then raise exception 'Not allowed'; end if;
  if p_side is null or p_side not in ('for', 'against', 'unsure') then raise exception 'Choose a side.'; end if;
  if d.phase = 'done' then raise exception 'Voting is closed.'; end if;
  if d.phase = 'signup' then
    insert into public.debate_votes (debate_id, user_id, before) values (did, auth.uid(), p_side)
      on conflict (debate_id, user_id) do update set before = excluded.before;
  else
    -- Only people who voted before count: that is what shows who changed their mind.
    update public.debate_votes set after = p_side where debate_id = did and user_id = auth.uid() and before is not null;
    if not found then raise exception 'Only people who voted before the debate can vote after it.'; end if;
  end if;
end $$;
create or replace function public.debates_feed(cid bigint)
returns table (id bigint, motion text, background text, place text, starts_at timestamptz, seats int, phase text, best_speaker text,
               people jsonb, my_role text, my_before text, my_after text, votes bigint, result jsonb)
language sql stable security definer set search_path = public
as $$
  select d.id, d.motion, d.background, d.place, d.starts_at, d.seats, d.phase, d.best_speaker,
         coalesce((select jsonb_agg(jsonb_build_object('role', x.role, 'name', coalesce(nullif(u.full_name, ''), u.username), 'grade', u.grade,
                    'user_id', case when public.can_run(d.club_id, 'debates') then u.id end) order by x.created_at)
                    from public.debate_people x join public.profiles u on u.id = x.user_id where x.debate_id = d.id), '[]'),
         (select x.role from public.debate_people x where x.debate_id = d.id and x.user_id = auth.uid()),
         v.before, v.after, (select count(*) from public.debate_votes w where w.debate_id = d.id),
         case when d.phase = 'done' then (
           select jsonb_build_object('n', count(*),
             'for_before', count(*) filter (where w.before = 'for'), 'for_after', count(*) filter (where w.after = 'for'),
             'against_before', count(*) filter (where w.before = 'against'), 'against_after', count(*) filter (where w.after = 'against'))
             from public.debate_votes w where w.debate_id = d.id and w.after is not null) end
    from public.debates d left join public.debate_votes v on v.debate_id = d.id and v.user_id = auth.uid()
   where d.club_id = cid and public.my_kind() is not null
   order by (d.phase <> 'done') desc, case when d.phase <> 'done' then d.starts_at end, d.starts_at desc limit 40;
$$;
create or replace function public.notify_debate()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare link text := public.club_link(new.club_id, 'debates'); ids uuid[];
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(public.club_member_ids(new.club_id), 'debate', 'New debate: ' || left(new.motion, 110), 'Sign up to speak, or vote for a side.', link);
  elsif new.phase <> old.phase then
    select coalesce(array_agg(user_id), '{}') into ids from (select user_id from public.debate_people where debate_id = new.id
      union select user_id from public.debate_votes where debate_id = new.id) q;
    if new.phase = 'after' then
      perform public.notify_users(ids, 'debate', 'The speeches are over. Vote again!', left(new.motion, 140), link);
    elsif new.phase = 'done' then
      perform public.notify_users(ids, 'debate', 'Debate result is out', left(new.motion, 140), link);
    end if;
  end if;
  return new;
end $$;
create trigger debates_notify after insert or update on public.debates for each row execute function public.notify_debate();

-- ---------------------------------------------------------------------
-- 2. Elections: student council, class representatives, ministers...
--
--    Secret ballot. Two separate tables: who has voted (no choices),
--    and the ballots (no names, no times). Nobody can join them, the
--    admins included. One vote each. Nobody, not even the admin, sees
--    any count before voting closes. Positions and candidates lock when
--    voting opens, and the closing time can then only be made later.
-- ---------------------------------------------------------------------
create table public.elections (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 4 and 120),
  description  text not null default '' check (char_length(description) <= 1500),
  audience     text not null default 'school' check (audience in ('school', 'members')),
  grades       text[] not null default '{}' check (cardinality(grades) <= 20),   -- empty = every grade; '10' matches 10A, 10B...
  opens_at     timestamptz not null,
  closes_at    timestamptz not null,
  created_at   timestamptz not null default now(),
  check (closes_at > opens_at)
);
create index elections_idx on public.elections (club_id, closes_at desc);
create table public.election_positions (
  id           bigint generated always as identity primary key,
  election_id  bigint not null references public.elections (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 2 and 80),
  seats        int not null default 1 check (seats between 1 and 10),
  position     int not null default 0
);
create index election_positions_idx on public.election_positions (election_id, position);
create table public.election_candidates (
  id           bigint generated always as identity primary key,
  position_id  bigint not null references public.election_positions (id) on delete cascade,
  election_id  bigint not null references public.elections (id) on delete cascade,
  user_id      uuid references public.profiles (id) on delete set null,
  name         text not null check (char_length(btrim(name)) between 2 and 80),
  grade        text not null default '' check (char_length(grade) <= 20),
  manifesto    text not null default '' check (char_length(manifesto) <= 1200),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at   timestamptz not null default now(),
  unique (election_id, user_id)
);
create index election_candidates_idx on public.election_candidates (election_id, position_id);
create table public.election_voters (
  election_id  bigint not null references public.elections (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  primary key (election_id, user_id)
);
create table public.election_ballots (
  id            uuid primary key default gen_random_uuid(),
  position_id   bigint not null references public.election_positions (id) on delete cascade,
  candidate_id  bigint not null references public.election_candidates (id) on delete cascade
);
create index election_ballots_idx on public.election_ballots (position_id, candidate_id);
alter table public.elections enable row level security;
alter table public.election_positions enable row level security;
alter table public.election_candidates enable row level security;
alter table public.election_voters enable row level security;
alter table public.election_ballots enable row level security;
revoke all on public.elections, public.election_positions, public.election_candidates, public.election_voters, public.election_ballots from authenticated, anon;

create or replace function public.can_vote_in(eid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.elections e join public.profiles u on u.id = auth.uid()
    where e.id = eid and public.is_active_student() and public.club_has(e.club_id, 'elections')
      and (e.audience = 'school' or public.is_member(e.club_id))
      and (e.grades = '{}' or exists (select 1 from unnest(e.grades) g
             where upper(regexp_replace(u.grade, '\s', '', 'g')) ~ ('^' || upper(regexp_replace(g, '[^A-Za-z0-9]', '', 'g')) || case when g ~ '\d$' then '(\D|$)' else '$' end))));
$$;

-- Create, or edit before voting opens. Positions: [{ "title": "President", "seats": 1 }, ...]
create or replace function public.election_save(cid bigint, eid bigint, p_title text, p_description text, p_audience text, p_grades text[],
  p_opens timestamptz, p_closes timestamptz, p_positions jsonb)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare e public.elections; the_id bigint := eid; x jsonb; n int := 0; keep bigint[] := '{}'; pos_id bigint;
begin
  if not public.can_run(cid, 'elections') then raise exception 'Not allowed'; end if;
  if the_id is not null then
    select * into e from public.elections where id = the_id and club_id = cid for update;
    if e.id is null then raise exception 'Not allowed'; end if;
    if e.closes_at <= now() then raise exception 'This election is over.'; end if;
    if e.opens_at <= now() then
      -- Voting has started: only the text, and a later closing time.
      if p_closes < e.closes_at then raise exception 'Voting has started, so it can only be made longer.'; end if;
      update public.elections set description = btrim(coalesce(p_description, '')), closes_at = p_closes where id = the_id;
      return the_id;
    end if;
  end if;
  if p_opens < now() - interval '5 minutes' then raise exception 'The opening time must be in the future.'; end if;
  if p_closes <= p_opens then raise exception 'Voting must close after it opens.'; end if;
  if jsonb_typeof(p_positions) <> 'array' or jsonb_array_length(p_positions) not between 1 and 12 then raise exception 'Add 1 to 12 positions.'; end if;
  if the_id is null then
    insert into public.elections (club_id, title, description, audience, grades, opens_at, closes_at)
      values (cid, btrim(p_title), btrim(coalesce(p_description, '')), p_audience, coalesce(p_grades, '{}'), p_opens, p_closes) returning id into the_id;
  else
    update public.elections set title = btrim(p_title), description = btrim(coalesce(p_description, '')), audience = p_audience,
      grades = coalesce(p_grades, '{}'), opens_at = p_opens, closes_at = p_closes where id = the_id;
  end if;
  for x in select * from jsonb_array_elements(p_positions) loop
    n := n + 1; pos_id := null;
    if x ->> 'id' is not null then
      update public.election_positions set title = btrim(x ->> 'title'), seats = coalesce((x ->> 'seats')::int, 1), position = n
        where id = (x ->> 'id')::bigint and election_id = the_id returning id into pos_id;
    end if;
    if pos_id is null then
      insert into public.election_positions (election_id, title, seats, position)
        values (the_id, btrim(x ->> 'title'), coalesce((x ->> 'seats')::int, 1), n) returning id into pos_id;
    end if;
    keep := keep || pos_id;
  end loop;
  delete from public.election_positions where election_id = the_id and not (id = any (keep));
  if eid is null then
    perform public.notify_users(case when p_audience = 'members' then public.club_member_ids(cid)
        else (select coalesce(array_agg(id), '{}') from public.profiles where kind = 'student' and not is_disabled) end,
      'election', 'Election: ' || left(btrim(p_title), 110), 'See the positions, or stand as a candidate.', public.club_link(cid, 'elections'));
  end if;
  return the_id;
end $$;
create or replace function public.election_delete(eid bigint)
returns void language sql security definer set search_path = public
as $$ delete from public.elections e where e.id = eid and public.can_run(e.club_id, 'elections'); $$;

-- Stand as a candidate (a student, for themselves) until voting opens.
create or replace function public.candidate_apply(pos_id bigint, p_manifesto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.elections; me public.profiles;
begin
  select x.* into e from public.elections x join public.election_positions p on p.election_id = x.id where p.id = pos_id;
  select * into me from public.profiles where id = auth.uid();
  if e.id is null or not public.can_vote_in(e.id) then raise exception 'This election is not for your grade or club.'; end if;
  if e.opens_at <= now() then raise exception 'Voting has started, so candidates are locked.'; end if;
  if char_length(btrim(coalesce(p_manifesto, ''))) < 20 then raise exception 'Write a few sentences about what you would do.'; end if;
  insert into public.election_candidates (position_id, election_id, user_id, name, grade, manifesto)
    values (pos_id, e.id, me.id, coalesce(nullif(me.full_name, ''), me.username), me.grade, btrim(p_manifesto))
    on conflict (election_id, user_id) do update set position_id = excluded.position_id, manifesto = excluded.manifesto, status = 'pending';
  perform public.notify_users(public.club_admin_ids(e.club_id, 'elections'), 'election', 'Candidate to check: ' || coalesce(nullif(me.full_name, ''), me.username), left(e.title, 140), 'club-admin.html#elections-admin');
end $$;
create or replace function public.candidate_withdraw(eid bigint)
returns void language sql security definer set search_path = public
as $$
  delete from public.election_candidates c using public.elections e
   where e.id = eid and c.election_id = eid and c.user_id = auth.uid() and e.opens_at > now() and public.my_kind() is not null;
$$;
create or replace function public.candidate_decide(cand_id bigint, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
declare c public.election_candidates; e public.elections;
begin
  select * into c from public.election_candidates where id = cand_id;
  select * into e from public.elections where id = c.election_id;
  if e.id is null or not public.can_run(e.club_id, 'elections') then raise exception 'Not allowed'; end if;
  if e.opens_at <= now() then raise exception 'Voting has started, so candidates are locked.'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'Choose approve or turn down.'; end if;
  update public.election_candidates set status = p_status where id = cand_id;
  if c.user_id is not null and p_status <> c.status then
    perform public.notify_users(array[c.user_id], 'election', case p_status when 'approved' then 'You are a candidate!' else 'Your candidacy was not approved' end,
      left(e.title, 140), public.club_link(e.club_id, 'elections'));
  end if;
end $$;

-- One ballot: { "<position id>": [candidate ids] }. Leaving a position out is a blank vote.
create or replace function public.cast_ballot(eid bigint, p_choices jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.elections; pos public.election_positions; picks bigint[]; used int := 0;
begin
  select * into e from public.elections where id = eid;
  if e.id is null or not public.can_vote_in(eid) then raise exception 'You can''t vote in this election.'; end if;
  if now() < e.opens_at then raise exception 'Voting has not started.'; end if;
  if now() >= e.closes_at then raise exception 'Voting is closed.'; end if;
  begin
    insert into public.election_voters (election_id, user_id) values (eid, auth.uid());
  exception when unique_violation then raise exception 'You already voted.'; end;
  for pos in select * from public.election_positions where election_id = eid loop
    continue when jsonb_typeof(p_choices -> pos.id::text) is distinct from 'array';
    select coalesce(array_agg(distinct v::bigint), '{}') into picks from jsonb_array_elements_text(p_choices -> pos.id::text) v;
    if cardinality(picks) > pos.seats then raise exception 'Too many choices for %.', pos.title; end if;
    if exists (select 1 from unnest(picks) v where not exists (select 1 from public.election_candidates c where c.id = v and c.position_id = pos.id and c.status = 'approved')) then
      raise exception 'That candidate is not on the ballot.'; end if;
    insert into public.election_ballots (position_id, candidate_id) select pos.id, v from unnest(picks) v;
    used := used + cardinality(picks);
  end loop;
  if used = 0 then raise exception 'Choose at least one candidate.'; end if;
end $$;

create or replace function public.elections_feed(cid bigint)
returns table (id bigint, title text, description text, audience text, grades text[], opens_at timestamptz, closes_at timestamptz,
               can_vote boolean, voted boolean, turnout bigint, my_candidacy text, positions jsonb)
language sql stable security definer set search_path = public
as $$
  select e.id, e.title, e.description, e.audience, e.grades, e.opens_at, e.closes_at, public.can_vote_in(e.id),
         exists (select 1 from public.election_voters v where v.election_id = e.id and v.user_id = auth.uid()),
         (select count(*) from public.election_voters v where v.election_id = e.id),
         (select c.status from public.election_candidates c where c.election_id = e.id and c.user_id = auth.uid()),
         (select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'seats', p.seats, 'candidates',
             coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'grade', c.grade, 'manifesto', c.manifesto, 'status', c.status, 'mine', c.user_id is not distinct from auth.uid(),
                 -- counts appear only after voting closes
                 'votes', case when e.closes_at <= now() then (select count(*) from public.election_ballots b where b.candidate_id = c.id) end)
                 order by case when e.closes_at <= now() then -(select count(*) from public.election_ballots b where b.candidate_id = c.id) else 0 end, c.name)
               from public.election_candidates c
              where c.position_id = p.id and (c.status = 'approved' or c.user_id = auth.uid() or public.can_run(e.club_id, 'elections'))), '[]')) order by p.position)
            from public.election_positions p where p.election_id = e.id)
    from public.elections e
   where e.club_id = cid and public.my_kind() is not null
   order by (e.closes_at > now()) desc, e.closes_at desc limit 30;
$$;

-- ---------------------------------------------------------------------
-- 3. Quotes & rights
-- ---------------------------------------------------------------------
create table public.civics_cards (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  kind        text not null check (kind in ('quote', 'right')),
  title       text not null default '' check (char_length(title) <= 100),
  body        text not null check (char_length(btrim(body)) between 3 and 1200),
  source      text not null default '' check (char_length(source) <= 150),
  created_at  timestamptz not null default now()
);
create index civics_cards_idx on public.civics_cards (club_id, kind, id);
alter table public.civics_cards enable row level security;
create policy "civics cards: everyone reads" on public.civics_cards for select to authenticated using (public.my_kind() is not null);
create policy "civics cards: admin adds" on public.civics_cards for insert to authenticated with check (public.can_run(club_id, 'rights'));
create policy "civics cards: admin edits" on public.civics_cards for update to authenticated using (public.can_run(club_id, 'rights')) with check (public.can_run(club_id, 'rights'));
create policy "civics cards: admin deletes" on public.civics_cards for delete to authenticated using (public.can_run(club_id, 'rights'));
revoke update on public.civics_cards from authenticated, anon;
grant update (title, body, source) on public.civics_cards to authenticated;

-- Starting cards, in plain words, each with the article it comes from.
create or replace function public.seed_civics_cards(cid bigint)
returns void
language sql security definer set search_path = public
as $$
  insert into public.civics_cards (club_id, kind, title, body, source)
  select cid, v.kind, v.title, v.body, v.source from (values
    ('right', 'You are equal to everyone else', 'The law protects every person in the same way, whatever their language, religion, sex, ethnic group, wealth or opinion.', 'Constitution of Ethiopia, Article 25'),
    ('right', 'No one may beat you at school', 'Children have the right not to be hit or treated cruelly in schools and other places that care for them.', 'Constitution of Ethiopia, Article 36'),
    ('right', 'You may hold and share your opinion', 'You can think for yourself, look for information and say what you believe. It comes with limits: it does not allow insulting people''s dignity or spreading hate.', 'Constitution of Ethiopia, Article 29'),
    ('right', 'Girls and boys have the same rights', 'Women have equal rights with men, and equal protection of those rights.', 'Constitution of Ethiopia, Article 35'),
    ('right', 'Your private life is yours', 'Your home, your letters, your calls and your messages are private.', 'Constitution of Ethiopia, Article 26'),
    ('right', 'You choose your belief', 'Everyone is free to follow a religion or belief, and no one may be forced to follow or change one.', 'Constitution of Ethiopia, Article 27'),
    ('right', 'You may vote and be elected', 'At 18, every Ethiopian can vote. School elections are practice for that day.', 'Constitution of Ethiopia, Article 38'),
    ('right', 'You have the right to education', 'Everyone has the right to learn. Education should help each person grow fully and build respect between people.', 'Universal Declaration of Human Rights, Article 26'),
    ('quote', '', 'All human beings are born free and equal in dignity and rights.', 'Universal Declaration of Human Rights, Article 1'),
    ('quote', '', 'Injustice anywhere is a threat to justice everywhere.', 'Martin Luther King Jr., Letter from Birmingham Jail, 1963'),
    ('quote', '', 'If there is no struggle, there is no progress.', 'Frederick Douglass, 1857'),
    ('quote', '', 'When spiders'' webs unite, they can tie up a lion.', 'Ethiopian proverb')
  ) as v (kind, title, body, source)
  where not exists (select 1 from public.civics_cards c where c.club_id = cid);
$$;
revoke execute on function public.seed_civics_cards(bigint) from public, anon, authenticated;

update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['ideas', 'debates', 'elections', 'rights', 'ethics']) as f)
 where slug = 'civics-ethics';
select public.seed_civics_cards(id) from public.clubs where slug = 'civics-ethics';

revoke execute on all functions in schema public from public, anon;

-- >>> sql/14_explorer_english.sql
-- =====================================================================
-- 14: Young Explorer Club (exploration challenges) and English Learning
--     Club (word of the day, chain stories, guessing game).
--     Discoveries, the library and funny mistakes use the boards in 11.
-- Run after 13_civics.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Exploration challenges: a clue, a photo as proof, points when the
--    admin approves. Everyone's finds are shown after it closes.
-- ---------------------------------------------------------------------
alter table public.explore_challenges enable row level security;
create policy "explore: everyone reads" on public.explore_challenges for select to authenticated using (public.my_kind() is not null);
create policy "explore: admin adds" on public.explore_challenges for insert to authenticated with check (public.can_run(club_id, 'explore') and closes_at > now());
create policy "explore: admin edits" on public.explore_challenges for update to authenticated using (public.can_run(club_id, 'explore')) with check (public.can_run(club_id, 'explore'));
create policy "explore: admin deletes" on public.explore_challenges for delete to authenticated using (public.can_run(club_id, 'explore'));
revoke update on public.explore_challenges from authenticated, anon;
grant update (title, clue, points, needs_photo, closes_at) on public.explore_challenges to authenticated;
create or replace function public.notify_explore()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'explore', 'New exploration: ' || left(new.title, 100), left(new.clue, 140), public.club_link(new.club_id, 'explore'));
  return new;
end $$;
create trigger explore_notify after insert on public.explore_challenges for each row execute function public.notify_explore();
-- Deleting a challenge or a word takes its answers with it.
create or replace function public.drop_answers()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.club_posts where kind = tg_argv[0] and ref_id = old.id;
  return old;
end $$;
create trigger explore_drop after delete on public.explore_challenges for each row execute function public.drop_answers('proof');

create or replace function public.explore_counts(cid bigint)
returns table (challenge_id bigint, found bigint)
language sql stable security definer set search_path = public
as $$
  select c.id, count(p.id) from public.explore_challenges c
    left join public.club_posts p on p.kind = 'proof' and p.ref_id = c.id and p.status = 'approved'
   where c.club_id = cid and public.my_kind() is not null group by c.id;
$$;
create or replace function public.explore_leaderboard(cid bigint)
returns table (full_name text, grade text, points bigint, solved bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.grade, sum(c.points), count(*), u.id = auth.uid()
    from public.club_posts p join public.explore_challenges c on c.id = p.ref_id join public.profiles u on u.id = p.author_id
   where p.kind = 'proof' and p.club_id = cid and p.status = 'approved' and u.kind = 'student' and not u.is_disabled and public.my_kind() is not null
   group by u.id order by 3 desc, 4 desc, min(p.created_at) limit 10;
$$;

-- ---------------------------------------------------------------------
-- 2. Word of the day. Words can be added weeks ahead; students only see
--    a word from its day on.
-- ---------------------------------------------------------------------
alter table public.words enable row level security;
create policy "words: from their day on" on public.words for select to authenticated
  using ((show_on <= public.school_today() and public.my_kind() is not null) or public.can_run(club_id, 'words'));
create policy "words: admin adds" on public.words for insert to authenticated with check (public.can_run(club_id, 'words'));
create policy "words: admin edits" on public.words for update to authenticated using (public.can_run(club_id, 'words')) with check (public.can_run(club_id, 'words'));
create policy "words: admin deletes" on public.words for delete to authenticated using (public.can_run(club_id, 'words'));
revoke update on public.words from authenticated, anon;
grant update (word, say, part, meaning, example, tigrigna, show_on) on public.words to authenticated;
create trigger words_drop after delete on public.words for each row execute function public.drop_answers('sentence');

create or replace function public.seed_words(cid bigint)
returns void
language sql security definer set search_path = public
as $$
  insert into public.words (club_id, word, say, part, meaning, example, show_on)
  select cid, v.word, v.say, v.part, v.meaning, v.example, public.school_today() + v.n from (values
    (0,  'curious',     'KYOOR-ee-us',      'adjective', 'Wanting to know or learn about something.', 'She was curious about how the radio worked, so she opened it.'),
    (1,  'persevere',   'pur-suh-VEER',     'verb',      'To keep trying even when it is difficult.', 'He persevered with maths and passed the exam.'),
    (2,  'generous',    'JEN-er-us',        'adjective', 'Happy to give time, help or things to others.', 'It was generous of you to share your lunch.'),
    (3,  'opportunity', 'op-er-TOO-ni-tee', 'noun',      'A good chance to do something.', 'The debate is an opportunity to practise speaking.'),
    (4,  'reliable',    'ri-LY-uh-bul',     'adjective', 'Someone or something you can trust to do what is expected.', 'Ask Sara. She is reliable and always on time.'),
    (5,  'encourage',   'in-KUR-ij',        'verb',      'To give someone hope or confidence.', 'Our teacher encourages us to ask questions.'),
    (6,  'solution',    'suh-LOO-shun',     'noun',      'An answer to a problem.', 'We found a cheap solution to the broken tap.'),
    (7,  'confident',   'KON-fi-dent',      'adjective', 'Sure that you can do something well.', 'After practising, he felt confident on stage.'),
    (8,  'improve',     'im-PROOV',         'verb',      'To become better, or make something better.', 'Reading every day will improve your English.'),
    (9,  'evidence',    'EV-i-dens',        'noun',      'Facts that show something is true.', 'What evidence do you have for that idea?'),
    (10, 'grateful',    'GRAYT-ful',        'adjective', 'Feeling thankful.', 'I am grateful for your help.'),
    (11, 'cooperate',   'koh-OP-er-ayt',    'verb',      'To work together for the same goal.', 'If the two classes cooperate, we can finish today.'),
    (12, 'challenge',   'CHAL-inj',         'noun',      'Something difficult that tests what you can do.', 'Climbing the hill was a challenge.'),
    (13, 'honest',      'ON-ist',           'adjective', 'Telling the truth. The h is silent.', 'Be honest: did you like the story?')
  ) as v (n, word, say, part, meaning, example)
  where not exists (select 1 from public.words w where w.club_id = cid);
$$;
revoke execute on function public.seed_words(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Chain stories: one line each, never two lines in a row by the same
--    person, until the story reaches its last line.
-- ---------------------------------------------------------------------
create table public.chain_stories (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 3 and 80),
  max_lines   int not null default 20 check (max_lines between 5 and 60),
  status      text not null default 'open' check (status in ('open', 'done')),
  created_at  timestamptz not null default now(),
  ended_at    timestamptz
);
create index chain_stories_idx on public.chain_stories (club_id, status, created_at desc);
create table public.chain_lines (
  id          bigint generated always as identity primary key,
  story_id    bigint not null references public.chain_stories (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 3 and 250),
  created_at  timestamptz not null default now()
);
create index chain_lines_idx on public.chain_lines (story_id, id);
alter table public.chain_stories enable row level security;
alter table public.chain_lines enable row level security;
revoke all on public.chain_stories, public.chain_lines from authenticated, anon;

create or replace function public.chain_start(cid bigint, p_title text, p_first text, p_max int default 20)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare sid bigint; is_admin boolean := coalesce(public.can_run(cid, 'story'), false);
begin
  if not public.club_has(cid, 'story') or not (is_admin or public.is_active_student()) then raise exception 'Not allowed'; end if;
  if not is_admin then
    if (select count(*) from public.chain_stories where club_id = cid and status = 'open') >= 6 then raise exception 'There are already 6 open stories. Add a line to one of them first.'; end if;
    if exists (select 1 from public.chain_stories s where s.club_id = cid and s.status = 'open'
        and (select l.author_id from public.chain_lines l where l.story_id = s.id order by l.id limit 1) = auth.uid()) then
      raise exception 'You already started a story that is still open.'; end if;
  end if;
  if char_length(btrim(coalesce(p_first, ''))) not between 3 and 250 then raise exception 'Write the first sentence (up to 250 letters).'; end if;
  insert into public.chain_stories (club_id, title, max_lines) values (cid, btrim(p_title), coalesce(p_max, 20)) returning id into sid;
  insert into public.chain_lines (story_id, author_id, body) values (sid, auth.uid(), btrim(p_first));
  perform public.notify_users(public.club_member_ids(cid), 'story', 'New chain story: ' || left(btrim(p_title), 80), left(btrim(p_first), 140), public.club_link(cid, 'story'));
  return sid;
end $$;
create or replace function public.chain_add(sid bigint, p_body text)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.chain_stories; last_author uuid; n int;
begin
  select * into s from public.chain_stories where id = sid for update;   -- one line at a time
  if s.id is null or not public.club_has(s.club_id, 'story') or not (public.is_active_student() or public.can_run(s.club_id, 'story')) then raise exception 'Not allowed'; end if;
  if s.status <> 'open' then raise exception 'This story is finished.'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 3 and 250 then raise exception 'Write one sentence (up to 250 letters).'; end if;
  select author_id into last_author from public.chain_lines where story_id = sid order by id desc limit 1;
  if last_author = auth.uid() then raise exception 'You wrote the last line. Wait for someone else to add one.'; end if;
  insert into public.chain_lines (story_id, author_id, body) values (sid, auth.uid(), btrim(p_body));
  select count(*) into n from public.chain_lines where story_id = sid;
  if n >= s.max_lines then
    update public.chain_stories set status = 'done', ended_at = now() where id = sid;
    perform public.notify_users((select array_agg(distinct author_id) from public.chain_lines where story_id = sid), 'story', 'Story finished: ' || left(s.title, 100), 'Read what you all wrote.', public.club_link(s.club_id, 'story'));
  end if;
end $$;
create or replace function public.chain_feed(cid bigint)
returns table (id bigint, title text, max_lines int, status text, created_at timestamptz, ended_at timestamptz, lines jsonb)
language sql stable security definer set search_path = public
as $$
  select s.id, s.title, s.max_lines, s.status, s.created_at, s.ended_at,
         (select jsonb_agg(jsonb_build_object('id', l.id, 'mine', l.author_id = auth.uid(), 'author', coalesce(nullif(u.full_name, ''), u.username),
                    'hidden', public.report_count('line', l.id) >= 3,
                    'reports', case when adm.yes then public.report_count('line', l.id) end,
                    'body', case when public.report_count('line', l.id) >= 3 and not adm.yes then '' else l.body end) order by l.id)
            from public.chain_lines l join public.profiles u on u.id = l.author_id where l.story_id = s.id)
    from public.chain_stories s cross join lateral (select coalesce(public.can_run(s.club_id, 'story'), false) as yes) adm
   where s.club_id = cid and public.my_kind() is not null order by (s.status = 'open') desc, coalesce(s.ended_at, s.created_at) desc limit 30;
$$;
create or replace function public.chain_manage(sid bigint, p_action text, p_line bigint default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.chain_stories s where s.id = sid and public.can_run(s.club_id, 'story')) then raise exception 'Not allowed'; end if;
  if p_action = 'finish' then update public.chain_stories set status = 'done', ended_at = now() where id = sid and status = 'open';
  elsif p_action = 'delete' then delete from public.chain_stories where id = sid;
  elsif p_action = 'delete_line' then delete from public.chain_lines where id = p_line and story_id = sid;
  else raise exception 'Unknown action'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 4. Guessing game: describe a film, singer, book... in English; others
--    guess. Clue 2 opens after 6 hours or 5 wrong guesses, clue 3 after
--    12 hours or 10. Fewer clues, more points: 3, 2, 1.
-- ---------------------------------------------------------------------
create table public.guess_games (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  category    text not null check (category in ('film', 'music', 'book', 'sport', 'history', 'place', 'other')),
  clues       text[] not null check (cardinality(clues) = 3),
  answer      text not null check (char_length(btrim(answer)) between 2 and 80),
  accepted    text[] not null default '{}',
  created_at  timestamptz not null default now(),
  closes_at   timestamptz not null default now() + interval '3 days'
);
create index guess_games_idx on public.guess_games (club_id, closes_at desc);
create table public.guess_tries (
  id          bigint generated always as identity primary key,
  game_id     bigint not null references public.guess_games (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 80),
  points      int not null default 0,       -- 0 = wrong
  created_at  timestamptz not null default now()
);
create index guess_tries_idx on public.guess_tries (game_id, user_id);
alter table public.guess_games enable row level security;
alter table public.guess_tries enable row level security;
revoke all on public.guess_games, public.guess_tries from authenticated, anon;

-- Same answer: ignores capitals, spaces, punctuation and a leading "the".
create or replace function public.norm_guess(t text)
returns text language sql immutable set search_path = public
as $$ select regexp_replace(regexp_replace(lower(btrim(coalesce(t, ''))), '^(the|a|an)\s+', ''), '[[:space:][:punct:]’‘“”]+', '', 'g'); $$;

create or replace function public.guess_clues_open(gid bigint)
returns int
language sql stable security definer set search_path = public
as $$
  select case when g.closes_at <= now() then 3 else least(3, 1 + greatest(
      floor(extract(epoch from now() - g.created_at) / 21600)::int,
      (select count(*) / 5 from public.guess_tries t where t.game_id = gid and t.points = 0)::int)) end
    from public.guess_games g where g.id = gid;
$$;
create or replace function public.guess_start(cid bigint, p_category text, p_clues text[], p_answer text, p_accepted text[] default '{}')
returns bigint
language plpgsql security definer set search_path = public
as $$
declare gid bigint; clean text[]; ans text := public.norm_guess(p_answer);
begin
  if not public.club_has(cid, 'guessing') or not (public.is_active_student() or public.can_run(cid, 'guessing')) then raise exception 'Not allowed'; end if;
  select array_agg(btrim(c)) into clean from unnest(p_clues) c;
  if cardinality(clean) is distinct from 3 or exists (select 1 from unnest(clean) c where char_length(c) not between 10 and 200) then
    raise exception 'Write 3 clues, each 10 to 200 letters long.'; end if;
  if ans = '' then raise exception 'Write the answer.'; end if;
  if char_length(ans) > 2 and exists (select 1 from unnest(clean) c where position(ans in public.norm_guess(c)) > 0) then raise exception 'A clue gives the answer away.'; end if;
  if (select count(*) from public.guess_games where author_id = auth.uid() and created_at > now() - interval '1 day') >= 2 then raise exception 'Daily limit: 2 games a day.'; end if;
  insert into public.guess_games (club_id, author_id, category, clues, answer, accepted)
    values (cid, auth.uid(), p_category, clean, btrim(p_answer), coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}')) returning id into gid;
  return gid;
end $$;
create or replace function public.guess_submit(gid bigint, p_guess text)
returns int   -- points won; 0 = wrong
language plpgsql security definer set search_path = public
as $$
declare g public.guess_games; pts int := 0;
begin
  select * into g from public.guess_games where id = gid for update;
  if g.id is null or not public.is_active_student() or not public.club_has(g.club_id, 'guessing') then raise exception 'Not allowed'; end if;
  if g.author_id = auth.uid() then raise exception 'You know the answer to this one!'; end if;
  if g.closes_at <= now() then raise exception 'This game is over.'; end if;
  if char_length(btrim(coalesce(p_guess, ''))) not between 1 and 80 then raise exception 'Write your guess.'; end if;
  if exists (select 1 from public.guess_tries where game_id = gid and user_id = auth.uid() and points > 0) then raise exception 'You already got this one.'; end if;
  if (select count(*) from public.guess_tries where game_id = gid and user_id = auth.uid()) >= 5 then raise exception 'You used your 5 guesses.'; end if;
  if public.norm_guess(p_guess) in (select public.norm_guess(a) from unnest(g.accepted || g.answer) a) then pts := 4 - public.guess_clues_open(gid); end if;
  insert into public.guess_tries (game_id, user_id, body, points) values (gid, auth.uid(), btrim(p_guess), pts);
  return pts;
end $$;
create or replace function public.guess_feed(cid bigint)
returns table (id bigint, category text, author text, mine boolean, clues text[], closes_at timestamptz, created_at timestamptz, answer text,
               my_tries text[], my_points int, right_count bigint, tries bigint, reports int)
language sql stable security definer set search_path = public
as $$
  select g.id, g.category, coalesce(nullif(u.full_name, ''), u.username), g.author_id = auth.uid(),
         case when g.author_id = auth.uid() or adm.yes then g.clues else g.clues[1:public.guess_clues_open(g.id)] end, g.closes_at, g.created_at,
         case when g.closes_at <= now() or g.author_id = auth.uid() or adm.yes or m.pts > 0 then g.answer end,
         coalesce(m.bodies, '{}'), coalesce(m.pts, 0),
         (select count(*) from public.guess_tries t where t.game_id = g.id and t.points > 0), (select count(*) from public.guess_tries t where t.game_id = g.id),
         case when adm.yes then public.report_count('game', g.id) end
    from public.guess_games g join public.profiles u on u.id = g.author_id
    cross join lateral (select coalesce(public.can_run(g.club_id, 'guessing'), false) as yes) adm
    left join lateral (select array_agg(t.body order by t.id) as bodies, max(t.points) as pts from public.guess_tries t where t.game_id = g.id and t.user_id = auth.uid()) m on true
   where g.club_id = cid and public.my_kind() is not null and (adm.yes or g.author_id = auth.uid() or public.report_count('game', g.id) < 3)
   order by (g.closes_at > now()) desc, g.created_at desc limit 40;
$$;
create or replace function public.guess_delete(gid bigint)
returns void language sql security definer set search_path = public
as $$ delete from public.guess_games g where g.id = gid and public.my_kind() is not null and (g.author_id = auth.uid() or public.can_run(g.club_id, 'guessing')); $$;
create or replace function public.guess_leaderboard(cid bigint, since timestamptz default '-infinity')
returns table (full_name text, grade text, points bigint, solved bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.grade, sum(t.points), count(*), u.id = auth.uid()
    from public.guess_tries t join public.guess_games g on g.id = t.game_id join public.profiles u on u.id = t.user_id
   where g.club_id = cid and t.points > 0 and t.created_at >= since and not u.is_disabled and public.my_kind() is not null
   group by u.id order by 3 desc, 4 desc, min(t.created_at) limit 10;
$$;

-- ---------------------------------------------------------------------
-- 5. Report a comment, a story line or a game. Three reports hide it
--    until the admin looks. The admin is told on the first report.
-- ---------------------------------------------------------------------
create or replace function public.report_content(p_kind text, p_item bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare cid bigint; feature text;
begin
  if not public.is_active_student() then raise exception 'Not allowed'; end if;
  if p_kind = 'comment' then
    select p.club_id, public.post_feature(p.kind) into cid, feature from public.club_post_comments c join public.club_posts p on p.id = c.post_id where c.id = p_item;
  elsif p_kind = 'line' then
    select s.club_id, 'story' into cid, feature from public.chain_lines l join public.chain_stories s on s.id = l.story_id where l.id = p_item;
  elsif p_kind = 'game' then
    select g.club_id, 'guessing' into cid, feature from public.guess_games g where g.id = p_item;
  end if;
  if cid is null then raise exception 'It was already removed.'; end if;
  insert into public.content_reports (kind, item_id, user_id) values (p_kind, p_item, auth.uid()) on conflict do nothing;
  if found and public.report_count(p_kind, p_item) = 1 then
    perform public.notify_users(public.club_admin_ids(cid, feature), 'report', 'A student reported something', 'Please look at it and delete it if it breaks the rules.',
      'club-admin.html#' || case feature when 'story' then 'story-admin' when 'guessing' then 'guessing-admin' else 'posts-admin' end);
  end if;
end $$;
-- The admin says it is fine: the reports are cleared.
create or replace function public.reports_clear(p_kind text, p_item bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.content_reports r where r.kind = p_kind and r.item_id = p_item and case p_kind
    when 'comment' then exists (select 1 from public.club_post_comments c join public.club_posts p on p.id = c.post_id where c.id = p_item and public.can_run(p.club_id, public.post_feature(p.kind)))
    when 'line' then exists (select 1 from public.chain_lines l join public.chain_stories s on s.id = l.story_id where l.id = p_item and public.can_run(s.club_id, 'story'))
    else exists (select 1 from public.guess_games g where g.id = p_item and public.can_run(g.club_id, 'guessing')) end;
$$;

update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['discoveries', 'explore', 'ideas']) as f) where slug = 'young-explorer';
update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['words', 'library', 'mistakes', 'story', 'guessing']) as f) where slug = 'english-learning';
select public.seed_words(id) from public.clubs where slug = 'english-learning';

revoke execute on all functions in schema public from public, anon;

-- >>> sql/15_red_gold_brown.sql
-- =====================================================================
-- 15: Red, gold, white, brown and light rose.
-- Run once, after 14_explorer_english.sql. It gives the nine starting clubs
-- their new colours, unless a school admin already picked another one.
-- =====================================================================

alter table public.clubs alter column color set default '#b3142a';

update public.clubs set color = '#b3142a' where slug = 'mini-media-art' and lower(color) in ('#f26a55', '#a6192e');
update public.clubs set color = '#d4ad62' where slug = 'charity-adikha-flet' and lower(color) in ('#f6c945', '#d4ad62');
update public.clubs set color = '#e8cdb5' where slug = 'health-campus' and lower(color) in ('#9fd9a8', '#cbd5bc');
update public.clubs set color = '#f3d3d6' where slug = 'girls' and lower(color) in ('#f2a6c6', '#ead5d8');
update public.clubs set color = '#5a3022' where slug = 'sport' and lower(color) in ('#6c6cf2', '#681d2d');
update public.clubs set color = '#7a1220' where slug = 'science-innovation' and lower(color) in ('#b8ecf4', '#c9d8d6');
update public.clubs set color = '#f1deb8' where slug = 'civics-ethics' and lower(color) in ('#d9c6a5', '#dcc7a1');
update public.clubs set color = '#8f5f3f' where slug = 'young-explorer' and lower(color) in ('#5fc4b0', '#2f5d62');
update public.clubs set color = '#d98088' where slug = 'english-learning' and lower(color) in ('#b48cf2', '#5b2a4e');

-- Functions stay closed to people who aren't logged in.
revoke execute on all functions in schema public from public, anon;

-- >>> sql/16_live.sql
-- =====================================================================
-- 16: Events, sports, "today", the school calendar, search, my progress,
--     help page, dashboards and club cover photos.
-- Run after 15_red_gold_brown.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Club cover photo: a built-in photo ("photo:<name>") or an upload
-- ---------------------------------------------------------------------
alter table public.clubs
  add column cover text not null default '' check (cover = '' or cover ~ '^photo:[a-z0-9-]{1,40}$' or cover ~ '^club/\d+/[A-Za-z0-9/_.-]{1,250}$'),
  add column cover_bytes bigint not null default 0 check (cover_bytes >= 0);

create or replace function public.check_club_cover()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.cover like 'club/%' and new.cover not like 'club/' || new.id || '/%' then raise exception 'This photo can''t be used here.'; end if;
  if new.cover not like 'club/%' then new.cover_bytes := 0; end if;
  return new;
end $$;
create trigger clubs_cover before insert or update of cover, cover_bytes on public.clubs
  for each row execute function public.check_club_cover();

-- ---------------------------------------------------------------------
-- 2. Events with "I'm coming", for any club
-- ---------------------------------------------------------------------
create table public.club_events (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  title             text not null check (char_length(btrim(title)) between 3 and 100),
  description       text not null default '' check (char_length(description) <= 2000),
  place             text not null default '' check (char_length(place) <= 80),
  starts_at         timestamptz not null,
  ends_at           timestamptz,
  spots             int check (spots between 1 and 5000),        -- empty = no limit
  photo_path        text check (char_length(photo_path) <= 300),
  photo_thumb_path  text check (char_length(photo_thumb_path) <= 300),
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at),
  check ((photo_path is null) = (photo_thumb_path is null))
);
create index club_events_idx on public.club_events (club_id, starts_at desc);
create index club_events_when_idx on public.club_events (starts_at);
create table public.event_rsvps (
  event_id    bigint not null references public.club_events (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  reminded    boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index event_rsvps_user_idx on public.event_rsvps (user_id);
alter table public.club_events enable row level security;
alter table public.event_rsvps enable row level security;
create policy "events: everyone reads" on public.club_events for select to authenticated using (public.my_kind() is not null);
create policy "events: admin adds" on public.club_events for insert to authenticated with check (public.can_run(club_id, 'events') and author_id = auth.uid());
create policy "events: admin edits" on public.club_events for update to authenticated using (public.can_run(club_id, 'events')) with check (public.can_run(club_id, 'events'));
create policy "events: admin deletes" on public.club_events for delete to authenticated using (public.can_run(club_id, 'events'));
revoke update on public.club_events from authenticated, anon;
grant update (title, description, place, starts_at, ends_at, spots, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.club_events to authenticated;
revoke all on public.event_rsvps from authenticated, anon;

create or replace function public.event_rsvp(eid bigint, p_going boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.club_events;
begin
  select * into e from public.club_events where id = eid for update;
  if e.id is null or not public.is_active_student() or not public.club_has(e.club_id, 'events') then raise exception 'Not allowed'; end if;
  if coalesce(e.ends_at, e.starts_at) <= now() then raise exception 'This event is over.'; end if;
  if not coalesce(p_going, false) then delete from public.event_rsvps where event_id = eid and user_id = auth.uid(); return; end if;
  if e.spots is not null and (select count(*) from public.event_rsvps where event_id = eid and user_id <> auth.uid()) >= e.spots then raise exception 'All places are taken.'; end if;
  insert into public.event_rsvps (event_id, user_id) values (eid, auth.uid()) on conflict do nothing;
end $$;
create or replace function public.events_feed(cid bigint)
returns table (id bigint, title text, description text, place text, starts_at timestamptz, ends_at timestamptz, spots int,
               photo_path text, photo_thumb_path text, going bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select e.id, e.title, e.description, e.place, e.starts_at, e.ends_at, e.spots, e.photo_path, e.photo_thumb_path,
         (select count(*) from public.event_rsvps r where r.event_id = e.id),
         exists (select 1 from public.event_rsvps r where r.event_id = e.id and r.user_id = auth.uid())
    from public.club_events e where e.club_id = cid and public.my_kind() is not null
   order by e.starts_at desc limit 80;
$$;
-- Names only for the login that runs the event.
create or replace function public.event_people(eid bigint)
returns table (full_name text, grade text)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.grade
    from public.event_rsvps r join public.club_events e on e.id = r.event_id join public.profiles u on u.id = r.user_id
   where r.event_id = eid and public.can_run(e.club_id, 'events') order by 1;
$$;
create or replace function public.notify_event()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare link text := public.club_link(new.club_id, 'events'); at text;
begin
  at := (select to_char(new.starts_at at time zone s.timezone, 'FMDy FMDD Mon, HH24:MI') from public.app_settings s) || case when new.place <> '' then ' · ' || new.place else '' end;
  if tg_op = 'INSERT' then
    perform public.notify_users(public.club_member_ids(new.club_id), 'event', 'New event: ' || left(new.title, 110), at, link);
  elsif new.starts_at is distinct from old.starts_at or new.place is distinct from old.place then
    update public.event_rsvps set reminded = false where event_id = new.id;
    perform public.notify_users((select coalesce(array_agg(user_id), '{}') from public.event_rsvps where event_id = new.id), 'event', 'Event changed: ' || left(new.title, 110), at, link);
  end if;
  return new;
end $$;
create trigger club_events_notify after insert or update on public.club_events for each row execute function public.notify_event();

-- One reminder in the last 24 hours, for people who said they are coming.
-- Runs every morning with pg_cron, and whenever a student opens the home page.
create or replace function public.event_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  with due as (
    update public.event_rsvps r set reminded = true from public.club_events e
     where e.id = r.event_id and not r.reminded and e.starts_at > now() and e.starts_at <= now() + interval '24 hours'
    returning r.user_id, e.id as eid)
  insert into public.notifications (user_id, kind, title, body, link)
  select d.user_id, 'event', left('Coming up: ' || e.title, 150),
         (select to_char(e.starts_at at time zone s.timezone, 'FMDy FMDD Mon, HH24:MI') from public.app_settings s) || case when e.place <> '' then ' · ' || e.place else '' end,
         public.club_link(e.club_id, 'events')
    from due d join public.club_events e on e.id = d.eid join public.profiles p on p.id = d.user_id and not p.is_disabled;
  get diagnostics n = row_count;
  return n;
end $$;
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('kcms-event-reminders', '5 4 * * *', 'select public.event_reminders()');
exception when others then
  raise notice 'pg_cron is not available: event reminders will be sent when students open the home page.';
end $$;

-- ---------------------------------------------------------------------
-- 3. Sports the club offers: football, basketball, volleyball...
-- ---------------------------------------------------------------------
create table public.sport_kinds (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 2 and 40),
  tagline      text not null default '' check (char_length(tagline) <= 120),
  description  text not null default '' check (char_length(description) <= 1000),
  training     text not null default '' check (char_length(training) <= 120),
  place        text not null default '' check (char_length(place) <= 80),
  coach        text not null default '' check (char_length(coach) <= 80),
  photo        text not null default '' check (photo = '' or photo ~ '^photo:[a-z0-9-]{1,40}$'),
  open         boolean not null default true,
  position     int not null default 0,
  created_at   timestamptz not null default now()
);
create unique index sport_kinds_name_idx on public.sport_kinds (club_id, lower(btrim(name)));
create table public.sport_interest (
  kind_id     bigint not null references public.sport_kinds (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (kind_id, user_id)
);
alter table public.sport_kinds enable row level security;
alter table public.sport_interest enable row level security;
create policy "sports: everyone reads" on public.sport_kinds for select to authenticated using (public.my_kind() is not null);
create policy "sports: admin adds" on public.sport_kinds for insert to authenticated with check (public.can_run(club_id, 'sports'));
create policy "sports: admin edits" on public.sport_kinds for update to authenticated using (public.can_run(club_id, 'sports')) with check (public.can_run(club_id, 'sports'));
create policy "sports: admin deletes" on public.sport_kinds for delete to authenticated using (public.can_run(club_id, 'sports'));
revoke update on public.sport_kinds from authenticated, anon;
grant update (name, tagline, description, training, place, coach, photo, open, position) on public.sport_kinds to authenticated;
revoke all on public.sport_interest from authenticated, anon;

create or replace function public.sport_play(kid bigint, p_on boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare k public.sport_kinds;
begin
  select * into k from public.sport_kinds where id = kid;
  if k.id is null or not public.is_active_student() or not public.club_has(k.club_id, 'sports') then raise exception 'Not allowed'; end if;
  if not coalesce(p_on, false) then delete from public.sport_interest where kind_id = kid and user_id = auth.uid(); return; end if;
  if not k.open then raise exception 'Sign-up for this sport is closed right now.'; end if;
  insert into public.sport_interest (kind_id, user_id) values (kid, auth.uid()) on conflict do nothing;
  if found then
    perform public.notify_users(public.club_admin_ids(k.club_id, 'sports'), 'sport', 'New player for ' || k.name,
      (select coalesce(nullif(full_name, ''), username) || case when grade <> '' then ', ' || grade else '' end from public.profiles where id = auth.uid()), 'club-admin.html#sports-admin');
  end if;
end $$;
create or replace function public.sports_feed(cid bigint)
returns table (id bigint, name text, tagline text, description text, training text, place text, coach text, photo text, open boolean, "position" int, players bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select k.id, k.name, k.tagline, k.description, k.training, k.place, k.coach, k.photo, k.open, k.position,
         (select count(*) from public.sport_interest i where i.kind_id = k.id),
         exists (select 1 from public.sport_interest i where i.kind_id = k.id and i.user_id = auth.uid())
    from public.sport_kinds k where k.club_id = cid and public.my_kind() is not null order by k.position, k.name;
$$;
create or replace function public.sport_people(kid bigint)
returns table (user_id uuid, full_name text, grade text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select u.id, coalesce(nullif(u.full_name, ''), u.username), u.grade, i.created_at
    from public.sport_interest i join public.sport_kinds k on k.id = i.kind_id join public.profiles u on u.id = i.user_id
   where i.kind_id = kid and public.can_run(k.club_id, 'sports') order by u.grade, 2;
$$;
create or replace function public.sport_people_remove(kid bigint, p_user uuid)
returns void language sql security definer set search_path = public
as $$
  delete from public.sport_interest i using public.sport_kinds k
   where k.id = kid and i.kind_id = kid and i.user_id = p_user and public.can_run(k.club_id, 'sports');
$$;
create or replace function public.seed_sports(cid bigint)
returns void
language sql security definer set search_path = public
as $$
  insert into public.sport_kinds (club_id, name, tagline, photo, position)
  select cid, v.name, v.tagline, v.photo, v.n from (values
    (1, 'Football',     'Eleven players, one ball, and the whole school watching.', 'photo:football'),
    (2, 'Basketball',   'Fast hands, quick feet and a loud last minute.',           'photo:basketball'),
    (3, 'Volleyball',   'Six on each side. Nobody wins a point alone.',             'photo:volleyball'),
    (4, 'Athletics',    'Sprints, long runs, jumps and throws.',                    'photo:athletics'),
    (5, 'Table tennis', 'Small table, very fast game. Beginners welcome.',          'photo:table-tennis'),
    (6, 'Chess',        'Think three moves ahead.',                                 'photo:chess')
  ) as v (n, name, tagline, photo)
  where not exists (select 1 from public.sport_kinds k where k.club_id = cid);
$$;
revoke execute on function public.seed_sports(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. The school calendar: everything with a date, from every club
-- ---------------------------------------------------------------------
create or replace function public.school_calendar(p_from date, p_to date)
returns table (at timestamptz, all_day boolean, kind text, title text, place text, club_id bigint, club_slug text, club_name text, color text, tab text, ref bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  with tz as (select s.timezone as z from public.app_settings s),
  span as (select (p_from::timestamp at time zone z) as a, ((least(p_to, p_from + 62) + 1)::timestamp at time zone z) as b from tz),
  x as (
    select e.starts_at as at, false as all_day, 'event' as kind, e.title, e.place, e.club_id, 'events' as tab, e.id as ref,
           exists (select 1 from public.event_rsvps r where r.event_id = e.id and r.user_id = auth.uid()) as going
      from public.club_events e, span where e.starts_at >= a and e.starts_at < b
    union all
    select m.kickoff, false, 'match', coalesce(h.name, nullif(m.home_label, ''), '?') || ' v ' || coalesce(w.name, nullif(m.away_label, ''), '?'), m.venue, m.club_id, 'matches', m.id, false
      from public.sport_matches m left join public.sport_teams h on h.id = m.home_team_id left join public.sport_teams w on w.id = m.away_team_id, span
     where m.kickoff >= a and m.kickoff < b and m.status not in ('cancelled', 'postponed')
    union all
    select d.starts_at, false, 'debate', d.motion, d.place, d.club_id, 'debates', d.id,
           exists (select 1 from public.debate_people p where p.debate_id = d.id and p.user_id = auth.uid())
      from public.debates d, span where d.starts_at >= a and d.starts_at < b
    union all
    select c.starts_at, false, 'campaign', c.title, c.place, c.club_id, 'campaigns', c.id,
           exists (select 1 from public.campaign_signups s where s.campaign_id = c.id and s.user_id = auth.uid())
      from public.campaigns c, span where c.starts_at >= a and c.starts_at < b
    union all
    select e.opens_at, false, 'vote', 'Voting opens: ' || e.title, '', e.club_id, 'elections', e.id, false from public.elections e, span where e.opens_at >= a and e.opens_at < b
    union all
    select e.closes_at, false, 'vote', 'Voting closes: ' || e.title, '', e.club_id, 'elections', e.id, false from public.elections e, span where e.closes_at >= a and e.closes_at < b
    union all
    select (s.deadline::timestamp at time zone z), true, 'deadline', 'Last day: ' || s.title, '', s.club_id, public.opp_feature(s.kind), s.id,
           exists (select 1 from public.scholarship_saves v where v.scholarship_id = s.id and v.user_id = auth.uid())
      from public.scholarships s, tz where s.deadline between p_from and least(p_to, p_from + 62)
    union all
    select c.closes_at, false, 'closes', 'Challenge ends: ' || c.title, '', c.club_id, 'challenges', c.id, false from public.challenges c, span where c.closes_at >= a and c.closes_at < b
    union all
    select c.closes_at, false, 'closes', 'Exploration ends: ' || c.title, '', c.club_id, 'explore', c.id, false from public.explore_challenges c, span where c.closes_at >= a and c.closes_at < b
    union all
    select c.ends_at, false, 'closes', 'Contest ends: ' || c.title, '', c.club_id, 'contests', c.id, false from public.contests c, span where c.ends_at >= a and c.ends_at < b
  )
  select x.at, x.all_day, x.kind, x.title, x.place, c.id, c.slug, c.name, c.color, x.tab, x.ref, x.going
    from x join public.clubs c on c.id = x.club_id
   where c.is_active and public.my_kind() is not null
     and (case when x.tab = 'matches' then 'football' else x.tab end) = any (c.features)
   order by x.at, x.title limit 400;
$$;

-- ---------------------------------------------------------------------
-- 5. Today: what I can do right now in my clubs, and what I've done
-- ---------------------------------------------------------------------
create or replace function public.my_today()
returns table (kind text, ref bigint, title text, club_slug text, club_name text, color text, cover text, tab text, closes_at timestamptz, done boolean)
language sql stable security definer set search_path = public
as $$
  with me as (select auth.uid() as uid where public.is_active_student()),
  mine as (select c.* from public.clubs c join public.memberships m on m.club_id = c.id, me
            where m.user_id = me.uid and m.status = 'approved' and c.is_active),
  x as (
    select 'election' as kind, e.id as ref, e.title, c.id as cid, 'elections' as tab, e.closes_at,
           exists (select 1 from public.election_voters v, me where v.election_id = e.id and v.user_id = me.uid) as done
      from public.elections e join public.clubs c on c.id = e.club_id and c.is_active
     where e.opens_at <= now() and e.closes_at > now() and public.can_vote_in(e.id)
    union all
    select 'challenge', q.id, q.title, c.id, 'challenges', q.closes_at, exists (select 1 from public.challenge_tries t, me where t.challenge_id = q.id and t.user_id = me.uid)
      from public.challenges q join mine c on c.id = q.club_id and 'challenges' = any (c.features) where q.closes_at > now()
    union all
    select 'poll', p.id, p.question, c.id, 'ideas', p.closes_at, exists (select 1 from public.club_poll_votes v, me where v.poll_id = p.id and v.user_id = me.uid)
      from public.club_polls p join mine c on c.id = p.club_id and 'ideas' = any (c.features) where p.closes_at > now()
    union all
    select 'quiz', q.id, 'Guess the place', c.id, 'quiz', q.closes_at, exists (select 1 from public.quiz_guesses g, me where g.quiz_id = q.id and g.user_id = me.uid)
      from public.quizzes q join mine c on c.id = q.club_id and 'quiz' = any (c.features) where q.closes_at > now()
    union all
    select 'word', w.id, w.word, c.id, 'words', null::timestamptz, exists (select 1 from public.club_posts p, me where p.kind = 'sentence' and p.ref_id = w.id and p.author_id = me.uid and p.status <> 'rejected')
      from public.words w join mine c on c.id = w.club_id and 'words' = any (c.features) where w.show_on = public.school_today()
    union all
    select 'debate', d.id, d.motion, c.id, 'debates', case when d.phase = 'signup' then d.starts_at end,
           exists (select 1 from public.debate_votes v, me where v.debate_id = d.id and v.user_id = me.uid and case when d.phase = 'signup' then v.before is not null else v.after is not null end)
      from public.debates d join mine c on c.id = d.club_id and 'debates' = any (c.features), me
     where (d.phase = 'signup' and d.starts_at > now()) or (d.phase = 'after' and exists (select 1 from public.debate_votes v where v.debate_id = d.id and v.user_id = me.uid and v.before is not null))
    union all
    select 'contest', q.id, q.title, c.id, 'contests', q.ends_at, exists (select 1 from public.contest_votes v, me where v.contest_id = q.id and v.user_id = me.uid)
      from public.contests q join mine c on c.id = q.club_id and 'contests' = any (c.features) where q.ends_at > now()
    union all
    select 'explore', q.id, q.title, c.id, 'explore', q.closes_at, exists (select 1 from public.club_posts p, me where p.kind = 'proof' and p.ref_id = q.id and p.author_id = me.uid and p.status <> 'rejected')
      from public.explore_challenges q join mine c on c.id = q.club_id and 'explore' = any (c.features) where q.closes_at > now()
  )
  select x.kind, x.ref, x.title, c.slug, c.name, c.color, c.cover, x.tab, x.closes_at, x.done
    from x join public.clubs c on c.id = x.cid, me
   order by x.done, (x.kind = 'election') desc, x.closes_at nulls last limit 40;
$$;

-- ---------------------------------------------------------------------
-- 6. My progress (only ever about yourself)
-- ---------------------------------------------------------------------
create or replace function public.my_progress()
returns jsonb
language sql stable security definer set search_path = public
as $$
  with me as (select auth.uid() as uid where public.is_active_student()),
  tz as (select s.timezone as z from public.app_settings s),
  acts as (
    select created_at as t from public.club_posts, me where author_id = uid
    union all select created_at from public.club_post_comments, me where author_id = uid
    union all select created_at from public.challenge_tries, me where user_id = uid
    union all select created_at from public.guess_tries, me where user_id = uid
    union all select created_at from public.chain_lines, me where author_id = uid
    union all select created_at from public.event_rsvps, me where user_id = uid
    union all select created_at from public.campaign_signups, me where user_id = uid
    union all select created_at from public.club_post_hearts, me where user_id = uid
    union all select decided_at from public.memberships, me where user_id = uid and status = 'approved' and decided_at is not null
    union all select u.created_at from public.project_updates u join public.projects p on p.id = u.project_id, me where p.owner_id = uid)
  select jsonb_build_object(
    'clubs', (select count(*) from public.memberships m where m.user_id = me.uid and m.status = 'approved'),
    'challenge_points', (select coalesce(sum(c.points), 0) from public.challenge_tries t join public.challenges c on c.id = t.challenge_id where t.user_id = me.uid and t.is_right and c.closes_at <= now()),
    'challenges_right', (select count(*) from public.challenge_tries t join public.challenges c on c.id = t.challenge_id where t.user_id = me.uid and t.is_right and c.closes_at <= now()),
    'guess_points', (select coalesce(sum(t.points), 0) from public.guess_tries t where t.user_id = me.uid),
    'explore_points', (select coalesce(sum(c.points), 0) from public.club_posts p join public.explore_challenges c on c.id = p.ref_id where p.kind = 'proof' and p.author_id = me.uid and p.status = 'approved'),
    'finds', (select count(*) from public.club_posts p where p.kind = 'proof' and p.author_id = me.uid and p.status = 'approved'),
    'places_right', (select count(*) from public.quiz_guesses g join public.quiz_answers a on a.quiz_id = g.quiz_id join public.quizzes q on q.id = g.quiz_id where g.user_id = me.uid and g.choice = a.correct and q.closes_at <= now()),
    'posts', (select count(*) from public.club_posts p where p.author_id = me.uid and p.status = 'approved' and p.kind not in ('proof', 'sentence')),
    'sentences', (select count(*) from public.club_posts p where p.author_id = me.uid and p.status = 'approved' and p.kind = 'sentence'),
    'hearts', (select count(*) from public.club_post_hearts h join public.club_posts p on p.id = h.post_id where p.author_id = me.uid),
    'story_lines', (select count(*) from public.chain_lines l where l.author_id = me.uid),
    'projects_done', (select count(*) from public.projects p where p.owner_id = me.uid and p.stage = 'done' and p.status = 'approved'),
    'votes', (select count(*) from public.election_voters v where v.user_id = me.uid),
    'campaigns', (select count(*) from public.campaign_signups s where s.user_id = me.uid and s.attended),
    'debates', (select count(*) from public.debate_people d join public.debates b on b.id = d.debate_id where d.user_id = me.uid and b.phase = 'done'),
    'days', (select coalesce(jsonb_object_agg(d, n), '{}') from (select (t at time zone z)::date as d, count(*) as n from acts, tz where t > now() - interval '85 days' group by 1) q))
  from me;
$$;

-- ---------------------------------------------------------------------
-- 7. Search across the school (public things only)
-- ---------------------------------------------------------------------
create or replace function public.school_search(q text)
returns table (kind text, title text, detail text, link text)
language sql stable security definer set search_path = public
as $$
  with w as (select '%' || replace(replace(replace(btrim(q), '\', '\\'), '%', '\%'), '_', '\_') || '%' as p where char_length(btrim(coalesce(q, ''))) between 2 and 60 and public.my_kind() is not null)
  select * from (
    (select 'News' as kind, a.headline as title, a.section as detail, 'news.html?id=' || a.id as link from public.news_articles a, w where a.headline ilike w.p or a.summary ilike w.p order by a.published_at desc limit 6)
    union all
    (select 'Event', e.title, c.name, public.club_link(c.id, 'events') from public.club_events e join public.clubs c on c.id = e.club_id and c.is_active and 'events' = any (c.features), w where e.title ilike w.p or e.place ilike w.p order by e.starts_at desc limit 5)
    union all
    (select initcap(s.kind), s.title, c.name, public.club_link(c.id, public.opp_feature(s.kind)) from public.scholarships s join public.clubs c on c.id = s.club_id and c.is_active and public.opp_feature(s.kind) = any (c.features), w where s.title ilike w.p or s.provider ilike w.p order by s.created_at desc limit 5)
    union all
    (select 'Project', p.title, c.name, public.club_link(c.id, 'projects') from public.projects p join public.clubs c on c.id = p.club_id and c.is_active and 'projects' = any (c.features), w where p.status = 'approved' and (p.title ilike w.p or p.team ilike w.p) order by p.created_at desc limit 5)
    union all
    (select 'Post', p.title, c.name, public.club_link(c.id, public.post_feature(p.kind)) from public.club_posts p join public.clubs c on c.id = p.club_id and c.is_active, w where p.kind in ('idea', 'discovery', 'library', 'ethics') and p.title ilike w.p and public.post_is_public(p.id) order by p.created_at desc limit 6)
    union all
    (select 'Team', t.name, c.name, public.club_link(c.id, 'teams') from public.sport_teams t join public.clubs c on c.id = t.club_id and c.is_active and 'football' = any (c.features), w where t.name ilike w.p limit 4)
    union all
    (select 'Word', d.word, d.meaning, public.club_link(c.id, 'words') from public.words d join public.clubs c on c.id = d.club_id and c.is_active and 'words' = any (c.features), w where d.word ilike w.p and d.show_on <= public.school_today() limit 3)
  ) r;
$$;

-- ---------------------------------------------------------------------
-- 8. Help & questions (the school admin can edit it)
-- ---------------------------------------------------------------------
create table public.faq_items (
  id          bigint generated always as identity primary key,
  topic       text not null default 'start' check (topic in ('start', 'clubs', 'privacy', 'phone', 'admin')),
  question    text not null check (char_length(btrim(question)) between 5 and 160),
  answer      text not null check (char_length(btrim(answer)) between 5 and 1500),
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.faq_items enable row level security;
create policy "faq: everyone reads" on public.faq_items for select to authenticated using (public.my_kind() is not null);
create policy "faq: school admin adds" on public.faq_items for insert to authenticated with check (public.is_school_admin());
create policy "faq: school admin edits" on public.faq_items for update to authenticated using (public.is_school_admin()) with check (public.is_school_admin());
create policy "faq: school admin deletes" on public.faq_items for delete to authenticated using (public.is_school_admin());
insert into public.faq_items (topic, question, answer, position) values
  ('start', 'I''m new here. Where do I begin?', 'Open Clubs, look at two or three that interest you, and press Join this club. The club admin approves you, and then you see its announcements and can take part in everything.', 1),
  ('start', 'What is the "Today" card on my home page?', 'It shows the most important thing open for you right now, for example a vote or a challenge. The ring shows how many of today''s things you have done. When everything is done, it says so.', 2),
  ('start', 'What does the row of days show?', 'Everything in the school with a date: events, matches, debates, clean-up days, and last days to apply. Tap a day to see its list.', 3),
  ('start', 'How do I change my password?', 'Tap your initials at the top, then Change password. If you forgot it, ask the school admin to give you a new one.', 4),
  ('clubs', 'How many clubs can I join?', 'The system sets no limit. Your school may have its own rule, so ask if you want to join more than three.', 1),
  ('clubs', 'My request says "Waiting". What now?', 'The club admin has to approve it. You get a notification when that happens. If it takes more than a week, talk to the club leader.', 2),
  ('clubs', 'I sent an idea, a photo or a story, but I can''t see it.', 'The club admin checks each one before others see it. Your own list shows whether it is waiting, approved or not approved, and why.', 3),
  ('clubs', 'How do I start something new, like an event or a contest?', 'Share it under Ideas & polls and ask others to support it. The club admin turns the strongest ideas into events.', 4),
  ('clubs', 'How do points work?', 'You win points for right answers in Weekly challenges, for games you guess and for places you find. My progress adds them up. Points don''t change your school marks.', 5),
  ('privacy', 'Who can see what I write?', 'Posts and comments show your name, unless you tick Hide my name. A hidden name is hidden from everyone, the club admin too. Questions to the health club and messages in Safety & support are always without a name.', 1),
  ('privacy', 'Is my vote in an election really secret?', 'Yes. The system stores that you voted, and separately the votes, with nothing that joins the two. Nobody sees any count before voting closes.', 2),
  ('privacy', 'Someone wrote something hurtful. What can I do?', 'Tap the flag or Report next to it. The admin is told, but not who reported it. After three reports it is hidden until the admin looks. If it is serious, also tell a teacher you trust.', 3),
  ('phone', 'How do I put KCMS on my phone?', 'Tap your initials at the top, then Install app. It opens from your home screen like any app and needs very little data.', 1),
  ('phone', 'How do I get notifications on my phone?', 'Install the app first. Then tap the bell and turn on Phone notifications.', 2),
  ('phone', 'Does it work without internet?', 'Pages and photos you already opened still show. To send something or see new things you need a connection.', 3),
  ('admin', 'I run a club. Where do I start each day?', 'Your dashboard starts with Needs you: join requests, posts to check and other things waiting. When it is empty, you are done.', 1),
  ('admin', 'How do I change the big photo of my club?', 'On your dashboard, open Welcome page and press Change photo. Choose one of ours or upload your own.', 2);

-- ---------------------------------------------------------------------
-- 9. Dashboards: numbers only, never who did what
-- ---------------------------------------------------------------------
create or replace function public.activity_by_day(cid bigint, n int)
returns bigint[]
language sql stable security definer set search_path = public
as $$
  with tz as (select s.timezone as z from public.app_settings s),
  acts as (
    select club_id as c, created_at as t from public.club_posts
    union all select p.club_id, x.created_at from public.club_post_comments x join public.club_posts p on p.id = x.post_id
    union all select p.club_id, x.created_at from public.club_post_hearts x join public.club_posts p on p.id = x.post_id
    union all select c.club_id, x.created_at from public.challenge_tries x join public.challenges c on c.id = x.challenge_id
    union all select g.club_id, x.created_at from public.guess_tries x join public.guess_games g on g.id = x.game_id
    union all select s.club_id, x.created_at from public.chain_lines x join public.chain_stories s on s.id = x.story_id
    union all select e.club_id, x.created_at from public.event_rsvps x join public.club_events e on e.id = x.event_id
    union all select c.club_id, x.created_at from public.campaign_signups x join public.campaigns c on c.id = x.campaign_id
    union all select club_id, requested_at from public.memberships
    union all select club_id, created_at from public.fixit_reports
    union all select club_id, created_at from public.traces)
  select array_agg((select count(*) from acts, tz where (cid is null or acts.c = cid) and (acts.t at time zone z)::date = d.day) order by d.day)
    from (select public.school_today() - g as day from generate_series(0, least(n, 60) - 1) g) d;
$$;
revoke execute on function public.activity_by_day(bigint, int) from public, anon, authenticated;

create or replace function public.school_pulse()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'activity', public.activity_by_day(null, 14),
    'joined_week', (select count(*) from public.memberships where status = 'approved' and decided_at > now() - interval '7 days'),
    'joined_before', (select count(*) from public.memberships where status = 'approved' and decided_at > now() - interval '14 days' and decided_at <= now() - interval '7 days'),
    'in_a_club', (select count(distinct m.user_id) from public.memberships m join public.profiles p on p.id = m.user_id and not p.is_disabled where m.status = 'approved'),
    'live_matches', (select count(*) from public.sport_matches where status in ('live', 'half_time')),
    'open_elections', (select count(*) from public.elections where opens_at <= now() and closes_at > now()),
    'events_week', (select count(*) from public.club_events where starts_at > now() and starts_at < now() + interval '7 days'),
    'posts_waiting', (select count(*) from public.club_posts where status = 'pending'))
  where public.is_school_admin();
$$;

-- What waits for this club login, and how busy the club was.
create or replace function public.club_pulse(cid bigint)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('activity', public.activity_by_day(cid, 14), 'todo', (
    select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'n', t.n) order by t.pos), '[]') from (values
      (1, 'requests',     (select count(*) from public.memberships where club_id = cid and status = 'pending')),
      (2, 'posts',        (select count(*) from public.club_posts p where p.club_id = cid and p.status = 'pending' and public.can_run(cid, public.post_feature(p.kind)))),
      (3, 'projects',     (select count(*) from public.projects where club_id = cid and status = 'pending' and public.can_run(cid, 'projects'))),
      (4, 'lab',          (select count(*) from public.lab_requests where club_id = cid and status = 'pending' and public.can_run(cid, 'lab'))
                        + (select count(*) from public.lab_builds where club_id = cid and status = 'pending' and public.can_run(cid, 'lab'))),
      (5, 'candidates',   (select count(*) from public.election_candidates x join public.elections e on e.id = x.election_id where e.club_id = cid and x.status = 'pending' and e.opens_at > now() and public.can_run(cid, 'elections'))),
      (6, 'fields',       (select count(*) from public.sport_requests where club_id = cid and status = 'pending' and public.can_run(cid, 'facilities'))),
      (7, 'fixit',        (select count(*) from public.fixit_reports where club_id = cid and status = 'new' and public.can_run(cid, 'fixit'))),
      (8, 'questions',    (select count(*) from public.health_questions where club_id = cid and answered_at is null and public.can_run(cid, 'ask'))),
      (9, 'messages',     (select count(*) from public.support_stories where club_id = cid and shared_at is null and private_reply is null and public.can_run(cid, 'support')))
    ) as t (pos, key, n) where t.n > 0))
  where cid = public.my_club();
$$;

-- ---------------------------------------------------------------------
-- 10. Photo limit and storage now include event photos and covers
-- ---------------------------------------------------------------------
create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select (
      (select count(*) from public.showcase_media m join public.showcase_posts p on p.id = m.post_id
        where p.author_id = uid and m.created_at >= public.week_start())
    + (select count(*) from public.news_articles where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.organizations where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.charity_needs where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.quizzes where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.fixit_photos where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.role_models where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.scholarships where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.club_posts where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.projects where author_id = uid and photo_path is not null and photo_at >= public.week_start())
    + (select count(*) from public.club_events where author_id = uid and photo_path is not null and created_at >= public.week_start())
  )::int;
$$;
create or replace function public.club_bytes_used(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(bytes) from public.showcase_media where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.news_articles where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.organizations where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.charity_needs where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.quizzes where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.fixit_photos where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.role_models where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.scholarships where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.club_posts where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.projects where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.club_events where club_id = cid), 0)
       + coalesce((select cover_bytes from public.clubs where id = cid), 0);
$$;
create trigger club_events_weekly_limit before insert or update of photo_path on public.club_events
  for each row execute function public.enforce_weekly_images();
create trigger club_events_storage_limit before insert or update of bytes on public.club_events
  for each row execute function public.check_club_storage();

-- ---------------------------------------------------------------------
-- 11. Switch it on: events for every club, sports for the Sport Club,
--     and a real photo for each of the nine clubs
-- ---------------------------------------------------------------------
create or replace function public.setup_live()
returns void
language sql security definer set search_path = public
as $$
  update public.clubs set features = array_append(features, 'events') where not ('events' = any (features));
  update public.clubs set features = array_prepend('sports', features) where slug = 'sport' and not ('sports' = any (features));
  select public.seed_sports(id) from public.clubs where slug = 'sport';
  update public.clubs c set cover = 'photo:' || v.p from (values
    ('mini-media-art', 'art'), ('charity-adikha-flet', 'charity'), ('health-campus', 'planting'), ('girls', 'graduation'), ('sport', 'football'),
    ('science-innovation', 'science'), ('civics-ethics', 'vote'), ('young-explorer', 'explorer'), ('english-learning', 'books')) as v (slug, p)
   where c.slug = v.slug and c.cover = '';
$$;
revoke execute on function public.setup_live() from public, anon, authenticated;
select public.setup_live();

revoke execute on all functions in schema public from public, anon;

-- >>> sql/17_trace_report.sql
-- =====================================================================
-- KCMS 17: Trace it gets "No recycle bin", its messages say "report",
--          and every admin login of a club can add events
-- Run after 16_live.sql. Safe to run more than once.
-- =====================================================================
-- The same as in 01_base.sql, for databases made before these lines were there.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

alter table public.traces drop constraint if exists traces_tag_check;
alter table public.traces add constraint traces_tag_check
  check (tag in ('trash', 'bin', 'soap', 'water', 'toilet', 'leak', 'light', 'furniture', 'insects', 'unsafe', 'other'));

create or replace function public.trace_label(p_tag text)
returns text
language sql immutable
as $$
  select case p_tag
    when 'trash' then '🗑️ Trash here' when 'bin' then '♻️ No recycle bin' when 'soap' then '🧼 No soap' when 'water' then '🚰 No water / broken tap'
    when 'toilet' then '🚽 Dirty toilet' when 'leak' then '💧 Leak or standing water' when 'light' then '💡 Broken light'
    when 'furniture' then '🪑 Broken desk or chair' when 'insects' then '🦟 Insects' when 'unsafe' then '⚠️ Unsafe spot'
    else '✏️ Something else' end;
$$;

-- The admin's message names the place, so it can be read without the map.
create or replace function public.notify_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(public.club_admin_ids(new.club_id, 'trace'), 'trace',
      'New report: ' || public.trace_label(new.tag), case when new.near = '' then '' else new.near || ': ' end || new.description, 'club-admin.html#trace-admin');
  elsif old.status = 'open' and new.status = 'fixed' then
    perform public.notify_users(array[new.author_id], 'trace_fixed', 'Fixed: ' || public.trace_label(new.tag),
      new.description, public.club_link(new.club_id, 'trace'));
  end if;
  return new;
end $$;

-- One answer for the Help page.
insert into public.faq_items (topic, question, answer, position)
select 'clubs', 'How do I report trash, no recycle bin, no soap or something broken?',
       'Open Trace it in the menu. Tap the place on the 3D map, describe it in your own words, choose the problem and press Send. The Health & Campus Club sees it, and you are told when it is fixed. Other students don''t see your name.', 6
 where not exists (select 1 from public.faq_items where question like 'How do I report trash%');

-- Events belong to the whole club, like announcements: every admin login of the
-- club can add them, also a login that runs only some parts.
create or replace function public.can_run(cid bigint, feature text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select cid = public.my_club() and (feature = 'events' or public.my_manages(feature)) and public.club_has(cid, feature);
$$;

-- >>> sql/18_safety_and_limits.sql
-- =====================================================================
-- KCMS 18: hidden names for the admin, turning an account off, 10 sport
-- requests a day, how long challenges stay, answers in a notification.
-- Run it once, after 17_trace_report.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Who wrote a post. Students never see a hidden name; the admin who
--    checks that board can. (Health questions, Safety & support messages
--    and election votes stay without a name for everyone.)
-- ---------------------------------------------------------------------
-- Names hidden before this file were promised to stay hidden from the admin too.
alter table public.club_posts add column name_promised boolean not null default false;
update public.club_posts set name_promised = true where anonymous;
create or replace function public.post_author(pid bigint)
returns table (full_name text, username text, grade text, is_student boolean, is_off boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade, u.kind = 'student', u.is_disabled
    from public.club_posts p join public.profiles u on u.id = p.author_id
   where p.id = pid and not p.name_promised and public.can_run(p.club_id, public.post_feature(p.kind));
$$;

-- ---------------------------------------------------------------------
-- 2. A club admin can turn off the account of a student who broke the
--    rules in that club. The student has to come to the admin in person;
--    the same club (or the school admin) turns it back on.
-- ---------------------------------------------------------------------
create table public.student_bans (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  banned_by   uuid references public.profiles (id) on delete set null,
  reason      text not null default '' check (char_length(reason) <= 300),
  created_at  timestamptz not null default now()
);
create index student_bans_club_idx on public.student_bans (club_id, created_at desc);
alter table public.student_bans enable row level security;       -- only through the functions below
revoke all on public.student_bans from anon, authenticated;

-- p_kind says where the admin found the student: member (p_item = user id),
-- post, comment, line (chain story) or game (p_item = its number).
create or replace function public.student_ban(cid bigint, p_kind text, p_item text, p_reason text default '')
returns text   -- the student's name
language plpgsql security definer set search_path = public
as $$
declare uid uuid; s public.profiles;
begin
  if cid is distinct from public.my_club() then raise exception 'Not allowed'; end if;
  case p_kind
    when 'member' then select user_id into uid from public.memberships where club_id = cid and user_id = p_item::uuid;
    when 'post' then select author_id into uid from public.club_posts p where p.id = p_item::bigint and p.club_id = cid and not p.name_promised and public.can_run(cid, public.post_feature(p.kind));
    when 'comment' then select c.author_id into uid from public.club_post_comments c join public.club_posts p on p.id = c.post_id
      where c.id = p_item::bigint and p.club_id = cid and public.can_run(cid, public.post_feature(p.kind));
    when 'line' then select l.author_id into uid from public.chain_lines l join public.chain_stories t on t.id = l.story_id
      where l.id = p_item::bigint and t.club_id = cid and public.can_run(cid, 'story');
    when 'game' then select g.author_id into uid from public.guess_games g where g.id = p_item::bigint and g.club_id = cid and public.can_run(cid, 'guessing');
    else raise exception 'Not allowed';
  end case;
  select * into s from public.profiles where id = uid for update;
  if s.id is null then raise exception 'Not allowed'; end if;
  if s.kind <> 'student' then raise exception 'This was not written by a student.'; end if;
  if s.is_disabled then raise exception 'This account is already turned off.'; end if;
  insert into public.student_bans (user_id, club_id, banned_by, reason) values (uid, cid, auth.uid(), left(btrim(coalesce(p_reason, '')), 300));
  update public.profiles set is_disabled = true where id = uid;
  return coalesce(nullif(s.full_name, ''), s.username);
end $$;

create or replace function public.student_unban(uid uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.student_bans b where b.user_id = uid and (b.club_id = public.my_club() or public.is_school_admin())) then raise exception 'Not allowed'; end if;
  update public.profiles set is_disabled = false where id = uid;     -- the trigger below removes the ban
end $$;

-- Turned on again from anywhere (also by the school admin): the ban is over.
create or replace function public.end_ban()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.student_bans where user_id = new.id;
  return new;
end $$;
create trigger profiles_end_ban after update of is_disabled on public.profiles
  for each row when (old.is_disabled and not new.is_disabled) execute function public.end_ban();

-- The club's own list; the school admin sees which club did it, not why.
create or replace function public.bans_list()
returns table (user_id uuid, full_name text, username text, grade text, club text, reason text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select b.user_id, coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade, c.name, case when b.club_id = public.my_club() then b.reason end, b.created_at
    from public.student_bans b join public.profiles u on u.id = b.user_id join public.clubs c on c.id = b.club_id
   where b.club_id = public.my_club() or public.is_school_admin()
   order by b.created_at desc;
$$;
-- What the student is told at the login: which club to go to.
create or replace function public.my_ban()
returns text
language sql stable security definer set search_path = public
as $$ select c.name from public.student_bans b join public.clubs c on c.id = b.club_id where b.user_id = auth.uid(); $$;

-- ---------------------------------------------------------------------
-- 3. Field and equipment requests: 10 a day for the whole school.
-- ---------------------------------------------------------------------
create or replace function public.sport_requests_left(cid bigint)
returns int
language sql stable security definer set search_path = public
as $$
  select greatest(0, 10 - (select count(*) from public.sport_requests r, public.app_settings s
                            where r.club_id = cid and (r.created_at at time zone s.timezone)::date = public.school_today()))::int
   where public.my_kind() is not null;
$$;
create or replace function public.prepare_sport_request()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare item jsonb;
begin
  new.author_id := auth.uid(); new.created_at := now(); new.status := 'pending'; new.admin_note := ''; new.decided_at := null;
  new.purpose := btrim(new.purpose);
  if new.starts_at < now() - interval '1 hour' then raise exception 'That time has already passed.'; end if;
  if new.starts_at > now() + interval '60 days' then raise exception 'Requests can be up to 60 days ahead.'; end if;
  if new.kind = 'field' then new.items := '[]'::jsonb;
  else
    if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) not between 1 and 20 then raise exception 'Choose what you need.'; end if;
    for item in select * from jsonb_array_elements(new.items) loop
      if not exists (select 1 from public.sport_equipment e where e.id = (item ->> 'id')::bigint and e.club_id = new.club_id)
         or coalesce((item ->> 'qty')::int, 0) not between 1 and 99 then
        raise exception 'Choose what you need.';
      end if;
    end loop;
  end if;
  -- One at a time, so two students can't both take the last place.
  perform pg_advisory_xact_lock(hashtext('sport_requests'), new.club_id::int);
  if public.sport_requests_left(new.club_id) <= 0 then raise exception 'Limit reached: 10 requests were already sent today. Try again tomorrow.'; end if;
  if (select count(*) from public.sport_requests where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Daily limit: you can send 5 requests a day.';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4. The admin decides how long a challenge or a game stays: longer,
--    shorter, or closed now (a time that has passed).
-- ---------------------------------------------------------------------
create or replace function public.challenge_time(p_kind text, p_id bigint, p_closes timestamptz)
returns void
language plpgsql security definer set search_path = public
as $$
declare cid bigint; old_time timestamptz; answered boolean := false; t timestamptz := greatest(p_closes, now());
begin
  if p_kind = 'science' then select club_id, closes_at, exists (select 1 from public.challenge_tries where challenge_id = p_id) into cid, old_time, answered from public.challenges where id = p_id;
  elsif p_kind = 'game' then select club_id, closes_at, exists (select 1 from public.guess_tries where game_id = p_id) into cid, old_time, answered from public.guess_games where id = p_id;
  elsif p_kind = 'explore' then select club_id, closes_at into cid, old_time from public.explore_challenges where id = p_id;
  end if;
  if cid is null or not public.can_run(cid, case p_kind when 'science' then 'challenges' when 'game' then 'guessing' else 'explore' end) then raise exception 'Not allowed'; end if;
  if p_closes is null or p_closes > now() + interval '365 days' then raise exception 'Choose a time in the next 12 months.'; end if;
  if old_time <= now() and answered then raise exception 'This one is closed and students have the answer. Make a new one.'; end if;
  if p_kind = 'science' then update public.challenges set closes_at = t where id = p_id;
  elsif p_kind = 'game' then update public.guess_games set closes_at = t where id = p_id;
  else update public.explore_challenges set closes_at = t where id = p_id; end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. When a challenge or a game closes, everyone who tried gets the answer.
-- ---------------------------------------------------------------------
alter table public.challenges add column answers_sent boolean not null default false;
alter table public.guess_games add column answers_sent boolean not null default false;
update public.challenges set answers_sent = true where closes_at <= now();
update public.guess_games set answers_sent = true where closes_at <= now();
create or replace function public.send_answers()
returns int
language plpgsql security definer set search_path = public
as $$
declare n int; m int;
begin
  if auth.uid() is not null and public.my_kind() is null then return 0; end if;
  with due as (
    update public.challenges set answers_sent = true where closes_at <= now() and not answers_sent returning id, club_id, title, options, points
  )
  insert into public.notifications (user_id, kind, title, body, link)
  select t.user_id, 'challenge', left('Answer: ' || d.title, 150),
         left(case when t.is_right then 'You got it right: ' || d.points || case when d.points = 1 then ' point. ' else ' points. ' end else 'Not this time. ' end
           || 'The answer is ' || case when cardinality(d.options) > 0 then d.options[k.correct + 1] else k.accepted[1] end || '. ' || k.solution, 300),
         public.club_link(d.club_id, 'challenges')
    from due d join public.challenge_keys k on k.challenge_id = d.id join public.challenge_tries t on t.challenge_id = d.id
    join public.profiles p on p.id = t.user_id and not p.is_disabled;
  get diagnostics n = row_count;
  with due as (
    update public.guess_games set answers_sent = true where closes_at <= now() and not answers_sent returning id, club_id, answer
  )
  insert into public.notifications (user_id, kind, title, body, link)
  select t.user_id, 'challenge', left('The answer was: ' || d.answer, 150), 'The guessing game you tried has ended.', public.club_link(d.club_id, 'guessing')
    from due d join (select game_id, user_id from public.guess_tries group by 1, 2 having max(points) = 0) t on t.game_id = d.id
    join public.profiles p on p.id = t.user_id and not p.is_disabled;
  get diagnostics m = row_count;
  return n + m;
end $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kcms-answers', '*/15 * * * *', 'select public.send_answers()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6. The Help page says it plainly.
-- ---------------------------------------------------------------------
update public.faq_items set answer = 'Posts and comments show your name, unless you tick Hide my name. Then students can''t see your name. The school can check who posted if a rule is broken. Questions to the health club and messages in Safety & support are always without a name.'
 where question = 'Who can see what I write?';
insert into public.faq_items (topic, question, answer, position)
select 'privacy', 'My account is turned off. What do I do?', 'The login page says which club turned it off. Go to that club''s admin in person: only they or the school admin can turn it back on.', 9
 where not exists (select 1 from public.faq_items where question like 'My account is turned off%');

-- >>> sql/19_adjustments.sql
-- =====================================================================
-- KCMS 19: club bans, sport pictures and the limit of 10 sports, team
-- managers and line-ups, results after the match, locked projects with
-- teammates, candidates chosen by the admin, simpler debates, likes and
-- dislikes for exploration ideas, a library without photos; the pages
-- "Ask the health club" and "Safety & support" are switched off.
-- Run it once, after 18_safety_and_limits.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Bans. A club admin bans a student from that club only. Turning off
--    a whole account is for the school admin (People page).
-- ---------------------------------------------------------------------
drop trigger if exists profiles_end_ban on public.profiles;
drop function if exists public.end_ban();
drop function if exists public.student_unban(uuid);
drop function if exists public.my_ban();
drop function if exists public.bans_list();
alter table public.student_bans drop constraint student_bans_pkey;
alter table public.student_bans add primary key (user_id, club_id);
alter table public.student_bans add column was_member text not null default '';     -- given back when the ban ends
-- Accounts a club had turned off work again; the ban of that club stays.
update public.profiles p set is_disabled = false from public.student_bans b where b.user_id = p.id;
update public.student_bans b set was_member = m.status from public.memberships m where m.user_id = b.user_id and m.club_id = b.club_id;
delete from public.memberships m using public.student_bans b where m.user_id = b.user_id and m.club_id = b.club_id;

create or replace function public.is_banned(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.student_bans b where b.club_id = cid and b.user_id = auth.uid()); $$;

-- Nearly every rule of a club asks this first, so one line closes the club for a banned student.
create or replace function public.club_has(cid bigint, feature text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.clubs
    where id = cid and feature = any (features)
      and (is_active or public.is_school_admin() or id = public.my_club())
  ) and auth.uid() is not null and not public.is_banned(cid);
$$;
-- The few places that don't ask it.
create policy "memberships: not while banned" on public.memberships as restrictive for insert to authenticated with check (not public.is_banned(club_id));
create policy "projects: not while banned (edit)" on public.projects as restrictive for update to authenticated using (not public.is_banned(club_id));
create policy "projects: not while banned (delete)" on public.projects as restrictive for delete to authenticated using (not public.is_banned(club_id));
create policy "inspired: not while banned" on public.role_model_inspired as restrictive for insert to authenticated
  with check (not exists (select 1 from public.role_models r where r.id = model_id and public.is_banned(r.club_id)));
create policy "saves: not while banned" on public.scholarship_saves as restrictive for insert to authenticated
  with check (not exists (select 1 from public.scholarships s where s.id = scholarship_id and public.is_banned(s.club_id)));

create or replace function public.student_ban(cid bigint, p_kind text, p_item text, p_reason text default '')
returns text   -- the student's name
language plpgsql security definer set search_path = public
as $$
declare uid uuid; s public.profiles; was text;
begin
  if cid is distinct from public.my_club() then raise exception 'Not allowed'; end if;
  case p_kind
    when 'member' then select user_id into uid from public.memberships where club_id = cid and user_id = p_item::uuid;
    when 'post' then select author_id into uid from public.club_posts p where p.id = p_item::bigint and p.club_id = cid and not p.name_promised and public.can_run(cid, public.post_feature(p.kind));
    when 'comment' then select c.author_id into uid from public.club_post_comments c join public.club_posts p on p.id = c.post_id
      where c.id = p_item::bigint and p.club_id = cid and public.can_run(cid, public.post_feature(p.kind));
    when 'line' then select l.author_id into uid from public.chain_lines l join public.chain_stories t on t.id = l.story_id
      where l.id = p_item::bigint and t.club_id = cid and public.can_run(cid, 'story');
    when 'game' then select g.author_id into uid from public.guess_games g where g.id = p_item::bigint and g.club_id = cid and public.can_run(cid, 'guessing');
    else raise exception 'Not allowed';
  end case;
  select * into s from public.profiles where id = uid;
  if s.id is null then raise exception 'Not allowed'; end if;
  if s.kind <> 'student' then raise exception 'This was not written by a student.'; end if;
  if exists (select 1 from public.student_bans where user_id = uid and club_id = cid) then raise exception 'This student is already banned from the club.'; end if;
  delete from public.memberships where club_id = cid and user_id = uid returning status into was;
  insert into public.student_bans (user_id, club_id, banned_by, reason, was_member) values (uid, cid, auth.uid(), left(btrim(coalesce(p_reason, '')), 300), coalesce(was, ''));
  perform public.notify_users(array[uid], 'ban', 'You are banned from ' || (select name from public.clubs where id = cid),
    'You can still use every other club. Go to that club''s admin in person to talk about it.', public.club_link(cid));
  return coalesce(nullif(s.full_name, ''), s.username);
end $$;

-- The same club lets the student back in; the school admin can too.
create or replace function public.student_unban(cid bigint, uid uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare b public.student_bans;
begin
  if not (coalesce(cid = public.my_club(), false) or public.is_school_admin()) then raise exception 'Not allowed'; end if;
  delete from public.student_bans where club_id = cid and user_id = uid returning * into b;
  if b.user_id is null then raise exception 'This student is not banned.'; end if;
  if b.was_member <> '' then
    insert into public.memberships (club_id, user_id, status, decided_at) values (cid, uid, b.was_member, case when b.was_member = 'approved' then now() end) on conflict do nothing;
  end if;
  perform public.notify_users(array[uid], 'ban', 'You can use ' || (select name from public.clubs where id = cid) || ' again', '', public.club_link(cid));
end $$;
-- The club's own list; the school admin sees which club did it, not why.
create or replace function public.bans_list()
returns table (user_id uuid, club_id bigint, full_name text, username text, grade text, club text, reason text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select b.user_id, b.club_id, coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade, c.name, case when b.club_id = public.my_club() then b.reason end, b.created_at
    from public.student_bans b join public.profiles u on u.id = b.user_id join public.clubs c on c.id = b.club_id
   where b.club_id = public.my_club() or public.is_school_admin()
   order by b.created_at desc;
$$;

-- ---------------------------------------------------------------------
-- 2. Sports: the admin's own picture, and 10 sports at most.
-- ---------------------------------------------------------------------
alter table public.sport_kinds
  add column photo_path text check (char_length(photo_path) <= 300),
  add column photo_thumb_path text check (char_length(photo_thumb_path) <= 300),
  add column photo_width int, add column photo_height int,
  add column bytes bigint not null default 0 check (bytes >= 0),
  add constraint sport_kinds_photo_pair check ((photo_path is null) = (photo_thumb_path is null));
revoke update on public.sport_kinds from authenticated, anon;
grant update (name, tagline, description, training, place, coach, open, position, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.sport_kinds to authenticated;
create or replace function public.prepare_sport_kind()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;                       -- the six sports we start with
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('sport_kinds'), new.club_id::int);
    if (select count(*) from public.sport_kinds where club_id = new.club_id) >= 10 then raise exception 'Limit reached: 10 sports. Delete one to add another.'; end if;
    new.photo := '';
  end if;
  if new.photo_path is null then new.bytes := 0;
  elsif not starts_with(new.photo_path, 'club/' || new.club_id || '/') or not starts_with(new.photo_thumb_path, 'club/' || new.club_id || '/') then
    raise exception 'This photo can''t be used here.';
  else new.photo := ''; end if;
  return new;
end $$;
create trigger sport_kinds_prepare before insert or update on public.sport_kinds for each row execute function public.prepare_sport_kind();
create trigger sport_kinds_storage_limit before insert or update of bytes on public.sport_kinds for each row execute function public.check_club_storage();
do $$ begin
  execute replace(pg_get_functiondef('public.club_bytes_used(bigint)'::regprocedure), '+ coalesce((select sum(bytes) from public.club_events where club_id = cid), 0)',
    '+ coalesce((select sum(bytes) from public.club_events where club_id = cid), 0) + coalesce((select sum(bytes) from public.sport_kinds where club_id = cid), 0)');
end $$;
drop function public.sports_feed(bigint);
create function public.sports_feed(cid bigint)
returns table (id bigint, name text, tagline text, description text, training text, place text, coach text, photo text, photo_path text, photo_thumb_path text, open boolean, "position" int, players bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select k.id, k.name, k.tagline, k.description, k.training, k.place, k.coach, k.photo, k.photo_path, k.photo_thumb_path, k.open, k.position,
         (select count(*) from public.sport_interest i where i.kind_id = k.id),
         exists (select 1 from public.sport_interest i where i.kind_id = k.id and i.user_id = auth.uid())
    from public.sport_kinds k where k.club_id = cid and public.my_kind() is not null order by k.position, k.name;
$$;

-- ---------------------------------------------------------------------
-- 3. Matches without live updates. A match is "scheduled" until the
--    admin publishes the result; the app shows "being played" from the
--    kick-off time. Until then no score, event or rating can be read.
-- ---------------------------------------------------------------------
update public.sport_matches set status = 'scheduled', minute = null where status in ('live', 'half_time');
alter table public.sport_matches drop constraint sport_matches_status_check;
alter table public.sport_matches add constraint sport_matches_status_check check (status in ('scheduled', 'finished', 'postponed', 'cancelled'));

create or replace function public.match_started(mid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.sport_matches m where m.id = mid and (m.status = 'finished' or (m.status = 'scheduled' and m.kickoff <= now()))); $$;

create or replace function public.prepare_sport_match()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.competition_id is not null and not exists (select 1 from public.sport_competitions c where c.id = new.competition_id and c.club_id = new.club_id) then
    raise exception 'That competition is not in this club.';
  end if;
  if exists (select 1 from public.sport_teams t where t.id in (new.home_team_id, new.away_team_id) and t.club_id <> new.club_id) then
    raise exception 'That team is not in this club.';
  end if;
  if new.motm_player_id is not null and not exists (
       select 1 from public.sport_players p where p.id = new.motm_player_id and p.team_id in (new.home_team_id, new.away_team_id)) then
    raise exception 'Man of the match must play for one of the two teams.';
  end if;
  new.minute := null;
  if new.status <> 'finished' then
    -- Nothing about the result leaves the admin page before it is published.
    new.home_score := 0; new.away_score := 0; new.home_pens := null; new.away_pens := null; new.decided := 'normal'; new.winner_team_id := null; new.motm_player_id := null; new.auto_score := true;
  elsif new.auto_score and tg_op = 'UPDATE' then
    select coalesce(sum(case when (e.kind in ('goal', 'pen_goal') and e.team_id = new.home_team_id) or (e.kind = 'own_goal' and e.team_id = new.away_team_id) then 1 else 0 end), 0),
           coalesce(sum(case when (e.kind in ('goal', 'pen_goal') and e.team_id = new.away_team_id) or (e.kind = 'own_goal' and e.team_id = new.home_team_id) then 1 else 0 end), 0)
      into new.home_score, new.away_score
      from public.sport_events e where e.match_id = new.id;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop policy "events: everyone reads" on public.sport_events;
create policy "events: everyone reads after the result" on public.sport_events for select to authenticated
  using (exists (select 1 from public.sport_matches m where m.id = match_id and m.status = 'finished') or public.can_run(public.sport_match_club(match_id), 'football'));

-- The whole result in one go. p: { auto, home_score, away_score, home_pens, away_pens, decided, winner, motm, ratings: [{ id, rating }] }
create or replace function public.match_publish(mid bigint, p jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare m public.sport_matches; r jsonb;
begin
  select * into m from public.sport_matches where id = mid for update;
  if m.id is null or not public.can_run(m.club_id, 'football') then raise exception 'Not allowed'; end if;
  if m.home_team_id is null or m.away_team_id is null then raise exception 'Choose both teams first.'; end if;
  if m.status not in ('scheduled', 'finished') then raise exception 'This match is postponed or cancelled.'; end if;
  if m.status = 'scheduled' and m.kickoff > now() then raise exception 'This match hasn''t started yet.'; end if;
  for r in select * from jsonb_array_elements(coalesce(p -> 'ratings', '[]')) loop
    update public.sport_lineups set rating = (r ->> 'rating')::numeric where match_id = mid and player_id = (r ->> 'id')::bigint;
  end loop;
  update public.sport_matches set status = 'finished', auto_score = coalesce((p ->> 'auto')::boolean, true),
    home_score = coalesce((p ->> 'home_score')::int, 0), away_score = coalesce((p ->> 'away_score')::int, 0),
    home_pens = (p ->> 'home_pens')::int, away_pens = (p ->> 'away_pens')::int, decided = coalesce(p ->> 'decided', 'normal'),
    winner_team_id = (p ->> 'winner')::bigint, motm_player_id = (p ->> 'motm')::bigint, notes = coalesce(p ->> 'notes', notes)
   where id = mid;
end $$;
-- Only match_publish() ends a match or writes a score.
create or replace function public.guard_match_status()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if current_user = 'authenticated' then
    if new.status = 'finished' and (tg_op = 'INSERT' or old.status <> 'finished') then raise exception 'Use Publish result.'; end if;
    if tg_op = 'UPDATE' and old.status = 'finished' and new.status <> 'finished' then raise exception 'This result is published. You can still correct it.'; end if;
  end if;
  return new;
end $$;
create trigger sport_matches_guard before insert or update on public.sport_matches for each row execute function public.guard_match_status();

create or replace function public.can_predict(mid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.sport_matches m where m.id = mid and m.status = 'scheduled' and not public.is_banned(m.club_id)
                   and m.home_team_id is not null and m.away_team_id is not null and (m.kickoff is null or m.kickoff > now()));
$$;
create or replace function public.can_fan_vote(mid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.sport_matches m where m.id = mid and m.status = 'finished' and not public.is_banned(m.club_id)
                   and coalesce(m.kickoff, m.created_at) > now() - interval '3 days');
$$;
do $$ begin
  execute replace(pg_get_functiondef('public.school_pulse()'::regprocedure), 'from public.sport_matches where status in (''live'', ''half_time'')',
    'from public.sport_matches where status = ''scheduled'' and kickoff <= now() and kickoff > now() - interval ''2 hours''');
end $$;

-- ---------------------------------------------------------------------
-- 4. Team managers. The sport admin chooses one student for each team.
--    Only the manager sends the line-up (until kick-off) and marks who
--    is injured. Nobody else sees a line-up before kick-off.
-- ---------------------------------------------------------------------
create table public.sport_managers (
  team_id     bigint primary key references public.sport_teams (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index sport_managers_user_idx on public.sport_managers (user_id);
create table public.sport_lineups_sent (
  match_id    bigint not null references public.sport_matches (id) on delete cascade,
  team_id     bigint not null references public.sport_teams (id) on delete cascade,
  formation   text not null default '4-4-2' check (char_length(formation) <= 12),
  sent_at     timestamptz not null default now(),
  primary key (match_id, team_id)
);
create table public.sport_match_told (match_id bigint not null references public.sport_matches (id) on delete cascade, what text not null, primary key (match_id, what));
alter table public.sport_managers enable row level security;
alter table public.sport_lineups_sent enable row level security;
alter table public.sport_match_told enable row level security;
revoke all on public.sport_managers, public.sport_lineups_sent, public.sport_match_told from authenticated, anon;
grant select on public.sport_lineups_sent to authenticated;

create or replace function public.is_manager(tid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_active_student() and exists (select 1 from public.sport_managers g join public.sport_teams t on t.id = g.team_id
    where g.team_id = tid and g.user_id = auth.uid() and public.club_has(t.club_id, 'football'));
$$;
create or replace function public.manager_set(tid bigint, p_username text)
returns text   -- the manager's name
language plpgsql security definer set search_path = public
as $$
declare t public.sport_teams; s public.profiles;
begin
  select * into t from public.sport_teams where id = tid;
  if t.id is null or not public.can_run(t.club_id, 'football') then raise exception 'Not allowed'; end if;
  if btrim(coalesce(p_username, '')) = '' then delete from public.sport_managers where team_id = tid; return ''; end if;
  select * into s from public.profiles where lower(username) = lower(btrim(p_username));
  if s.id is null or s.kind <> 'student' then raise exception 'No student has that username.'; end if;
  if s.is_disabled or exists (select 1 from public.student_bans b where b.user_id = s.id and b.club_id = t.club_id) then raise exception 'This student is banned or turned off.'; end if;
  if exists (select 1 from public.sport_managers where team_id = tid and user_id = s.id) then return coalesce(nullif(s.full_name, ''), s.username); end if;
  insert into public.sport_managers (team_id, user_id) values (tid, s.id) on conflict (team_id) do update set user_id = excluded.user_id, created_at = now();
  perform public.notify_users(array[s.id], 'sport', 'You are the manager of ' || t.name, 'Send the line-up before each match and mark who is injured.', public.club_link(t.club_id, 'myteam'));
  return coalesce(nullif(s.full_name, ''), s.username);
end $$;
-- Who manages each team, and which line-ups were sent (for the sport admin).
create or replace function public.managers_list(cid bigint)
returns table (team_id bigint, full_name text, username text, grade text)
language sql stable security definer set search_path = public
as $$
  select g.team_id, coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade
    from public.sport_managers g join public.sport_teams t on t.id = g.team_id join public.profiles u on u.id = g.user_id
   where t.club_id = cid and public.can_run(cid, 'football');
$$;
create or replace function public.lineups_status(cid bigint)
returns table (match_id bigint, team_id bigint, sent_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select s.match_id, s.team_id, s.sent_at from public.sport_lineups_sent s join public.sport_matches m on m.id = s.match_id
   where m.club_id = cid and public.can_run(cid, 'football');
$$;
create or replace function public.my_teams(cid bigint)
returns setof bigint
language sql stable security definer set search_path = public
as $$ select g.team_id from public.sport_managers g join public.sport_teams t on t.id = g.team_id where t.club_id = cid and public.is_manager(g.team_id); $$;

-- Injured or fit. "Suspended", "doubtful" and "unavailable" are gone.
update public.sport_players set status = 'available', status_note = '' where status not in ('available', 'injured');
alter table public.sport_players drop constraint sport_players_status_check;
alter table public.sport_players add constraint sport_players_status_check check (status in ('available', 'injured'));
revoke update on public.sport_players from authenticated, anon;
grant update (team_id, name, number, position, detail, role, grade) on public.sport_players to authenticated;
alter table public.sport_lineups add column injured boolean not null default false;     -- as it was in that match
create or replace function public.check_sport_player()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.sport_teams t where t.id = new.team_id and t.club_id = new.club_id) then
    raise exception 'That team is not in this club.';
  end if;
  new.name := btrim(new.name); new.detail := upper(btrim(new.detail));
  if tg_op = 'INSERT' and auth.uid() is not null then new.status := 'available'; new.status_note := ''; end if;
  return new;
end $$;
create or replace function public.player_fit(pid bigint, p_injured boolean, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare tid bigint;
begin
  select team_id into tid from public.sport_players where id = pid;
  if tid is null or not public.is_manager(tid) then raise exception 'Not allowed'; end if;
  update public.sport_players set status = case when p_injured then 'injured' else 'available' end, status_note = case when p_injured then left(btrim(coalesce(p_note, '')), 120) else '' end where id = pid;
  update public.sport_lineups l set injured = p_injured where l.player_id = pid and not public.match_started(l.match_id);
end $$;

-- p_players: [{ id, starter, captain, x, y }]
create or replace function public.lineup_send(mid bigint, tid bigint, p_formation text, p_players jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare m public.sport_matches; n int;
begin
  select * into m from public.sport_matches where id = mid;
  if m.id is null or not public.is_manager(tid) or tid not in (coalesce(m.home_team_id, 0), coalesce(m.away_team_id, 0)) then raise exception 'Not allowed'; end if;
  if m.status <> 'scheduled' or m.kickoff <= now() then raise exception 'The match has started, so the line-up is locked.'; end if;
  if jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) > 40 then raise exception 'Choose the players.'; end if;
  select count(*) filter (where (x ->> 'starter')::boolean) into n from jsonb_array_elements(p_players) x;
  if n not between 1 and 11 then raise exception 'Choose 1 to 11 players who start.'; end if;
  if (select count(*) from jsonb_array_elements(p_players) x where (x ->> 'captain')::boolean) > 1 then raise exception 'A team has one captain.'; end if;
  delete from public.sport_lineups where match_id = mid and team_id = tid;
  insert into public.sport_lineups (match_id, player_id, team_id, starter, captain, x, y, shirt, injured)
  select mid, p.id, tid, coalesce((x ->> 'starter')::boolean, false), coalesce((x ->> 'captain')::boolean, false), (x ->> 'x')::numeric, (x ->> 'y')::numeric, p.number, p.status = 'injured'
    from jsonb_array_elements(p_players) x join public.sport_players p on p.id = (x ->> 'id')::bigint and p.team_id = tid;
  if not found then raise exception 'Choose the players.'; end if;
  insert into public.sport_lineups_sent (match_id, team_id, formation) values (mid, tid, left(coalesce(nullif(btrim(p_formation), ''), '4-4-2'), 12))
    on conflict (match_id, team_id) do update set formation = excluded.formation, sent_at = now();
end $$;

drop policy "lineups: everyone reads" on public.sport_lineups;
drop policy "lineups: admin writes" on public.sport_lineups;
revoke insert, update, delete on public.sport_lineups from authenticated, anon;
create policy "lineups: from kick-off, or the manager" on public.sport_lineups for select to authenticated using (public.match_started(match_id) or public.is_manager(team_id));
create policy "sent: from kick-off, or the manager" on public.sport_lineups_sent for select to authenticated using (public.match_started(match_id) or public.is_manager(team_id));
-- Ratings are given while the result is written; students see them when it is published.
revoke select on public.sport_lineups from authenticated, anon;
grant select (match_id, player_id, team_id, starter, x, y, shirt, captain, injured) on public.sport_lineups to authenticated;
create or replace function public.lineup_ratings(cid bigint)
returns table (match_id bigint, player_id bigint, rating numeric)
language sql stable security definer set search_path = public
as $$
  select l.match_id, l.player_id, l.rating from public.sport_lineups l join public.sport_matches m on m.id = l.match_id
   where m.club_id = cid and l.rating is not null and m.status = 'finished' and public.my_kind() is not null;
$$;
insert into public.sport_lineups_sent (match_id, team_id, formation, sent_at)
select distinct on (l.match_id, l.team_id) l.match_id, l.team_id, case when l.team_id = m.home_team_id then m.home_formation else m.away_formation end, m.updated_at
  from public.sport_lineups l join public.sport_matches m on m.id = l.match_id;

-- Another team in the match: the old team's line-up and events go.
create or replace function public.clear_old_teams()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.sport_lineups where match_id = new.id and team_id not in (coalesce(new.home_team_id, 0), coalesce(new.away_team_id, 0));
  delete from public.sport_lineups_sent where match_id = new.id and team_id not in (coalesce(new.home_team_id, 0), coalesce(new.away_team_id, 0));
  delete from public.sport_events where match_id = new.id and team_id not in (coalesce(new.home_team_id, 0), coalesce(new.away_team_id, 0));
  return null;
end $$;
create trigger sport_matches_teams after update of home_team_id, away_team_id on public.sport_matches
  for each row when (old.home_team_id is distinct from new.home_team_id or old.away_team_id is distinct from new.away_team_id) execute function public.clear_old_teams();

-- One day before: managers who haven't sent a line-up. Two hours after
-- kick-off: the sport admin (add the result) and managers who never sent one.
insert into public.sport_match_told select m.id, w from public.sport_matches m, unnest(array['day', 'end']) w where m.kickoff <= now();
create or replace function public.match_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare m record; tz text; n int := 0;
begin
  if auth.uid() is not null and public.my_kind() is null then return 0; end if;
  select timezone into tz from public.app_settings;
  for m in
    select x.id, x.club_id, x.status, x.kickoff, x.home_team_id, x.away_team_id, w.what, coalesce(h.name, '?') || ' v ' || coalesce(a.name, '?') as names
      from public.sport_matches x left join public.sport_teams h on h.id = x.home_team_id left join public.sport_teams a on a.id = x.away_team_id,
           lateral (select case when x.kickoff > now() then 'day' else 'end' end as what) w
     where ((x.status = 'scheduled' and x.kickoff > now() and x.kickoff <= now() + interval '24 hours')
         or (x.status in ('scheduled', 'finished') and x.kickoff between now() - interval '7 days' and now() - interval '2 hours'))
       and not exists (select 1 from public.sport_match_told t where t.match_id = x.id and t.what = w.what)
  loop
    insert into public.sport_match_told values (m.id, m.what) on conflict do nothing;
    if not found then continue; end if;
    insert into public.notifications (user_id, kind, title, body, link)
    select g.user_id, 'sport', left(case m.what when 'day' then 'Send your line-up: ' else 'You didn''t send the line-up: ' end || m.names, 150),
           case m.what when 'day' then 'Kick-off: ' || to_char(m.kickoff at time zone tz, 'Dy DD Mon, HH24:MI') || '. You can change it until then.' else 'The match page says "Line-up not available".' end,
           public.club_link(m.club_id, 'myteam')
      from public.sport_managers g join public.profiles u on u.id = g.user_id and not u.is_disabled
     where g.team_id in (m.home_team_id, m.away_team_id) and not exists (select 1 from public.sport_lineups_sent s where s.match_id = m.id and s.team_id = g.team_id);
    if m.what = 'end' and m.status = 'scheduled' then
      insert into public.notifications (user_id, kind, title, body, link)
      select u, 'sport', left('Add the result: ' || m.names, 150), 'The match has ended. Students see the result when you publish it.', 'club-admin.html#football-admin'
        from unnest(public.club_admin_ids(m.club_id, 'football')) u;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kcms-matches', '*/10 * * * *', 'select public.match_reminders()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. Projects: locked after approval, with teammates. An approved
--    student photo (any club) can't be deleted or swapped by the student.
-- ---------------------------------------------------------------------
create table public.project_mates (
  project_id  bigint not null references public.projects (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_mates_user_idx on public.project_mates (user_id);
alter table public.project_mates enable row level security;
revoke all on public.project_mates from authenticated, anon;
create or replace function public.lock_project()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and old.status = 'approved' and not public.can_run(new.club_id, 'projects')
     and (new.title, new.category, new.team, new.description, new.photo_path, new.photo_thumb_path) is distinct from (old.title, old.category, old.team, old.description, old.photo_path, old.photo_thumb_path) then
    raise exception 'An approved project can''t be changed. Ask the science admin if there is a mistake.';
  end if;
  return new;
end $$;
create trigger projects_lock before update on public.projects for each row execute function public.lock_project();
create or replace function public.project_open_to_me(pid bigint)
returns boolean   -- may I add steps and notes to this project?
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.projects p where p.id = pid
    and ((p.status = 'approved' and public.is_active_student() and not public.is_banned(p.club_id)
          and (p.owner_id = auth.uid() or exists (select 1 from public.project_mates x where x.project_id = pid and x.user_id = auth.uid())))
      or public.can_run(p.club_id, 'projects')));
$$;
create or replace function public.project_mate_add(pid bigint, p_username text)
returns text   -- the teammate's name
language plpgsql security definer set search_path = public
as $$
declare p public.projects; s public.profiles;
begin
  select * into p from public.projects where id = pid;
  if p.id is null or p.owner_id is distinct from auth.uid() or not public.is_active_student() or public.is_banned(p.club_id) then raise exception 'Only the owner can add teammates.'; end if;
  select * into s from public.profiles where lower(username) = lower(btrim(coalesce(p_username, '')));
  if s.id is null or s.kind <> 'student' or s.is_disabled then raise exception 'No student has that username.'; end if;
  if s.id = p.owner_id then raise exception 'This is your own project.'; end if;
  if exists (select 1 from public.student_bans b where b.user_id = s.id and b.club_id = p.club_id) then raise exception 'This student can''t join projects of this club now.'; end if;
  if exists (select 1 from public.project_mates where project_id = pid and user_id = s.id) then raise exception 'Already in the team.'; end if;
  if (select count(*) from public.project_mates where project_id = pid) >= 8 then raise exception 'A project can have 8 teammates.'; end if;
  insert into public.project_mates (project_id, user_id) values (pid, s.id);
  perform public.notify_users(array[s.id], 'project', 'You are in the team of: ' || left(p.title, 100), 'You can tick steps and write notes.', public.club_link(p.club_id, 'projects'));
  return coalesce(nullif(s.full_name, ''), s.username);
end $$;
create or replace function public.project_mate_remove(pid bigint, uid uuid)
returns void language sql security definer set search_path = public
as $$
  delete from public.project_mates x using public.projects p
   where p.id = pid and x.project_id = pid and x.user_id = uid and (p.owner_id = auth.uid() or uid = auth.uid() or public.can_run(p.club_id, 'projects'));
$$;
create or replace function public.project_teams(cid bigint)
returns table (project_id bigint, user_id uuid, full_name text, grade text, me boolean)
language sql stable security definer set search_path = public
as $$
  select x.project_id, case when p.owner_id = auth.uid() or public.can_run(cid, 'projects') or x.user_id = auth.uid() then x.user_id end,
         coalesce(nullif(u.full_name, ''), u.username), u.grade, x.user_id = auth.uid()
    from public.project_mates x join public.projects p on p.id = x.project_id join public.profiles u on u.id = x.user_id
   where p.club_id = cid and public.project_visible(p.id) order by x.created_at;
$$;
create or replace function public.photo_in_use(p_name text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.projects where status <> 'rejected' and p_name in (photo_path, photo_thumb_path))
      or exists (select 1 from public.club_posts where status <> 'rejected' and p_name in (photo_path, photo_thumb_path));
$$;
drop policy "media files: students delete own files" on storage.objects;
create policy "media files: students delete own unused files" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'club' and (storage.foldername(name))[3] = 'u-' || auth.uid() and public.is_active_student() and not public.photo_in_use(name));

-- ---------------------------------------------------------------------
-- 6. Elections: the admin chooses the candidates and writes about them.
-- ---------------------------------------------------------------------
drop function public.candidate_apply(bigint, text);
drop function public.candidate_withdraw(bigint);
drop function public.candidate_decide(bigint, text);
delete from public.election_candidates c using public.elections e where e.id = c.election_id and c.status <> 'approved';
do $$ begin
  execute replace(pg_get_functiondef('public.election_save(bigint,bigint,text,text,text,text[],timestamptz,timestamptz,jsonb)'::regprocedure), 'See the positions, or stand as a candidate.', 'See the positions and the candidates.');
end $$;
create or replace function public.candidate_save(pos_id bigint, cand_id bigint, p_name text, p_grade text, p_text text, p_username text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.elections; s public.profiles; c public.election_candidates;
begin
  select x.* into e from public.elections x join public.election_positions p on p.election_id = x.id where p.id = pos_id;
  if e.id is null or not public.can_run(e.club_id, 'elections') then raise exception 'Not allowed'; end if;
  if e.opens_at <= now() then raise exception 'Voting has started, so candidates are locked.'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Write the candidate''s name.'; end if;
  if char_length(btrim(coalesce(p_text, ''))) < 10 then raise exception 'Write what the candidate would do.'; end if;
  if btrim(coalesce(p_username, '')) <> '' then
    select * into s from public.profiles where lower(username) = lower(btrim(p_username)) and kind = 'student';
    if s.id is null then raise exception 'No student has that username.'; end if;
    if exists (select 1 from public.election_candidates x where x.election_id = e.id and x.user_id = s.id and x.id is distinct from cand_id) then raise exception 'This student is already a candidate.'; end if;
  end if;
  if cand_id is null then
    insert into public.election_candidates (position_id, election_id, user_id, name, grade, manifesto, status)
      values (pos_id, e.id, s.id, btrim(p_name), btrim(coalesce(p_grade, '')), btrim(p_text), 'approved');
  else
    select * into c from public.election_candidates where id = cand_id and election_id = e.id;
    if c.id is null then raise exception 'Not allowed'; end if;
    update public.election_candidates set position_id = pos_id, user_id = coalesce(s.id, c.user_id), name = btrim(p_name), grade = btrim(coalesce(p_grade, '')), manifesto = btrim(p_text), status = 'approved' where id = cand_id;
  end if;
  if s.id is not null and s.id is distinct from c.user_id then
    perform public.notify_users(array[s.id], 'election', 'You are a candidate: ' || left(e.title, 110), 'The club chose you. If you don''t agree, tell the club''s admin before voting opens.', public.club_link(e.club_id, 'elections'));
  end if;
end $$;
create or replace function public.candidate_delete(cand_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.elections;
begin
  select x.* into e from public.elections x join public.election_candidates c on c.election_id = x.id where c.id = cand_id;
  if e.id is null or not public.can_run(e.club_id, 'elections') then raise exception 'Not allowed'; end if;
  if e.opens_at <= now() then raise exception 'Voting has started, so candidates are locked.'; end if;
  delete from public.election_candidates where id = cand_id;
end $$;

-- ---------------------------------------------------------------------
-- 7. Debates: speakers only. (Agree is stored as "for", disagree as
--    "against", still thinking as "unsure".)
-- ---------------------------------------------------------------------
delete from public.debate_people where role in ('judge', 'timekeeper');
alter table public.debate_people drop constraint debate_people_role_check;
alter table public.debate_people add constraint debate_people_role_check check (role in ('for', 'against'));
create or replace function public.debate_signup(did bigint, p_role text)
returns void
language plpgsql security definer set search_path = public
as $$
declare d public.debates;
begin
  select * into d from public.debates where id = did for update;
  if d.id is null or not public.is_active_student() or not public.club_has(d.club_id, 'debates') then raise exception 'Not allowed'; end if;
  if d.phase <> 'signup' or d.starts_at <= now() then raise exception 'Sign-up is closed.'; end if;
  if p_role is null then delete from public.debate_people where debate_id = did and user_id = auth.uid(); return; end if;
  if p_role not in ('for', 'against') then raise exception 'Choose a side.'; end if;
  if (select count(*) from public.debate_people where debate_id = did and role = p_role and user_id <> auth.uid()) >= d.seats then raise exception 'That side is full.'; end if;
  insert into public.debate_people (debate_id, user_id, role) values (did, auth.uid(), p_role)
    on conflict (debate_id, user_id) do update set role = excluded.role, created_at = now();
end $$;

-- ---------------------------------------------------------------------
-- 8. Exploration ideas: like or dislike, one choice each.
-- ---------------------------------------------------------------------
create table public.club_post_dislikes (
  post_id     bigint not null references public.club_posts (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.club_post_dislikes enable row level security;
revoke all on public.club_post_dislikes from authenticated, anon;
create or replace function public.post_react(pid bigint, p_choice text)      -- 'like', 'dislike' or null (take it back)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_active_student() or not public.post_is_public(pid) or not exists (select 1 from public.club_posts p where p.id = pid and p.kind = 'idea' and public.club_has(p.club_id, 'explore')) then raise exception 'Not allowed'; end if;
  delete from public.club_post_hearts where post_id = pid and user_id = auth.uid();
  delete from public.club_post_dislikes where post_id = pid and user_id = auth.uid();
  if p_choice = 'like' then insert into public.club_post_hearts (post_id, user_id) values (pid, auth.uid());
  elsif p_choice = 'dislike' then insert into public.club_post_dislikes (post_id, user_id) values (pid, auth.uid()); end if;
end $$;
create or replace function public.dislikes_list(cid bigint)
returns table (post_id bigint, dislikes bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select d.post_id, count(*), bool_or(d.user_id = auth.uid()) from public.club_post_dislikes d join public.club_posts p on p.id = d.post_id
   where p.club_id = cid and public.my_kind() is not null group by d.post_id;
$$;

-- ---------------------------------------------------------------------
-- 9. Exploration photos: everyone sees the approved ones at once.
--    The English library takes words only.
-- ---------------------------------------------------------------------
create or replace function public.post_is_public(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.club_posts p where p.id = pid and p.status = 'approved' and public.club_has(p.club_id, public.post_feature(p.kind))); $$;
create or replace function public.library_words_only()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if new.kind = 'library' and new.photo_path is not null then raise exception 'The library takes words only.'; end if;
  return new;
end $$;
create trigger club_posts_library_words before insert on public.club_posts for each row execute function public.library_words_only();
do $$ begin
  execute replace(pg_get_functiondef('public.student_may_upload(text)'::regprocedure), '''discoveries'', ''explore'', ''library'', ''projects''', '''discoveries'', ''explore'', ''projects''');
end $$;

-- ---------------------------------------------------------------------
-- 10. Switched off: Ask the health club, Safety & support.
-- ---------------------------------------------------------------------
update public.clubs set features = array_remove(array_remove(features, 'ask'), 'support') where features && array['ask', 'support'];
update public.profiles set manages = array_remove(array_remove(manages, 'ask'), 'support') where kind = 'club_admin' and manages && array['ask', 'support'] and cardinality(array_remove(array_remove(manages, 'ask'), 'support')) > 0;
update public.profiles set is_disabled = true where kind = 'club_admin' and manages <> '{}' and manages <@ array['ask', 'support'];   -- ran nothing else (an empty list would mean everything)

delete from public.club_polls p using public.clubs c where c.id = p.club_id and 'explore' = any (c.features);
create policy "polls: not in Young Explorer" on public.club_polls as restrictive for insert to authenticated
  with check (not exists (select 1 from public.clubs c where c.id = club_id and 'explore' = any (c.features)));
-- "Needs you" on the dashboard: matches waiting for a result; no questions, messages or candidates to check any more.
do $$
declare d text := pg_get_functiondef('public.club_pulse(bigint)'::regprocedure);
begin
  d := regexp_replace(d, '\(5, ''candidates''[^\n]*\n', E'(5, ''results'', (select count(*) from public.sport_matches where club_id = cid and status = ''scheduled'' and kickoff <= now() - interval ''2 hours'' and home_team_id is not null and away_team_id is not null and public.can_run(cid, ''football''))),\n');
  d := regexp_replace(d, ',\s*\(8, ''questions''[^\n]*\n[^\n]*\n', E'\n');
  execute d;
end $$;

update public.faq_items set answer = 'Posts and comments show your name, unless you tick Hide my name. Then students can''t see your name. The school can check who posted if a rule is broken.' where question = 'Who can see what I write?';
update public.faq_items set answer = 'The school admin turned it off. Talk to them in person: only they can turn it back on.' where question like 'My account is turned off%';
insert into public.faq_items (topic, question, answer, position)
select 'privacy', 'A club says I am banned. What do I do?', 'You can still use every other club. Go to that club''s admin in person. They can let you back in.', 10
 where not exists (select 1 from public.faq_items where question like 'A club says I am banned%');

revoke execute on all functions in schema public from public, anon;

-- >>> sql/20_trace_approval.sql
-- =====================================================================
-- KCMS 20: Trace it reports are checked first. The campus admin approves a
-- report before anyone else can see it or say Me too. "Something else" is
-- gone: a student types the problem in their own words.
-- Run it once, after 19_adjustments.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

alter table public.traces drop constraint traces_status_check;
alter table public.traces add constraint traces_status_check check (status in ('pending', 'open', 'fixed', 'rejected'));
alter table public.traces alter column status set default 'pending';
alter table public.traces add column problem text not null default '' check (char_length(problem) <= 60);          -- typed, when none of the kinds fits
alter table public.traces add column admin_note text not null default '' check (char_length(admin_note) <= 200);   -- why it was not approved
grant update (admin_note) on public.traces to authenticated;

create or replace function public.trace_title(p_tag text, p_problem text)
returns text
language sql immutable
as $$ select case when p_tag = 'other' then '✏️ ' || coalesce(nullif(p_problem, ''), 'Other problem') else public.trace_label(p_tag) end; $$;

create or replace function public.prepare_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.created_at := now();
    new.status := case when public.can_run(new.club_id, 'trace') then 'open' else 'pending' end;
    -- The 7 days start when it is approved; until then it waits, 30 days at most.
    new.expires_at := now() + case new.status when 'open' then interval '7 days' else interval '30 days' end;
    new.fixed_at := null; new.fixed_by := null; new.admin_note := '';
    new.description := btrim(new.description);
    new.problem := case when new.tag = 'other' then regexp_replace(btrim(new.problem), '\s+', ' ', 'g') else '' end;
    if new.tag = 'other' and char_length(new.problem) < 3 then raise exception 'Choose the problem, or type it in a few words.'; end if;
    if (select count(*) from public.traces where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: you can add 5 tags a day.';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'pending' then raise exception 'This report was already checked.'; end if;
    if new.status = 'fixed' then new.fixed_at := now(); new.fixed_by := auth.uid();
    else new.fixed_at := null; new.fixed_by := null; end if;
    if old.status in ('pending', 'rejected') then new.expires_at := now() + interval '7 days'; end if;
    new.admin_note := case when new.status = 'rejected' then btrim(new.admin_note) else '' end;
  end if;
  return new;
end $$;

create or replace function public.notify_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare what text := public.trace_title(new.tag, new.problem); link text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform public.notify_users(public.club_admin_ids(new.club_id, 'trace'), 'trace', 'Report to check: ' || what,
        case when new.near = '' then '' else new.near || ': ' end || new.description, 'club-admin.html#trace-admin');
    end if;
    return new;
  end if;
  link := public.club_link(new.club_id, 'trace');
  if new.status = 'fixed' and old.status <> 'fixed' then
    perform public.notify_users(array[new.author_id], 'trace_fixed', 'Fixed: ' || what, new.description, link);
  elsif new.status = 'open' and old.status in ('pending', 'rejected') then
    perform public.notify_users(array[new.author_id], 'trace', 'Your report is approved: ' || what, 'Everyone can see it now and say Me too.', link);
  elsif new.status = 'rejected' and old.status <> 'rejected' then
    perform public.notify_users(array[new.author_id], 'trace', 'Report not approved: ' || what, new.admin_note, link);
  end if;
  return new;
end $$;

create or replace function public.can_metoo(tid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.traces t
                  where t.id = tid and t.status = 'open' and t.expires_at > now() and t.author_id <> auth.uid() and not public.is_banned(t.club_id));
$$;
create or replace function public.can_fixit_metoo(rid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.fixit_reports r where r.id = rid and r.status <> 'fixed' and r.author_id <> auth.uid() and not public.is_banned(r.club_id));
$$;

-- Others see approved reports only; the sender also sees the waiting,
-- fixed and not approved ones; the admin sees everything.
drop function public.list_traces(bigint);
create function public.list_traces(cid bigint)
returns table (
  id bigint, tag text, problem text, description text, near text, x real, z real, status text, admin_note text,
  created_at timestamptz, expires_at timestamptz, me_too int, i_me_too boolean, mine boolean,
  reporter text, reporter_grade text
)
language plpgsql security definer set search_path = public
as $$
declare is_admin boolean := public.can_run(cid, 'trace');
begin
  if public.my_kind() is null or public.is_banned(cid) then return; end if;
  delete from public.traces t where t.club_id = cid and t.expires_at < now();
  return query
    select t.id, t.tag, t.problem, t.description, t.near, t.x, t.z, t.status, t.admin_note, t.created_at, t.expires_at,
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

update public.faq_items set answer = 'Open Trace it in the menu. Tap the place on the 3D map, describe it in your own words, choose the problem or type it, and press Send. The Health & Campus Club checks it first. When it is approved everyone can see it and say Me too, and you are told when it is fixed. Other students don''t see your name.'
 where question like 'How do I report trash%';

revoke execute on all functions in schema public from public, anon;

-- >>> sql/21_other_clubs_scholarships.sql
-- =====================================================================
-- KCMS 21: the page "Other clubs" (smaller clubs that work like the main
-- ones), the page "Scholarships" for the whole school, and Fix-it reports
-- that the campus admin approves first.
-- Run it once, after 20_trace_approval.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Other clubs. The only difference from a main club is the page it is on.
-- ---------------------------------------------------------------------
alter table public.clubs add column is_other boolean not null default false;
create or replace function public.keep_club_page()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if auth.uid() is not null and new.is_other is distinct from old.is_other then raise exception 'A club stays on the page it was made for.'; end if;
  return new;
end $$;
create trigger clubs_keep_page before update of is_other on public.clubs for each row execute function public.keep_club_page();

-- ---------------------------------------------------------------------
-- 2. Scholarships for the school.
--    place    'club' = only on the club's own page (Girls Club, and the
--             classes of Science), 'page' = on the Scholarships page,
--             'both' = on both
--    audience 'all', or only the 'members' of the club
--    club_id  empty = posted by the school admin for the whole school
-- ---------------------------------------------------------------------
alter table public.scholarships alter column club_id drop not null;
alter table public.scholarships
  add column place text not null default 'club' check (place in ('club', 'page', 'both')),
  add column audience text not null default 'all' check (audience in ('all', 'members')),
  add constraint scholarships_club_label check (club_id is not null or (place = 'page' and audience = 'all')),
  add constraint scholarships_place_kind check (place = 'club' or kind = 'scholarship');
create index scholarships_page_idx on public.scholarships (deadline) where place <> 'club';
grant update (club_id, place, audience) on public.scholarships to authenticated;

create or replace function public.scholarship_visible(cid bigint, p_audience text)
returns boolean
language sql stable security definer set search_path = public
as $$ select public.my_kind() is not null and (p_audience = 'all' or public.is_school_admin() or cid = public.my_club() or public.is_member(cid)); $$;
-- Any login of a club may post on the Scholarships page for its own club; the school admin for any club.
create or replace function public.may_post_scholarship(cid bigint, p_place text, p_kind text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(case
    when public.is_school_admin() then p_place <> 'club' and p_kind = 'scholarship'
    when p_place = 'page' then p_kind = 'scholarship' and cid = public.my_club()
    else public.can_run(cid, public.opp_feature(p_kind)) end, false);
$$;
drop policy "scholarships: everyone reads" on public.scholarships;
drop policy "scholarships: admin adds" on public.scholarships;
drop policy "scholarships: admin edits" on public.scholarships;
drop policy "scholarships: admin deletes" on public.scholarships;
create policy "scholarships: read" on public.scholarships for select to authenticated using (public.scholarship_visible(club_id, audience));
create policy "scholarships: admins add" on public.scholarships for insert to authenticated with check (public.may_post_scholarship(club_id, place, kind));
create policy "scholarships: admins edit" on public.scholarships for update to authenticated
  using (public.may_post_scholarship(club_id, place, kind)) with check (public.may_post_scholarship(club_id, place, kind));
create policy "scholarships: admins delete" on public.scholarships for delete to authenticated using (public.may_post_scholarship(club_id, place, kind));

-- A student can save what they can see. (A ban closes a club's own page, not the school's.)
drop policy "saves: not while banned" on public.scholarship_saves;
create policy "saves: only what I can see" on public.scholarship_saves as restrictive for insert to authenticated
  with check (exists (select 1 from public.scholarships s where s.id = scholarship_id and (s.place <> 'club' or not public.is_banned(s.club_id))));

create or replace function public.scholarship_save_counts(cid bigint)
returns table (scholarship_id bigint, saves bigint)
language sql stable security definer set search_path = public
as $$
  select s.id, count(v.user_id) from public.scholarships s left join public.scholarship_saves v on v.scholarship_id = s.id
   where (cid is null or s.club_id = cid) and public.may_post_scholarship(s.club_id, s.place, s.kind) group by s.id;
$$;
create or replace function public.scholarship_link(sid bigint, cid bigint, p_kind text, p_place text)
returns text
language sql stable security definer set search_path = public
as $$ select case when p_place = 'club' then public.club_link(cid, public.opp_feature(p_kind)) else 'scholarships.html?s=' || sid end; $$;

create or replace function public.notify_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(
    case when new.place = 'club' or new.audience = 'members' then public.club_member_ids(new.club_id)
         else (select coalesce(array_agg(id), '{}') from public.profiles where kind = 'student' and not is_disabled) end,
    'scholarship', 'New ' || new.kind || ': ' || left(new.title, 100),
    case when new.deadline is null then left(new.benefit, 140) else 'Apply by ' || to_char(new.deadline, 'FMDD Mon YYYY') end,
    public.scholarship_link(new.id, new.club_id, new.kind, new.place));
  return new;
end $$;
create or replace function public.scholarship_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; today date := public.school_today(); sent int := 0;
begin
  for r in
    select v.scholarship_id, v.user_id, s.title, s.club_id, s.kind, s.place, s.deadline - today as days_left,
           case when s.deadline - today <= 1 then '1' else '7' end as stage
      from public.scholarship_saves v join public.scholarships s on s.id = v.scholarship_id
     where s.deadline is not null and s.deadline - today between 0 and 7
       and (s.audience = 'all' or exists (select 1 from public.memberships m where m.club_id = s.club_id and m.user_id = v.user_id and m.status = 'approved'))
       and not ((case when s.deadline - today <= 1 then '1' else '7' end) = any (v.reminded))
  loop
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'scholarship',
      case when r.days_left = 0 then 'Last day to apply: ' when r.days_left = 1 then 'Tomorrow is the last day: '
           else r.days_left || ' days left to apply: ' end || left(r.title, 90),
      'You saved this ' || r.kind || '.', public.scholarship_link(r.scholarship_id, r.club_id, r.kind, r.place)
      from public.profiles p where p.id = r.user_id and not p.is_disabled;
    update public.scholarship_saves set reminded = reminded || r.stage::text || case when r.stage = '1' then array['7'] else '{}'::text[] end
     where scholarship_id = r.scholarship_id and user_id = r.user_id;
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- The calendar and the search show only what this person may see. A post of
-- the Scholarships page has the tab 'page' and may have no club.
do $$
declare d text; e text;
begin
  d := pg_get_functiondef('public.school_calendar(date,date)'::regprocedure);
  e := replace(d, 's.club_id, public.opp_feature(s.kind), s.id,', 's.club_id, case when s.place = ''club'' then public.opp_feature(s.kind) else ''page'' end, s.id,');
  e := replace(e, 'from public.scholarships s, tz where s.deadline between', 'from public.scholarships s, tz where public.scholarship_visible(s.club_id, s.audience) and s.deadline between');
  e := replace(e, 'c.id, c.slug, c.name, c.color, x.tab', 'c.id, coalesce(c.slug, ''''), coalesce(c.name, ''School''), coalesce(c.color, ''#5a3022''), x.tab');
  e := replace(e, 'from x join public.clubs c on c.id = x.club_id', 'from x left join public.clubs c on c.id = x.club_id');
  e := replace(e, 'where c.is_active and public.my_kind() is not null', 'where coalesce(c.is_active, true) and public.my_kind() is not null');
  e := replace(e, 'and (case when x.tab = ''matches''', 'and (x.tab = ''page'' or (case when x.tab = ''matches''');
  e := replace(e, 'else x.tab end) = any (c.features)', 'else x.tab end) = any (c.features))');
  if e not like '%scholarship_visible%' or e not like '%left join public.clubs%' or e not like '%else ''page'' end, s.id%' or e not like '%x.tab = ''page''%any (c.features))%'
     or e not like '%''School''%' or e not like '%coalesce(c.is_active%' then raise exception 'school_calendar was not changed as planned'; end if;
  execute e;
  d := pg_get_functiondef('public.school_search(text)'::regprocedure);
  e := replace(d, 'where s.title ilike w.p or s.provider ilike w.p order by s.created_at desc limit 5)',
    'where s.place = ''club'' and (s.title ilike w.p or s.provider ilike w.p) order by s.created_at desc limit 5)
    union all
    (select ''Scholarship'', s.title, coalesce(c.name, ''School''), ''scholarships.html?s='' || s.id from public.scholarships s left join public.clubs c on c.id = s.club_id, w where s.place <> ''club'' and public.scholarship_visible(s.club_id, s.audience) and (s.title ilike w.p or s.provider ilike w.p) order by s.created_at desc limit 5)');
  if e = d then raise exception 'school_search was not changed as planned'; end if;
  execute e;
end $$;

-- The school admin's posters sit in their own folder, and a poster goes when the school admin deletes a club's post.
create policy "media files: school admin adds" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'school' and public.is_school_admin());
create policy "media files: school admin sees" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_school_admin() and ((storage.foldername(name))[1] = 'school' or (storage.foldername(name))[3] like 'scholarship-%'));
create policy "media files: school admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_school_admin() and ((storage.foldername(name))[1] = 'school' or (storage.foldername(name))[3] like 'scholarship-%'));

-- ---------------------------------------------------------------------
-- 3. Fix-it board: a report is checked before others see it.
-- ---------------------------------------------------------------------
alter table public.fixit_reports drop constraint fixit_reports_status_check;
alter table public.fixit_reports add constraint fixit_reports_status_check check (status in ('pending', 'new', 'seen', 'fixing', 'fixed', 'rejected'));
alter table public.fixit_reports alter column status set default 'pending';
alter table public.fixit_reports add column admin_note text not null default '' check (char_length(admin_note) <= 200);
grant update (admin_note) on public.fixit_reports to authenticated;

create or replace function public.prepare_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.status := case when public.can_run(new.club_id, 'fixit') then 'new' else 'pending' end;
    new.created_at := now(); new.updated_at := now();
    new.fixed_at := null; new.updated_by := null; new.admin_note := '';
    new.place := btrim(new.place); new.description := btrim(new.description);
    if (select count(*) from public.fixit_reports where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: you can send 5 reports a day.';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'pending' then raise exception 'This report was already checked.'; end if;
    new.updated_at := now(); new.updated_by := auth.uid();
    new.fixed_at := case when new.status = 'fixed' then now() else null end;
    new.admin_note := case when new.status = 'rejected' then btrim(new.admin_note) else '' end;
  end if;
  return new;
end $$;
create or replace function public.notify_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare link text := public.club_link(new.club_id, 'fixit');
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform public.notify_users(public.club_admin_ids(new.club_id, 'fixit'), 'fixit', 'Fix-it report to check: ' || new.place, new.description, 'club-admin.html#fixit-admin');
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'fixed' then
      perform public.notify_users(
        array[new.author_id] || coalesce((select array_agg(user_id) from public.fixit_metoo where report_id = new.id), '{}'),
        'fixit', 'Fixed: ' || new.place, new.description, link);
    elsif new.status = 'new' and old.status in ('pending', 'rejected') then
      perform public.notify_users(array[new.author_id], 'fixit', 'Your report is approved: ' || new.place, 'Everyone can see it now and say Me too.', link);
    elsif new.status = 'rejected' then
      perform public.notify_users(array[new.author_id], 'fixit', 'Report not approved: ' || new.place, new.admin_note, link);
    elsif new.status in ('seen', 'fixing') then
      perform public.notify_users(array[new.author_id], 'fixit',
        case new.status when 'seen' then 'Your report was seen: ' else 'Being fixed: ' end || new.place, new.description, link);
    end if;
  end if;
  return new;
end $$;
drop policy "fixit: author withdraws new report or admin deletes" on public.fixit_reports;
create policy "fixit: author withdraws or admin deletes" on public.fixit_reports for delete to authenticated
  using ((author_id = auth.uid() and status in ('pending', 'new', 'rejected')) or public.can_run(club_id, 'fixit'));
create or replace function public.can_fixit_metoo(rid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.fixit_reports r where r.id = rid and r.status in ('new', 'seen', 'fixing') and r.author_id <> auth.uid() and not public.is_banned(r.club_id));
$$;
drop function public.list_fixit(bigint);
create function public.list_fixit(cid bigint)
returns table (
  id bigint, place text, description text, status text, admin_note text, created_at timestamptz, updated_at timestamptz,
  fixed_at timestamptz, me_too int, i_me_too boolean, mine boolean, reporter text, reporter_grade text, photos jsonb
)
language plpgsql stable security definer set search_path = public
as $$
declare is_admin boolean := public.can_run(cid, 'fixit');
begin
  if public.my_kind() is null or public.is_banned(cid) then return; end if;
  return query
    select r.id, r.place, r.description, r.status, r.admin_note, r.created_at, r.updated_at, r.fixed_at,
           (select count(*) from public.fixit_metoo m where m.report_id = r.id)::int,
           exists (select 1 from public.fixit_metoo m where m.report_id = r.id and m.user_id = auth.uid()),
           r.author_id = auth.uid(),
           case when is_admin then coalesce(nullif(p.full_name, ''), p.username) end,
           case when is_admin then p.grade end,
           coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'path', f.photo_path, 'thumb', f.photo_thumb_path,
                                                         'w', f.photo_width, 'h', f.photo_height) order by f.created_at)
                       from public.fixit_photos f where f.report_id = r.id), '[]'::jsonb)
      from public.fixit_reports r
      left join public.profiles p on p.id = r.author_id
     where r.club_id = cid and (r.status not in ('pending', 'rejected') or is_admin or r.author_id = auth.uid())
       and (r.status not in ('fixed', 'rejected') or coalesce(r.fixed_at, r.updated_at) > now() - interval '30 days')
     order by r.created_at desc;
end $$;
create or replace function public.fixit_expired(cid bigint)
returns table (report_id bigint, paths text[])
language sql stable security definer set search_path = public
as $$
  select r.id, coalesce(array_agg(f.photo_path) filter (where f.id is not null), '{}')
              || coalesce(array_agg(f.photo_thumb_path) filter (where f.id is not null), '{}')
    from public.fixit_reports r
    left join public.fixit_photos f on f.report_id = r.id
   where r.club_id = cid and public.can_run(cid, 'fixit') and r.status in ('fixed', 'rejected') and coalesce(r.fixed_at, r.updated_at) <= now() - interval '30 days'
   group by r.id;
$$;
do $$
declare d text := pg_get_functiondef('public.club_pulse(bigint)'::regprocedure); e text;
begin
  e := replace(d, 'from public.fixit_reports where club_id = cid and status = ''new''', 'from public.fixit_reports where club_id = cid and status = ''pending''');
  if e = d then raise exception 'club_pulse was not changed as planned'; end if;
  execute e;
end $$;

insert into public.faq_items (topic, question, answer, position)
select v.t, v.q, v.a, v.p from (values
  ('clubs', 'What is the Other clubs page?', 'More clubs at Kallamino, next to the main ones. They work the same way: open one, press Join this club, and you get its announcements and events.', 7),
  ('clubs', 'Where do I find scholarships?', 'Open Scholarships in the menu. Each one says which club posted it. Press Save to get a reminder 7 days and 1 day before the last day. Never pay anyone to apply.', 8),
  ('admin', 'How do I post a scholarship?', 'Open Scholarships in the menu and press New scholarship. Choose the club, who can see it (everyone or only the members), and add the poster and the details.', 3)) v (t, q, a, p)
 where not exists (select 1 from public.faq_items f where f.question = v.q);

revoke execute on all functions in schema public from public, anon;

-- >>> sql/22_phone_telegram.sql
-- =====================================================================
-- KCMS 22: every notification also goes to the phone, in two ways: the
-- pop-up of the app, and a message from the school's Telegram bot.
-- Run it once, after 21_other_clubs_scholarships.sql.
--
-- How it works: a new row in notifications puts one row in delivery_queue
-- for each phone and each Telegram chat of that person. The database then
-- wakes the server function "notify", which sends what is in the queue.
-- Nothing works until the school admin presses "Switch on" (see README).
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- pg_net lets the database call the server function.
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net is not available here.'; end $$;

-- ---------------------------------------------------------------------
-- 1. Tables. The website can't read any of them: only the functions
--    below and the server function can.
-- ---------------------------------------------------------------------
create table public.delivery_settings (
  id            int primary key default 1 check (id = 1),
  function_url  text not null default '' check (function_url = '' or function_url ~ '^https?://'),
  site_url      text not null default '' check (site_url = '' or site_url ~ '^https?://'),
  hook_secret   text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),   -- database -> function
  bot_secret    text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),   -- Telegram -> function
  push_public   text not null default '',
  push_private  text not null default '',
  bot_username  text not null default '',
  busy_until    timestamptz not null default '-infinity',
  last_error    text not null default '',
  last_error_at timestamptz
);
insert into public.delivery_settings default values;

-- One login can be on several phones: two students can share a club's admin login.
create table public.telegram_links (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  chat_id     bigint not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, chat_id)
);
create index telegram_links_chat_idx on public.telegram_links (chat_id);
create table public.telegram_codes (
  code        text primary key,
  user_id     uuid not null unique references public.profiles (id) on delete cascade,
  expires_at  timestamptz not null
);
create table public.delivery_queue (
  id               bigint generated always as identity primary key,
  notification_id  bigint not null references public.notifications (id) on delete cascade,
  channel          text not null check (channel in ('push', 'telegram')),
  target           text not null,           -- the phone's address, or the Telegram chat
  tries            int not null default 0,
  due_at           timestamptz not null default now(),
  created_at       timestamptz not null default now()
);
create index delivery_queue_due_idx on public.delivery_queue (due_at, id);
create index delivery_queue_notification_idx on public.delivery_queue (notification_id);

alter table public.delivery_settings enable row level security;
alter table public.telegram_links enable row level security;
alter table public.telegram_codes enable row level security;
alter table public.delivery_queue enable row level security;
revoke all on public.delivery_settings, public.telegram_links, public.telegram_codes, public.delivery_queue from public, anon, authenticated;
grant select, insert, update, delete on public.delivery_settings, public.telegram_links, public.telegram_codes, public.delivery_queue to service_role;

-- ---------------------------------------------------------------------
-- 2. Filling the queue
-- ---------------------------------------------------------------------
-- Calls the server function. A problem here never stops the student's action.
create or replace function public.delivery_wake()
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.delivery_settings;
begin
  select * into s from public.delivery_settings;
  if s.function_url = '' then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using s.function_url, '{"action":"send"}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', s.hook_secret);
exception when others then
  update public.delivery_settings set last_error = left('The database could not call the function: ' || sqlerrm, 300), last_error_at = now();
end $$;

-- Once for the whole insert, so one announcement to 500 students is one call.
create or replace function public.queue_deliveries()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if (select function_url = '' from public.delivery_settings) then return null; end if;
  insert into public.delivery_queue (notification_id, channel, target)
  select x.id, 'push', s.endpoint from fresh x join public.profiles p on p.id = x.user_id and not p.is_disabled join public.push_subscriptions s on s.user_id = x.user_id
  union all
  select x.id, 'telegram', t.chat_id::text from fresh x join public.profiles p on p.id = x.user_id and not p.is_disabled join public.telegram_links t on t.user_id = x.user_id;
  get diagnostics n = row_count;
  if n > 0 then perform public.delivery_wake(); end if;
  return null;
end $$;
create trigger notifications_deliver after insert on public.notifications
  referencing new table as fresh for each statement execute function public.queue_deliveries();

-- ---------------------------------------------------------------------
-- 3. For the server function only
-- ---------------------------------------------------------------------
-- Takes the next ones. Only one sender works at a time, because Telegram
-- allows about 30 messages a second.
create or replace function public.delivery_claim(p_max int default 100)
returns table (id bigint, channel text, target text, p256dh text, auth text, notification_id bigint, title text, body text, link text, label text)
language plpgsql volatile security definer set search_path = public
as $$
begin
  update public.delivery_settings s set busy_until = now() + interval '45 seconds' where s.busy_until < now();
  if not found then return; end if;
  delete from public.delivery_queue q where q.created_at < now() - interval '1 day' or q.tries >= 5;
  return query
  with taken as (
    update public.delivery_queue q set tries = q.tries + 1, due_at = now() + interval '2 minutes'
     where q.id in (select d.id from public.delivery_queue d where d.due_at <= now() order by d.id limit greatest(1, least(p_max, 200)))
    returning q.id, q.channel, q.target, q.notification_id)
  select t.id, t.channel, t.target, s.p256dh, s.auth, n.id, n.title, n.body, n.link,
         case p.kind when 'student' then '' else coalesce(nullif(p.full_name, ''), p.username) end
    from taken t join public.notifications n on n.id = t.notification_id join public.profiles p on p.id = n.user_id
    left join public.push_subscriptions s on t.channel = 'push' and s.endpoint = t.target and s.user_id = n.user_id
   order by t.id;
  if not found then update public.delivery_settings set busy_until = '-infinity'; end if;
end $$;

-- p_done: sent, or never possible. p_later: try again after some seconds.
-- p_gone_*: phones and chats that don't want messages any more.
create or replace function public.delivery_done(p_done bigint[], p_later bigint[], p_wait int, p_gone_push text[], p_gone_chats bigint[], p_error text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.push_subscriptions where endpoint = any (p_gone_push);
  delete from public.telegram_links where chat_id = any (p_gone_chats);
  delete from public.delivery_queue where id = any (p_done) or (channel = 'push' and target = any (p_gone_push)) or (channel = 'telegram' and target = any (p_gone_chats::text[]));
  update public.delivery_queue set due_at = now() + make_interval(secs => greatest(1, least(p_wait, 3600))) where id = any (p_later);
  update public.delivery_settings set busy_until = '-infinity',
    last_error = case when p_error = '' then last_error else left(p_error, 300) end, last_error_at = case when p_error = '' then last_error_at else now() end;
  if exists (select 1 from public.delivery_queue where due_at <= now()) then perform public.delivery_wake(); end if;
end $$;

-- The bot got "/start <code>" from someone.
create or replace function public.telegram_connect(p_code text, p_chat bigint)
returns text
language plpgsql security definer set search_path = public
as $$
declare p public.profiles;
begin
  select u.* into p from public.telegram_codes c join public.profiles u on u.id = c.user_id and not u.is_disabled where c.code = p_code and c.expires_at > now();
  if p.id is null then return null; end if;
  if (select count(*) from public.telegram_links where user_id = p.id and chat_id <> p_chat) >= 5 then return ''; end if;
  delete from public.telegram_codes where code = p_code;
  insert into public.telegram_links (user_id, chat_id) values (p.id, p_chat) on conflict do nothing;
  return coalesce(nullif(p.full_name, ''), p.username);
end $$;
create or replace function public.telegram_stop(p_chat bigint)
returns int
language sql security definer set search_path = public
as $$
  delete from public.delivery_queue where channel = 'telegram' and target = p_chat::text;
  with gone as (delete from public.telegram_links where chat_id = p_chat returning 1) select count(*)::int from gone;
$$;
-- A new password or a closed account: the phones of whoever had it are forgotten.
create or replace function public.forget_phones(uid uuid)
returns void
language sql security definer set search_path = public
as $$
  delete from public.delivery_queue q using public.notifications n where n.id = q.notification_id and n.user_id = uid;
  delete from public.telegram_links where user_id = uid;
  delete from public.telegram_codes where user_id = uid;
  delete from public.push_subscriptions where user_id = uid;
$$;
revoke execute on function public.delivery_wake(), public.queue_deliveries(), public.delivery_claim(int), public.delivery_done(bigint[], bigint[], int, text[], bigint[], text),
  public.telegram_connect(text, bigint), public.telegram_stop(bigint), public.forget_phones(uuid) from public, anon, authenticated;
grant execute on function public.delivery_wake(), public.delivery_claim(int), public.delivery_done(bigint[], bigint[], int, text[], bigint[], text),
  public.telegram_connect(text, bigint), public.telegram_stop(bigint), public.forget_phones(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 4. For the website
-- ---------------------------------------------------------------------
-- What is switched on, and is my Telegram connected? (push_key is public.)
create or replace function public.delivery_info()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('push_key', s.push_public, 'bot', s.bot_username,
    'telegram', (select count(*) from public.telegram_links t where t.user_id = auth.uid()))
    from public.delivery_settings s where public.my_kind() is not null;
$$;
create or replace function public.telegram_code()
returns text
language plpgsql security definer set search_path = public
as $$
declare c text := replace(gen_random_uuid()::text, '-', '');
begin
  if public.my_kind() is null then raise exception 'Not allowed'; end if;
  delete from public.telegram_codes where user_id = auth.uid() or expires_at < now();
  insert into public.telegram_codes values (c, auth.uid(), now() + interval '15 minutes');
  return c;
end $$;
create or replace function public.telegram_disconnect()
returns void
language sql security definer set search_path = public
as $$ delete from public.telegram_links where user_id = auth.uid(); delete from public.telegram_codes where user_id = auth.uid(); $$;
create or replace function public.delivery_test()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if public.my_kind() is null then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.notifications where user_id = auth.uid() and kind = 'test' and created_at > now() - interval '30 seconds') then
    raise exception 'Wait half a minute, then try again.'; end if;
  delete from public.notifications where user_id = auth.uid() and kind = 'test';
  insert into public.notifications (user_id, kind, title, body, link)
  values (auth.uid(), 'test', 'It works', 'This is a test. KCMS messages will look like this.', '');
end $$;
-- Numbers only, never who.
create or replace function public.delivery_status()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('on', s.function_url <> '' and s.push_public <> '', 'bot', s.bot_username,
    'push_people', (select count(distinct user_id) from public.push_subscriptions), 'telegram_people', (select count(distinct user_id) from public.telegram_links),
    'waiting', (select count(*) from public.delivery_queue), 'last_error', s.last_error, 'last_error_at', s.last_error_at)
    from public.delivery_settings s where public.is_school_admin();
$$;

-- ---------------------------------------------------------------------
-- 5. Every minute: send again what failed. Needs pg_cron; without it,
--    those wait for the next notification.
-- ---------------------------------------------------------------------
create or replace function public.delivery_retry()
returns void
language sql security definer set search_path = public
as $$ select public.delivery_wake() where exists (select 1 from public.delivery_queue where due_at <= now()); $$;
revoke execute on function public.delivery_retry() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kcms-delivery', '* * * * *', 'select public.delivery_retry()');
  end if;
end $$;

update public.faq_items set answer = 'Open the bell at the top, or Me. Press Turn on for phone pop-ups, or Connect for Telegram. You can use both. On an iPhone, install the app first, then open it from your home screen and turn on the pop-ups there.'
 where question = 'How do I get notifications on my phone?' and answer = 'Install the app first. Then tap the bell and turn on Phone notifications.';
insert into public.faq_items (topic, question, answer, position) values
 ('phone', 'What does the Telegram bot know about me?', 'Only which Telegram chat is yours, so it can write to you. It can''t see your phone number or your other chats, and it never asks for your password. Send /stop to the bot to disconnect.', 4);

revoke execute on all functions in schema public from public, anon;

-- >>> sql/23_civics_open_posts.sql
-- =====================================================================
-- KCMS 23: Civics & Ethics Club.
--   * Ideas and ethical experiences show at once. The admin is told about
--     each new one, sees who wrote it (Show name), can take it down and can
--     ban the writer. Students can report one; 3 reports hide it until the
--     admin has looked.
--   * Students can send a quote with who said it. The admin approves it first.
-- Ideas of the other clubs still wait for approval.
-- Run it once, after 22_phone_telegram.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Posts that show at once
-- ---------------------------------------------------------------------
create or replace function public.post_is_live(cid bigint, p_kind text)
returns boolean
language sql stable security definer set search_path = public
as $$ select p_kind = 'ethics' or (p_kind = 'idea' and exists (select 1 from public.clubs where id = cid and 'ethics' = any (features))); $$;

-- Changes one place in a function that exists, and stops if that place is not there.
create or replace function pg_temp.patch(fn text, was text, now_ text)
returns void language plpgsql as $$
declare def text;
begin
  select pg_get_functiondef(oid) into strict def from pg_proc where proname = fn and pronamespace = 'public'::regnamespace;
  if (length(def) - length(replace(def, was, ''))) <> length(was) then raise exception 'KCMS 23: % is not as expected', fn; end if;
  execute replace(def, was, now_);
end $$;

select pg_temp.patch('prepare_club_post',
  $a$new.status := case when is_admin then 'approved' else 'pending' end;$a$,
  $b$new.status := case when is_admin or public.post_is_live(new.club_id, new.kind) then 'approved' else 'pending' end;
  if new.status = 'approved' then new.decided_at := now(); end if;$b$);
-- An approved post that the admin takes away again was "taken down".
select pg_temp.patch('post_decide',
  $a$|| ' was not approved', left(coalesce(p_note, ''), 200), tab);$a$,
  $b$|| case p.status when 'approved' then ' was taken down' else ' was not approved' end, left(coalesce(p_note, ''), 200), tab);$b$);

create or replace function public.notify_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare said text := coalesce(nullif(new.title, ''), new.extra ->> 'said', new.body);
begin
  if new.status = 'pending' then
    perform public.notify_users(public.club_admin_ids(new.club_id, public.post_feature(new.kind)), 'post',
      'New ' || public.post_word(new.kind) || ' to check', left(said, 140), 'club-admin.html#posts-admin');
  elsif not coalesce(public.can_run(new.club_id, public.post_feature(new.kind)), false) then
    perform public.notify_users(public.club_admin_ids(new.club_id, public.post_feature(new.kind)), 'post',
      'New ' || case new.kind when 'ethics' then 'ethical experience' else public.post_word(new.kind) end || ' posted', left(said, 140), 'club-admin.html#posts-admin');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 2. Reporting a post that nobody checked
-- ---------------------------------------------------------------------
alter table public.content_reports drop constraint content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check (kind in ('comment', 'line', 'game', 'post'));
create or replace function public.post_is_public(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.club_posts p where p.id = pid and p.status = 'approved' and public.club_has(p.club_id, public.post_feature(p.kind))
    and public.report_count('post', p.id) < 3);
$$;
select pg_temp.patch('report_content',
  $a$  if cid is null then raise exception 'It was already removed.'; end if;$a$,
  $b$  if p_kind = 'post' then
    select p.club_id, public.post_feature(p.kind) into cid, feature from public.club_posts p
     where p.id = p_item and public.post_is_live(p.club_id, p.kind) and public.post_is_public(p.id) and p.author_id <> auth.uid();
  end if;
  if cid is null then raise exception 'It was already removed.'; end if;$b$);
create or replace function public.reports_clear(p_kind text, p_item bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.content_reports r where r.kind = p_kind and r.item_id = p_item and case p_kind
    when 'comment' then exists (select 1 from public.club_post_comments c join public.club_posts p on p.id = c.post_id where c.id = p_item and public.can_run(p.club_id, public.post_feature(p.kind)))
    when 'post' then exists (select 1 from public.club_posts p where p.id = p_item and public.can_run(p.club_id, public.post_feature(p.kind)))
    when 'line' then exists (select 1 from public.chain_lines l join public.chain_stories s on s.id = l.story_id where l.id = p_item and public.can_run(s.club_id, 'story'))
    else exists (select 1 from public.guess_games g where g.id = p_item and public.can_run(g.club_id, 'guessing')) end;
$$;
-- How many reports each post of my club has.
create or replace function public.post_reports(cid bigint)
returns table (post_id bigint, reports int)
language sql stable security definer set search_path = public
as $$
  select p.id, public.report_count('post', p.id) from public.club_posts p
   where p.club_id = cid and public.can_run(cid, public.post_feature(p.kind)) and public.report_count('post', p.id) > 0;
$$;

-- ---------------------------------------------------------------------
-- 3. Quotes from students
-- ---------------------------------------------------------------------
create table public.quote_suggestions (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 3 and 500),
  source      text not null check (char_length(btrim(source)) between 2 and 150),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note  text not null default '' check (char_length(admin_note) <= 200),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
create index quote_suggestions_idx on public.quote_suggestions (club_id, status, id);
create index quote_suggestions_author_idx on public.quote_suggestions (author_id);
alter table public.quote_suggestions enable row level security;
revoke all on public.quote_suggestions from public, anon, authenticated;       -- only through the functions below

create or replace function public.quote_send(cid bigint, p_body text, p_source text)
returns void
language plpgsql security definer set search_path = public
as $$
declare b text := btrim(coalesce(p_body, '')); s text := btrim(coalesce(p_source, ''));
begin
  if not public.is_active_student() or not public.club_has(cid, 'rights') then raise exception 'Not allowed'; end if;
  if char_length(b) not between 3 and 500 then raise exception 'Write the quote, up to 500 letters.'; end if;
  if char_length(s) not between 2 and 150 then raise exception 'Write who said or wrote it.'; end if;
  if (select count(*) from public.quote_suggestions where author_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then raise exception 'Daily limit: you can send 5 a day.'; end if;
  if exists (select 1 from public.civics_cards c where c.club_id = cid and c.kind = 'quote' and lower(btrim(c.body)) = lower(b))
    or exists (select 1 from public.quote_suggestions q where q.club_id = cid and q.status = 'pending' and q.author_id = auth.uid() and lower(btrim(q.body)) = lower(b)) then
    raise exception 'This quote is already here.'; end if;
  insert into public.quote_suggestions (club_id, author_id, body, source) values (cid, auth.uid(), b, s);
  perform public.notify_users(public.club_admin_ids(cid, 'rights'), 'quote', 'New quote to check', left(b || ' (' || s || ')', 200), 'club-admin.html#rights-admin');
end $$;

create or replace function public.quotes_mine(cid bigint)
returns table (id bigint, body text, source text, status text, admin_note text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select q.id, q.body, q.source, q.status, q.admin_note, q.created_at from public.quote_suggestions q
   where q.club_id = cid and q.author_id = auth.uid() and q.status <> 'approved' and public.my_kind() is not null order by q.id desc limit 20;
$$;
create or replace function public.quotes_to_check(cid bigint)
returns table (id bigint, body text, source text, created_at timestamptz, author text, username text, grade text)
language sql stable security definer set search_path = public
as $$
  select q.id, q.body, q.source, q.created_at, coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade
    from public.quote_suggestions q join public.profiles u on u.id = q.author_id
   where q.club_id = cid and q.status = 'pending' and public.can_run(cid, 'rights') order by q.id;
$$;
-- Approve (the admin may correct the words) or not.
create or replace function public.quote_decide(qid bigint, p_ok boolean, p_body text default null, p_source text default null, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare q public.quote_suggestions; b text; s text;
begin
  select * into q from public.quote_suggestions where id = qid for update;
  if q.id is null or not coalesce(public.can_run(q.club_id, 'rights'), false) then raise exception 'Not allowed'; end if;
  if q.status <> 'pending' then raise exception 'This quote was already checked.'; end if;
  if p_ok then
    b := coalesce(nullif(btrim(p_body), ''), q.body); s := coalesce(nullif(btrim(p_source), ''), q.source);
    insert into public.civics_cards (club_id, kind, body, source) values (q.club_id, 'quote', b, s);
    update public.quote_suggestions set status = 'approved', body = b, source = s, decided_at = now() where id = qid;
    perform public.notify_users(array[q.author_id], 'quote', 'Your quote was approved', left(b, 140), public.club_link(q.club_id, 'rights'));
  else
    update public.quote_suggestions set status = 'rejected', admin_note = left(btrim(coalesce(p_note, '')), 200), decided_at = now() where id = qid;
    perform public.notify_users(array[q.author_id], 'quote', 'Your quote was not approved', left(btrim(coalesce(p_note, '')), 200), public.club_link(q.club_id, 'rights'));
  end if;
end $$;
create or replace function public.quote_delete(qid bigint)
returns void
language sql security definer set search_path = public
as $$ delete from public.quote_suggestions where id = qid and author_id = auth.uid() and status <> 'approved' and public.my_kind() is not null; $$;

-- The ban button on a quote, and the counts of what waits.
select pg_temp.patch('student_ban',
  $a$    when 'game' then select$a$,
  $b$    when 'quote' then select q.author_id into uid from public.quote_suggestions q where q.id = p_item::bigint and q.club_id = cid and public.can_run(cid, 'rights');
    when 'game' then select$b$);
select pg_temp.patch('club_pulse',
  $a$    ) as t (pos, key, n) where t.n > 0))$a$,
  $b$      , (8, 'quotes',     (select count(*) from public.quote_suggestions where club_id = cid and status = 'pending' and public.can_run(cid, 'rights')))
    ) as t (pos, key, n) where t.n > 0))$b$);
select pg_temp.patch('school_pulse',
  $a$(select count(*) from public.club_posts where status = 'pending')$a$,
  $b$(select count(*) from public.club_posts where status = 'pending') + (select count(*) from public.quote_suggestions where status = 'pending')$b$);

update public.faq_items set answer = 'In most clubs the admin checks each one before others see it. Your own list shows whether it is waiting, approved or not approved, and why. Ideas and experiences in the Civics & Ethics Club show at once.'
 where question = 'I sent an idea, a photo or a story, but I can''t see it.' and answer like 'The club admin checks each one before others see it.%';

revoke execute on all functions in schema public from public, anon;

-- >>> sql/24_club_admins.sql
-- =====================================================================
-- KCMS 24: several admins for one club.
--   * Every admin has a login of their own, with the name of the person.
--   * Admins who run the same parts share the weekly photo limit.
--   * The admins of a club see each other, and what each of them did.
-- Run it once, after 23_civics_open_posts.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Who uses a login. Students never see it: they see the club's name.
-- ---------------------------------------------------------------------
alter table public.profiles add column person text not null default '' check (char_length(person) <= 80);
grant update (person) on public.profiles to authenticated;       -- the policy lets only the school admin

create or replace function public.club_team()
returns table (username text, person text, manages text[], me boolean)
language sql stable security definer set search_path = public
as $$
  select p.username, p.person, p.manages, p.id = auth.uid() from public.profiles p
   where p.kind = 'club_admin' and p.club_id = public.my_club() and not p.is_disabled
   order by (p.id = auth.uid()) desc, p.created_at, p.username;
$$;

-- ---------------------------------------------------------------------
-- 2. Photos: two admins who run the same parts have 10 a week together,
--    so more admins never fill the storage faster.
-- ---------------------------------------------------------------------
alter function public.images_used_this_week(uuid) rename to images_by_one;
create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce((
    select sum(public.images_by_one(o.id))::int from public.profiles me join public.profiles o on o.kind = 'club_admin' and o.club_id = me.club_id
       and (o.id = me.id or me.manages = '{}' or o.manages = '{}' or me.manages && o.manages)
     where me.id = uid and me.kind = 'club_admin'), public.images_by_one(uid));
$$;
revoke execute on function public.images_by_one(uuid), public.images_used_this_week(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. What the admins did. Only the admins of that club can read it. It never
--    holds a hidden name, or who reported something.
-- ---------------------------------------------------------------------
create table public.admin_log (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  admin_id    uuid references public.profiles (id) on delete set null,
  who         text not null,
  what        text not null,
  detail      text not null default '',
  created_at  timestamptz not null default now()
);
create index admin_log_idx on public.admin_log (club_id, id desc);
create index admin_log_admin_idx on public.admin_log (admin_id);
alter table public.admin_log enable row level security;
revoke all on public.admin_log from public, anon, authenticated;

-- One trigger for every table: log_admin('an event', 'edits').
create or replace function public.log_admin()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  cid bigint := public.my_club(); r jsonb; was jsonb; noun text := tg_argv[0]; w text; d text; me public.profiles;
begin
  if cid is null then return null; end if;                                  -- a student, the school admin, or the system
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then was := to_jsonb(old); if was = r then return null; end if; end if;
  if (case when tg_table_name = 'clubs' then r ->> 'id' else r ->> 'club_id' end)::bigint is distinct from cid then return null; end if;

  if tg_table_name in ('memberships', 'student_bans') then
    select coalesce(nullif(full_name, ''), username) into d from public.profiles where id = (r ->> 'user_id')::uuid;
    if tg_table_name = 'student_bans' then
      if tg_op = 'UPDATE' then return null; end if;
      delete from public.admin_log where admin_id = auth.uid() and created_at = now();     -- the ban also ended the membership
      w := case tg_op when 'INSERT' then 'Banned a student' else 'Let a student back in' end;
    elsif tg_op = 'UPDATE' and was ->> 'status' = 'pending' and r ->> 'status' = 'approved' then w := 'Approved a join request';
    elsif tg_op = 'DELETE' then w := case r ->> 'status' when 'pending' then 'Declined a join request' else 'Removed a member' end;
    else return null;
    end if;
  else
    d := coalesce(nullif(r ->> 'title', ''), nullif(r ->> 'headline', ''), nullif(r ->> 'name', ''), nullif(r ->> 'question', ''), nullif(r ->> 'word', ''), nullif(r ->> 'motion', ''),
                  r -> 'extra' ->> 'said', nullif(r ->> 'description', ''), nullif(r ->> 'body', ''), nullif(r ->> 'purpose', ''), '');
    if tg_table_name = 'clubs' then d := ''; end if;
    if tg_table_name = 'sport_matches' then
      select string_agg(t.name, ' - ' order by (t.id = (r ->> 'home_team_id')::bigint) desc) into d from public.sport_teams t where t.id in ((r ->> 'home_team_id')::bigint, (r ->> 'away_team_id')::bigint);
    elsif tg_table_name = 'lab_requests' then select i.name into d from public.lab_items i where i.id = (r ->> 'item_id')::bigint;
    elsif tg_table_name = 'club_posts' then noun := case r ->> 'kind' when 'ethics' then 'an ethical experience' when 'idea' then 'an idea' else 'a ' || public.post_word(r ->> 'kind') end;
    end if;
    if tg_op = 'INSERT' then w := 'Added ' || noun;
    elsif tg_op = 'DELETE' then w := 'Deleted ' || noun;
    elsif r ->> 'status' is distinct from was ->> 'status' and tg_table_name not like 'sport_ma%' then
      w := case when r ->> 'status' = 'approved' or (was ->> 'status' = 'pending' and r ->> 'status' in ('new', 'open')) then 'Approved ' || noun
                when r ->> 'status' in ('rejected', 'declined') then case was ->> 'status' when 'approved' then 'Took down ' else 'Did not approve ' end || noun
                else 'Marked ' || noun || ' as ' || replace(r ->> 'status', '_', ' ') end;
      if tg_table_name = 'quote_suggestions' then delete from public.admin_log where admin_id = auth.uid() and created_at = now(); end if;   -- the new card
    elsif tg_nargs > 1 then w := 'Edited ' || noun;
    else return null;
    end if;
  end if;
  d := left(coalesce(d, ''), 120);
  if exists (select 1 from public.admin_log l where l.admin_id = auth.uid() and l.what = w and l.detail = d and l.created_at > now() - interval '10 minutes') then return null; end if;
  select * into me from public.profiles where id = auth.uid();
  insert into public.admin_log (club_id, admin_id, who, what, detail) values (cid, me.id, coalesce(nullif(me.person, ''), me.username), w, d);
  delete from public.admin_log where club_id = cid and created_at < now() - interval '90 days';
  return null;
exception when others then
  return null;                                                              -- the log never stops the admin's work
end $$;
revoke execute on function public.log_admin() from public, anon, authenticated;

do $$
declare x text[];
begin
  foreach x slice 1 in array array[
    ['memberships', '', ''], ['student_bans', '', ''], ['clubs', 'the welcome page', 'edits'],
    ['announcements', 'an announcement', ''], ['club_events', 'an event', 'edits'], ['scholarships', 'a scholarship', 'edits'], ['club_posts', '', ''], ['club_polls', 'a poll', ''],
    ['news_articles', 'a news article', 'edits'], ['showcase_posts', 'a showcase post', 'edits'], ['contests', 'a contest', 'edits'],
    ['charity_needs', 'a donation request', 'edits'], ['organizations', 'an organization', 'edits'], ['quizzes', 'a Guess the place photo', ''],
    ['traces', 'a Trace it report', ''], ['fixit_reports', 'a Fix-it report', ''], ['campaigns', 'a campaign', 'edits'], ['health_tips', 'a tip', 'edits'],
    ['role_models', 'a role model', 'edits'], ['sport_teams', 'a team', 'edits'], ['sport_competitions', 'a competition', 'edits'], ['sport_matches', 'a match', 'edits'],
    ['sport_kinds', 'a sport', 'edits'], ['sport_equipment', 'equipment', 'edits'], ['sport_requests', 'a field or equipment request', ''],
    ['projects', 'a project', ''], ['challenges', 'a challenge', 'edits'], ['lab_items', 'a lab item', 'edits'], ['lab_requests', 'a lab request', ''], ['lab_builds', 'a build idea', ''],
    ['debates', 'a debate', 'edits'], ['elections', 'an election', 'edits'], ['civics_cards', 'a quote or right', 'edits'], ['quote_suggestions', 'a quote', ''],
    ['explore_challenges', 'an exploration challenge', 'edits'], ['words', 'a word', 'edits'], ['chain_stories', 'a chain story', 'edits']]
  loop
    execute format('create trigger zz_admin_log after %s on public.%I for each row execute function public.log_admin(%s)',
      case x[1] when 'clubs' then 'update of tagline, description, meeting_time, cover' when 'sport_matches' then 'update or delete' else 'insert or update or delete' end,
      x[1], quote_literal(x[2]) || case when x[3] = '' then '' else ', ' || quote_literal(x[3]) end);
  end loop;
end $$;

create or replace function public.admin_log_list()
returns table (who text, me boolean, what text, detail text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select l.who, l.admin_id is not distinct from auth.uid(), l.what, l.detail, l.created_at from public.admin_log l
   where l.club_id = public.my_club() order by l.id desc limit 60;
$$;

insert into public.faq_items (topic, question, answer, position) values
 ('admin', 'Can a club have more than one admin?', 'Yes. The school admin opens Clubs and presses Add an admin. Everyone gets a login of their own, so never share a password. All of them get the notifications, and Admins of this club on the dashboard shows who did what.', 5);

revoke execute on all functions in schema public from public, anon;

-- >>> sql/25_english_checks.sql
-- =====================================================================
-- KCMS 25: English Learning Club, and approving from a notification.
--   * Word of the day: only the admin writes sample sentences.
--   * Library and chain story: public only after the admin approves.
--   * Funny mistakes and guessing games: the admin has 5 minutes. After that
--     they are public by themselves; then the admin can take one away or ban.
--   * A notification about something to check has Approve and Don't approve
--     buttons, in the bell and in Telegram.
-- Run it once, after 24_club_admins.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- Changes one place in a function that exists, and stops if that place is not there.
create or replace function pg_temp.patch(fn text, was text, now_ text)
returns void language plpgsql as $$
declare def text;
begin
  select pg_get_functiondef(oid) into strict def from pg_proc where proname = fn and pronamespace = 'public'::regnamespace;
  if (length(def) - length(replace(def, was, ''))) <> length(was) then raise exception 'KCMS 25: % is not as expected', fn; end if;
  execute replace(def, was, now_);
end $$;

-- ---------------------------------------------------------------------
-- 1. Word of the day: sample sentences from the admin, one on each line
-- ---------------------------------------------------------------------
alter table public.words drop constraint words_example_check;
alter table public.words add constraint words_example_check check (char_length(example) <= 600);
select pg_temp.patch('prepare_club_post', $a$      if char_length(new.body) not between 5 and 300 then raise exception 'Write one sentence.'; end if;$a$,
  $b$      raise exception 'Only the club admin writes the sample sentences.';$b$);

-- ---------------------------------------------------------------------
-- 2. What waits, and until when. live_at = public by itself from then on.
-- ---------------------------------------------------------------------
alter table public.club_posts add column live_at timestamptz;
alter table public.guess_games add column status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  add column live_at timestamptz, add column admin_note text not null default '' check (char_length(admin_note) <= 200);
alter table public.chain_stories drop constraint chain_stories_status_check;
alter table public.chain_stories add constraint chain_stories_status_check check (status in ('pending', 'open', 'done', 'rejected'));
alter table public.chain_lines add column status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  add column admin_note text not null default '' check (char_length(admin_note) <= 200),
  add column placed_at timestamptz not null default now();       -- the order in the story is the order of approval
update public.chain_lines set placed_at = created_at;
create index club_posts_live_idx on public.club_posts (live_at) where live_at is not null;
create index guess_games_live_idx on public.guess_games (live_at) where live_at is not null;

-- A notification can carry the thing it is about: post:12, line:5, game:7, quote:3.
alter table public.notifications add column action text not null default '' check (action ~ '^([a-z]{2,10}:[0-9]{1,18})?$');
create or replace function public.notify_check(uids uuid[], p_title text, p_body text, p_link text, p_action text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.notifications (user_id, kind, title, body, link, action)
  select distinct u, 'check', left(p_title, 150), left(coalesce(p_body, ''), 300), p_link, p_action
    from unnest(uids) u join public.profiles p on p.id = u and not p.is_disabled where u is distinct from auth.uid();
$$;
create or replace function public.log_act(cid bigint, p_what text, p_detail text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.admin_log (club_id, admin_id, who, what, detail)
  select cid, p.id, coalesce(nullif(p.person, ''), p.username), p_what, left(coalesce(p_detail, ''), 120) from public.profiles p where p.id = auth.uid() and p.kind = 'club_admin' and p.club_id = cid;
$$;
revoke execute on function public.notify_check(uuid[], text, text, text, text), public.log_act(bigint, text, text) from public, anon, authenticated;

-- What nobody stopped in 5 minutes becomes public. pg_cron runs it every
-- minute, and the pages run it before they show a list.
create or replace function public.release_due()
returns int
language plpgsql security definer set search_path = public
as $$
declare n int; m int;
begin
  if auth.uid() is not null and public.my_kind() is null then return 0; end if;
  perform set_config('kcms.auto', '1', true);                       -- not something that an admin did
  with due as (update public.club_posts set status = 'approved', decided_at = now(), live_at = null where status = 'pending' and live_at <= now() returning author_id, kind, club_id, coalesce(nullif(title, ''), extra ->> 'said', body) as said)
  insert into public.notifications (user_id, kind, title, body, link)
  select d.author_id, 'post', 'Your funny ' || public.post_word(d.kind) || ' is public now', left(d.said, 200), public.club_link(d.club_id, public.post_feature(d.kind)) from due d;
  get diagnostics n = row_count;
  with due as (update public.guess_games set status = 'approved', live_at = null where status = 'pending' and live_at <= now() returning author_id, club_id, answer)
  insert into public.notifications (user_id, kind, title, body, link)
  select d.author_id, 'post', 'Your guessing game is on', left('The answer: ' || d.answer, 200), public.club_link(d.club_id, 'guessing') from due d;
  get diagnostics m = row_count;
  perform set_config('kcms.auto', '', true);
  return n + m;
end $$;
select pg_temp.patch('log_admin', $a$  if cid is null then return null; end if; $a$, $b$  if cid is null or current_setting('kcms.auto', true) = '1' then return null; end if; $b$);
create trigger zz_admin_log after update or delete on public.guess_games for each row execute function public.log_admin('a guessing game');
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.schedule('kcms-release', '* * * * *', 'select public.release_due()'); end if;
end $$;

-- ---------------------------------------------------------------------
-- 3. Funny mistakes
-- ---------------------------------------------------------------------
select pg_temp.patch('prepare_club_post', $a$  if new.status = 'approved' then new.decided_at := now(); end if;$a$,
  $b$  if new.status = 'approved' then new.decided_at := now(); end if;
  new.live_at := case when new.status = 'pending' and new.kind = 'mistake' then now() + interval '5 minutes' end;$b$);
select pg_temp.patch('post_decide', $a$decided_at = coalesce(p.decided_at, now())$a$, $b$decided_at = coalesce(p.decided_at, now()), live_at = null$b$);
select pg_temp.patch('report_content', $a$public.post_is_live(p.club_id, p.kind) and$a$, $b$(p.kind = 'mistake' or public.post_is_live(p.club_id, p.kind)) and$b$);

create or replace function public.notify_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare said text := coalesce(nullif(new.title, ''), new.extra ->> 'said', new.body); admins uuid[] := public.club_admin_ids(new.club_id, public.post_feature(new.kind));
begin
  if new.status = 'pending' then
    perform public.notify_check(admins, case when new.live_at is null then 'New ' || public.post_word(new.kind) || ' to check' else 'New funny ' || public.post_word(new.kind) || ': 5 minutes to check' end,
      case new.kind when 'mistake' then left('Said: ' || (new.extra ->> 'said') || ' Meant: ' || (new.extra ->> 'meant') || case when new.body <> '' then ' ' || new.body else '' end, 300)
        when 'library' then left(new.title || case when new.body <> '' then ': ' || new.body else '' end, 300) else left(said, 200) end,
      'club-admin.html#posts-admin', 'post:' || new.id);
  elsif not coalesce(public.can_run(new.club_id, public.post_feature(new.kind)), false) then
    perform public.notify_users(admins, 'post',
      'New ' || case new.kind when 'ethics' then 'ethical experience' else public.post_word(new.kind) end || ' posted', left(said, 140), 'club-admin.html#posts-admin');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4. Guessing games
-- ---------------------------------------------------------------------
select pg_temp.patch('guess_start', $a$    values (cid, auth.uid(), p_category, clean, btrim(p_answer), coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}')) returning id into gid;$a$,
  $b$    values (cid, auth.uid(), p_category, clean, btrim(p_answer), coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}')) returning id into gid;
  if not coalesce(public.can_run(cid, 'guessing'), false) then
    update public.guess_games set status = 'pending', live_at = now() + interval '5 minutes' where id = gid;
    perform public.notify_check(public.club_admin_ids(cid, 'guessing'), 'New guessing game: 5 minutes to check', left('Answer: ' || btrim(p_answer) || '. ' || array_to_string(clean, ' / '), 300), 'club-admin.html#guessing-admin', 'game:' || gid);
  end if;$b$);
select pg_temp.patch('guess_submit', $a$  if g.author_id = auth.uid() then raise$a$, $b$  if g.status <> 'approved' then raise exception 'This game has not started yet.'; end if;
  if g.author_id = auth.uid() then raise$b$);
select pg_temp.patch('report_content', $a$from public.guess_games g where g.id = p_item;$a$, $b$from public.guess_games g where g.id = p_item and g.status = 'approved';$b$);
select pg_temp.patch('challenge_time', $a$from public.guess_games where id = p_id;$a$, $b$from public.guess_games where id = p_id and status = 'approved';$b$);

drop function public.guess_feed(bigint);
create function public.guess_feed(cid bigint)
returns table (id bigint, category text, author text, mine boolean, clues text[], closes_at timestamptz, created_at timestamptz, answer text, my_tries text[], my_points int, right_count bigint, tries bigint, reports int, status text, admin_note text)
language sql stable security definer set search_path = public
as $$
  select g.id, g.category, coalesce(nullif(u.full_name, ''), u.username), g.author_id = auth.uid(),
         case when g.author_id = auth.uid() or adm.yes then g.clues else g.clues[1:public.guess_clues_open(g.id)] end, g.closes_at, g.created_at,
         case when g.closes_at <= now() or g.author_id = auth.uid() or adm.yes or m.pts > 0 then g.answer end,
         coalesce(m.bodies, '{}'), coalesce(m.pts, 0),
         (select count(*) from public.guess_tries t where t.game_id = g.id and t.points > 0), (select count(*) from public.guess_tries t where t.game_id = g.id),
         case when adm.yes then public.report_count('game', g.id) end, g.status, case when g.author_id = auth.uid() or adm.yes then g.admin_note else '' end
    from public.guess_games g join public.profiles u on u.id = g.author_id
    cross join lateral (select coalesce(public.can_run(g.club_id, 'guessing'), false) as yes) adm
    left join lateral (select array_agg(t.body order by t.id) as bodies, max(t.points) as pts from public.guess_tries t where t.game_id = g.id and t.user_id = auth.uid()) m on true
   where g.club_id = cid and public.my_kind() is not null
     and (g.author_id = auth.uid() or (adm.yes and g.status <> 'rejected') or (g.status = 'approved' and public.report_count('game', g.id) < 3))
   order by (g.status = 'pending') desc, (g.closes_at > now()) desc, g.created_at desc limit 40;
$$;
create or replace function public.guess_decide(gid bigint, p_ok boolean, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare g public.guess_games;
begin
  select * into g from public.guess_games where id = gid for update;
  if g.id is null or not coalesce(public.can_run(g.club_id, 'guessing'), false) then raise exception 'Not allowed'; end if;
  if g.status <> 'pending' then raise exception 'This game was already checked.'; end if;
  update public.guess_games set status = case when p_ok then 'approved' else 'rejected' end, live_at = null, admin_note = case when p_ok then '' else left(btrim(coalesce(p_note, '')), 200) end where id = gid;
  perform public.notify_users(array[g.author_id], 'post', case when p_ok then 'Your guessing game is on' else 'Your guessing game was not approved' end,
    case when p_ok then left('The answer: ' || g.answer, 200) else left(btrim(coalesce(p_note, '')), 200) end, public.club_link(g.club_id, 'guessing'));
end $$;

-- ---------------------------------------------------------------------
-- 5. Chain story: every sentence of a student waits for the admin. Several
--    can wait at the same time; the admin picks which one comes next.
-- ---------------------------------------------------------------------
create or replace function public.chain_close_if_full(sid bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.chain_stories; late record;
begin
  select * into s from public.chain_stories where id = sid;
  if s.status <> 'open' or (select count(*) from public.chain_lines where story_id = sid and status = 'approved') < s.max_lines then return; end if;
  update public.chain_stories set status = 'done', ended_at = now() where id = sid;
  perform public.notify_users((select array_agg(distinct author_id) from public.chain_lines where story_id = sid and status = 'approved'), 'story', 'Story finished: ' || left(s.title, 100), 'Read what you all wrote.', public.club_link(s.club_id, 'story'));
  update public.chain_lines set status = 'rejected', admin_note = 'The story was finished before your sentence.' where story_id = sid and status = 'pending';
end $$;
revoke execute on function public.chain_close_if_full(bigint) from public, anon, authenticated;

create or replace function public.chain_add(sid bigint, p_body text)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.chain_stories; last_author uuid; is_admin boolean; lid bigint;
begin
  select * into s from public.chain_stories where id = sid for update;   -- one line at a time
  is_admin := coalesce(public.can_run(s.club_id, 'story'), false);
  if s.id is null or not public.club_has(s.club_id, 'story') or not (is_admin or public.is_active_student()) then raise exception 'Not allowed'; end if;
  if s.status <> 'open' then raise exception 'This story is not open.'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 3 and 250 then raise exception 'Write one sentence (up to 250 letters).'; end if;
  select author_id into last_author from public.chain_lines where story_id = sid and status = 'approved' order by placed_at desc, id desc limit 1;
  if last_author = auth.uid() then raise exception 'You wrote the last line. Wait for someone else to add one.'; end if;
  if exists (select 1 from public.chain_lines where story_id = sid and author_id = auth.uid() and status = 'pending') then raise exception 'Your sentence is still waiting for the admin.'; end if;
  if not is_admin and (select count(*) from public.chain_lines where author_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'Daily limit: you can send 10 sentences a day.'; end if;
  insert into public.chain_lines (story_id, author_id, body, status) values (sid, auth.uid(), btrim(p_body), case when is_admin then 'approved' else 'pending' end) returning id into lid;
  if is_admin then perform public.chain_close_if_full(sid);
  else perform public.notify_check(public.club_admin_ids(s.club_id, 'story'), 'Chain story: new sentence to check', left(btrim(p_body) || ' (' || s.title || ')', 300), 'club-admin.html#story-admin', 'line:' || lid);
  end if;
end $$;

create or replace function public.chain_start(cid bigint, p_title text, p_first text, p_max int default 20)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare sid bigint; lid bigint; is_admin boolean := coalesce(public.can_run(cid, 'story'), false);
begin
  if not public.club_has(cid, 'story') or not (is_admin or public.is_active_student()) then raise exception 'Not allowed'; end if;
  if not is_admin then
    if (select count(*) from public.chain_stories where club_id = cid and status = 'open') >= 6 then raise exception 'There are already 6 open stories. Add a line to one of them first.'; end if;
    if exists (select 1 from public.chain_stories s where s.club_id = cid and s.status in ('open', 'pending')
        and (select l.author_id from public.chain_lines l where l.story_id = s.id order by l.id limit 1) = auth.uid()) then
      raise exception 'You already started a story that is still open.'; end if;
    if (select count(*) from public.chain_lines where author_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'Daily limit: you can send 10 sentences a day.'; end if;
  end if;
  if char_length(btrim(coalesce(p_first, ''))) not between 3 and 250 then raise exception 'Write the first sentence (up to 250 letters).'; end if;
  insert into public.chain_stories (club_id, title, max_lines, status) values (cid, btrim(p_title), coalesce(p_max, 20), case when is_admin then 'open' else 'pending' end) returning id into sid;
  insert into public.chain_lines (story_id, author_id, body, status) values (sid, auth.uid(), btrim(p_first), case when is_admin then 'approved' else 'pending' end) returning id into lid;
  if is_admin then perform public.notify_users(public.club_member_ids(cid), 'story', 'New chain story: ' || left(btrim(p_title), 80), left(btrim(p_first), 140), public.club_link(cid, 'story'));
  else perform public.notify_check(public.club_admin_ids(cid, 'story'), 'New chain story to check: ' || left(btrim(p_title), 80), left(btrim(p_first), 300), 'club-admin.html#story-admin', 'line:' || lid);
  end if;
  return sid;
end $$;

create or replace function public.chain_decide(p_line bigint, p_ok boolean, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare l public.chain_lines; s public.chain_stories; note text := left(btrim(coalesce(p_note, '')), 200); tab text; sid bigint;
begin
  select story_id into sid from public.chain_lines where id = p_line;
  select * into s from public.chain_stories where id = sid for update;
  select * into l from public.chain_lines where id = p_line for update;
  if s.id is null or not coalesce(public.can_run(s.club_id, 'story'), false) then raise exception 'Not allowed'; end if;
  if l.status <> 'pending' then raise exception 'This sentence was already checked.'; end if;
  tab := public.club_link(s.club_id, 'story');
  if p_ok and s.status not in ('open', 'pending') then raise exception 'This story is finished.'; end if;
  update public.chain_lines set status = case when p_ok then 'approved' else 'rejected' end, admin_note = case when p_ok then '' else note end, placed_at = clock_timestamp() where id = p_line;
  if s.status = 'pending' then                                       -- the first sentence stands for the whole story
    update public.chain_stories set status = case when p_ok then 'open' else 'rejected' end where id = s.id;
    if p_ok then perform public.notify_users(array_remove(public.club_member_ids(s.club_id), l.author_id), 'story', 'New chain story: ' || left(s.title, 80), left(l.body, 140), tab); end if;
    perform public.notify_users(array[l.author_id], 'story', case when p_ok then 'Your story was approved: ' else 'Your story was not approved: ' end || left(s.title, 80), case when p_ok then 'Others can add to it now.' else note end, tab);
    perform public.log_act(s.club_id, case when p_ok then 'Approved a chain story' else 'Did not approve a chain story' end, s.title);
  else
    perform public.notify_users(array[l.author_id], 'story', case when p_ok then 'Your sentence is in the story' else 'Your sentence was not approved' end, case when p_ok then left(l.body, 200) else note end, tab);
    perform public.log_act(s.club_id, case when p_ok then 'Approved a story sentence' else 'Did not approve a story sentence' end, l.body);
    if p_ok then perform public.chain_close_if_full(s.id); end if;
  end if;
end $$;

create or replace function public.chain_feed(cid bigint)
returns table (id bigint, title text, max_lines int, status text, created_at timestamptz, ended_at timestamptz, lines jsonb)
language sql stable security definer set search_path = public
as $$
  select s.id, s.title, s.max_lines, s.status, s.created_at, s.ended_at,
         (select jsonb_agg(jsonb_build_object('id', l.id, 'mine', l.author_id = auth.uid(), 'author', coalesce(nullif(u.full_name, ''), u.username), 'status', l.status, 'at', l.created_at,
                    'note', case when l.author_id = auth.uid() then l.admin_note else '' end,
                    'hidden', public.report_count('line', l.id) >= 3,
                    'reports', case when adm.yes then public.report_count('line', l.id) end,
                    'body', case when public.report_count('line', l.id) >= 3 and not adm.yes then '' else l.body end) order by (l.status = 'approved') desc, l.placed_at, l.id)
            from public.chain_lines l join public.profiles u on u.id = l.author_id where l.story_id = s.id
             and (l.status = 'approved' or l.author_id = auth.uid() or (adm.yes and l.status = 'pending')))
    from public.chain_stories s cross join lateral (select coalesce(public.can_run(s.club_id, 'story'), false) as yes) adm
   where s.club_id = cid and public.my_kind() is not null
     and (s.status in ('open', 'done') or (adm.yes and s.status = 'pending') or exists (select 1 from public.chain_lines m where m.story_id = s.id and m.author_id = auth.uid()))
   order by (s.status = 'pending') desc, (s.status = 'open') desc, coalesce(s.ended_at, s.created_at) desc limit 30;
$$;
-- The writer can take back what still waits, or remove what was not approved.
create or replace function public.chain_withdraw(p_line bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare l public.chain_lines;
begin
  select * into l from public.chain_lines where id = p_line and author_id = auth.uid() and status <> 'approved' for update;
  if l.id is null or public.my_kind() is null then raise exception 'It was already checked.'; end if;
  if exists (select 1 from public.chain_stories where id = l.story_id and status in ('pending', 'rejected')) then delete from public.chain_stories where id = l.story_id;
  else delete from public.chain_lines where id = p_line; end if;
end $$;
select pg_temp.patch('report_content', $a$where l.id = p_item;$a$, $b$where l.id = p_item and l.status = 'approved';$b$);

-- ---------------------------------------------------------------------
-- 6. Approve or not from the notification itself
-- ---------------------------------------------------------------------
create or replace function public.item_status(p_action text)
returns text
language sql stable security definer set search_path = public
as $$
  select case split_part(p_action, ':', 1)
    when 'post' then (select status from public.club_posts where id = split_part(p_action, ':', 2)::bigint)
    when 'game' then (select status from public.guess_games where id = split_part(p_action, ':', 2)::bigint)
    when 'line' then (select status from public.chain_lines where id = split_part(p_action, ':', 2)::bigint)
    when 'quote' then (select status from public.quote_suggestions where id = split_part(p_action, ':', 2)::bigint) end;
$$;
revoke execute on function public.item_status(text) from public, anon, authenticated;

-- Gives back what to show the admin. The functions it calls check the rights.
create or replace function public.item_decide(p_action text, p_ok boolean)
returns text
language plpgsql security definer set search_path = public
as $$
declare n bigint := split_part(p_action, ':', 2)::bigint; st text;
begin
  if public.my_kind() is distinct from 'club_admin' then raise exception 'Not allowed'; end if;
  perform public.release_due();
  st := public.item_status(p_action);
  if st is null then return 'It was deleted.'; end if;
  if st = 'approved' then return case when p_ok then 'Everyone can already see it.' else 'It is already public. Open KCMS to take it down or ban the writer.' end; end if;
  if st = 'rejected' then return 'It was already turned down.'; end if;
  case split_part(p_action, ':', 1)
    when 'post' then perform public.post_decide(n, case when p_ok then 'approved' else 'rejected' end);
    when 'game' then perform public.guess_decide(n, p_ok);
    when 'line' then perform public.chain_decide(n, p_ok);
    when 'quote' then perform public.quote_decide(n, p_ok);
    else raise exception 'Not allowed';
  end case;
  return case when p_ok then 'Approved.' else 'Not approved. The student was told.' end;
end $$;
-- Which of my notifications still wait for an answer.
create or replace function public.my_open_items()
returns table (notification_id bigint, action text)
language plpgsql volatile security definer set search_path = public
as $$
begin
  if public.my_kind() is distinct from 'club_admin' then return; end if;
  perform public.release_due();
  return query select n.id, n.action from public.notifications n where n.user_id = auth.uid() and n.action <> '' and public.item_status(n.action) = 'pending' order by n.id desc limit 40;
end $$;

-- A press on a button in Telegram. The chat must be connected with the admin
-- who got that notification; then it counts as that admin.
create or replace function public.telegram_decide(p_chat bigint, p_notification bigint, p_ok boolean)
returns text
language plpgsql security definer set search_path = public
as $$
declare n public.notifications;
begin
  select x.* into n from public.notifications x join public.telegram_links t on t.user_id = x.user_id and t.chat_id = p_chat where x.id = p_notification and x.action <> '';
  if n.id is null then return 'This message is too old. Open KCMS.'; end if;
  perform set_config('request.jwt.claim.sub', n.user_id::text, true);
  return public.item_decide(n.action, p_ok);
exception when raise_exception then return left(sqlerrm, 180);
end $$;
revoke execute on function public.telegram_decide(bigint, bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_decide(bigint, bigint, boolean) to service_role;

drop function public.delivery_claim(int);
create function public.delivery_claim(p_max int default 100)
returns table (id bigint, channel text, target text, p256dh text, auth text, notification_id bigint, title text, body text, link text, label text, action text)
language plpgsql volatile security definer set search_path = public
as $$
begin
  update public.delivery_settings s set busy_until = now() + interval '45 seconds' where s.busy_until < now();
  if not found then return; end if;
  delete from public.delivery_queue q where q.created_at < now() - interval '1 day' or q.tries >= 5;
  return query
  with taken as (
    update public.delivery_queue q set tries = q.tries + 1, due_at = now() + interval '2 minutes'
     where q.id in (select d.id from public.delivery_queue d where d.due_at <= now() order by d.id limit greatest(1, least(p_max, 200)))
    returning q.id, q.channel, q.target, q.notification_id)
  select t.id, t.channel, t.target, s.p256dh, s.auth, n.id, n.title, n.body, n.link,
         case p.kind when 'student' then '' else coalesce(nullif(p.full_name, ''), p.username) end, case when n.action <> '' and public.item_status(n.action) = 'pending' then n.action else '' end
    from taken t join public.notifications n on n.id = t.notification_id join public.profiles p on p.id = n.user_id
    left join public.push_subscriptions s on t.channel = 'push' and s.endpoint = t.target and s.user_id = n.user_id
   order by t.id;
  if not found then update public.delivery_settings set busy_until = '-infinity'; end if;
end $$;
revoke execute on function public.delivery_claim(int) from public, anon, authenticated;
grant execute on function public.delivery_claim(int) to service_role;

-- Quotes of the Civics club get the buttons too.
select pg_temp.patch('quote_send', $a$  insert into public.quote_suggestions (club_id, author_id, body, source) values (cid, auth.uid(), b, s);
  perform public.notify_users(public.club_admin_ids(cid, 'rights'), 'quote', 'New quote to check', left(b || ' (' || s || ')', 200), 'club-admin.html#rights-admin');$a$,
  $b$  insert into public.quote_suggestions (club_id, author_id, body, source) values (cid, auth.uid(), b, s);
  perform public.notify_check(public.club_admin_ids(cid, 'rights'), 'New quote to check', left(b || ' (' || s || ')', 300), 'club-admin.html#rights-admin', 'quote:' || currval(pg_get_serial_sequence('public.quote_suggestions', 'id')));$b$);

-- ---------------------------------------------------------------------
-- 7. The counts and texts that follow from this
-- ---------------------------------------------------------------------
select pg_temp.patch('club_pulse', $a$    ) as t (pos, key, n) where t.n > 0))$a$,
  $b$      , (9, 'story',      (select count(*) from public.chain_lines l join public.chain_stories s on s.id = l.story_id where s.club_id = cid and l.status = 'pending' and public.can_run(cid, 'story')))
      , (10, 'games',     (select count(*) from public.guess_games where club_id = cid and status = 'pending' and coalesce(live_at, 'infinity') > now() and public.can_run(cid, 'guessing')))
    ) as t (pos, key, n) where t.n > 0))$b$);
select pg_temp.patch('club_pulse', $a$p.status = 'pending' and public.can_run(cid, public.post_feature(p.kind))$a$, $b$p.status = 'pending' and coalesce(p.live_at, 'infinity') > now() and public.can_run(cid, public.post_feature(p.kind))$b$);
select pg_temp.patch('school_pulse', $a$(select count(*) from public.quote_suggestions where status = 'pending')$a$,
  $b$(select count(*) from public.quote_suggestions where status = 'pending') + (select count(*) from public.chain_lines where status = 'pending') + (select count(*) from public.guess_games where status = 'pending')$b$);
select pg_temp.patch('my_progress', $a$where l.author_id = me.uid)$a$, $b$where l.author_id = me.uid and l.status = 'approved')$b$);
-- Reading the word is done on the phone itself.
select pg_temp.patch('my_today', $a$exists (select 1 from public.club_posts p, me where p.kind = 'sentence' and p.ref_id = w.id and p.author_id = me.uid and p.status <> 'rejected')$a$, $b$false$b$);

update public.faq_items set answer = 'In most clubs the admin checks each one before others see it. Your own list shows whether it is waiting, approved or not approved, and why. Ideas and experiences in the Civics & Ethics Club show at once. Funny mistakes and guessing games show after 5 minutes, unless the admin says no.'
 where question = 'I sent an idea, a photo or a story, but I can''t see it.' and answer like 'In most clubs%';
insert into public.faq_items (topic, question, answer, position) values
 ('admin', 'Can I approve something without opening the dashboard?', 'Yes. Press Approve or Don''t approve under the notification, in the bell or in Telegram. For funny mistakes and guessing games you have 5 minutes; after that everyone sees them, and you can still take one down or ban the writer.', 6);

revoke execute on all functions in schema public from public, anon;

-- >>> sql/99_seed_optional.sql
-- =====================================================================
-- OPTIONAL starting data: the 9 clubs from the school's club template.
-- Run LAST (after all the numbered files) if you want them. Everything here can be changed
-- or removed later from the admin page, so nothing is fixed in the code.
-- =====================================================================

insert into public.clubs (slug, name, tagline, description, color, sort_order) values
  ('mini-media-art', 'Mini Media & Art Club',
   'Draw, write, report and create.',
   'To develop students'' communication, reporting, artistic, and creative skills through school media, drawing, writing, and other artistic activities.',
   '#b3142a', 1),
  ('charity-adikha-flet', 'Charity & ዓድኻ ፍለጥ Club',
   'Help others and know your country.',
   'To develop students'' spirit of helping others, volunteerism, social responsibility, and knowledge of their local community, culture, history, and environment.',
   '#d4ad62', 2),
  ('health-campus', 'Health & Campus Beautification Club',
   'A cleaner, healthier school.',
   'To promote personal hygiene, healthy lifestyles, sanitation, environmental awareness, waste management, and environmental conservation.',
   '#e8cdb5', 3),
  ('girls', 'Girls Club',
   'Confidence, leadership and opportunity.',
   'To empower girls by promoting confidence, leadership, academic achievement, gender equality, self-protection, and active participation in school activities.',
   '#f3d3d6', 4),
  ('sport', 'Sport Club',
   'Play, compete and stay fit.',
   'To promote physical fitness, teamwork, discipline, sportsmanship, talent development, and healthy competition among students.',
   '#5a3022', 5),
  ('science-innovation', 'Science & Innovation Club',
   'Ideas, experiments and builds.',
   'To develop scientific thinking, creativity, technological skills, experimentation, innovation, and problem-solving abilities.',
   '#7a1220', 6),
  ('civics-ethics', 'Civics & Ethics Club',
   'Good citizens, fair choices.',
   'To promote good citizenship, ethical behavior, honesty, respect for diversity, democratic values, peace, human rights, and responsibility.',
   '#f1deb8', 7),
  ('young-explorer', 'Young Explorer Club',
   'Curious minds, hands-on discovery.',
   'To develop children''s curiosity, creativity, teamwork, and problem-solving skills through exploration and hands-on learning.',
   '#8f5f3f', 8),
  ('english-learning', 'English Learning Club',
   'Speak, read and write with confidence.',
   'To improve students'' English language skills through interactive activities, group discussions, and regular practice, while building confidence and effective communication skills.',
   '#d98088', 9);

-- Switch on Showcase, Contests and Kallamino News for the Mini Media & Art Club.
-- (The school admin can change this any time on the admin page.)
update public.clubs set features = array['showcase', 'contests', 'news'] where slug = 'mini-media-art';

-- Charity & ዓድኻ ፍለጥ: donations, heritage stories and the quiz.
update public.clubs set features = array['donations', 'heritage', 'quiz'] where slug = 'charity-adikha-flet';

-- Health & Campus: Trace it, Fix-it board, clean areas, campaigns, tip of the week.
update public.clubs set features = array['trace', 'fixit', 'clean', 'campaigns', 'tips'] where slug = 'health-campus';

-- Girls Club: role models, scholarships.
update public.clubs set features = array['rolemodels', 'scholarships'] where slug = 'girls';

-- Sport Club: football (teams, players, competitions, matches) and field & equipment requests.
update public.clubs set features = array['football', 'facilities'] where slug = 'sport';

-- Science & Innovation: projects, ideas and polls, classes & competitions, weekly challenges, the lab.
update public.clubs set features = array['projects', 'ideas', 'opportunities', 'challenges', 'lab'] where slug = 'science-innovation';

-- Civics & Ethics: suggestions and polls, debates, elections, quotes & rights, ethical experiences.
update public.clubs set features = array['ideas', 'debates', 'elections', 'rights', 'ethics'] where slug = 'civics-ethics';
select public.seed_civics_cards(id) from public.clubs where slug = 'civics-ethics';

-- Young Explorer: discoveries, exploration challenges, discussion and polls.
update public.clubs set features = array['discoveries', 'explore', 'ideas'] where slug = 'young-explorer';

-- English Learning: word of the day (two weeks ready), library, funny mistakes, chain story, guessing game.
update public.clubs set features = array['words', 'library', 'mistakes', 'story', 'guessing'] where slug = 'english-learning';
select public.seed_words(id) from public.clubs where slug = 'english-learning';

-- Every club: events. Sport: the sports it offers. A real photo for each club.
select public.setup_live();
