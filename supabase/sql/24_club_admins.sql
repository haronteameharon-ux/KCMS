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
