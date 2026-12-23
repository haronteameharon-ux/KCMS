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
