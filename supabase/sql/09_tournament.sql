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
