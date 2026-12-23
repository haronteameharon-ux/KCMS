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
