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
