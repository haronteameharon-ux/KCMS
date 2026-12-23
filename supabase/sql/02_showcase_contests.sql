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
