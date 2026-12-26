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
