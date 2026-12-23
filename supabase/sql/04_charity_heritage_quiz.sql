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
