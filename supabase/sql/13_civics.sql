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
