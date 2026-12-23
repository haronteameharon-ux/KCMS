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
